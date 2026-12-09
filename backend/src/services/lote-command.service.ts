import { randomUUID } from 'crypto';
import { In } from 'typeorm';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Modelo, ModeloStatus } from '../entities/Modelo';
import { Planta } from '../entities/Planta';
import { RotaModelo, TipoExecucao } from '../entities/RotaModelo';
import { Peca } from '../entities/Peca';
import { AuditLog } from '../entities/AuditLog';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Setor } from '../entities/Setor';
import {
  getPersistedModelRoute,
  lockModelConfiguration,
  RouteIntegrityError,
  validatePersistedModelRoute,
  validateRouteIntegrity,
} from './route-integrity.service';
import { saveModelPieces, ModelPieceInput } from './model-pieces.service';
import { getSetorCorteOpcaoEfetiva, mapearSubsetoresParaTiposDeSetor } from './ordem-pecas.service';
import { garantirTicketsSetorDaOrdem } from './ticket-setor.service';
import { formatarAuditLogLote } from './lote-query.service';
import { ContextoAuditoria, registrarAuditoria } from './auditoria.service';
import { cacheService } from './cache.service';
import {
  CORTE_AUTOMATICO_PENDENTE_KEY,
  CORTE_AUTOMATICO_SLA_KEY,
} from './ficha-tecnica-import.service';
import { resolveSectorSla } from './setor.service';
import { parseDateOnly } from '../utils/date.utils';
import { runWithPostCommit } from '../utils/post-commit';
import { webSocketService } from './websocket.service';
import {
  assertPlantaScopeMatch,
  FORBIDDEN_PLANT_SCOPE_CODE,
  PlantaScopeError,
} from '../middlewares/planta-scope';

const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const CUT_MACHINE_TYPES = [
  'CORTE_PONTE',
  'CORTE_LECTRA',
  'CORTE_ATOM',
  'CORTE_CN',
  'CORTE_COURO',
  'CORTE_LASER',
  'CORTE_BALANCIM',
] as const;
const CUT_MACHINE_ORDER = new Map<string, number>(CUT_MACHINE_TYPES.map((tipo, idx) => [tipo, idx]));
const CORTE_DUBLAGEM_TYPE = 'CORTE_DUBLAGEM';

function normalizeCutText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function normalizeCutTypeCode(value: string): string {
  const norm = normalizeCutText(value).replace(/\s+/g, '_');
  return `CORTE_${norm.replace(/^CORTE_/, '')}`;
}

function resolveCorteAutomaticoSla(
  slasOverride?: Record<string, number> | null,
  slasAtuais?: Record<string, number> | null,
): number | null {
  const candidatos = [
    slasOverride?.[CORTE_AUTOMATICO_SLA_KEY],
    slasOverride?.[CORTE_AUTOMATICO_PENDENTE_KEY],
    slasAtuais?.[CORTE_AUTOMATICO_SLA_KEY],
    slasAtuais?.[CORTE_AUTOMATICO_PENDENTE_KEY],
  ];
  for (const val of candidatos) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
      return val;
    }
  }
  return null;
}

interface SyncRouteStage {
  setorId: string;
  setor: Setor;
  ordem: number;
  slaAlvoMin: number;
  obrigatorio: boolean;
  tipoExecucao: TipoExecucao;
  bipagemApenasSaida: boolean;
}

export interface CriarOrdemPcpDTO {
  modeloId: string;
  plantaId: string;
  prioridadePcp?: 'BAIXA' | 'NORMAL' | 'MEDIA' | 'ALTA' | 'URGENTE';
  permitirAvancoParcial?: boolean;
  dataCorte?: string | null;
  observacoes?: string | null;
}

export interface SalvarConfiguracaoPecasDTO {
  possuiCaixaTeste: boolean;
  pecas: Array<{
    id?: string;
    catalogoPecaId: string;
    setorCorteOpcaoId: string;
  }>;
}

export interface FinalizarModelagemDTO {
  possuiCaixaTeste?: boolean;
  pecas?: Array<{
    id: string;
    setorCorteOpcaoId: string;
    catalogoPecaId?: string;
  }>;
  rota?: Array<{
    setorId: string;
    ordem: number;
    slaAlvoMin?: number;
    obrigatorio?: boolean;
    tipoExecucao?: TipoExecucao;
    bipagemApenasSaida?: boolean;
  }>;
  slasPorSetor?: Record<string, number> | null;
}

export interface UsuarioContexto {
  userId: string;
  perfilId: string;
  plantaId?: string;
  ipAddress?: string | null;
}

export class LoteCommandError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'LoteCommandError';
  }
}

export class LoteCommandService {
  public async criarLote(params: {
    modeloId: string;
    plantaId: string;
    prioridadePcp?: string;
    possuiCaixaTeste: boolean;
    permitirAvancoParcial: boolean;
    observacoes?: string | null;
    slasPorSetor?: Record<string, number> | null;
    userId: string;
    plantaUsuarioId?: string | null;
    acessoTodasPlantas: boolean;
  }): Promise<OrdemTeste> {
    assertPlantaScopeMatch(
      params.plantaUsuarioId,
      params.plantaId,
      params.acessoTodasPlantas,
      'Não é permitido criar uma ordem em outra planta.',
    );

    return runWithPostCommit(async (manager, onCommit) => {
      await lockModelConfiguration(manager, params.modeloId);
      const modeloRepo = manager.getRepository(Modelo);
      const modelo = await modeloRepo.findOne({
        where: { id: params.modeloId, plantaId: params.plantaId, ativo: true },
      });
      if (!modelo || !modelo.ativo || modelo.plantaId !== params.plantaId) {
        throw new LoteCommandError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado ou inativo.');
      }

      const loteRepo = manager.getRepository(OrdemTeste);
      const ordemExistente = await loteRepo.findOne({ where: { modeloId: params.modeloId } });
      if (ordemExistente) {
        throw new LoteCommandError(
          400,
          'MODELO_TESTE_DUPLICADO',
          'Este modelo já possui um teste de produção ativo. A relação Modelo → Ordem de Teste é 1:1.',
          { ordemId: ordemExistente.id, codigoBarras: ordemExistente.codigoBarras },
        );
      }

      const rotaRepo = manager.getRepository(RotaModelo);
      const countRotas = await rotaRepo.count({ where: { modeloId: params.modeloId, plantaId: params.plantaId } });
      if (countRotas === 0) {
        throw new LoteCommandError(
          400,
          'ROTA_NOT_FOUND',
          'Falha: O modelo não possui uma rota de produção definida. Acesse o Construtor de Rota para mapear o fluxo do modelo antes de gerar a Ordem.',
        );
      }

      await validatePersistedModelRoute(manager, params.modeloId, params.plantaId);
      const { versao, etapas } = await getPersistedModelRoute(manager, params.modeloId, params.plantaId);
      const slasDaRota = Object.fromEntries(etapas.map((etapa) => [etapa.setorId, etapa.slaAlvoMin]));
      const slasDaOrdem = { ...slasDaRota, ...(params.slasPorSetor || {}) };
      const rotaSnapshot = {
        versao,
        plantaId: params.plantaId,
        etapas: etapas.map((etapa) => ({
          setorId: etapa.setorId,
          nome: etapa.setor?.nome || 'Setor',
          ordem: etapa.ordem,
          obrigatorio: etapa.obrigatorio,
          tipoExecucao: etapa.tipoExecucao,
          bipagemApenasSaida: etapa.bipagemApenasSaida,
        })),
        slasPorSetor: slasDaOrdem,
      };

      const lote = loteRepo.create({
        modeloId: params.modeloId,
        plantaId: params.acessoTodasPlantas ? params.plantaId : params.plantaUsuarioId!,
        criadoPorId: params.userId,
        codigoBarras: `OT-${Date.now()}`,
        dataInicio: new Date(),
        prioridadePcp: params.prioridadePcp || 'NORMAL',
        status: OrdemTesteStatus.AGUARDANDO_MATERIAL,
        liberadoProducao: false,
        possuiCaixaTeste: params.possuiCaixaTeste,
        permitirAvancoParcial: params.permitirAvancoParcial ?? false,
        observacoes: params.observacoes || null,
        slasPorSetor: slasDaOrdem,
        rotaVersao: versao,
        rotaSnapshot,
      });

      const ordemSalva = await loteRepo.save(lote);
      modelo.status = ModeloStatus.EM_TESTE;
      await modeloRepo.save(modelo);
      await garantirTicketsSetorDaOrdem(manager, ordemSalva);

      onCommit(() => {
        void cacheService.del(`modelos:ativos:${ordemSalva.plantaId}`);
        webSocketService.emit('dashboard:update', { action: 'ordem:criada', ordemTesteId: ordemSalva.id }, ordemSalva.plantaId);
      });

      return ordemSalva;
    });
  }

  public async atualizarLote(params: {
    id: string;
    acessoTodasPlantas: boolean;
    plantaUsuarioId?: string | null;
    status?: OrdemTesteStatus;
    liberadoProducao?: boolean;
    permitirAvancoParcial?: boolean;
    observacoes?: string | null;
  }): Promise<OrdemTeste> {
    if (!params.acessoTodasPlantas && !params.plantaUsuarioId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    return runWithPostCommit(async (manager, onCommit) => {
      const lote = await manager.getRepository(OrdemTeste).findOne({
        where: { id: params.id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!lote) {
        throw new LoteCommandError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
      }

      assertPlantaScopeMatch(params.plantaUsuarioId, lote.plantaId, params.acessoTodasPlantas);

      const { status, liberadoProducao, permitirAvancoParcial, observacoes } = params;

      if (lote.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM && status !== undefined && status !== OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
        throw new LoteCommandError(
          409,
          'MODELAGEM_REQUIRED',
          'A ordem só pode sair de Aguardando Modelagem após concluir a configuração de peças, Caixa Teste e rota.',
        );
      }
      if (lote.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM && liberadoProducao === true) {
        throw new LoteCommandError(
          409,
          'MODELAGEM_REQUIRED',
          'A liberação é concluída somente pelo fluxo de finalização da Modelagem.',
        );
      }
      if (status === OrdemTesteStatus.AGUARDANDO_MODELAGEM && lote.status !== OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
        throw new LoteCommandError(
          409,
          'MODELAGEM_STATUS_MANAGED',
          'O estado Aguardando Modelagem é controlado pelo fluxo de configuração.',
        );
      }
      if (liberadoProducao === true || (status !== undefined && status !== OrdemTesteStatus.AGUARDANDO_MODELAGEM)) {
        if (lote.possuiCaixaTeste === null) {
          throw new LoteCommandError(
            409,
            'CAIXA_TESTE_NOT_DEFINED',
            'A Modelagem precisa definir Caixa Teste antes de avançar o estado da ordem.',
          );
        }
        try {
          await validatePersistedModelRoute(manager, lote.modeloId, lote.plantaId, lote.rotaVersao);
        } catch (error) {
          if (error instanceof RouteIntegrityError) {
            throw new LoteCommandError(409, 'ROTA_INVALIDA', `A ordem não pode avançar sem uma rota válida: ${error.message}`);
          }
          throw error;
        }
      }

      if (status !== undefined) lote.status = status;
      if (liberadoProducao !== undefined) lote.liberadoProducao = liberadoProducao;
      if (permitirAvancoParcial !== undefined) lote.permitirAvancoParcial = permitirAvancoParcial;
      if (observacoes !== undefined) lote.observacoes = observacoes;

      const saved = await manager.getRepository(OrdemTeste).save(lote);
      if (status !== undefined || liberadoProducao !== undefined) {
        let novoModeloStatus: ModeloStatus | null = null;
        if (
          status === OrdemTesteStatus.LIBERADO_PRODUCAO ||
          status === OrdemTesteStatus.APROVADO ||
          status === OrdemTesteStatus.APROVACAO_CONCESSAO
        ) {
          novoModeloStatus = ModeloStatus.LIBERADO;
        } else if (status === OrdemTesteStatus.REPROVADO) {
          novoModeloStatus = ModeloStatus.NAO_LIBERADO;
        } else if (liberadoProducao === true || status !== undefined) {
          novoModeloStatus = ModeloStatus.EM_TESTE;
        }

        if (novoModeloStatus) {
          await manager.getRepository(Modelo).update(
            { id: saved.modeloId, plantaId: saved.plantaId },
            { status: novoModeloStatus },
          );
          onCommit(() => {
            void cacheService.del(`modelos:ativos:${saved.plantaId}`);
          });
        }
      }
      return saved;
    });
  }

  public async atualizarManutencaoLote(params: {
    id: string;
    acessoTodasPlantas: boolean;
    podeEditarRota: boolean;
    plantaUsuarioId?: string | null;
    userId?: string | null;
    ipAddress?: string | null;
    slasPorSetor?: Record<string, number> | null;
    permitirAvancoParcial?: boolean;
    pecas?: Array<{ id: string; setorCorteOpcaoId: string }>;
  }) {
    if (!params.acessoTodasPlantas && !params.plantaUsuarioId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const { loteAtualizado, auditLogs } = await runWithPostCommit(async (manager, onCommit) => {
      const loteRepo = manager.getRepository(OrdemTeste);
      const pecaRepo = manager.getRepository(Peca);
      const auditRepo = manager.getRepository(AuditLog);
      const configOpcaoRepo = manager.getRepository(ConfigOpcao);
      const { pecas, slasPorSetor: novosSlas } = params;

      const lote = await loteRepo.findOne({
        where: { id: params.id },
        relations: { modelo: { pecas: true, rotas: { setor: true } }, planta: true },
      });

      if (!lote) {
        throw new LoteCommandError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
      }

      assertPlantaScopeMatch(params.plantaUsuarioId, lote.plantaId, params.acessoTodasPlantas);

      if (pecas && new Set(pecas.map(({ id: pecaId }) => pecaId)).size !== pecas.length) {
        throw new LoteCommandError(400, 'PECA_DUPLICADA', 'A mesma peça foi informada mais de uma vez.');
      }

      const auditUsuarioId = params.userId && uuidRegex.test(params.userId) ? params.userId : null;
      const ipAddress = params.ipAddress ?? null;
      const logsParaSalvar: AuditLog[] = [];

      const slasAnterioresEfetivos: Record<string, number> = {};
      if (lote.slasPorSetor != null) {
        Object.assign(slasAnterioresEfetivos, lote.slasPorSetor);
      } else if (lote.rotaSnapshot?.slasPorSetor != null) {
        Object.assign(slasAnterioresEfetivos, lote.rotaSnapshot.slasPorSetor);
      } else {
        const modeloSlaMap = (lote.modelo as any)?.slasPorSetor;
        if (modeloSlaMap && typeof modeloSlaMap === 'object') {
          Object.assign(slasAnterioresEfetivos, modeloSlaMap);
        }
        const rotasDaPlanta = (lote.modelo?.rotas || []).filter((rota) => rota.plantaId === lote.plantaId);
        const versaoRota = lote.rotaVersao ?? rotasDaPlanta.reduce((maior, rota) => Math.max(maior, rota.versao || 1), 0);
        for (const rota of rotasDaPlanta.filter((item) => (item.versao || 1) === versaoRota)) {
          const chave = rota.setor?.id || rota.setorId || rota.setor?.nome;
          const valor = Number((rota as any).slaAlvoMin ?? (rota as any).tempoSla ?? (rota as any).tempo_sla ?? 0);
          if (chave && Number.isFinite(valor)) slasAnterioresEfetivos[chave] = valor;
        }
      }

      const diffAnterior: Record<string, number> = {};
      const diffNovo: Record<string, number> = {};
      if (novosSlas !== undefined && novosSlas !== null) {
        const todasChaves = Array.from(new Set([...Object.keys(slasAnterioresEfetivos), ...Object.keys(novosSlas)]));
        for (const chave of todasChaves) {
          if (chave === 'default') continue;
          const valorAnterior = slasAnterioresEfetivos[chave] !== undefined ? Number(slasAnterioresEfetivos[chave]) : 0;
          const valorNovo = novosSlas[chave] !== undefined ? Number(novosSlas[chave]) : 0;
          if (valorAnterior !== valorNovo) {
            diffAnterior[chave] = valorAnterior;
            diffNovo[chave] = valorNovo;
          }
        }

        if (Object.keys(diffNovo).length > 0 && !params.podeEditarRota) {
          throw new LoteCommandError(
            403,
            'FORBIDDEN_SLA_EDIT',
            'Apenas perfis com permissão para editar rotas podem alterar os prazos de produção.',
          );
        }

        if (Object.keys(diffNovo).length > 0) {
          lote.slasPorSetor = novosSlas;
          logsParaSalvar.push(auditRepo.create({
            usuarioId: auditUsuarioId,
            plantaId: lote.plantaId,
            acao: 'SLA_ALTERADO',
            entidadeTipo: 'ordens_teste',
            entidadeId: lote.id,
            dadosAnteriores: diffAnterior,
            dadosNovos: diffNovo,
            ipAddress,
          }));
        }
      }

      if (pecas?.length) {
        const pecasExistentes = await pecaRepo.find({
          where: { id: In(pecas.map(({ id: pecaId }) => pecaId)), modeloId: lote.modeloId },
          relations: { setorCorteOpcao: true },
        });
        const pecasPorId = new Map(pecasExistentes.map((peca) => [peca.id, peca]));
        if (pecasExistentes.length !== pecas.length) {
          throw new LoteCommandError(400, 'PECA_FORA_DO_MODELO', 'Uma das peças informadas não pertence ao modelo desta ordem.');
        }

        const pecasAlteradas: Array<{ item: typeof pecas[number]; peca: Peca; setorCorteOpcaoAnteriorId: string | null }> = [];
        for (const item of pecas) {
          const pecaExistente = pecasPorId.get(item.id);
          if (!pecaExistente) {
            throw new LoteCommandError(400, 'PECA_FORA_DO_MODELO', 'Uma das peças informadas não pertence ao modelo desta ordem.');
          }
          const setorCorteOpcaoAnteriorId = getSetorCorteOpcaoEfetiva(lote, pecaExistente);
          if (setorCorteOpcaoAnteriorId !== item.setorCorteOpcaoId) {
            pecasAlteradas.push({ item, peca: pecaExistente, setorCorteOpcaoAnteriorId });
          }
        }

        const opcaoIds = [...new Set(pecasAlteradas.map(({ item }) => item.setorCorteOpcaoId))];
        const opcoes = opcaoIds.length > 0
          ? await configOpcaoRepo.createQueryBuilder('opcao')
              .innerJoinAndSelect('opcao.categoria', 'categoria')
              .where('opcao.id IN (:...opcaoIds)', { opcaoIds })
              .andWhere('opcao.ativo = TRUE')
              .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
              .andWhere('categoria.ativo = TRUE')
              .getMany()
          : [];
        const opcoesPorId = new Map(opcoes.map((opcao) => [opcao.id, opcao]));
        if (opcoes.length !== opcaoIds.length) {
          throw new LoteCommandError(400, 'OPCAO_CORTE_INVALIDA', 'Uma das máquinas informadas não é uma opção ativa de subsetor de corte.');
        }

        const tiposSetorPorOpcao = await mapearSubsetoresParaTiposDeSetor(manager, opcaoIds);
        if (tiposSetorPorOpcao.size !== opcaoIds.length) {
          throw new LoteCommandError(400, 'SETOR_CORTE_NAO_CONFIGURADO', 'Uma das máquinas informadas não possui setor correspondente configurado.');
        }
        const tiposSetorIds = [...new Set(tiposSetorPorOpcao.values())];
        const setoresDisponiveis = await manager.getRepository(Setor).find({
          where: { plantaId: lote.plantaId, tipoOpcaoId: In(tiposSetorIds), ativo: true },
        });
        const tiposDisponiveis = new Set(setoresDisponiveis.map((setor) => setor.tipoOpcaoId));
        if (tiposSetorIds.some((tipoId) => !tiposDisponiveis.has(tipoId))) {
          throw new LoteCommandError(400, 'SETOR_CORTE_NAO_DISPONIVEL', 'Uma das máquinas informadas não está disponível na planta desta ordem.');
        }

        const idsOpcaoAnterior = [
          ...new Set(
            pecasAlteradas
              .map(({ setorCorteOpcaoAnteriorId }) => setorCorteOpcaoAnteriorId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];
        const opcoesAnteriores = idsOpcaoAnterior.length > 0
          ? await configOpcaoRepo.findBy({ id: In(idsOpcaoAnterior) })
          : [];
        const todasOpcoesPorId = new Map([...opcoesAnteriores, ...opcoes].map((opcao) => [opcao.id, opcao]));

        for (const { item, peca: pecaExistente, setorCorteOpcaoAnteriorId } of pecasAlteradas) {
          const novaOpcao = opcoesPorId.get(item.setorCorteOpcaoId);
          if (!novaOpcao) {
            throw new LoteCommandError(400, 'OPCAO_CORTE_INVALIDA', 'Uma das máquinas informadas não é uma opção ativa de subsetor de corte.');
          }

          const maquinaAnteriorId = setorCorteOpcaoAnteriorId;
          const opcaoAnterior = maquinaAnteriorId ? todasOpcoesPorId.get(maquinaAnteriorId) : undefined;
          const maquinaAnterior = opcaoAnterior?.valor || opcaoAnterior?.label || 'Sem máquina';
          const maquinaNova = novaOpcao.valor || novaOpcao.label;

          const pecasRemanejadas = { ...(lote.pecasRemanejadas || {}) };
          if (item.setorCorteOpcaoId === pecaExistente.setorCorteOpcaoId) {
            delete pecasRemanejadas[pecaExistente.id];
          } else {
            pecasRemanejadas[pecaExistente.id] = item.setorCorteOpcaoId;
          }
          lote.pecasRemanejadas = Object.keys(pecasRemanejadas).length > 0 ? pecasRemanejadas : null;

          logsParaSalvar.push(auditRepo.create({
            usuarioId: auditUsuarioId,
            plantaId: lote.plantaId,
            acao: 'PECA_REMANEJADA',
            entidadeTipo: 'ordens_teste',
            entidadeId: lote.id,
            dadosAnteriores: {
              pecaId: pecaExistente.id,
              pecaNome: pecaExistente.nome,
              maquinaId: maquinaAnteriorId,
              maquinaNome: maquinaAnterior,
            },
            dadosNovos: {
              pecaId: pecaExistente.id,
              pecaNome: pecaExistente.nome,
              maquinaId: item.setorCorteOpcaoId,
              maquinaNome: maquinaNova,
            },
            ipAddress,
          }));
        }
      }

      if (params.permitirAvancoParcial !== undefined && params.permitirAvancoParcial !== lote.permitirAvancoParcial) {
        const valorAnterior = lote.permitirAvancoParcial;
        lote.permitirAvancoParcial = params.permitirAvancoParcial;
        logsParaSalvar.push(auditRepo.create({
          usuarioId: auditUsuarioId,
          plantaId: lote.plantaId,
          acao: 'MODO_FLUXO_ALTERADO',
          entidadeTipo: 'ordens_teste',
          entidadeId: lote.id,
          dadosAnteriores: { permitirAvancoParcial: valorAnterior },
          dadosNovos: { permitirAvancoParcial: lote.permitirAvancoParcial },
          ipAddress,
        }));
      }

      await loteRepo.save(lote);
      if (logsParaSalvar.length > 0) {
        await auditRepo.save(logsParaSalvar);
      }

      const loteAtualizado = await loteRepo.findOne({
        where: { id: params.id },
        relations: {
          modelo: { pecas: { setorCorteOpcao: true }, marca: true, rotas: { setor: true } },
          planta: true,
          criadoPor: true,
        },
      });
      if (loteAtualizado?.modelo?.rotas) {
        loteAtualizado.modelo.rotas = loteAtualizado.modelo.rotas.filter((rota) => rota.plantaId === loteAtualizado.plantaId);
      }

      const auditLogs = await auditRepo.find({
        where: { entidadeId: params.id, entidadeTipo: 'ordens_teste' },
        relations: { usuario: true },
        order: { createdAt: 'DESC' },
      });

      onCommit(() => {
        webSocketService.emit('dashboard:update', { action: 'ordem:configuracao', ordemTesteId: params.id }, lote.plantaId);
      });

      return { loteAtualizado, auditLogs };
    });

    return loteAtualizado
      ? {
          ...loteAtualizado,
          slasPorSetor: loteAtualizado.slasPorSetor || null,
          auditLogs: auditLogs.map(formatarAuditLogLote),
        }
      : null;
  }

  /**
   * Cria uma ordem de teste originada pelo PCP antes da configuração da Modelagem.
   */
  public async criarOrdemPcp(
    dados: CriarOrdemPcpDTO,
    usuario: UsuarioContexto,
    acessoTodasPlantas = false,
  ): Promise<OrdemTeste> {
    assertPlantaScopeMatch(
      usuario.plantaId,
      dados.plantaId,
      acessoTodasPlantas,
      'Não é permitido criar uma ordem em outra planta.',
    );

    try {
      return await runWithPostCommit(async (manager, onCommit) => {
        await lockModelConfiguration(manager, dados.modeloId);

        const modeloRepo = manager.getRepository(Modelo);
        const modelo = await modeloRepo.findOne({
          where: { id: dados.modeloId, plantaId: dados.plantaId, ativo: true },
        });
        if (!modelo || !modelo.ativo || modelo.plantaId !== dados.plantaId) {
          throw new LoteCommandError(404, 'MODELO_NOT_FOUND', 'Modelo não encontrado ou inativo.');
        }

        const ordemExistente = await manager.getRepository(OrdemTeste).findOne({ where: { modeloId: modelo.id } });
        if (ordemExistente) {
          throw new LoteCommandError(
            409,
            'MODELO_TESTE_DUPLICADO',
            'Este modelo já possui uma ordem de teste. A relação Modelo → Ordem de Teste é 1:1.',
            { ordemId: ordemExistente.id, codigoBarras: ordemExistente.codigoBarras },
          );
        }

        const planta = await manager.getRepository(Planta).findOne({
          where: { id: dados.plantaId, ativo: true },
          select: { id: true },
        });
        if (!planta) {
          throw new LoteCommandError(404, 'PLANTA_NOT_FOUND', 'Planta não encontrada ou inativa.');
        }

        const previsaoCorte = dados.dataCorte ? parseDateOnly(dados.dataCorte) : modelo.dataCorte;
        if (!previsaoCorte) {
          throw new LoteCommandError(400, 'DATA_CORTE_REQUIRED', 'Informe a previsão de corte antes de criar a ordem.');
        }

        if (dados.dataCorte) {
          const dataCorteAnterior = modelo.dataCorte;
          modelo.dataCorte = previsaoCorte;
          modelo.status = ModeloStatus.EM_TESTE;
          await modeloRepo.save(modelo);
          if (dataCorteAnterior?.getTime() !== previsaoCorte?.getTime()) {
            await registrarAuditoria(manager, {
              usuarioId: usuario.userId,
              plantaId: dados.plantaId,
              ipAddress: usuario.ipAddress ?? null,
              acao: 'MODELO_PREVISAO_CORTE_ALTERADA',
              entidadeTipo: 'modelos',
              entidadeId: modelo.id,
              dadosAnteriores: { dataCorte: dataCorteAnterior },
              dadosNovos: { dataCorte: previsaoCorte },
            });
          }
        } else {
          modelo.status = ModeloStatus.EM_TESTE;
          await modeloRepo.save(modelo);
        }

        const slaCorteModelo =
          typeof modelo.slaCorteAutomaticoMin === 'number' &&
          Number.isFinite(modelo.slaCorteAutomaticoMin) &&
          modelo.slaCorteAutomaticoMin >= 1
            ? modelo.slaCorteAutomaticoMin
            : null;

        const repo = manager.getRepository(OrdemTeste);
        const ordemSalva = await repo.save(
          repo.create({
            modeloId: modelo.id,
            plantaId: dados.plantaId,
            criadoPorId: usuario.userId,
            codigoBarras: `OT-${randomUUID().replace(/-/g, '').slice(0, 18).toUpperCase()}`,
            dataInicio: new Date(),
            prioridadePcp: dados.prioridadePcp || 'NORMAL',
            permitirAvancoParcial: Boolean(dados.permitirAvancoParcial),
            observacoes: dados.observacoes?.trim() || null,
            status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
            liberadoProducao: false,
            possuiCaixaTeste: null,
            rotaSnapshot: null,
            rotaVersao: null,
            slasPorSetor: slaCorteModelo !== null ? { [CORTE_AUTOMATICO_SLA_KEY]: slaCorteModelo } : null,
          }),
        );

        await registrarAuditoria(manager, {
          usuarioId: usuario.userId,
          plantaId: dados.plantaId,
          ipAddress: usuario.ipAddress ?? null,
          acao: 'ORDEM_PCP_CRIADA',
          entidadeTipo: 'ordens_teste',
          entidadeId: ordemSalva.id,
          dadosAnteriores: null,
          dadosNovos: {
            codigoBarras: ordemSalva.codigoBarras,
            modeloId: ordemSalva.modeloId,
            prioridadePcp: ordemSalva.prioridadePcp,
            status: ordemSalva.status,
            descricao: `Ordem de teste ${ordemSalva.codigoBarras} criada pelo PCP.`,
          },
        });

        onCommit(() => {
          void cacheService.del(`modelos:ativos:${dados.plantaId}`);
        });

        return ordemSalva;
      });
    } catch (error: any) {
      if (error instanceof LoteCommandError) throw error;
      if (error?.code === '23505') {
        throw new LoteCommandError(409, 'MODELO_TESTE_DUPLICADO', 'Já existe uma ordem de teste para este modelo.');
      }
      throw error;
    }
  }

  /**
   * Salva as peças e a decisão de Caixa Teste pela equipe de Modelagem.
   */
  public async salvarConfiguracaoPecasModelagem(
    ordemId: string,
    dados: SalvarConfiguracaoPecasDTO,
    usuarioPlantaId?: string,
    acessoTodasPlantas = false,
    contextoAuditoria?: ContextoAuditoria,
  ): Promise<{ ordem: OrdemTeste; pecas: any[] }> {
    if (!acessoTodasPlantas && !usuarioPlantaId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    return await runWithPostCommit(async (manager, onCommit) => {
      const repo = manager.getRepository(OrdemTeste);
      const encontrada = await repo.findOne({ where: { id: ordemId }, select: { id: true, modeloId: true, plantaId: true } });
      if (!encontrada) {
        throw new LoteCommandError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
      }

      assertPlantaScopeMatch(usuarioPlantaId, encontrada.plantaId, acessoTodasPlantas);

      await lockModelConfiguration(manager, encontrada.modeloId);

      const ordem = await repo.findOne({ where: { id: ordemId } });
      if (!ordem) {
        throw new LoteCommandError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
      }

      if (ordem.status !== OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
        throw new LoteCommandError(
          409,
          'MODELAGEM_ALREADY_COMPLETED',
          'A configuração da Modelagem só pode ser alterada enquanto a ordem estiver aguardando modelagem.',
        );
      }

      const pecas = await saveModelPieces(manager, ordem.modeloId, dados.pecas as ModelPieceInput[], {
        ...contextoAuditoria,
        plantaId: ordem.plantaId,
      });
      ordem.possuiCaixaTeste = dados.possuiCaixaTeste;
      await repo.save(ordem);

      onCommit(async () => {
        await cacheService.del(`pecas:modelo:${ordem.plantaId}:${ordem.modeloId}`);
        await cacheService.delByPattern(`rota:${ordem.modeloId}:${ordem.plantaId}*`);
      });

      return { ordem, pecas };
    });
  }

  /**
   * Finaliza a configuração da Modelagem, congela o snapshot da rota, gera tickets e libera para produção.
   */
  public async finalizarConfiguracaoModelagem(
    ordemId: string,
    dados: FinalizarModelagemDTO,
    usuarioPlantaId?: string,
    acessoTodasPlantas = false,
    contextoAuditoria?: ContextoAuditoria,
  ): Promise<OrdemTeste> {
    if (!acessoTodasPlantas && !usuarioPlantaId) {
      throw new PlantaScopeError('Usuário sem planta associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    return await runWithPostCommit(async (manager, onCommit) => {
      const repo = manager.getRepository(OrdemTeste);
      const encontrada = await repo.findOne({ where: { id: ordemId }, select: { id: true, modeloId: true, plantaId: true } });
      if (!encontrada) {
        throw new LoteCommandError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
      }

      assertPlantaScopeMatch(usuarioPlantaId, encontrada.plantaId, acessoTodasPlantas);

      await lockModelConfiguration(manager, encontrada.modeloId);

      const atual = await repo.findOne({ where: { id: ordemId } });
      if (!atual) {
        throw new LoteCommandError(404, 'LOTE_NOT_FOUND', 'Ordem de teste não encontrada.');
      }

      if (atual.status !== OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
        throw new LoteCommandError(
          409,
          'MODELAGEM_ALREADY_COMPLETED',
          'A ordem não está aguardando configuração da Modelagem.',
        );
      }

      if (dados.possuiCaixaTeste !== undefined) {
        atual.possuiCaixaTeste = Boolean(dados.possuiCaixaTeste);
      }

      if (atual.possuiCaixaTeste === null) {
        throw new LoteCommandError(
          400,
          'CAIXA_TESTE_NOT_DEFINED',
          'Defina se o modelo possui Caixa Teste antes de finalizar.',
        );
      }

      const pecaRepo = manager.getRepository(Peca);
      const pecasAtuais = await pecaRepo.find({ where: { modeloId: atual.modeloId, plantaId: atual.plantaId } });
      if (pecasAtuais.length === 0) {
        throw new LoteCommandError(
          400,
          'PECAS_OBRIGATORIAS',
          'O modelo não possui peças cadastradas para finalizar a Modelagem.',
        );
      }

      if (dados.pecas?.length) {
        if (new Set(dados.pecas.map((item) => item.id)).size !== dados.pecas.length) {
          throw new LoteCommandError(400, 'PECA_DUPLICADA', 'A mesma peça foi informada mais de uma vez.');
        }

        const pecasPorId = new Map(pecasAtuais.map((peca) => [peca.id, peca]));

        for (const item of dados.pecas) {
          const pecaExistente = pecasPorId.get(item.id);
          if (!pecaExistente) {
            throw new LoteCommandError(400, 'PECA_FORA_DO_MODELO', 'Uma das peças informadas não pertence ao modelo desta ordem.');
          }
          if (item.catalogoPecaId && pecaExistente.catalogoPecaId !== item.catalogoPecaId) {
            throw new LoteCommandError(400, 'PECA_CATALOGO_DIVERGENTE', 'O catalogoPecaId informado não corresponde à peça do modelo.');
          }
        }

        const opcaoIds = [...new Set(dados.pecas.map((item) => item.setorCorteOpcaoId))];
        const opcoesCorte = await manager
          .getRepository(ConfigOpcao)
          .createQueryBuilder('opcao')
          .innerJoin('opcao.categoria', 'categoria')
          .where('opcao.id IN (:...opcaoIds)', { opcaoIds })
          .andWhere('opcao.plantaId = :plantaId', { plantaId: atual.plantaId })
          .andWhere('opcao.ativo = TRUE')
          .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
          .andWhere('categoria.ativo = TRUE')
          .getMany();

        if (opcoesCorte.length !== opcaoIds.length) {
          throw new LoteCommandError(400, 'OPCAO_CORTE_INVALIDA', 'Um ou mais sub-setores de corte informados são inválidos ou inativos.');
        }

        const snapshotAnterior = pecasAtuais
          .map((p) => ({ id: p.id, catalogoPecaId: p.catalogoPecaId, setorCorteOpcaoId: p.setorCorteOpcaoId }))
          .sort((a, b) => a.id.localeCompare(b.id));

        const pecasModificadas: Peca[] = [];
        for (const item of dados.pecas) {
          const peca = pecasPorId.get(item.id)!;
          if (peca.setorCorteOpcaoId !== item.setorCorteOpcaoId) {
            peca.setorCorteOpcaoId = item.setorCorteOpcaoId;
            pecasModificadas.push(peca);
          }
        }

        if (pecasModificadas.length > 0) {
          await pecaRepo.save(pecasModificadas);
          if (contextoAuditoria) {
            const snapshotNovo = pecasAtuais
              .map((p) => ({ id: p.id, catalogoPecaId: p.catalogoPecaId, setorCorteOpcaoId: p.setorCorteOpcaoId }))
              .sort((a, b) => a.id.localeCompare(b.id));
            await registrarAuditoria(manager, {
              usuarioId: contextoAuditoria.usuarioId ?? null,
              plantaId: atual.plantaId,
              ipAddress: contextoAuditoria.ipAddress ?? null,
              acao: 'PECAS_MODELO_ALTERADAS',
              entidadeTipo: 'modelos',
              entidadeId: atual.modeloId,
              dadosAnteriores: { pecas: snapshotAnterior },
              dadosNovos: { pecas: snapshotNovo },
            });
          }
        }
      }

      const pecasSemCorte = pecasAtuais.filter((p) => !p.setorCorteOpcaoId);
      if (pecasSemCorte.length > 0) {
        throw new LoteCommandError(
          400,
          'PECAS_SEM_SETOR_CORTE',
          'Todas as peças do modelo precisam ter um sub-setor de corte válido selecionado antes de finalizar a Modelagem.',
          {
            pecasPendentes: pecasSemCorte.map((p) => ({ id: p.id, nome: p.nome })),
          },
        );
      }

      const synced = await this.sincronizarSubsetoresCorteNaRota(
        manager,
        atual,
        pecasAtuais,
        dados.rota,
        dados.slasPorSetor,
        contextoAuditoria,
      );
      const versao = synced.versao;
      const etapas = synced.etapas;

      const slasPorSetor: Record<string, number> = {};
      const etapasComSlaAtualizado: RotaModelo[] = [];
      for (const etapa of etapas) {
        const isCutStage = synced.cutSetorIds.has(etapa.setorId);
        const override = dados.slasPorSetor?.[etapa.setorId];
        const slaEfetivo =
          isCutStage && synced.slaCorteAutomatico !== null
            ? synced.slaCorteAutomatico
            : override !== undefined && Number.isFinite(override)
              ? override
              : etapa.slaAlvoMin;
        slasPorSetor[etapa.setorId] = slaEfetivo;
        if (etapa.slaAlvoMin !== slaEfetivo) {
          etapa.slaAlvoMin = slaEfetivo;
          etapasComSlaAtualizado.push(etapa);
        }
      }
      if (synced.slaCorteAutomatico !== null) {
        slasPorSetor[CORTE_AUTOMATICO_SLA_KEY] = synced.slaCorteAutomatico;
      }

      if (etapasComSlaAtualizado.length > 0) {
        await manager.getRepository(RotaModelo).save(etapasComSlaAtualizado);
      }

      atual.rotaVersao = versao;
      atual.rotaSnapshot = {
        versao,
        plantaId: atual.plantaId,
        etapas: etapas.map((etapa) => ({
          setorId: etapa.setorId,
          nome: etapa.setor?.nome || 'Setor',
          ordem: etapa.ordem,
          obrigatorio: etapa.obrigatorio,
          tipoExecucao: etapa.tipoExecucao,
          bipagemApenasSaida: etapa.bipagemApenasSaida,
        })),
        slasPorSetor,
      };
      atual.slasPorSetor = slasPorSetor;
      atual.status = OrdemTesteStatus.AGUARDANDO_MATERIAL;
      atual.liberadoProducao = true;

      const ordemSalva = await repo.save(atual);
      await manager.getRepository(Modelo).update(
        { id: atual.modeloId, plantaId: atual.plantaId },
        { status: ModeloStatus.EM_TESTE },
      );
      await garantirTicketsSetorDaOrdem(manager, ordemSalva);

      await registrarAuditoria(manager, {
        usuarioId: contextoAuditoria?.usuarioId ?? null,
        plantaId: atual.plantaId,
        ipAddress: contextoAuditoria?.ipAddress ?? null,
        acao: 'ORDEM_LIBERADA_MODELAGEM',
        entidadeTipo: 'ordens_teste',
        entidadeId: ordemSalva.id,
        dadosAnteriores: {
          status: OrdemTesteStatus.AGUARDANDO_MODELAGEM,
          liberadoProducao: false,
        },
        dadosNovos: {
          codigoBarras: ordemSalva.codigoBarras,
          status: ordemSalva.status,
          liberadoProducao: true,
          rotaVersao: ordemSalva.rotaVersao,
          possuiCaixaTeste: ordemSalva.possuiCaixaTeste,
          descricao: `Ordem ${ordemSalva.codigoBarras} configurada e liberada pela Modelagem.`,
        },
      });

      onCommit(async () => {
        await cacheService.del(`modelos:ativos:${atual.plantaId}`);
        await cacheService.del(`pecas:modelo:${atual.plantaId}:${atual.modeloId}`);
        await cacheService.delByPattern(`rota:${atual.modeloId}:${atual.plantaId}*`);
        webSocketService.emit('dashboard:update', { action: 'ordem:modelagem_finalizada', ordemTesteId: ordemSalva.id }, ordemSalva.plantaId);
      });

      return ordemSalva;
    });
  }

  private async sincronizarSubsetoresCorteNaRota(
    manager: Parameters<typeof getPersistedModelRoute>[0],
    atual: OrdemTeste,
    pecasAtuais: Peca[],
    rotaOverride: FinalizarModelagemDTO['rota'] | undefined,
    slasOverride: Record<string, number> | null | undefined,
    contextoAuditoria?: ContextoAuditoria,
  ): Promise<{
    versao: number;
    etapas: RotaModelo[];
    slaCorteAutomatico: number | null;
    cutSetorIds: Set<string>;
  }> {
    const opcaoIds = [...new Set(pecasAtuais.map((p) => p.setorCorteOpcaoId).filter((id): id is string => Boolean(id)))];
    if (opcaoIds.length === 0 || pecasAtuais.some((p) => !p.setorCorteOpcaoId)) {
      throw new LoteCommandError(
        400,
        'PECAS_SEM_SETOR_CORTE',
        'Todas as peças precisam de um sub-setor de corte válido antes de finalizar a Modelagem.',
      );
    }

    const opcoesSubsetor = await manager
      .getRepository(ConfigOpcao)
      .createQueryBuilder('opcao')
      .innerJoin('opcao.categoria', 'categoria')
      .where('opcao.id IN (:...opcaoIds)', { opcaoIds })
      .andWhere('opcao.plantaId = :plantaId', { plantaId: atual.plantaId })
      .andWhere('opcao.ativo = TRUE')
      .andWhere('categoria.slug = :slug', { slug: 'subsetor_corte' })
      .andWhere('categoria.ativo = TRUE')
      .getMany();

    if (opcoesSubsetor.length !== opcaoIds.length) {
      throw new LoteCommandError(
        400,
        'OPCAO_CORTE_INVALIDA',
        'Um ou mais sub-setores de corte vinculados às peças são inválidos ou inativos.',
      );
    }

    const [tiposSetor, setoresPlantaAtivos] = await Promise.all([
      manager
        .getRepository(ConfigOpcao)
        .createQueryBuilder('opcao')
        .innerJoin('opcao.categoria', 'categoria')
        .where('opcao.ativo = TRUE')
        .andWhere('opcao.plantaId = :plantaId', { plantaId: atual.plantaId })
        .andWhere('categoria.slug = :slug', { slug: 'setor_tipo' })
        .andWhere('categoria.ativo = TRUE')
        .getMany(),
      manager.getRepository(Setor).find({
        where: { plantaId: atual.plantaId, ativo: true },
        order: { ordemFluxo: 'ASC', nome: 'ASC' },
      }),
    ]);

    const tipoIdPorValor = new Map(tiposSetor.map((t) => [normalizeCutText(t.valor).replace(/\s+/g, '_'), t.id]));
    const tipoValorPorId = new Map(tiposSetor.map((t) => [t.id, normalizeCutText(t.valor).replace(/\s+/g, '_')]));
    const cutMachineTipoIds = new Set<string>();
    for (const tipo of tiposSetor) {
      const valorNorm = normalizeCutText(tipo.valor).replace(/\s+/g, '_');
      if (valorNorm.startsWith('CORTE_') && valorNorm !== CORTE_DUBLAGEM_TYPE) {
        cutMachineTipoIds.add(tipo.id);
      }
    }
    const dublagemTipoId = tipoIdPorValor.get(CORTE_DUBLAGEM_TYPE);
    const conferenciaInicialTipoIds = new Set<string>(
      ['ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'TELAS']
        .map((tipo) => tipoIdPorValor.get(tipo))
        .filter((id): id is string => Boolean(id)),
    );

    const setorPorTipoId = new Map<string, Setor>();
    const setorPorNomeNorm = new Map<string, Setor>();
    for (const setor of setoresPlantaAtivos) {
      if (!setorPorTipoId.has(setor.tipoOpcaoId)) {
        setorPorTipoId.set(setor.tipoOpcaoId, setor);
      }
      setorPorNomeNorm.set(normalizeCutText(setor.nome), setor);
    }

    const targetCutSectorsMap = new Map<string, Setor>();
    for (const opcao of opcoesSubsetor) {
      const cutType = normalizeCutTypeCode(opcao.valor);
      const tipoId = tipoIdPorValor.get(cutType);
      const nomeBase = normalizeCutText(opcao.label || opcao.valor);
      const nomeSemPrefixo = nomeBase.replace(/^CORTE\s+/, '');
      const setorResolvido =
        (tipoId ? setorPorTipoId.get(tipoId) : undefined) ??
        setorPorNomeNorm.get(`CORTE ${nomeSemPrefixo}`) ??
        setorPorNomeNorm.get(nomeBase);

      if (!setorResolvido) {
        throw new LoteCommandError(
          400,
          'SETOR_CORTE_NAO_DISPONIVEL',
          `O sub-setor de corte "${opcao.label || opcao.valor}" não possui setor ativo nesta planta.`,
        );
      }

      cutMachineTipoIds.add(setorResolvido.tipoOpcaoId);
      targetCutSectorsMap.set(setorResolvido.id, setorResolvido);
    }

    const targetCutSectors = Array.from(targetCutSectorsMap.values()).sort((a, b) => {
      const tipoA = tipoValorPorId.get(a.tipoOpcaoId) ?? '';
      const tipoB = tipoValorPorId.get(b.tipoOpcaoId) ?? '';
      const orderA = CUT_MACHINE_ORDER.get(tipoA) ?? Number.MAX_SAFE_INTEGER;
      const orderB = CUT_MACHINE_ORDER.get(tipoB) ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return (a.ordemFluxo ?? 0) - (b.ordemFluxo ?? 0) || a.nome.localeCompare(b.nome);
    });

    const rotaAtual = await getPersistedModelRoute(manager, atual.modeloId, atual.plantaId);
    const etapaAtualPorSetorId = new Map(rotaAtual.etapas.map((e) => [e.setorId, e]));

    if (!rotaOverride?.length && rotaAtual.etapas.length === 0) {
      throw new LoteCommandError(
        400,
        'ROTA_NOT_FOUND',
        'O modelo não possui uma rota de produção definida na planta para sincronizar o corte.',
      );
    }

    let baseStages: SyncRouteStage[];
    if (rotaOverride?.length) {
      const setorIdsOverride = [...new Set(rotaOverride.map((e) => e.setorId))];
      const setoresOverride = await manager.getRepository(Setor).find({
        where: { id: In(setorIdsOverride), ativo: true },
      });
      if (setoresOverride.length !== setorIdsOverride.length) {
        throw new RouteIntegrityError('A rota contém setores inexistentes ou inativos.');
      }
      if (setoresOverride.some((setor) => setor.plantaId !== atual.plantaId)) {
        throw new PlantaScopeError('Não é permitido salvar rota com setores de outra unidade/planta.');
      }
      const setorOverridePorId = new Map(setoresOverride.map((s) => [s.id, s]));
      baseStages = [...rotaOverride]
        .sort((a, b) => a.ordem - b.ordem)
        .map((etapa) => {
          const setor = setorOverridePorId.get(etapa.setorId)!;
          const etapaAnterior = etapaAtualPorSetorId.get(setor.id);
          return {
            setorId: setor.id,
            setor,
            ordem: etapa.ordem,
            slaAlvoMin:
              etapa.slaAlvoMin ??
              slasOverride?.[setor.id] ??
              etapaAnterior?.slaAlvoMin ??
              resolveSectorSla(setor.slaPadraoMin),
            obrigatorio: etapa.obrigatorio ?? !setor.isCondicional,
            tipoExecucao: etapa.tipoExecucao ?? TipoExecucao.SEQUENCIAL,
            bipagemApenasSaida: etapa.bipagemApenasSaida ?? false,
          };
        });
    } else {
      baseStages = [...rotaAtual.etapas]
        .sort((a, b) => a.ordem - b.ordem)
        .map((etapa) => ({
          setorId: etapa.setorId,
          setor: etapa.setor,
          ordem: etapa.ordem,
          slaAlvoMin: etapa.slaAlvoMin,
          obrigatorio: etapa.obrigatorio,
          tipoExecucao: etapa.tipoExecucao,
          bipagemApenasSaida: etapa.bipagemApenasSaida,
        }));
    }

    const nonCutStages = baseStages.filter((s) => !cutMachineTipoIds.has(s.setor.tipoOpcaoId));

    for (const stage of nonCutStages) {
      const override = slasOverride?.[stage.setorId];
      if (override !== undefined && Number.isFinite(override)) {
        stage.slaAlvoMin = override;
      }
    }

    const mandatoryOrder = ['ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'COSTURA', 'MONTAGEM', 'LABORATORIO'] as const;
    const presentTipoIds = new Set(nonCutStages.map((s) => s.setor.tipoOpcaoId));
    const missingMandatoryTipoIds = mandatoryOrder
      .map((tipo) => tipoIdPorValor.get(tipo))
      .filter((tipoId): tipoId is string => typeof tipoId === 'string' && tipoId.length > 0 && !presentTipoIds.has(tipoId));

    let mandatorySectorsAdded = false;
    if (missingMandatoryTipoIds.length > 0) {
      const setoresObrigatoriosBanco = await manager.getRepository(Setor).find({
        where: { plantaId: atual.plantaId, tipoOpcaoId: In(missingMandatoryTipoIds), ativo: true },
      });
      const setorObrigatorioPorTipoId = new Map(setoresObrigatoriosBanco.map((s) => [s.tipoOpcaoId, s]));

      const montagemTipoId = tipoIdPorValor.get('MONTAGEM');
      const laboratorioTipoId = tipoIdPorValor.get('LABORATORIO');

      const buildMandatoryStage = (setor: Setor, ordem: number, tipoExecucao: TipoExecucao): SyncRouteStage => {
        const etapaAnterior = etapaAtualPorSetorId.get(setor.id);
        const override = slasOverride?.[setor.id];
        const slaAlvoMin =
          override !== undefined && Number.isFinite(override)
            ? override
            : (etapaAnterior?.slaAlvoMin ?? resolveSectorSla(setor.slaPadraoMin));
        return {
          setorId: setor.id,
          setor,
          ordem,
          slaAlvoMin,
          obrigatorio: true,
          tipoExecucao,
          bipagemApenasSaida: false,
        };
      };

      for (const tipo of mandatoryOrder) {
        const tipoId = tipoIdPorValor.get(tipo);
        if (!tipoId || presentTipoIds.has(tipoId)) continue;
        const setor = setorObrigatorioPorTipoId.get(tipoId);
        if (!setor) continue;

        if (tipo === 'ALMOXARIFADO_MODELAGEM' || tipo === 'NAVALHA') {
          let lastConfIdx = -1;
          for (let i = 0; i < nonCutStages.length; i++) {
            if (conferenciaInicialTipoIds.has(nonCutStages[i].setor.tipoOpcaoId)) {
              lastConfIdx = i;
            }
          }
          const confOrdem = lastConfIdx >= 0 ? nonCutStages[lastConfIdx].ordem : -200;
          const stage = buildMandatoryStage(setor, confOrdem, TipoExecucao.PARALELO);
          nonCutStages.splice(lastConfIdx >= 0 ? lastConfIdx + 1 : 0, 0, stage);
        } else if (tipo === 'COSTURA') {
          const montIdx = montagemTipoId ? nonCutStages.findIndex((s) => s.setor.tipoOpcaoId === montagemTipoId) : -1;
          const labIdx = laboratorioTipoId ? nonCutStages.findIndex((s) => s.setor.tipoOpcaoId === laboratorioTipoId) : -1;
          const targetIdx = montIdx >= 0 ? montIdx : labIdx >= 0 ? labIdx : nonCutStages.length;
          nonCutStages.splice(targetIdx, 0, buildMandatoryStage(setor, -100, TipoExecucao.SEQUENCIAL));
        } else if (tipo === 'MONTAGEM') {
          const labIdx = laboratorioTipoId ? nonCutStages.findIndex((s) => s.setor.tipoOpcaoId === laboratorioTipoId) : -1;
          const targetIdx = labIdx >= 0 ? labIdx : nonCutStages.length;
          nonCutStages.splice(targetIdx, 0, buildMandatoryStage(setor, -99, TipoExecucao.SEQUENCIAL));
        } else if (tipo === 'LABORATORIO') {
          nonCutStages.push(buildMandatoryStage(setor, -98, TipoExecucao.SEQUENCIAL));
        }

        presentTipoIds.add(tipoId);
        mandatorySectorsAdded = true;
      }
    }

    const conferenciaStages: SyncRouteStage[] = [];
    const dublagemStages: SyncRouteStage[] = [];
    const afterCutStages: SyncRouteStage[] = [];

    for (const stage of nonCutStages) {
      if (conferenciaInicialTipoIds.has(stage.setor.tipoOpcaoId)) {
        conferenciaStages.push({
          ...stage,
          ordem: 1,
          tipoExecucao: TipoExecucao.PARALELO,
        });
      } else if (dublagemTipoId && stage.setor.tipoOpcaoId === dublagemTipoId) {
        dublagemStages.push({
          ...stage,
          tipoExecucao: TipoExecucao.SEQUENCIAL,
        });
      } else {
        afterCutStages.push(stage);
      }
    }

    let currentOrdem = conferenciaStages.length > 0 ? 1 : 0;
    for (const stage of dublagemStages) {
      stage.ordem = ++currentOrdem;
    }

    const cutOrdem = ++currentOrdem;
    const slaCorteAutomatico = resolveCorteAutomaticoSla(slasOverride, atual.slasPorSetor);

    const targetCutStages: SyncRouteStage[] = targetCutSectors.map((setor) => {
      const etapaExistente = etapaAtualPorSetorId.get(setor.id);
      const overrideIndividual = slasOverride?.[setor.id];
      const slaAlvoMin =
        slaCorteAutomatico !== null
          ? slaCorteAutomatico
          : overrideIndividual !== undefined && Number.isFinite(overrideIndividual)
            ? overrideIndividual
            : (etapaExistente?.slaAlvoMin ?? resolveSectorSla(setor.slaPadraoMin));
      return {
        setorId: setor.id,
        setor,
        ordem: cutOrdem,
        slaAlvoMin,
        obrigatorio: true,
        tipoExecucao: TipoExecucao.PARALELO,
        bipagemApenasSaida: false,
      };
    });

    let prevOriginalOrdem: number | null = null;
    let prevWasParallel = false;
    for (const stage of afterCutStages) {
      const isParallel = stage.tipoExecucao === TipoExecucao.PARALELO;
      const canShareOrder =
        prevOriginalOrdem !== null &&
        stage.ordem === prevOriginalOrdem &&
        (isParallel || prevWasParallel);
      if (!canShareOrder) {
        currentOrdem++;
      }
      prevOriginalOrdem = stage.ordem;
      prevWasParallel = isParallel;
      stage.ordem = currentOrdem;
    }

    const etapasSincronizadas: SyncRouteStage[] = [
      ...conferenciaStages,
      ...dublagemStages,
      ...targetCutStages,
      ...afterCutStages,
    ];

    const cutSetorIds = new Set(targetCutSectors.map((s) => s.id));

    await validateRouteIntegrity(manager, etapasSincronizadas, pecasAtuais, atual.plantaId);

    const estruturaAtual = [...rotaAtual.etapas]
      .sort((a, b) => a.ordem - b.ordem || a.setorId.localeCompare(b.setorId))
      .map((e) => `${e.setorId}:${e.ordem}:${e.tipoExecucao}`);
    const estruturaNova = [...etapasSincronizadas]
      .sort((a, b) => a.ordem - b.ordem || a.setorId.localeCompare(b.setorId))
      .map((e) => `${e.setorId}:${e.ordem}:${e.tipoExecucao}`);
    const routeStructureChanged =
      estruturaAtual.length !== estruturaNova.length ||
      estruturaAtual.some((item, idx) => item !== estruturaNova[idx]);

    if (rotaOverride?.length || mandatorySectorsAdded || routeStructureChanged) {
      const rotaRepo = manager.getRepository(RotaModelo);
      const versaoAnteriorRaw = await rotaRepo
        .createQueryBuilder('rota')
        .select('COALESCE(MAX(rota.versao), 0)', 'versao')
        .where('rota.modeloId = :modeloId AND rota.plantaId = :plantaId', {
          modeloId: atual.modeloId,
          plantaId: atual.plantaId,
        })
        .getRawOne<{ versao: string }>();

      const versaoExistente = Number(versaoAnteriorRaw?.versao || rotaAtual.versao || 0);
      const novaVersao = versaoExistente + 1;

      const novasEtapas = etapasSincronizadas.map((stage) =>
        rotaRepo.create({
          modeloId: atual.modeloId,
          plantaId: atual.plantaId,
          setorId: stage.setorId,
          ordem: stage.ordem,
          slaAlvoMin: stage.slaAlvoMin,
          obrigatorio: stage.obrigatorio,
          tipoExecucao: stage.tipoExecucao,
          bipagemApenasSaida: stage.bipagemApenasSaida,
          versao: novaVersao,
        }),
      );

      const salvas = await rotaRepo.save(novasEtapas);
      const setorPorId = new Map(etapasSincronizadas.map((s) => [s.setorId, s.setor]));
      const salvasComSetor = salvas.map((item) => {
        item.setor = setorPorId.get(item.setorId)!;
        return item;
      });

      if (contextoAuditoria) {
        await registrarAuditoria(manager, {
          usuarioId: contextoAuditoria.usuarioId ?? null,
          plantaId: atual.plantaId,
          ipAddress: contextoAuditoria.ipAddress ?? null,
          acao: versaoExistente > 0 ? 'ROTA_ATUALIZADA' : 'ROTA_CRIADA',
          entidadeTipo: 'modelos',
          entidadeId: atual.modeloId,
          dadosAnteriores: versaoExistente > 0 ? { versao: versaoExistente } : null,
          dadosNovos: {
            versao: novaVersao,
            etapas: salvas.map((e) => ({
              setorId: e.setorId,
              ordem: e.ordem,
              slaAlvoMin: e.slaAlvoMin,
              obrigatorio: e.obrigatorio,
              tipoExecucao: e.tipoExecucao,
              bipagemApenasSaida: e.bipagemApenasSaida,
            })),
          },
        });
      }

      return { versao: novaVersao, etapas: salvasComSetor, slaCorteAutomatico, cutSetorIds };
    }

    return { versao: rotaAtual.versao, etapas: rotaAtual.etapas, slaCorteAutomatico, cutSetorIds };
  }
}

export const loteCommandService = new LoteCommandService();
