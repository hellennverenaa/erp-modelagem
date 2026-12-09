import { EntityManager, In, IsNull, Not } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { ConfiguracaoSistema } from '../entities/ConfiguracaoSistema';
import { Inspecao, TipoInspecao, ResultadoInspecao } from '../entities/Inspecao';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { RotaModelo } from '../entities/RotaModelo';
import { TicketSetor } from '../entities/TicketSetor';
import { TransicaoFluxo } from '../entities/TransicaoFluxo';
import { getPersistedModelRoute, validatePersistedModelRoute, RouteIntegrityError } from './route-integrity.service';
import { getTipoSetorIdsCorteDaOrdem } from './ordem-pecas.service';
import { registrarAuditoria } from './auditoria.service';
import { sanitizeRastreamentoUsuarios } from '../utils/usuario-dto';

export const SETORES_HANDOFF_AUTOMATICO_VALORES = [
  'ALMOXARIFADO_MODELAGEM',
  'NAVALHA',
  'TELAS',
  'CORTE_DUBLAGEM',
];

// ═══════════════════════════════════════════════════════════════════════════
// ERROS DE DOMÍNIO — ESTEIRA DE RASTREAMENTO & MÁQUINA DE ESTADOS
// ═══════════════════════════════════════════════════════════════════════════

export class TrackingDomainError extends Error {
  constructor(message: string, public readonly code: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = 'TrackingDomainError';
  }
}

export interface ValidarEntradaDTO {
  ordemTesteId: string;
  setorId: string;
  tipoLote: TipoLote;
  pecaId?: string | null;
  status?: RastreamentoStatus;
  codigoTicket?: string;
}

export interface ValidarSaidaDTO {
  ordemTesteId: string;
  setorId: string;
  tipoLote: TipoLote;
  pecaId?: string | null;
  codigoTicket?: string;
}

export interface CalculoSlaResult {
  tempoTotalMin: number;
  tempoBrutoMin: number;
  tempoPausadoMin: number;
  tempoLiquidoMin: number;
  tempoPermanenciaMin: number;
  ocorrenciasPausadoras: number;
}

export function calcularTempoLiquidoSlaMin(tempoBrutoMin: number, tempoPausadoMin: number): number {
  const bruto = Math.max(0, Number(tempoBrutoMin) || 0);
  const pausado = Math.min(bruto, Math.max(0, Number(tempoPausadoMin) || 0));
  return Math.max(0, bruto - pausado);
}

export interface HandoffResult {
  aguardandoParalelos: boolean;
  proximosRastreamentos: Rastreamento[];
}

export class TrackingStateMachine {
  private get defaultManager(): EntityManager {
    return AppDataSource.manager;
  }

  /**
   * Valida ticket físico de setor no chão de fábrica se fornecido.
   */
  public async validarCodigoTicket(
    codigoTicket: string | undefined,
    ordemTesteId: string,
    setorId: string,
    tipoLote: TipoLote,
    manager: EntityManager = this.defaultManager
  ): Promise<void> {
    if (!codigoTicket) return;

    const ticketRepo = manager.getRepository(TicketSetor);
    const ticket = await ticketRepo.findOne({
      where: { codigoBarras: codigoTicket.trim().toUpperCase() },
    });

    if (!ticket) {
      throw new TrackingDomainError('Ticket de setor não encontrado.', 'TICKET_SETOR_NOT_FOUND', 404);
    }
    if (ticket.ordemTesteId !== ordemTesteId || ticket.setorId !== setorId || ticket.tipoLote !== tipoLote) {
      throw new TrackingDomainError(
        'O ticket não corresponde à ordem, setor e fluxo informados.',
        'TICKET_CONTEXTO_INVALIDO',
        400
      );
    }
  }

  /**
   * Resolve hierarquicamente se QUALIDADE_CHECKLIST_BLOQUEANTE está ativo
   * (prioridade: setor -> planta -> global).
   */
  public async isQualidadeChecklistBloqueanteAtiva(
    manager: EntityManager = this.defaultManager,
    plantaId?: string,
    setorId?: string,
  ): Promise<boolean> {
    const configs = await manager.getRepository(ConfiguracaoSistema).find({
      where: { chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE', ativo: true },
    });

    if (configs.length === 0) {
      return false;
    }

    const selecionada =
      (setorId ? configs.find((c) => c.escopo === 'setor' && c.escopoId === setorId) : undefined) ??
      (plantaId ? configs.find((c) => c.escopo === 'planta' && c.escopoId === plantaId) : undefined) ??
      configs.find((c) => c.escopo === 'global');

    if (!selecionada) {
      return false;
    }

    return selecionada.valorJson === true || String(selecionada.valorJson).toLowerCase() === 'true';
  }

  /**
   * Identifica quais setores exigem aprovação de qualidade a partir de ConfigOpcao
   * e regras ativas de TransicaoFluxo (sem hardcode por nome de setor).
   */
  public async resolverSetoresQueExigemQualidade(
    manager: EntityManager = this.defaultManager,
    setores: Array<{ id: string; tipoOpcaoId?: string | null }>,
  ): Promise<Set<string>> {
    const exigirQualidadeIds = new Set<string>();
    if (setores.length === 0) {
      return exigirQualidadeIds;
    }

    const tipoOpcaoIds = [...new Set(setores.map((s) => s.tipoOpcaoId).filter((id): id is string => Boolean(id)))];
    const [opcoes, transicoesExigemChecklist] = await Promise.all([
      tipoOpcaoIds.length > 0
        ? manager.getRepository(ConfigOpcao).find({
            where: { id: In(tipoOpcaoIds) },
            select: { id: true, valor: true },
          })
        : Promise.resolve([]),
      manager.getRepository(TransicaoFluxo).find({
        where: { ativo: true, exigeChecklist: true },
        select: { id: true, setorTipo: true },
      }),
    ]);

    const tipoValorPorId = new Map(opcoes.map((op) => [op.id, op.valor]));
    const tiposComChecklistObrigatorio = new Set(
      transicoesExigemChecklist
        .map((t) => t.setorTipo?.trim().toUpperCase())
        .filter((v): v is string => Boolean(v)),
    );

    for (const s of setores) {
      if (!s.tipoOpcaoId) continue;
      const tipoValor = tipoValorPorId.get(s.tipoOpcaoId);
      if (!tipoValor) continue;

      const exigePorCategoria = !SETORES_HANDOFF_AUTOMATICO_VALORES.includes(tipoValor);
      const exigePorTransicao = tiposComChecklistObrigatorio.has(tipoValor.trim().toUpperCase());

      if (exigePorCategoria || exigePorTransicao) {
        exigirQualidadeIds.add(s.id);
      }
    }

    return exigirQualidadeIds;
  }

  /**
   * Valida todas as pré-condições da esteira para bipagem de entrada.
   */
  public async validarEntrada(
    dto: ValidarEntradaDTO,
    manager: EntityManager = this.defaultManager
  ): Promise<{
    ordem: OrdemTeste;
    setor: Setor;
    registroPendente: Rastreamento | null;
    etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
    ordemSetorAtual: number;
  }> {
    // 1. Validação de Ticket
    await this.validarCodigoTicket(dto.codigoTicket, dto.ordemTesteId, dto.setorId, dto.tipoLote, manager);

    // 2. Validação do Setor
    const setorRepo = manager.getRepository(Setor);
    const setor = await setorRepo.findOne({ where: { id: dto.setorId } });
    if (!setor) {
      throw new TrackingDomainError('Setor não encontrado.', 'SETOR_NAO_ENCONTRADO', 404);
    }
    if (!setor.ativo) {
      throw new TrackingDomainError('O setor não está ativo para novas bipagens.', 'SETOR_INATIVO', 409);
    }

    // 3. Validação da Ordem de Teste
    const ordemRepo = manager.getRepository(OrdemTeste);
    const ordem = await ordemRepo.findOne({
      where: { id: dto.ordemTesteId },
      relations: { modelo: { pecas: true } },
    });
    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }
    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando a Modelagem configurar peças, Caixa Teste e rota.',
        'MODELAGEM_REQUIRED',
        409
      );
    }
    if (dto.tipoLote === TipoLote.CAIXA_TESTE && !ordem.possuiCaixaTeste) {
      throw new TrackingDomainError('Esta ordem não possui Caixa Teste ativa.', 'CAIXA_TESTE_INATIVA', 409);
    }

    // 4. Integridade da Rota do Modelo
    let versaoRota: number;
    let etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
    try {
      await validatePersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      const rotaPersistida = await getPersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      versaoRota = rotaPersistida.versao;
      etapasRotaAtiva = rotaPersistida.etapas;
    } catch (error) {
      if (error instanceof RouteIntegrityError) {
        throw new TrackingDomainError(
          `A ordem ainda não pode entrar na produção: ${error.message}`,
          'ROTA_INVALIDA',
          409
        );
      }
      throw error;
    }

    // 5. Verificação de Pertencimento à Rota
    const pertenceARota = etapasRotaAtiva.find((etapa) => etapa.setorId === dto.setorId);

    let pertenceAoCorte = false;
    const pecasDaOrdem = ordem.modelo?.pecas || [];
    if (pecasDaOrdem.length > 0 && setor.plantaId === ordem.plantaId) {
      const tiposSetorCorteIds = await getTipoSetorIdsCorteDaOrdem(manager, ordem, pecasDaOrdem);
      pertenceAoCorte = tiposSetorCorteIds.includes(setor.tipoOpcaoId);
    }
    const ordemSetorAtual = pertenceARota?.ordem ?? (pertenceAoCorte ? setor.ordemFluxo : null);

    if (ordemSetorAtual == null) {
      throw new TrackingDomainError(
        'Acesso Negado: Este setor não pertence à rota de produção definida para este modelo.',
        'ROTA_INVALIDA',
        403
      );
    }

    const rastreamentoRepo = manager.getRepository(Rastreamento);

    // Consulta o último registro do setor antes das travas para detectar reativação por retrabalho
    const registroExistente = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: dto.ordemTesteId,
        setorId: dto.setorId,
        tipoLote: dto.tipoLote,
        ...(dto.pecaId ? { pecaId: dto.pecaId } : { pecaId: IsNull() }),
      },
      order: { id: 'DESC' },
    });

    if (registroExistente?.status === RastreamentoStatus.EM_RETRABALHO) {
      if (registroExistente.dataEntrada !== null) {
        throw new TrackingDomainError(
          'Esta OP já possui uma entrada ativa neste setor e aguarda fechamento/saída.',
          'ENTRY_ALREADY_ACTIVE',
          409
        );
      }

      return {
        ordem,
        setor,
        registroPendente: registroExistente,
        etapasRotaAtiva,
        ordemSetorAtual,
      };
    }

    const setoresMesmaOrdem = etapasRotaAtiva.filter((e) => e.ordem === ordemSetorAtual);
    const isEtapaParalela = setoresMesmaOrdem.length > 1;

    // 6. Anti-Retrocesso (se não estiver em retrabalho, etapa paralela ou fluxo parcial)
    if (dto.status !== RastreamentoStatus.EM_RETRABALHO && !isEtapaParalela && !ordem.permitirAvancoParcial) {
      const qbRetrocesso = rastreamentoRepo.createQueryBuilder('r')
        .innerJoin(
          RotaModelo,
          'rm',
          'rm.setorId = r.setorId AND rm.modeloId = :modeloId AND rm.plantaId = :plantaId AND rm.versao = :versaoRota',
          { modeloId: ordem.modeloId, plantaId: ordem.plantaId, versaoRota }
        )
        .innerJoin(Setor, 'setorRota', 'setorRota.id = rm.setorId AND setorRota.ativo = TRUE')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId: dto.ordemTesteId })
        .andWhere('r.tipoLote = :tipoLote', { tipoLote: dto.tipoLote })
        .andWhere('r.dataEntrada IS NOT NULL')
        .andWhere('rm.ordem > :ordemAtual', { ordemAtual: ordemSetorAtual });

      if (dto.pecaId) {
        qbRetrocesso.andWhere('r.pecaId = :pecaId', { pecaId: dto.pecaId });
      } else {
        qbRetrocesso.andWhere('r.pecaId IS NULL');
      }

      const retrocesso = await qbRetrocesso.getOne();
      if (retrocesso) {
        throw new TrackingDomainError(
          'Bipagem rejeitada: Este lote já avançou para etapas subsequentes na rota de produção deste modelo.',
          'RETROCESSO_BLOQUEADO',
          400
        );
      }
    }

    // 7. Trava Estrita de Sequência (Etapas Paralelas no Fluxo Total) e Qualidade Bloqueante
    const etapasAnteriores = etapasRotaAtiva
      .filter((etapa) => etapa.ordem < ordemSetorAtual)
      .sort((a, b) => a.ordem - b.ordem);

    if (etapasAnteriores.length > 0) {
      const setorIdsAnteriores = [...new Set(etapasAnteriores.map((e) => e.setorId))];

      const rastreamentosConcluidos = await rastreamentoRepo.find({
        where: {
          ordemTesteId: dto.ordemTesteId,
          setorId: In(setorIdsAnteriores),
          status: RastreamentoStatus.CONCLUIDO,
          tipoLote: dto.tipoLote,
          ...(dto.pecaId ? { pecaId: dto.pecaId } : { pecaId: IsNull() }),
        },
        order: { id: 'DESC' },
        select: { id: true, setorId: true, status: true, dataEntrada: true, dataSaida: true },
      });

      const ultimaEntradaConcluidaPorSetor = new Map<string, Date>();
      for (const r of rastreamentosConcluidos) {
        if (r.status === RastreamentoStatus.CONCLUIDO && r.dataSaida && !ultimaEntradaConcluidaPorSetor.has(r.setorId)) {
          if (r.dataEntrada) {
            ultimaEntradaConcluidaPorSetor.set(r.setorId, new Date(r.dataEntrada));
          }
        }
      }

      const setoresConcluidos = new Set(
        rastreamentosConcluidos
          .filter((r) => r.status === RastreamentoStatus.CONCLUIDO && Boolean(r.dataSaida))
          .map((r) => r.setorId),
      );

      const etapasAnterioresObrigatorias = etapasAnteriores.filter((e) => e.obrigatorio !== false);

      if (!ordem.permitirAvancoParcial && etapasAnterioresObrigatorias.length > 0) {
        const etapaPendente = etapasAnterioresObrigatorias.find((e) => !setoresConcluidos.has(e.setorId));
        if (etapaPendente) {
          let nomeSetorPendente = etapaPendente.setor?.nome;
          if (!nomeSetorPendente) {
            const setorAnterior = await setorRepo.findOne({
              where: { id: etapaPendente.setorId },
              select: { id: true, nome: true },
            });
            nomeSetorPendente = setorAnterior?.nome || etapaPendente.setorId;
          }
          throw new TrackingDomainError(
            `Não é possível iniciar ${setor.nome}: o setor ${nomeSetorPendente} (Etapa ${etapaPendente.ordem}) ainda não teve saída registrada.`,
            'SEQUENCIA_INVALIDA',
            400
          );
        }
      }

      const etapasParaValidarQualidade = etapasAnteriores.filter(
        (e) => e.obrigatorio !== false || setoresConcluidos.has(e.setorId),
      );

      const qualidadeBloqueanteAtiva =
        etapasParaValidarQualidade.length > 0
          ? await this.isQualidadeChecklistBloqueanteAtiva(manager, ordem.plantaId, dto.setorId)
          : false;

      if (qualidadeBloqueanteAtiva) {
        const setoresCarregados = new Map<string, { id: string; nome?: string; tipoOpcaoId?: string | null }>();
        const setoresFaltantesIds: string[] = [];

        for (const etapa of etapasParaValidarQualidade) {
          if (etapa.setor?.id && etapa.setor?.tipoOpcaoId) {
            setoresCarregados.set(etapa.setor.id, etapa.setor);
          } else if (!setoresCarregados.has(etapa.setorId)) {
            setoresFaltantesIds.push(etapa.setorId);
          }
        }

        if (setoresFaltantesIds.length > 0) {
          const setoresBanco = await setorRepo.find({
            where: { id: In(setoresFaltantesIds) },
            select: { id: true, nome: true, tipoOpcaoId: true },
          });
          for (const sb of setoresBanco) {
            setoresCarregados.set(sb.id, sb);
          }
        }

        const setoresQueExigemQualidade = await this.resolverSetoresQueExigemQualidade(
          manager,
          Array.from(setoresCarregados.values()),
        );

        const etapasComQualidade = etapasParaValidarQualidade.filter((e) =>
          setoresQueExigemQualidade.has(e.setorId),
        );

        if (etapasComQualidade.length > 0) {
          const inspecoesAnteriores = await manager.getRepository(Inspecao).find({
            where: {
              ordemTesteId: dto.ordemTesteId,
              tipoLote: dto.tipoLote,
              setorId: In(etapasComQualidade.map((e) => e.setorId)),
            },
            order: { dataInspecao: 'DESC', createdAt: 'DESC' },
            select: { id: true, setorId: true, resultado: true, dataInspecao: true, createdAt: true },
          });

          const ultimaInspecaoPorSetor = new Map<string, { resultado: ResultadoInspecao; data: Date }>();
          for (const insp of inspecoesAnteriores) {
            if (!ultimaInspecaoPorSetor.has(insp.setorId)) {
              ultimaInspecaoPorSetor.set(insp.setorId, {
                resultado: insp.resultado,
                data: new Date(insp.dataInspecao ?? insp.createdAt),
              });
            }
          }

          const etapaSemAprovacao = etapasComQualidade.find((e) => {
            const ultimaInspecao = ultimaInspecaoPorSetor.get(e.setorId);
            if (!ultimaInspecao) return true;
            if (
              ultimaInspecao.resultado !== ResultadoInspecao.APROVADO &&
              ultimaInspecao.resultado !== ResultadoInspecao.APROVADO_CONCESSAO
            ) {
              return true;
            }
            const dataEntradaEtapa = ultimaEntradaConcluidaPorSetor.get(e.setorId);
            if (dataEntradaEtapa && ultimaInspecao.data.getTime() < dataEntradaEtapa.getTime()) {
              return true;
            }
            return false;
          });

          if (etapaSemAprovacao) {
            const nomeEtapa =
              etapaSemAprovacao.setor?.nome ||
              setoresCarregados.get(etapaSemAprovacao.setorId)?.nome ||
              etapaSemAprovacao.setorId;

            throw new TrackingDomainError(
              `Aguardando aprovação da Inspeção de Qualidade na etapa ${nomeEtapa}.`,
              'AGUARDANDO_INSPECAO_QUALIDADE',
              400
            );
          }
        }
      }
    }

    // 8. Trava de Duplicidade / Idempotência
    if (registroExistente) {
      if (registroExistente.status === RastreamentoStatus.CONCLUIDO) {
        throw new TrackingDomainError(
          'Bloqueio: Esta ordem já concluiu o processamento e a saída neste setor.',
          'BIPAGEM_DUPLICADA_SETOR',
          400
        );
      }

      if (registroExistente.dataEntrada !== null) {
        throw new TrackingDomainError(
          'Esta OP já possui uma entrada ativa neste setor e aguarda fechamento/saída.',
          'ENTRY_ALREADY_ACTIVE',
          409
        );
      }

      // Registro pré-criado por handoff aguardando confirmação física
      return {
        ordem,
        setor,
        registroPendente: registroExistente,
        etapasRotaAtiva,
        ordemSetorAtual,
      };
    }

    return {
      ordem,
      setor,
      registroPendente: null,
      etapasRotaAtiva,
      ordemSetorAtual,
    };
  }

  /**
   * Valida todas as pré-condições da esteira para bipagem de saída.
   */
  public async validarSaida(
    dto: ValidarSaidaDTO,
    manager: EntityManager = this.defaultManager
  ): Promise<{
    ordem: OrdemTeste;
    setor: Setor;
    rastreamento: Rastreamento;
    isSetorHandoffAutomatico: boolean;
    aguardandoQualidade: boolean;
    inspecaoSaidaId: string | null;
    etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
  }> {
    // 1. Validação de Ticket
    await this.validarCodigoTicket(dto.codigoTicket, dto.ordemTesteId, dto.setorId, dto.tipoLote, manager);

    // 2. Setor
    const setorRepo = manager.getRepository(Setor);
    const setor = await setorRepo.findOne({ where: { id: dto.setorId } });
    if (!setor) {
      throw new TrackingDomainError('Setor não encontrado.', 'SETOR_NAO_ENCONTRADO', 404);
    }
    if (!setor.ativo) {
      throw new TrackingDomainError('O setor não está ativo para novas bipagens.', 'SETOR_INATIVO', 409);
    }

    // 3. Ordem
    const ordemRepo = manager.getRepository(OrdemTeste);
    const ordem = await ordemRepo.findOne({
      where: { id: dto.ordemTesteId },
      relations: { modelo: { pecas: true } },
    });
    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }
    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando a Modelagem configurar peças, Caixa Teste e rota.',
        'MODELAGEM_REQUIRED',
        409
      );
    }
    if (dto.tipoLote === TipoLote.CAIXA_TESTE && !ordem.possuiCaixaTeste) {
      throw new TrackingDomainError('Esta ordem não possui Caixa Teste ativa.', 'CAIXA_TESTE_INATIVA', 409);
    }

    // 4. Rota do modelo
    let etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
    try {
      await validatePersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      const rotaPersistida = await getPersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      etapasRotaAtiva = rotaPersistida.etapas;
    } catch (error) {
      if (error instanceof RouteIntegrityError) {
        throw new TrackingDomainError(
          `A ordem ainda não pode entrar na produção: ${error.message}`,
          'ROTA_INVALIDA',
          409
        );
      }
      throw error;
    }

    const pertenceARota = etapasRotaAtiva.find((etapa) => etapa.setorId === dto.setorId);
    let pertenceAoCorte = false;
    const pecas = ordem.modelo?.pecas || [];
    if (pecas.length > 0) {
      const tiposSetorCorteIds = await getTipoSetorIdsCorteDaOrdem(manager, ordem, pecas);
      pertenceAoCorte = setor.plantaId === ordem.plantaId && tiposSetorCorteIds.includes(setor.tipoOpcaoId);
    }

    if (!pertenceARota && !pertenceAoCorte) {
      throw new TrackingDomainError(
        'Acesso Negado: Este setor não pertence à rota de produção definida para este modelo.',
        'ROTA_INVALIDA',
        403
      );
    }

    // 5 e 6. Valida o registro mais recente do setor (suporta EM_PROCESSO e EM_RETRABALHO)
    const rastreamentoRepo = manager.getRepository(Rastreamento);
    const ultimoRastreamento = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: dto.ordemTesteId,
        setorId: dto.setorId,
        tipoLote: dto.tipoLote,
        ...(dto.pecaId ? { pecaId: dto.pecaId } : { pecaId: IsNull() }),
      },
      order: { id: 'DESC' },
    });

    if (!ultimoRastreamento) {
      throw new TrackingDomainError(
        'Não é possível registrar a saída. O lote ainda não possui registro de entrada neste setor.',
        'SAIDA_SEM_ENTRADA',
        400
      );
    }

    if (ultimoRastreamento.status === RastreamentoStatus.CONCLUIDO) {
      throw new TrackingDomainError(
        'A saída desta OP já foi registrada neste setor. Ação duplicada negada.',
        'SAIDA_JA_REGISTRADA',
        409
      );
    }

    if (
      (ultimoRastreamento.status !== RastreamentoStatus.EM_PROCESSO &&
        ultimoRastreamento.status !== RastreamentoStatus.EM_RETRABALHO) ||
      ultimoRastreamento.dataEntrada === null
    ) {
      throw new TrackingDomainError(
        'Não é possível registrar a saída. O lote ainda não possui registro de entrada neste setor.',
        'SAIDA_SEM_ENTRADA',
        400
      );
    }

    const rastreamento = ultimoRastreamento;

    // 7. Gate de Qualidade Seletiva
    const setoresExigemQualidade = await this.resolverSetoresQueExigemQualidade(manager, [setor]);
    const exigeQualidadeSetor = setoresExigemQualidade.has(setor.id);
    const qualidadeBloqueanteAtiva = exigeQualidadeSetor
      ? await this.isQualidadeChecklistBloqueanteAtiva(manager, ordem.plantaId, setor.id)
      : false;
    const isSetorHandoffAutomatico = !exigeQualidadeSetor;

    let inspecaoSaidaId: string | null = null;
    if (exigeQualidadeSetor) {
      // Categoria B: Gate Obrigatório — avalia sempre a última inspeção cronológica
      const inspecaoRepo = manager.getRepository(Inspecao);
      const ultimaInspecao = await inspecaoRepo.findOne({
        where: {
          ordemTesteId: dto.ordemTesteId,
          setorId: dto.setorId,
          tipoLote: dto.tipoLote,
          tipoInspecao: In([
            TipoInspecao.SAIDA_SETOR,
            TipoInspecao.LABORATORIO,
            TipoInspecao.LABORATORIO_APOIO,
          ]),
        },
        order: { dataInspecao: 'DESC', createdAt: 'DESC' },
      });

      const dataInspecaoMs = ultimaInspecao
        ? new Date(ultimaInspecao.dataInspecao ?? ultimaInspecao.createdAt).getTime()
        : 0;
      const dataEntradaMs = rastreamento.dataEntrada
        ? new Date(rastreamento.dataEntrada).getTime()
        : 0;

      if (
        ultimaInspecao &&
        (ultimaInspecao.resultado === ResultadoInspecao.APROVADO ||
          ultimaInspecao.resultado === ResultadoInspecao.APROVADO_CONCESSAO) &&
        (!rastreamento.dataEntrada || dataInspecaoMs >= dataEntradaMs)
      ) {
        inspecaoSaidaId = ultimaInspecao.id;
      }
    }

    const aguardandoQualidade = exigeQualidadeSetor && qualidadeBloqueanteAtiva && !inspecaoSaidaId;

    return {
      ordem,
      setor,
      rastreamento,
      isSetorHandoffAutomatico,
      aguardandoQualidade,
      inspecaoSaidaId,
      etapasRotaAtiva,
    };
  }

  /**
   * Calcula o SLA real da permanência no setor descontando intervalos de pausas com interrompeSla = true.
   */
  public calcularSla(
    dataEntrada: Date,
    dataSaida: Date,
    ocorrenciasPausadoras: OcorrenciaProducao[]
  ): CalculoSlaResult {
    const dataEntradaMs = dataEntrada.getTime();
    const dataSaidaMs = dataSaida.getTime();
    const diferencaBrutaMin = Math.floor(Math.max(0, dataSaidaMs - dataEntradaMs) / 60_000);

    const intervalos: Array<[number, number]> = [];
    for (const oc of ocorrenciasPausadoras) {
      const occStartMs = new Date(oc.dataOcorrencia).getTime();
      const occEndMs = oc.dataResolucao ? new Date(oc.dataResolucao).getTime() : dataSaidaMs;

      const startIntersecao = Math.max(dataEntradaMs, occStartMs);
      const endIntersecao = Math.min(dataSaidaMs, occEndMs);

      if (endIntersecao > startIntersecao) {
        intervalos.push([startIntersecao, endIntersecao]);
      }
    }

    intervalos.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    let totalMsPausados = 0;
    let cursorInicio = -1;
    let cursorFim = -1;
    for (const [inicio, fim] of intervalos) {
      if (cursorFim === -1) {
        cursorInicio = inicio;
        cursorFim = fim;
      } else if (inicio <= cursorFim) {
        cursorFim = Math.max(cursorFim, fim);
      } else {
        totalMsPausados += cursorFim - cursorInicio;
        cursorInicio = inicio;
        cursorFim = fim;
      }
    }
    if (cursorFim !== -1) {
      totalMsPausados += cursorFim - cursorInicio;
    }

    const tempoTotalMin = diferencaBrutaMin;
    const tempoBrutoMin = diferencaBrutaMin;
    const tempoPausadoMin = Math.min(tempoBrutoMin, Math.floor(totalMsPausados / 60_000));
    const tempoLiquidoMin = calcularTempoLiquidoSlaMin(tempoBrutoMin, tempoPausadoMin);
    const tempoPermanenciaMin = tempoBrutoMin;

    return {
      tempoTotalMin,
      tempoBrutoMin,
      tempoPausadoMin,
      tempoLiquidoMin,
      tempoPermanenciaMin,
      ocorrenciasPausadoras: ocorrenciasPausadoras.length,
    };
  }

  /**
   * Processa o Handoff Automático (Categoria A) e a sincronização de setores paralelos (Handoff Join).
   */
  public async processarHandoffAutomatico(
    ordemTesteId: string,
    setorId: string,
    tipoLote: TipoLote,
    pecaId: string | null | undefined,
    operadorId: string,
    etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'],
    manager: EntityManager = this.defaultManager,
    plantaId?: string
  ): Promise<HandoffResult> {
    const rotaAtual = etapasRotaAtiva.find((etapa) => etapa.setorId === setorId);
    if (!rotaAtual) {
      return { aguardandoParalelos: false, proximosRastreamentos: [] };
    }

    const rastreamentoRepo = manager.getRepository(Rastreamento);

    // 1. Setores Paralelos na mesma ordem (Handoff Join)
    const setoresMesmaOrdem = etapasRotaAtiva.filter((etapa) => etapa.ordem === rotaAtual.ordem);
    if (setoresMesmaOrdem.length > 1) {
      const setoresIdsParalelos = setoresMesmaOrdem.map((s) => s.setorId);

      const qbParalelos = rastreamentoRepo.createQueryBuilder('r')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
        .andWhere('r.tipoLote = :tipoLote', { tipoLote })
        .andWhere('r.setorId IN (:...setoresIds)', { setoresIds: setoresIdsParalelos })
        .andWhere('r.status = :status', { status: RastreamentoStatus.CONCLUIDO })
        .andWhere('r.dataSaida IS NOT NULL');

      if (pecaId) {
        qbParalelos.andWhere('r.pecaId = :pecaId', { pecaId });
      } else {
        qbParalelos.andWhere('r.pecaId IS NULL');
      }

      const concluidos = await qbParalelos.getMany();
      const concluidosIds = new Set(concluidos.map((r) => r.setorId));
      concluidosIds.add(setorId);

      const todosConcluidos = setoresIdsParalelos.every((id) => concluidosIds.has(id));
      if (!todosConcluidos) {
        return { aguardandoParalelos: true, proximosRastreamentos: [] };
      }
    }

    // 2. Determina próxima(s) etapa(s)
    const proximaOrdem = etapasRotaAtiva
      .filter((etapa) => etapa.ordem > rotaAtual.ordem)
      .reduce<number | null>(
        (menor, etapa) => (menor === null ? etapa.ordem : Math.min(menor, etapa.ordem)),
        null
      );

    const proximasRotas = proximaOrdem === null
      ? []
      : etapasRotaAtiva.filter((etapa) => etapa.ordem === proximaOrdem);

    const proximosRastreamentos: Rastreamento[] = [];

    for (const proxima of proximasRotas) {
      const qbExistente = rastreamentoRepo.createQueryBuilder('r')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
        .andWhere('r.setorId = :setorId', { setorId: proxima.setorId })
        .andWhere('r.tipoLote = :tipoLote', { tipoLote });

      if (pecaId) {
        qbExistente.andWhere('r.pecaId = :pecaId', { pecaId });
      } else {
        qbExistente.andWhere('r.pecaId IS NULL');
      }

      const jaExiste = await qbExistente.getOne();
      if (!jaExiste) {
        const proximo = rastreamentoRepo.create({
          ordemTesteId,
          ...(plantaId ? { plantaId } : {}),
          setorId: proxima.setorId,
          tipoLote,
          pecaId: pecaId ?? null,
          operadorEntradaId: operadorId,
          dataEntrada: new Date(),
          status: RastreamentoStatus.EM_PROCESSO,
        });

        const salvo = await rastreamentoRepo.save(proximo);
        const populadoRaw =
          (await rastreamentoRepo
            .createQueryBuilder('r')
            .leftJoinAndSelect('r.setor', 'setor')
            .leftJoinAndSelect('r.estacao', 'estacao')
            .leftJoin('r.operadorEntrada', 'operadorEntrada')
            .leftJoin('r.operadorSaida', 'operadorSaida')
            .addSelect([
              'operadorEntrada.id',
              'operadorEntrada.nomeCompleto',
              'operadorEntrada.usuario',
              'operadorSaida.id',
              'operadorSaida.nomeCompleto',
              'operadorSaida.usuario',
            ])
            .where('r.id = :id', { id: salvo.id })
            .getOne()) || salvo;

        proximosRastreamentos.push(sanitizeRastreamentoUsuarios(populadoRaw));
      }
    }

    return {
      aguardandoParalelos: false,
      proximosRastreamentos,
    };
  }

  /**
   * Avalia se a conclusão da etapa atual encerra a última etapa da rota do Lote Principal
   * e transiciona automaticamente a OrdemTeste para AGUARDANDO_RESULTADO_FINAL.
   */
  public async avaliarTransicaoAguardandoResultadoFinal(params: {
    ordem: OrdemTeste;
    setorId: string;
    tipoLote: TipoLote;
    aguardandoQualidade: boolean;
    operadorId: string;
    etapasRotaAtiva: Array<{ setorId: string; ordem: number; nome?: string }>;
    manager?: EntityManager;
  }): Promise<{
    transicionou: boolean;
    statusAnterior?: OrdemTesteStatus;
    statusNovo?: OrdemTesteStatus;
  }> {
    const {
      ordem,
      setorId,
      tipoLote,
      aguardandoQualidade,
      operadorId,
      etapasRotaAtiva,
      manager = this.defaultManager,
    } = params;

    if (tipoLote !== TipoLote.LOTE_PRINCIPAL || aguardandoQualidade) {
      return { transicionou: false };
    }

    const statusBloqueados = new Set<OrdemTesteStatus>([
      OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
      OrdemTesteStatus.APROVADO,
      OrdemTesteStatus.APROVACAO_CONCESSAO,
      OrdemTesteStatus.LIBERADO_PRODUCAO,
      OrdemTesteStatus.REPROVADO,
    ]);

    if (statusBloqueados.has(ordem.status)) {
      return { transicionou: false };
    }

    const etapas: Array<{ setorId: string; ordem: number; nome?: string }> =
      ordem.rotaSnapshot?.etapas?.length ? ordem.rotaSnapshot.etapas : etapasRotaAtiva;

    if (!etapas || etapas.length === 0) {
      return { transicionou: false };
    }

    const maxOrdem = etapas.reduce((maior, etapa) => Math.max(maior, etapa.ordem), -Infinity);
    const etapasUltimaOrdem = etapas.filter((etapa) => etapa.ordem === maxOrdem);
    const etapaAtual = etapasUltimaOrdem.find((etapa) => etapa.setorId === setorId);

    if (!etapaAtual) {
      return { transicionou: false };
    }

    if (etapasUltimaOrdem.length > 1) {
      const setorIdsFinais = etapasUltimaOrdem.map((e) => e.setorId);
      const rastreamentosFinaisConcluidos = await manager.getRepository(Rastreamento).find({
        where: {
          ordemTesteId: ordem.id,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          setorId: In(setorIdsFinais),
          status: RastreamentoStatus.CONCLUIDO,
          dataSaida: Not(IsNull()),
        },
        select: { id: true, setorId: true },
      });

      const concluidosIds = new Set(rastreamentosFinaisConcluidos.map((r) => r.setorId));
      concluidosIds.add(setorId);

      const todosFinaisConcluidos = setorIdsFinais.every((id) => concluidosIds.has(id));
      if (!todosFinaisConcluidos) {
        return { transicionou: false };
      }
    }

    const statusAnterior = ordem.status;
    ordem.status = OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL;
    await manager.getRepository(OrdemTeste).save(ordem);

    await registrarAuditoria(manager, {
      usuarioId: operadorId,
      plantaId: ordem.plantaId,
      acao: 'ORDEM_AGUARDANDO_RESULTADO_FINAL',
      entidadeTipo: 'ordens_teste',
      entidadeId: ordem.id,
      dadosAnteriores: { status: statusAnterior },
      dadosNovos: {
        status: OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
        setorId,
        setorNome: etapaAtual.nome ?? null,
        descricao: `Ordem ${ordem.codigoBarras} concluiu a última etapa da rota e aguarda avaliação final da Modelagem.`,
      },
    });

    return {
      transicionou: true,
      statusAnterior,
      statusNovo: OrdemTesteStatus.AGUARDANDO_RESULTADO_FINAL,
    };
  }
}

export const trackingStateMachine = new TrackingStateMachine();
