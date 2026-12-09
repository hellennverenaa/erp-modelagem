import { Request, Response, NextFunction } from 'express';
import { unlink } from 'node:fs/promises';
import { Anexo } from '../entities/Anexo';
import {
  assertPlantaAccess,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';
import { AppDataSource } from '../config/database';
import { Inspecao, ResultadoInspecao } from '../entities/Inspecao';
import { Divergencia } from '../entities/Divergencia';
import { Retrabalho } from '../entities/Retrabalho';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { In, IsNull } from 'typeorm';
import {
  RouteIntegrityError,
  resolveEffectiveOrderRoute,
  setorPertenceARotaOuCorte,
} from '../services/route-integrity.service';
import { TrackingDomainError, trackingStateMachine } from '../services/tracking-state-machine.service';
import { Setor } from '../entities/Setor';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { ehUsuarioAdminAutomacao, PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { perfilPossuiAlgumaPermissao } from '../services/rbac.service';
import { webSocketService } from '../services/websocket.service';
import { logger } from '../config/logger';
import { registrarAuditoria } from '../services/auditoria.service';
import { toUsuarioResumoDTO } from '../utils/usuario-dto';
import {
  CreateInspecaoBody,
  createInspecaoBodySchema,
  CreateInspecoesBatchBody,
  createInspecoesBatchBodySchema,
  CreateRetrabalhoBody,
  createRetrabalhoBodySchema,
  GetPendentesQuery,
  getPendentesQuerySchema,
  InspecaoIdParam,
  inspecaoIdParamSchema,
} from '../schemas/inspecoes.schema';

export interface EscopoSetoresInspecao {
  isVisaoGlobal: boolean;
  setoresPermitidos: string[] | null;
}

const PERMISSOES_VISAO_GLOBAL_INSPECAO = [
  'ADMINISTRAR_BIPAGEM',
  'ADMINISTRAR_CONFIGURACOES',
  'TELA_GESTAO_RBAC',
];

/**
 * Resolve os setores que o usuário autenticado pode visualizar/inspecionar na fila de qualidade.
 * Perfis administrativos/globais recebem visão completa (com filtro opcional por setorId).
 * Inspetoras vinculadas a um setor ou a permissões setoriais ficam restritas aos seus setores.
 */
export async function resolverEscopoSetoresInspecao(
  user: NonNullable<Request['user']>,
  querySetorId?: string,
): Promise<EscopoSetoresInspecao> {
  const ehAdminAutomacao =
    user.perfilNome?.trim().toUpperCase() === PERFIL_ADMIN_AUTOMACAO &&
    ehUsuarioAdminAutomacao(user.usuario);

  const isAdminGlobal = ehAdminAutomacao ||
    (user.perfilId
      ? await perfilPossuiAlgumaPermissao(user.perfilId, PERMISSOES_VISAO_GLOBAL_INSPECAO)
      : false);

  let hasGlobalInspecionar = false;
  let setoresRbacIds: string[] = [];

  if (user.perfilId) {
    const permissoesInspecao = await AppDataSource.getRepository(PerfilPermissao).find({
      where: { perfilId: user.perfilId, acao: 'INSPECIONAR_SETOR', permitido: true },
      select: { setorId: true },
    });
    hasGlobalInspecionar = permissoesInspecao.some((p) => p.setorId === null);
    setoresRbacIds = permissoesInspecao
      .map((p) => p.setorId)
      .filter((id): id is string => Boolean(id));
  }

  const isVisaoGlobal =
    isAdminGlobal ||
    (hasGlobalInspecionar && !user.setorId && setoresRbacIds.length === 0);

  if (isVisaoGlobal) {
    return {
      isVisaoGlobal: true,
      setoresPermitidos: querySetorId ? [querySetorId] : null,
    };
  }

  const setoresPermitidosSet = new Set<string>(setoresRbacIds);
  if (user.setorId) {
    setoresPermitidosSet.add(user.setorId);
  }
  const setoresPermitidos = Array.from(setoresPermitidosSet);

  if (querySetorId) {
    if (!setoresPermitidos.includes(querySetorId)) {
      throw new TrackingDomainError(
        'Você não tem permissão para consultar ou inspecionar este setor.',
        'SETOR_FORA_DO_ESCOPO',
        403,
      );
    }
    return {
      isVisaoGlobal: false,
      setoresPermitidos: [querySetorId],
    };
  }

  return {
    isVisaoGlobal: false,
    setoresPermitidos,
  };
}

export class InspecoesController {
  /** Autoriza o vínculo antes de receber/gravar o multipart. */
  public validarAcessoAnexos = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      return;
    }
    const validatedParams = res.locals?.validated?.params as InspecaoIdParam | undefined;
    const idParsed = validatedParams ? { success: true as const, data: validatedParams } : inspecaoIdParamSchema.safeParse(req.params ?? {});
    if (!idParsed.success) {
      res.status(400).json({ error: 'Identificador de inspeção inválido.', code: 'INSPECAO_ID_INVALID' });
      return;
    }
    try {
      resolvePlantaScope(req);
      const inspecao = await AppDataSource.getRepository(Inspecao).findOne({
        where: { id: idParsed.data.id },
        relations: { ordemTeste: true, setor: true },
        select: {
          id: true,
          ordemTeste: { id: true, plantaId: true },
          setor: { id: true, plantaId: true },
        },
      });
      if (!inspecao) {
        res.status(404).json({ error: 'Inspeção não encontrada neste escopo.', code: 'INSPECAO_NOT_FOUND' });
        return;
      }
      assertPlantaAccess(req, inspecao.ordemTeste?.plantaId ?? inspecao.setor?.plantaId);
      next();
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      next(error);
    }
  };

  public getAnexos = async (req: Request, res: Response): Promise<Response> => {
    const { id } =
      (res.locals?.validated?.params as InspecaoIdParam | undefined) ??
      inspecaoIdParamSchema.parse(req.params ?? {});
    const anexos = await AppDataSource.getRepository(Anexo).find({
      where: { entidadeTipo: 'inspecoes', entidadeId: id },
      order: { createdAt: 'ASC' },
    });
    return res.json(anexos);
  };

  public uploadAnexo = async (req: Request, res: Response): Promise<Response> => {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo enviado.', code: 'FILE_MISSING' });
    }
    const { id } =
      (res.locals?.validated?.params as InspecaoIdParam | undefined) ??
      inspecaoIdParamSchema.parse(req.params ?? {});
    try {
      const repo = AppDataSource.getRepository(Anexo);
      const anexo = repo.create({
        entidadeTipo: 'inspecoes',
        entidadeId: id,
        nomeArquivo: req.file.originalname,
        caminhoArquivo: `uploads/${req.file.filename}`,
        tipoMime: req.file.mimetype,
        tamanhoBytes: req.file.size,
        uploadedPorId: req.user!.userId,
      });
      return res.status(201).json(await repo.save(anexo));
    } catch (error) {
      // O arquivo desta requisição não deve ficar órfão se a gravação falhar.
      await unlink(req.file.path).catch((cleanupErr) => logger.error({ err: cleanupErr, requestId: req.requestId }, '[InspecoesController] Falha ao limpar arquivo de anexo.'));
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[InspecoesController] Falha ao persistir anexo.');
      return res.status(500).json({ error: 'Não foi possível salvar a foto.', code: 'INSPECAO_ATTACHMENT_FAILED' });
    }
  };

  /**
   * GET /api/inspecoes/pendentes
   * Lista pendências de qualidade por etapa/setor (apenas etapas com saída registrada que exigem inspeção),
   * filtrando automaticamente pelo setor de lotação/permissões RBAC do usuário autenticado.
   */
  public getPendentes = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const validatedQuery = res.locals?.validated?.query as GetPendentesQuery | undefined;
      const queryParsed = validatedQuery
        ? { success: true as const, data: validatedQuery }
        : getPendentesQuerySchema.safeParse(req.query ?? {});
      if (!queryParsed.success) {
        return res.status(400).json({
          error: 'Parâmetros de filtro inválidos.',
          code: 'VALIDATION_ERROR',
          details: queryParsed.error.flatten().fieldErrors,
        });
      }

      const scopedPlantaId = resolvePlantaScope(req, queryParsed.data.plantaId);
      if (queryParsed.data.setorId && scopedPlantaId) {
        const setorFiltro = await AppDataSource.getRepository(Setor).findOne({
          where: { id: queryParsed.data.setorId },
          select: { id: true, plantaId: true },
        });
        if (setorFiltro && setorFiltro.plantaId !== scopedPlantaId) {
          throw new PlantaScopeError('O setor informado pertence a outra unidade.');
        }
      }
      const escopoSetores = await resolverEscopoSetoresInspecao(req.user, queryParsed.data.setorId);

      if (escopoSetores.setoresPermitidos !== null && escopoSetores.setoresPermitidos.length === 0) {
        return res.json([]);
      }

      const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);
      const inspecaoRepo = AppDataSource.getRepository(Inspecao);

      const qb = rastreamentoRepo.createQueryBuilder('r')
        .leftJoinAndSelect('r.ordemTeste', 'ordemTeste')
        .leftJoinAndSelect('ordemTeste.modelo', 'modelo')
        .leftJoinAndSelect('r.setor', 'setor')
        .leftJoinAndSelect('r.peca', 'peca')
        .where(
          '((r.dataSaida IS NOT NULL AND r.status = :statusConcluido) OR (ordemTeste.permitirAvancoParcial = TRUE AND r.dataEntrada IS NOT NULL AND r.status = :statusEmProcesso))',
          {
            statusConcluido: RastreamentoStatus.CONCLUIDO,
            statusEmProcesso: RastreamentoStatus.EM_PROCESSO,
          },
        )
        .andWhere('setor.ativo = TRUE');

      if (scopedPlantaId) {
        qb.andWhere('ordemTeste.plantaId = :plantaId', { plantaId: scopedPlantaId });
      }

      if (escopoSetores.setoresPermitidos !== null) {
        qb.andWhere('r.setorId IN (:...setoresPermitidos)', {
          setoresPermitidos: escopoSetores.setoresPermitidos,
        });
      }

      qb.orderBy('setor.ordemFluxo', 'ASC')
        .addOrderBy('r.dataSaida', 'ASC')
        .addOrderBy('r.dataEntrada', 'ASC');

      const rastreamentos = await qb.getMany();
      if (rastreamentos.length === 0) {
        return res.json([]);
      }

      const setoresUnicosMap = new Map<string, { id: string; tipoOpcaoId?: string | null }>();
      for (const r of rastreamentos) {
        if (r.setor?.id && !setoresUnicosMap.has(r.setor.id)) {
          setoresUnicosMap.set(r.setor.id, { id: r.setor.id, tipoOpcaoId: r.setor.tipoOpcaoId });
        }
      }

      const setoresExigemQualidade = await trackingStateMachine.resolverSetoresQueExigemQualidade(
        AppDataSource.manager,
        Array.from(setoresUnicosMap.values()),
      );

      const ordemIds = [...new Set(rastreamentos.map((r) => r.ordemTesteId))];
      const inspecoes = ordemIds.length > 0
        ? await inspecaoRepo.find({
            where: { ordemTesteId: In(ordemIds) },
            order: { dataInspecao: 'DESC', createdAt: 'DESC' },
            select: {
              id: true,
              ordemTesteId: true,
              setorId: true,
              tipoLote: true,
              resultado: true,
              dataInspecao: true,
              createdAt: true,
            },
          })
        : [];

      const ultimaInspecaoPorEtapa = new Map<string, { resultado: ResultadoInspecao; dataInspecao: Date }>();
      for (const insp of inspecoes) {
        const chave = `${insp.ordemTesteId}_${insp.setorId}_${insp.tipoLote}`;
        if (!ultimaInspecaoPorEtapa.has(chave)) {
          ultimaInspecaoPorEtapa.set(chave, {
            resultado: insp.resultado,
            dataInspecao: insp.dataInspecao ?? insp.createdAt,
          });
        }
      }

      const ultimoRastreamentoPorEtapa = new Map<string, Rastreamento>();
      for (const r of rastreamentos) {
        const chave = `${r.ordemTesteId}_${r.setorId}_${r.tipoLote}`;
        const atual = ultimoRastreamentoPorEtapa.get(chave);
        if (!atual) {
          ultimoRastreamentoPorEtapa.set(chave, r);
          continue;
        }
        const tempoR = new Date(r.dataSaida ?? r.dataEntrada ?? r.createdAt ?? 0).getTime();
        const tempoAtual = new Date(atual.dataSaida ?? atual.dataEntrada ?? atual.createdAt ?? 0).getTime();
        if (tempoR > tempoAtual || (tempoR === tempoAtual && r.id > atual.id)) {
          ultimoRastreamentoPorEtapa.set(chave, r);
        }
      }

      const pendentes = Array.from(ultimoRastreamentoPorEtapa.values()).filter((r) => {
        if (!r.setor?.ativo || !setoresExigemQualidade.has(r.setorId)) {
          return false;
        }

        const chave = `${r.ordemTesteId}_${r.setorId}_${r.tipoLote}`;
        const ultimaInspecao = ultimaInspecaoPorEtapa.get(chave);
        if (ultimaInspecao) {
          const referenciaData = r.dataSaida ?? r.dataEntrada;
          if (!referenciaData || new Date(ultimaInspecao.dataInspecao).getTime() >= new Date(referenciaData).getTime()) {
            return false;
          }
        }

        return true;
      });

      return res.json(pendentes);
    } catch (error: any) {
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[InspecoesController] Erro ao buscar inspeções pendentes:');
      return res.status(500).json({ error: 'Erro ao buscar inspeções pendentes.' });
    }
  };

  /**
   * POST /api/inspecoes
   * Cria uma inspeção e, em caso de reprovação, abre a divergência/retrabalho sob transação ACID.
   */
  public createInspecao = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({
          error: 'Usuário não autenticado.',
          code: 'AUTH_UNAUTHENTICATED'
        });
      }

      const validatedBody = res.locals?.validated?.body as CreateInspecaoBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : createInspecaoBodySchema.safeParse(req.body ?? {});
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Dados de preenchimento inválidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const {
        ordemTesteId,
        setorId,
        tipoInspecao,
        tipoLote,
        resultado,
        observacoes,
        setorDestinoId,
        pecaId: bodyPecaId,
        tipoDivergencia,
        gravidade,
        descricaoDefeito
      } = parseResult.data;

      const setorIds = [setorId, ...(setorDestinoId ? [setorDestinoId] : [])];
      const setoresAtivos = await AppDataSource.getRepository(Setor).find({
        where: { id: In(setorIds), ativo: true },
        select: { id: true, nome: true, plantaId: true },
      });
      if (setoresAtivos.length !== new Set(setorIds).size) {
        return res.status(409).json({ error: 'O setor não está ativo para inspeção ou retrabalho.', code: 'SETOR_INATIVO' });
      }
      const setorInspecionadoNome = setoresAtivos.find((s) => s.id === setorId)?.nome ?? null;

      // Executa lógica transacional com lock pessimista na OrdemTeste
      let transicaoFinalOrdem: {
        ordemId: string;
        codigoBarras: string;
        statusAnterior?: OrdemTesteStatus;
        statusNovo?: OrdemTesteStatus;
      } | null = null;

      const inspecaoSalva = await AppDataSource.transaction(async (transactionalEntityManager) => {
        const ordem = await transactionalEntityManager.getRepository(OrdemTeste).findOne({
          where: { id: ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!ordem) {
          throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }
        assertPlantaAccess(req, ordem.plantaId);
        if (setoresAtivos.some((s) => s.plantaId !== undefined && s.plantaId !== ordem.plantaId)) {
          throw new PlantaScopeError('O setor informado pertence a outra unidade.');
        }
        if (req.user?.setorId) {
          await resolverEscopoSetoresInspecao(req.user, setorId);
        }
        if (ordem.status === 'AGUARDANDO_MODELAGEM') {
          throw new TrackingDomainError(
            'A ordem aguarda a configuração da Modelagem e não está liberada para inspeção.',
            'MODELAGEM_REQUIRED',
            409,
          );
        }

        let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
        try {
          const rotaEfetiva = await resolveEffectiveOrderRoute(transactionalEntityManager, ordem);
          etapasRota = rotaEfetiva.etapas;
        } catch (error) {
          if (error instanceof RouteIntegrityError) {
            throw new TrackingDomainError(`A ordem não está liberada para inspeção: ${error.message}`, 'ROTA_INVALIDA', 409);
          }
          throw error;
        }

        if (!await setorPertenceARotaOuCorte(transactionalEntityManager, ordem, setorId, etapasRota)) {
          throw new TrackingDomainError(
            'O setor inspecionado não pertence à rota efetiva desta ordem.',
            'ROTA_INVALIDA',
            403,
          );
        }

        if (
          resultado === ResultadoInspecao.REPROVADO &&
          setorDestinoId &&
          !await setorPertenceARotaOuCorte(transactionalEntityManager, ordem, setorDestinoId, etapasRota)
        ) {
          throw new TrackingDomainError(
            'O setor de destino do retrabalho não pertence à rota efetiva desta ordem.',
            'ROTA_INVALIDA',
            403,
          );
        }

        if (ordem.permitirAvancoParcial) {
          const rastreamentoSetor = await transactionalEntityManager.getRepository(Rastreamento)
            .createQueryBuilder('r')
            .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
            .andWhere('r.setorId = :setorId', { setorId })
            .andWhere('r.tipoLote = :tipoLote', { tipoLote })
            .andWhere('r.dataEntrada IS NOT NULL')
            .getOne();

          if (!rastreamentoSetor) {
            throw new TrackingDomainError(
              'Em ordens de fluxo parcial, o setor precisa ter entrada registrada antes da inspeção.',
              'SETOR_NAO_INICIADO',
              409,
            );
          }
        }

        // 1. Cria e salva a Inspeção
        const inspecao = new Inspecao();
        inspecao.ordemTesteId = ordemTesteId;
        inspecao.setorId = setorId;
        inspecao.tipoInspecao = tipoInspecao;
        inspecao.tipoLote = tipoLote;
        inspecao.resultado = resultado;
        inspecao.observacoes = observacoes || null;
        inspecao.inspetorId = req.user!.userId;
        inspecao.dataInspecao = new Date();

        const savedInspecao = await transactionalEntityManager.save(Inspecao, inspecao);
        const liberaProximaEtapa =
          resultado === ResultadoInspecao.APROVADO ||
          resultado === ResultadoInspecao.APROVADO_CONCESSAO;

        if (liberaProximaEtapa) {
          const rastreamentoConcluido = await transactionalEntityManager.findOne(Rastreamento, {
            where: {
              ordemTesteId,
              setorId,
              tipoLote,
              status: RastreamentoStatus.CONCLUIDO,
            },
            order: { dataSaida: 'DESC', id: 'DESC' },
          });
          if (rastreamentoConcluido && !rastreamentoConcluido.inspecaoSaidaId) {
            rastreamentoConcluido.inspecaoSaidaId = savedInspecao.id;
            await transactionalEntityManager.save(Rastreamento, rastreamentoConcluido);
          }

          if (rastreamentoConcluido && tipoLote === TipoLote.LOTE_PRINCIPAL) {
            const transicaoFinal = await trackingStateMachine.avaliarTransicaoAguardandoResultadoFinal({
              ordem,
              setorId,
              tipoLote,
              aguardandoQualidade: false,
              operadorId: req.user!.userId,
              etapasRotaAtiva: etapasRota,
              manager: transactionalEntityManager,
            });
            if (transicaoFinal.transicionou) {
              transicaoFinalOrdem = {
                ordemId: ordem.id,
                codigoBarras: ordem.codigoBarras,
                statusAnterior: transicaoFinal.statusAnterior,
                statusNovo: transicaoFinal.statusNovo,
              };
            }
          }
        }

        await registrarAuditoria(transactionalEntityManager, {
          usuarioId: req.user!.userId,
          plantaId: ordem.plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'INSPECAO_REGISTRADA',
          entidadeTipo: 'inspecoes',
          entidadeId: savedInspecao.id,
          dadosAnteriores: null,
          dadosNovos: {
            ordemTesteId,
            setorId,
            setorNome: setorInspecionadoNome,
            tipoInspecao,
            tipoLote,
            resultado,
            liberaProximaEtapa,
            observacoes: observacoes || null,
            descricao: `Inspeção de qualidade (${resultado}) registrada na ordem ${ordem.codigoBarras} — setor ${setorInspecionadoNome || setorId}.`,
          },
        });

        // Se for REPROVADO, executa o fluxo do Retrabalho Cirúrgico
        if (resultado === ResultadoInspecao.REPROVADO) {
          if (!setorDestinoId) {
            throw new Error('Setor de destino é obrigatório para retrabalho cirúrgico.');
          }

          // Busca a peça (pecaId) com fallback inteligente
          let pecaId = bodyPecaId || null;

          if (!pecaId) {
            // Fallback 1: Buscar do Rastreamento ativo no setor
            const activeRast = await transactionalEntityManager.findOne(Rastreamento, {
              where: {
                ordemTesteId,
                setorId,
                status: RastreamentoStatus.EM_PROCESSO,
                dataSaida: IsNull()
              }
            });
            pecaId = activeRast?.pecaId || null;
          }

          if (!pecaId) {
            // Fallback 2: Buscar a primeira peça associada ao modelo da ordem de teste
            const ot = await transactionalEntityManager.findOne(OrdemTeste, {
              where: { id: ordemTesteId }
            });
            if (ot) {
              const firstPeca = await transactionalEntityManager.findOne(Peca, {
                where: { modeloId: ot.modeloId }
              });
              pecaId = firstPeca?.id || null;
            }
          }

          if (!pecaId) {
            throw new Error('Não foi possível identificar uma peça correspondente para associar ao retrabalho.');
          }

          // 2. Cria e salva a Divergência
          const divergencia = new Divergencia();
          divergencia.ordemTesteId = ordemTesteId;
          divergencia.inspecaoId = savedInspecao.id;
          divergencia.pecaId = pecaId;
          divergencia.setorId = setorId;
          divergencia.reportadoPorId = req.user!.userId;
          divergencia.descricao = descricaoDefeito || observacoes || 'Defeito de qualidade apontado em inspeção.';
          divergencia.tipoDivergencia = tipoDivergencia || 'QUALIDADE';
          divergencia.gravidade = gravidade || 'ALTA';
          divergencia.resolvido = false;

          const savedDivergencia = await transactionalEntityManager.save(Divergencia, divergencia);

          // 3. Cria e salva o Retrabalho
          const retrabalho = new Retrabalho();
          retrabalho.divergenciaId = savedDivergencia.id;
          retrabalho.ordemTesteId = ordemTesteId;
          retrabalho.pecaId = pecaId;
          retrabalho.setorOrigemId = setorId;
          retrabalho.setorDestinoId = setorDestinoId;
          retrabalho.responsavelId = req.user!.userId;
          retrabalho.descricao = descricaoDefeito || observacoes || 'Retrabalho iniciado por rejeição em inspeção.';
          retrabalho.status = 'PENDENTE';

          const savedRetrabalho = await transactionalEntityManager.save(Retrabalho, retrabalho);

          await registrarAuditoria(transactionalEntityManager, {
            usuarioId: req.user!.userId,
            plantaId: ordem.plantaId,
            ipAddress: req.ip || req.socket.remoteAddress || null,
            acao: 'RETRABALHO_REGISTRADO',
            entidadeTipo: 'retrabalhos',
            entidadeId: savedRetrabalho.id,
            dadosAnteriores: null,
            dadosNovos: {
              ordemTesteId,
              setorOrigemId: setorId,
              setorDestinoId,
              pecaId,
              descricao: `Retrabalho registrado por reprovação em inspeção na ordem ${ordem.codigoBarras}.`,
            },
          });

          // 4. Busca o Rastreamento ativo no setor atual e altera seu status para EM_RETRABALHO
          const activeRast = await transactionalEntityManager.findOne(Rastreamento, {
            where: {
              ordemTesteId,
              setorId,
              status: RastreamentoStatus.EM_PROCESSO,
              dataSaida: IsNull()
            }
          });

          if (activeRast) {
            activeRast.status = RastreamentoStatus.EM_RETRABALHO;
            await transactionalEntityManager.save(Rastreamento, activeRast);
          }

          // 5. Cria o novo Rastreamento no setorDestino com status = EM_RETRABALHO (aguardando entrada física do operador)
          const newRast = new Rastreamento();
          newRast.ordemTesteId = ordemTesteId;
          newRast.plantaId = ordem.plantaId;
          newRast.setorId = setorDestinoId;
          newRast.pecaId = bodyPecaId || null;
          newRast.status = RastreamentoStatus.EM_RETRABALHO;
          newRast.tipoLote = tipoLote;
          newRast.dataEntrada = null;
          newRast.operadorEntradaId = null;

          await transactionalEntityManager.save(Rastreamento, newRast);
        }

        return { savedInspecao, ordemPlantaId: ordem.plantaId };
      });

      webSocketService.emit('dashboard:update', {}, inspecaoSalva.ordemPlantaId);
      webSocketService.emit('rastreamento:atualizado', {
        action: resultado === ResultadoInspecao.REPROVADO ? 'retrabalho' : 'inspecao',
        data: {
          ordemTesteId,
          plantaId: inspecaoSalva.ordemPlantaId,
          setorId: resultado === ResultadoInspecao.REPROVADO ? (setorDestinoId || setorId) : setorId,
          tipoLote,
          resultado,
          inspecaoId: inspecaoSalva.savedInspecao.id,
        },
      }, inspecaoSalva.ordemPlantaId);
      if (transicaoFinalOrdem) {
        const transicao = transicaoFinalOrdem as {
          ordemId: string;
          codigoBarras: string;
          statusAnterior?: OrdemTesteStatus;
          statusNovo?: OrdemTesteStatus;
        };
        webSocketService.emit('ordem:status', {
          ordemId: transicao.ordemId,
          codigoBarras: transicao.codigoBarras,
          statusAnterior: transicao.statusAnterior,
          statusNovo: transicao.statusNovo,
          acao: 'CONCLUSAO_ULTIMA_ETAPA',
          usuarioId: req.user!.userId,
          timestamp: new Date().toISOString(),
        }, inspecaoSalva.ordemPlantaId);
        webSocketService.emit('ordem:atualizada', {
          ordemId: transicao.ordemId,
          codigoBarras: transicao.codigoBarras,
          status: transicao.statusNovo,
        }, inspecaoSalva.ordemPlantaId);
      }
      return res.status(201).json({
        message: 'Inspeção de qualidade registrada com sucesso.',
        inspecao: inspecaoSalva.savedInspecao
      });

    } catch (error: any) {
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[InspecoesController] Erro ao registrar inspeção:');
      return res.status(400).json({
        error: error.message || 'Erro ao registrar inspeção.',
        code: 'INSPECAO_SAVE_FAILED'
      });
    }
  };

  /**
   * POST /api/inspecoes/batch
   * Aprova múltiplas etapas pendentes de uma mesma OP em uma única transação.
   */
  public createInspecoesBatch = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const validatedBody = res.locals?.validated?.body as CreateInspecoesBatchBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : createInspecoesBatchBodySchema.safeParse(req.body ?? {});

      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Dados de preenchimento inválidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
        });
      }

      const { ordemTesteId, tipoInspecao, tipoLote, resultado, observacoes } = parseResult.data;
      const setorIdsUnicos = [...new Set(parseResult.data.setorIds)];

      for (const sId of setorIdsUnicos) {
        await resolverEscopoSetoresInspecao(req.user, sId);
      }

      const setoresAtivos = await AppDataSource.getRepository(Setor).find({
        where: { id: In(setorIdsUnicos), ativo: true },
        select: { id: true, nome: true, plantaId: true },
      });
      if (setoresAtivos.length !== setorIdsUnicos.length) {
        return res.status(409).json({
          error: 'Um ou mais setores informados estão inativos ou não existem.',
          code: 'SETOR_INATIVO',
        });
      }
      const nomePorSetor = new Map(setoresAtivos.map((s) => [s.id, s.nome]));

      let transicaoFinalBatch: {
        ordemId: string;
        codigoBarras: string;
        statusAnterior?: OrdemTesteStatus;
        statusNovo?: OrdemTesteStatus;
      } | null = null;

      const inspecoesSalvas = await AppDataSource.transaction(async (transactionalEntityManager) => {
        const ordem = await transactionalEntityManager.getRepository(OrdemTeste).findOne({
          where: { id: ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!ordem) {
          throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }
        assertPlantaAccess(req, ordem.plantaId);
        if (setoresAtivos.some((s) => s.plantaId !== undefined && s.plantaId !== ordem.plantaId)) {
          throw new PlantaScopeError('Um ou mais setores informados pertencem a outra unidade.');
        }
        if (ordem.status === 'AGUARDANDO_MODELAGEM') {
          throw new TrackingDomainError(
            'A ordem aguarda a configuração da Modelagem e não está liberada para inspeção.',
            'MODELAGEM_REQUIRED',
            409,
          );
        }

        let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
        try {
          const rotaEfetiva = await resolveEffectiveOrderRoute(transactionalEntityManager, ordem);
          etapasRota = rotaEfetiva.etapas;
        } catch (error) {
          if (error instanceof RouteIntegrityError) {
            throw new TrackingDomainError(`A ordem não está liberada para inspeção: ${error.message}`, 'ROTA_INVALIDA', 409);
          }
          throw error;
        }

        for (const sId of setorIdsUnicos) {
          if (!await setorPertenceARotaOuCorte(transactionalEntityManager, ordem, sId, etapasRota)) {
            throw new TrackingDomainError(
              `O setor ${nomePorSetor.get(sId) || sId} não pertence à rota efetiva desta ordem.`,
              'ROTA_INVALIDA',
              403,
            );
          }
        }

        if (ordem.permitirAvancoParcial) {
          const rastreamentosIniciados = await transactionalEntityManager.getRepository(Rastreamento)
            .createQueryBuilder('r')
            .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
            .andWhere('r.setorId IN (:...setorIds)', { setorIds: setorIdsUnicos })
            .andWhere('r.tipoLote = :tipoLote', { tipoLote })
            .andWhere('r.dataEntrada IS NOT NULL')
            .select(['r.setorId'])
            .getMany();

          const iniciadosSet = new Set(rastreamentosIniciados.map((r) => r.setorId));
          const naoIniciado = setorIdsUnicos.find((id) => !iniciadosSet.has(id));
          if (naoIniciado) {
            throw new TrackingDomainError(
              `Em ordens de fluxo parcial, o setor ${nomePorSetor.get(naoIniciado) || naoIniciado} precisa ter entrada registrada antes da inspeção.`,
              'SETOR_NAO_INICIADO',
              409,
            );
          }
        }

        const criadas: Inspecao[] = [];
        for (const sId of setorIdsUnicos) {
          const insp = new Inspecao();
          insp.ordemTesteId = ordemTesteId;
          insp.setorId = sId;
          insp.tipoInspecao = tipoInspecao;
          insp.tipoLote = tipoLote;
          insp.resultado = resultado;
          insp.observacoes = observacoes || null;
          insp.inspetorId = req.user!.userId;
          insp.dataInspecao = new Date();

          const saved = await transactionalEntityManager.save(Inspecao, insp);
          criadas.push(saved);

          const rastConcluido = await transactionalEntityManager.findOne(Rastreamento, {
            where: {
              ordemTesteId,
              setorId: sId,
              tipoLote,
              status: RastreamentoStatus.CONCLUIDO,
            },
            order: { dataSaida: 'DESC', id: 'DESC' },
          });
          if (rastConcluido && !rastConcluido.inspecaoSaidaId) {
            rastConcluido.inspecaoSaidaId = saved.id;
            await transactionalEntityManager.save(Rastreamento, rastConcluido);
          }

          if (rastConcluido && tipoLote === TipoLote.LOTE_PRINCIPAL && !transicaoFinalBatch) {
            const transicaoFinal = await trackingStateMachine.avaliarTransicaoAguardandoResultadoFinal({
              ordem,
              setorId: sId,
              tipoLote,
              aguardandoQualidade: false,
              operadorId: req.user!.userId,
              etapasRotaAtiva: etapasRota,
              manager: transactionalEntityManager,
            });
            if (transicaoFinal.transicionou) {
              transicaoFinalBatch = {
                ordemId: ordem.id,
                codigoBarras: ordem.codigoBarras,
                statusAnterior: transicaoFinal.statusAnterior,
                statusNovo: transicaoFinal.statusNovo,
              };
            }
          }

          await registrarAuditoria(transactionalEntityManager, {
            usuarioId: req.user!.userId,
            plantaId: ordem.plantaId,
            ipAddress: req.ip || req.socket.remoteAddress || null,
            acao: 'INSPECAO_REGISTRADA',
            entidadeTipo: 'inspecoes',
            entidadeId: saved.id,
            dadosAnteriores: null,
            dadosNovos: {
              ordemTesteId,
              setorId: sId,
              setorNome: nomePorSetor.get(sId) ?? null,
              tipoInspecao,
              tipoLote,
              resultado,
              liberaProximaEtapa: true,
              observacoes: observacoes || null,
              descricao: `Inspeção em lote (${resultado}) registrada na ordem ${ordem.codigoBarras} — setor ${nomePorSetor.get(sId) || sId}.`,
            },
          });
        }

        return { criadas, ordemPlantaId: ordem.plantaId };
      });

      webSocketService.emit('dashboard:update', {}, inspecoesSalvas.ordemPlantaId);
      webSocketService.emit('rastreamento:atualizado', {
        action: 'inspecao',
        data: { ordemTesteId, plantaId: inspecoesSalvas.ordemPlantaId, setorIds: setorIdsUnicos, tipoLote, resultado },
      }, inspecoesSalvas.ordemPlantaId);
      if (transicaoFinalBatch) {
        const transicao = transicaoFinalBatch as {
          ordemId: string;
          codigoBarras: string;
          statusAnterior?: OrdemTesteStatus;
          statusNovo?: OrdemTesteStatus;
        };
        webSocketService.emit('ordem:status', {
          ordemId: transicao.ordemId,
          codigoBarras: transicao.codigoBarras,
          statusAnterior: transicao.statusAnterior,
          statusNovo: transicao.statusNovo,
          acao: 'CONCLUSAO_ULTIMA_ETAPA',
          usuarioId: req.user!.userId,
          timestamp: new Date().toISOString(),
        }, inspecoesSalvas.ordemPlantaId);
        webSocketService.emit('ordem:atualizada', {
          ordemId: transicao.ordemId,
          codigoBarras: transicao.codigoBarras,
          status: transicao.statusNovo,
        }, inspecoesSalvas.ordemPlantaId);
      }

      return res.status(201).json({
        message: `${inspecoesSalvas.criadas.length} etapa(s) avaliada(s) com sucesso.`,
        inspecoes: inspecoesSalvas.criadas,
      });
    } catch (error: any) {
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[InspecoesController] Erro ao registrar inspeção em lote:');
      return res.status(400).json({
        error: error.message || 'Erro ao registrar inspeções em lote.',
        code: 'INSPECAO_BATCH_FAILED',
      });
    }
  };

  /**
   * GET /api/inspecoes/divergencias
   * Lista todas as divergências ativas
   */
  public getDivergencias = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const scopedPlantaId = resolvePlantaScope(
        req,
        typeof req.query?.plantaId === 'string' ? req.query.plantaId : undefined,
      );
      const querySetorId = typeof req.query?.setorId === 'string' ? req.query.setorId : undefined;
      const escopoSetores = await resolverEscopoSetoresInspecao(req.user, querySetorId);

      if (escopoSetores.setoresPermitidos !== null && escopoSetores.setoresPermitidos.length === 0) {
        return res.json([]);
      }

      const divergenciaRepo = AppDataSource.getRepository(Divergencia);
      const divergencias = await divergenciaRepo.find({
        where: {
          ...(scopedPlantaId ? { ordemTeste: { plantaId: scopedPlantaId } } : {}),
          ...(escopoSetores.setoresPermitidos !== null
            ? { setorId: In(escopoSetores.setoresPermitidos) }
            : {}),
        },
        relations: { inspecao: true, peca: true, setor: true, reportadoPor: true },
        order: { createdAt: 'DESC' },
      });
      return res.json(
        divergencias.map((div) => ({
          ...div,
          reportadoPor: toUsuarioResumoDTO(div.reportadoPor),
        })),
      );
    } catch (error) {
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[InspecoesController] Erro ao buscar divergências:');
      return res.status(500).json({ error: 'Erro ao buscar divergências' });
    }
  };

  /**
   * POST /api/inspecoes/retrabalho
   * Permite registrar manualmente ordens de retrabalho
   */
  public createRetrabalho = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({
          error: 'Usuário não autenticado.',
          code: 'AUTH_UNAUTHENTICATED'
        });
      }

      const validatedBody = res.locals?.validated?.body as CreateRetrabalhoBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : createRetrabalhoBodySchema.safeParse(req.body ?? {});
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Dados inválidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const { inspecaoId, setorDestinoId, descricaoDefeito, responsavelRetrabalhoId } = parseResult.data;

      const inspecaoRepo = AppDataSource.getRepository(Inspecao);
      const inspecao = await inspecaoRepo.findOne({
        where: { id: inspecaoId },
        relations: { ordemTeste: true, setor: true },
      });
      if (!inspecao) {
        return res.status(404).json({ error: 'Inspeção não encontrada.', code: 'INSPECAO_NOT_FOUND' });
      }
      const ordemPlantaId = inspecao.ordemTeste?.plantaId ?? inspecao.setor?.plantaId;
      assertPlantaAccess(req, ordemPlantaId);
      await resolverEscopoSetoresInspecao(req.user, inspecao.setorId);

      const setorDestino = await AppDataSource.getRepository(Setor).findOne({
        where: { id: setorDestinoId, ativo: true },
        select: { id: true, plantaId: true },
      });
      if (!setorDestino) {
        return res.status(404).json({ error: 'Setor de destino não encontrado ou inativo.', code: 'SETOR_NOT_FOUND' });
      }
      if (ordemPlantaId && setorDestino.plantaId !== ordemPlantaId) {
        throw new PlantaScopeError('O setor de destino pertence a outra unidade.');
      }

      // Executa lógica transacional com lock pessimista na OrdemTeste
      const retrabalhoSalvo = await AppDataSource.transaction(async (transactionalEntityManager) => {
        const ot = await transactionalEntityManager.getRepository(OrdemTeste).findOne({
          where: { id: inspecao.ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!ot) {
          throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }

        let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
        try {
          const rotaEfetiva = await resolveEffectiveOrderRoute(transactionalEntityManager, ot);
          etapasRota = rotaEfetiva.etapas;
        } catch (error) {
          if (error instanceof RouteIntegrityError) {
            throw new TrackingDomainError(
              `A ordem não possui rota válida para retrabalho: ${error.message}`,
              'ROTA_INVALIDA',
              409,
            );
          }
          throw error;
        }

        if (!await setorPertenceARotaOuCorte(transactionalEntityManager, ot, setorDestinoId, etapasRota)) {
          throw new TrackingDomainError(
            'O setor de destino do retrabalho não pertence à rota efetiva desta ordem.',
            'ROTA_INVALIDA',
            403,
          );
        }

        const activeRast = await transactionalEntityManager.findOne(Rastreamento, {
          where: {
            ordemTesteId: inspecao.ordemTesteId,
            setorId: inspecao.setorId,
            tipoLote: inspecao.tipoLote,
          },
          order: { id: 'DESC' },
        });

        // Busca a divergência existente ou cria
        const divergenciaRepo = transactionalEntityManager.getRepository(Divergencia);
        let divergencia = await divergenciaRepo.findOne({ where: { inspecaoId } });

        if (!divergencia) {
          let pecaId = activeRast?.pecaId || null;

          if (!pecaId) {
            const firstPeca = await transactionalEntityManager.findOne(Peca, {
              where: { modeloId: ot.modeloId },
            });
            pecaId = firstPeca?.id || null;
          }

          if (!pecaId) {
            throw new TrackingDomainError(
              'Não foi possível identificar uma peça correspondente para associar à divergência.',
              'PECA_OBRIGATORIA_RETRABALHO',
              409,
            );
          }

          divergencia = divergenciaRepo.create({
            ordemTesteId: inspecao.ordemTesteId,
            inspecaoId,
            pecaId,
            setorId: inspecao.setorId,
            reportadoPorId: req.user!.userId,
            descricao: descricaoDefeito,
            tipoDivergencia: 'QUALIDADE',
            gravidade: 'ALTA',
            resolvido: false,
          });
          divergencia = await transactionalEntityManager.save(Divergencia, divergencia);
        }

        const retrabalho = new Retrabalho();
        retrabalho.divergenciaId = divergencia.id;
        retrabalho.ordemTesteId = inspecao.ordemTesteId;
        retrabalho.pecaId = divergencia.pecaId!;
        retrabalho.setorOrigemId = inspecao.setorId;
        retrabalho.setorDestinoId = setorDestinoId;
        retrabalho.responsavelId = responsavelRetrabalhoId || req.user!.userId;
        retrabalho.descricao = descricaoDefeito;
        retrabalho.status = 'PENDENTE';

        const savedRetrabalho = await transactionalEntityManager.save(Retrabalho, retrabalho);

        if (activeRast && activeRast.status === RastreamentoStatus.EM_PROCESSO && activeRast.dataSaida === null) {
          activeRast.status = RastreamentoStatus.EM_RETRABALHO;
          await transactionalEntityManager.save(Rastreamento, activeRast);
        }

        const rastreamentoRepo = transactionalEntityManager.getRepository(Rastreamento);
        await rastreamentoRepo.save(
          rastreamentoRepo.create({
            ordemTesteId: inspecao.ordemTesteId,
            plantaId: ot.plantaId,
            setorId: setorDestinoId,
            pecaId: activeRast?.pecaId ?? null,
            status: RastreamentoStatus.EM_RETRABALHO,
            tipoLote: inspecao.tipoLote,
            dataEntrada: null,
            operadorEntradaId: null,
          }),
        );

        await registrarAuditoria(transactionalEntityManager, {
          usuarioId: req.user!.userId,
          plantaId: ot.plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'RETRABALHO_REGISTRADO',
          entidadeTipo: 'retrabalhos',
          entidadeId: savedRetrabalho.id,
          dadosAnteriores: null,
          dadosNovos: {
            ordemTesteId: inspecao.ordemTesteId,
            setorOrigemId: inspecao.setorId,
            setorDestinoId,
            pecaId: divergencia.pecaId,
            descricao: `Retrabalho cirúrgico aberto: ${descricaoDefeito}`,
          },
        });
        return savedRetrabalho;
      });

      webSocketService.emit('dashboard:update', {}, ordemPlantaId);
      webSocketService.emit('rastreamento:atualizado', {
        action: 'retrabalho',
        data: {
          ordemTesteId: inspecao.ordemTesteId,
          plantaId: ordemPlantaId,
          setorId: setorDestinoId,
          tipoLote: inspecao.tipoLote,
          retrabalhoId: retrabalhoSalvo.id,
        },
      }, ordemPlantaId);
      return res.status(201).json({
        message: 'Retrabalho cirúrgico aberto com sucesso.',
        retrabalho: retrabalhoSalvo
      });

    } catch (error: any) {
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[InspecoesController] Erro ao criar retrabalho:');
      return res.status(500).json({ error: error.message || 'Erro ao criar retrabalho' });
    }
  };
}
