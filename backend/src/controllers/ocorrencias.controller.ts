import { Request, Response } from 'express';
import { In, IsNull } from 'typeorm';
import { ZodError } from 'zod';
import { AppDataSource } from '../config/database';
import { OcorrenciaProducao, PecaAfetadaOcorrencia, StatusOcorrencia } from '../entities/OcorrenciaProducao';
import { Anexo } from '../entities/Anexo';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Peca } from '../entities/Peca';
import { Rastreamento, RastreamentoStatus } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { Usuario } from '../entities/Usuario';
import { webSocketService } from '../services/websocket.service';
import {
  RouteIntegrityError,
  resolveEffectiveOrderRoute,
  setorPertenceARotaOuCorte,
} from '../services/route-integrity.service';
import {
  getSetorCorteOpcaoEfetiva,
  getSetorCorteOpcaoIdsDaOrdem,
  mapearSubsetoresParaTiposDeSetor,
} from '../services/ordem-pecas.service';
import { unlink } from 'node:fs/promises';
import { usuarioPodeInterromperSla } from '../services/rbac.service';
import {
  assertPlantaAccess,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import { registrarAuditoria } from '../services/auditoria.service';
import { toUsuarioResumoDTO } from '../utils/usuario-dto';
import {
  CriarOcorrenciaBody,
  criarOcorrenciaBodySchema,
  OcorrenciaIdParam,
  ocorrenciaIdParamSchema,
  PecasContextoQuery,
  pecasContextoQuerySchema,
  ResolverOcorrenciaBody,
  resolverOcorrenciaBodySchema,
} from '../schemas/ocorrencias.schema';

async function resolveSubsetorLabelsEfetivos(
  ordem: Pick<OrdemTeste, 'pecasRemanejadas'>,
  pecas: Peca[],
): Promise<Map<string, string>> {
  const labelPorId = new Map<string, string>();
  const faltantes = new Set<string>();

  for (const peca of pecas) {
    if (peca.setorCorteOpcaoId && peca.setorCorteOpcao?.label) {
      labelPorId.set(peca.setorCorteOpcaoId, peca.setorCorteOpcao.label);
    }
    const efetivoId = getSetorCorteOpcaoEfetiva(ordem, peca);
    if (efetivoId && !labelPorId.has(efetivoId)) {
      faltantes.add(efetivoId);
    }
  }

  if (faltantes.size > 0) {
    const opcoes = await AppDataSource.getRepository(ConfigOpcao).find({
      where: { id: In([...faltantes]) },
      select: { id: true, label: true },
    });
    for (const opcao of opcoes) {
      labelPorId.set(opcao.id, opcao.label);
    }
  }

  return labelPorId;
}

export class OcorrenciasController {
  public getPecasContexto = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user?.userId) {
        return res.status(401).json({ error: 'Usuario nao autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const validatedQuery = res.locals?.validated?.query as PecasContextoQuery | undefined;
      const parseResult = validatedQuery
        ? { success: true as const, data: validatedQuery }
        : pecasContextoQuerySchema.safeParse(req.query ?? {});
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Parametros invalidos para consulta de pecas.',
          code: 'VALIDATION_ERROR',
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'query',
            mensagem: issue.message,
          })),
        });
      }

      const { ordemTesteId, setorId } = parseResult.data;

      const ot = await AppDataSource.getRepository(OrdemTeste).findOne({
        where: { id: ordemTesteId },
        select: { id: true, modeloId: true, plantaId: true, pecasRemanejadas: true, status: true },
      });
      if (!ot) {
        return res.status(404).json({ error: 'Ordem de teste nao localizada.', code: 'ORDEM_NOT_FOUND' });
      }
      assertPlantaAccess(req, ot.plantaId, 'O usuário não tem acesso à planta desta ordem de teste.');

      const setor = await AppDataSource.getRepository(Setor).findOne({
        where: { id: setorId },
        select: { id: true, plantaId: true, nome: true, tipoOpcaoId: true, ativo: true },
      });
      if (!setor) {
        return res.status(404).json({ error: 'Setor nao localizado.', code: 'SETOR_NOT_FOUND' });
      }
      assertPlantaAccess(req, setor.plantaId, 'O setor informado pertence a outra unidade.');
      if (setor.plantaId !== ot.plantaId) {
        throw new PlantaScopeError('O setor informado não pertence à mesma unidade da ordem de teste.');
      }

      const [pecas, tipoSetor] = await Promise.all([
        AppDataSource.getRepository(Peca).find({
          where: { modeloId: ot.modeloId },
          relations: { catalogoPeca: true, setorCorteOpcao: true },
          order: { nome: 'ASC' },
        }),
        setor.tipoOpcaoId
          ? AppDataSource.getRepository(ConfigOpcao).findOne({
              where: { id: setor.tipoOpcaoId },
              select: { id: true, valor: true },
            })
          : Promise.resolve(null),
      ]);

      const isSetorCorte = Boolean(tipoSetor?.valor && tipoSetor.valor.trim().toUpperCase().startsWith('CORTE_'));
      let pecasFiltradas = pecas;

      if (isSetorCorte && pecas.length > 0) {
        const subsetorIds = getSetorCorteOpcaoIdsDaOrdem(ot, pecas);
        const idsPorSubsetor = await mapearSubsetoresParaTiposDeSetor(AppDataSource.manager, subsetorIds);
        pecasFiltradas = pecas.filter((peca) => {
          const subsetorEfetivo = getSetorCorteOpcaoEfetiva(ot, peca);
          return Boolean(subsetorEfetivo && idsPorSubsetor.get(subsetorEfetivo) === setor.tipoOpcaoId);
        });
      }

      const labelsEfetivos = await resolveSubsetorLabelsEfetivos(ot, pecasFiltradas);

      return res.json({
        ordemTesteId: ot.id,
        setorId: setor.id,
        setorNome: setor.nome,
        filtradoPorSetorCorte: isSetorCorte,
        pecas: pecasFiltradas.map((peca) => {
          const subsetorEfetivo = getSetorCorteOpcaoEfetiva(ot, peca);
          return {
            id: peca.id,
            nome: peca.nome,
            numero: peca.catalogoPeca?.numero ?? null,
            setorCorteLabel: (subsetorEfetivo ? labelsEfetivos.get(subsetorEfetivo) : null) ?? peca.setorCorteOpcao?.label ?? null,
          };
        }),
      });
    } catch (error: unknown) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[OcorrenciasController] Erro ao buscar pecas de contexto:');
      return res.status(500).json({ error: 'Erro ao buscar peças do contexto da ocorrência' });
    }
  };
  public createOcorrencia = async (req: Request, res: Response): Promise<Response> => {
    const limparArquivoUpload = async () => {
      if (req.file?.path) {
        await unlink(req.file.path).catch(() => undefined);
      }
    };

    try {
      let operadorId = req.user?.userId;
      if (!operadorId) {
        await limparArquivoUpload();
        return res.status(401).json({ error: 'Usuario nao autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const validatedBody = res.locals?.validated?.body as CriarOcorrenciaBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : criarOcorrenciaBodySchema.safeParse(req.body ?? {});
      if (!parseResult.success) {
        await limparArquivoUpload();
        return res.status(400).json({
          error: 'Dados de ocorrencia invalidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const data = parseResult.data;

      // A autorização usa a conta autenticada, antes de qualquer identificação por crachá.
      if (data.interrompeSla && !await usuarioPodeInterromperSla(
        req.user!.userId,
        req.user!.usuario || '',
        req.user!.perfilNome,
      )) {
        await limparArquivoUpload();
        return res.status(403).json({
          error: 'Sua conta não tem permissão para interromper o SLA.',
          code: 'SLA_PAUSE_PERMISSION_DENIED',
        });
      }

      const otRepo = AppDataSource.getRepository(OrdemTeste);
      const ot = await otRepo.findOneBy({ id: data.ordemTesteId });
      if (!ot) {
        await limparArquivoUpload();
        return res.status(404).json({ error: 'Ordem de teste nao localizada.', code: 'ORDEM_NOT_FOUND' });
      }
      if (ot.status === 'AGUARDANDO_MODELAGEM') {
        await limparArquivoUpload();
        return res.status(409).json({ error: 'A ordem aguarda a configuração da Modelagem e não pode receber eventos de produção.', code: 'MODELAGEM_REQUIRED' });
      }
      assertPlantaAccess(req, ot.plantaId, 'O usuário não tem acesso à planta desta ordem de teste.');

      // Integracao com Seguranca RFID (com isolamento estrito de planta e usuário ativo)
      if (data.codigoCrachao) {
        const usuarioRepo = AppDataSource.getRepository(Usuario);
        const crachaoNormalizado = Usuario.normalizarCodigoCrachao(data.codigoCrachao);

        const operadorReal = await usuarioRepo.findOne({
          where: [
            { codigoCracha: crachaoNormalizado, ativo: true },
            { rfid: crachaoNormalizado, ativo: true },
            { codigoCrachao: crachaoNormalizado, ativo: true },
            { codigoBarrasCracha: crachaoNormalizado, ativo: true },
          ],
          select: { id: true, plantaId: true, ativo: true },
        });

        if (!operadorReal || operadorReal.ativo === false) {
          await limparArquivoUpload();
          return res.status(404).json({
            error: 'Crachá não cadastrado ou operador inativo no sistema.',
            code: 'CRACHA_NAO_ENCONTRADO',
          });
        }
        if (operadorReal.plantaId !== ot.plantaId) {
          await limparArquivoUpload();
          throw new PlantaScopeError('O crachá informado pertence a um operador de outra unidade.');
        }
        operadorId = operadorReal.id;
      }

      let rastreamentoIdEfetivo: string | null = data.rastreamentoId || null;
      let rastreamentoCreatedAtResposta: Date | null = null;
      if (data.rastreamentoId) {
        const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);
        const rastreamentoVinculado = await rastreamentoRepo.findOne({
          where: {
            id: data.rastreamentoId,
            ordemTesteId: ot.id,
            plantaId: ot.plantaId,
          },
          select: { id: true, createdAt: true },
        });
        if (!rastreamentoVinculado) {
          await limparArquivoUpload();
          return res.status(400).json({
            error: 'O rastreamento informado não pertence à ordem de teste e planta desta ocorrência.',
            code: 'RASTREAMENTO_CONTEXTO_INVALIDO',
          });
        }
        rastreamentoCreatedAtResposta = rastreamentoVinculado.createdAt;
      } else if (data.interrompeSla) {
        const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);
        const rastreamentoAtivo = await rastreamentoRepo.findOne({
          where: {
            ordemTesteId: ot.id,
            setorId: data.setorId,
            plantaId: ot.plantaId,
            dataSaida: IsNull(),
            status: In([RastreamentoStatus.EM_PROCESSO, RastreamentoStatus.EM_RETRABALHO]),
          },
          order: { createdAt: 'DESC' },
          select: { id: true, createdAt: true },
        });
        if (rastreamentoAtivo) {
          rastreamentoIdEfetivo = rastreamentoAtivo.id;
          rastreamentoCreatedAtResposta = rastreamentoAtivo.createdAt;
        }
      }

      let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
      try {
        const rotaEfetiva = await resolveEffectiveOrderRoute(AppDataSource.manager, ot);
        etapasRota = rotaEfetiva.etapas;
      } catch (error) {
        if (error instanceof RouteIntegrityError) {
          await limparArquivoUpload();
          return res.status(409).json({ error: `A ordem ainda não pode entrar na produção: ${error.message}`, code: 'ROTA_INVALIDA' });
        }
        throw error;
      }

      const setorRepo = AppDataSource.getRepository(Setor);
      const setor = await setorRepo.findOneBy({ id: data.setorId });
      if (!setor) {
        await limparArquivoUpload();
        return res.status(404).json({ error: 'Setor nao localizado.', code: 'SETOR_NOT_FOUND' });
      }
      if (!setor.ativo) {
        await limparArquivoUpload();
        return res.status(409).json({ error: 'O setor não está ativo para novos eventos.', code: 'SETOR_INATIVO' });
      }
      assertPlantaAccess(req, setor.plantaId, 'O setor informado pertence a outra unidade.');
      if (setor.plantaId !== ot.plantaId) {
        throw new PlantaScopeError('O setor informado não pertence à mesma unidade da ordem de teste.');
      }
      if (!await setorPertenceARotaOuCorte(AppDataSource.manager, ot, data.setorId, etapasRota)) {
        await limparArquivoUpload();
        return res.status(403).json({
          error: 'O setor informado não pertence à rota efetiva desta ordem.',
          code: 'ROTA_INVALIDA',
        });
      }

      const pecasIds = [...new Set(data.pecasAfetadasIds ?? [])];
      let pecasAfetadas: PecaAfetadaOcorrencia[] = [];
      if (pecasIds.length > 0) {
        const pecasEncontradas = await AppDataSource.getRepository(Peca).find({
          where: { id: In(pecasIds), modeloId: ot.modeloId },
          relations: { catalogoPeca: true, setorCorteOpcao: true },
          order: { nome: 'ASC' },
        });
        if (pecasEncontradas.length !== pecasIds.length) {
          await limparArquivoUpload();
          return res.status(400).json({
            error: 'Uma ou mais peças informadas não pertencem ao modelo desta ordem.',
            code: 'PECA_CONTEXTO_INVALIDA',
          });
        }
        const labelsEfetivos = await resolveSubsetorLabelsEfetivos(ot, pecasEncontradas);
        pecasAfetadas = pecasEncontradas.map((peca) => {
          const subsetorEfetivo = getSetorCorteOpcaoEfetiva(ot, peca);
          return {
            id: peca.id,
            nome: peca.nome,
            numero: peca.catalogoPeca?.numero ?? null,
            setorCorte: (subsetorEfetivo ? labelsEfetivos.get(subsetorEfetivo) : null) ?? peca.setorCorteOpcao?.label ?? null,
          };
        });
      }

      const ocorrencia = new OcorrenciaProducao();
      ocorrencia.ordemTesteId = data.ordemTesteId;
      ocorrencia.rastreamentoId = rastreamentoIdEfetivo;
      // O trigger preenche o timestamp exato do PostgreSQL para compor a FK.
      ocorrencia.rastreamentoCreatedAt = null;
      ocorrencia.setorId = data.setorId;
      ocorrencia.reportadoPorId = operadorId;
      ocorrencia.titulo = data.titulo;
      ocorrencia.descricao = data.descricao;
      ocorrencia.tipoOcorrencia = data.tipoOcorrencia;
      ocorrencia.gravidade = data.gravidade;
      ocorrencia.interrompeSla = data.interrompeSla;
      ocorrencia.pecasAfetadas = pecasAfetadas;
      ocorrencia.status = StatusOcorrencia.ABERTA;
      ocorrencia.dataOcorrencia = new Date();

      const { ocorrenciaSalva, anexoSalvo } = await AppDataSource.transaction(async (manager) => {
        const salva = await manager.getRepository(OcorrenciaProducao).save(ocorrencia);
        let anexoCriado: Anexo | null = null;
        if (req.file) {
          const anexo = new Anexo();
          anexo.entidadeTipo = 'ocorrencias_producao';
          anexo.entidadeId = salva.id;
          anexo.plantaId = ot.plantaId ?? null;
          anexo.nomeArquivo = req.file.originalname;
          anexo.caminhoArquivo = `uploads/${req.file.filename}`;
          anexo.tipoMime = req.file.mimetype;
          anexo.tamanhoBytes = req.file.size;
          anexo.uploadedPorId = operadorId!;
          anexoCriado = await manager.getRepository(Anexo).save(anexo);
        }

        await registrarAuditoria(manager, {
          usuarioId: operadorId ?? null,
          plantaId: ot.plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'OCORRENCIA_REGISTRADA',
          entidadeTipo: 'ocorrencias_producao',
          entidadeId: salva.id,
          dadosAnteriores: null,
          dadosNovos: {
            ordemTesteId: salva.ordemTesteId,
            setorId: salva.setorId,
            rastreamentoId: salva.rastreamentoId,
            titulo: salva.titulo,
            tipoOcorrencia: salva.tipoOcorrencia,
            gravidade: salva.gravidade,
            interrompeSla: salva.interrompeSla,
            pecasAfetadas: salva.pecasAfetadas,
            evidenciaUrl: anexoCriado?.caminhoArquivo ?? null,
            anexoId: anexoCriado?.id ?? null,
            descricao: `Ocorrência "${salva.titulo}" registrada na ordem ${ot.codigoBarras}.`,
          },
        });
        return { ocorrenciaSalva: salva, anexoSalvo: anexoCriado };
      });

      // Mantém o valor no payload HTTP; no INSERT o trigger escreve a precisão exata no banco.
      ocorrenciaSalva.rastreamentoCreatedAt = rastreamentoCreatedAtResposta;

      // Emitir eventos via WebSocket isolados por planta
      webSocketService.emit('gargalo:update', { action: 'create', data: ocorrenciaSalva }, ot.plantaId);
      webSocketService.emit(
        'dashboard:update',
        { action: 'ocorrencia:criada', ocorrenciaId: ocorrenciaSalva.id, ordemTesteId: ot.id },
        ot.plantaId,
      );
      webSocketService.emit(
        'ordem:atualizada',
        { ordemTesteId: ot.id, acao: 'OCORRENCIA_REGISTRADA', ocorrenciaId: ocorrenciaSalva.id },
        ot.plantaId,
      );

      return res.status(201).json({
        ...ocorrenciaSalva,
        evidenciaUrl: anexoSalvo?.caminhoArquivo ?? null,
        anexo: anexoSalvo ?? null,
      });
    } catch (error: any) {
      await limparArquivoUpload();
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[OcorrenciasController] Erro ao criar ocorrencia:');
      return res.status(500).json({ error: 'Erro ao registrar ocorrencia de producao' });
    }
  };

  public getOcorrencias = async (req: Request, res: Response): Promise<Response> => {
    try {
      const scopedPlantaId = resolvePlantaScope(
        req,
        typeof req.query?.plantaId === 'string' ? req.query.plantaId : undefined,
      );
      const rawPage = req.query?.page;
      const rawLimit = req.query?.limit;
      const isPaginated = true;
      const page = Math.max(1, Number(rawPage) || 1);
      const limit = Math.min(200, Math.max(1, Number(rawLimit) || 100));

      const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
      const whereClause = scopedPlantaId ? { ordemTeste: { plantaId: scopedPlantaId } } : undefined;

      if (isPaginated) {
        const [ocorrencias, total] = await ocorrenciaRepo.findAndCount({
          where: whereClause,
          relations: {
            ordemTeste: { modelo: true },
            setor: true,
            reportadoPor: true,
          },
          order: { dataOcorrencia: 'DESC' },
          skip: (page - 1) * limit,
          take: limit,
        });
        res.setHeader('X-Total-Count', total);
        return res.json({
          data: ocorrencias.map((oc) => ({
            ...oc,
            reportadoPor: toUsuarioResumoDTO(oc.reportadoPor),
          })),
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        });
      }

      const ocorrencias = await ocorrenciaRepo.find({
        where: whereClause,
        relations: {
          ordemTeste: { modelo: true },
          setor: true,
          reportadoPor: true
        },
        order: { dataOcorrencia: 'DESC' }
      });
      res.setHeader('X-Total-Count', ocorrencias.length);
      return res.json(
        ocorrencias.map((oc) => ({
          ...oc,
          reportadoPor: toUsuarioResumoDTO(oc.reportadoPor),
        })),
      );
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[OcorrenciasController] Erro ao buscar ocorrencias:');
      return res.status(500).json({ error: 'Erro ao buscar ocorrencias' });
    }
  };

  public resolverOcorrencia = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuario nao autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const { id } =
        (res.locals?.validated?.params as OcorrenciaIdParam | undefined) ??
        ocorrenciaIdParamSchema.parse(req.params ?? {});
      const { resolucaoDescricao } =
        (res.locals?.validated?.body as ResolverOcorrenciaBody | undefined) ??
        resolverOcorrenciaBodySchema.parse(req.body ?? {});

      const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
      const ocorrencia = await ocorrenciaRepo.findOne({
        where: { id },
        relations: { ordemTeste: true, setor: true },
      });
      if (!ocorrencia) {
        return res.status(404).json({ error: 'Ocorrencia nao localizada.', code: 'OCORRENCIA_NOT_FOUND' });
      }
      assertPlantaAccess(req, ocorrencia.ordemTeste?.plantaId ?? ocorrencia.setor?.plantaId);

      ocorrencia.status = StatusOcorrencia.RESOLVIDA;
      ocorrencia.dataResolucao = new Date();
      ocorrencia.resolvidoPorId = req.user.userId;
      ocorrencia.resolucaoDescricao = resolucaoDescricao || 'Resolvido pelo operador';

      const plantaIdOcorrencia = ocorrencia.ordemTeste?.plantaId ?? ocorrencia.setor?.plantaId ?? null;
      await AppDataSource.transaction(async (manager) => {
        await manager.getRepository(OcorrenciaProducao).save(ocorrencia);
        await registrarAuditoria(manager, {
          usuarioId: req.user!.userId,
          plantaId: plantaIdOcorrencia,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          acao: 'OCORRENCIA_RESOLVIDA',
          entidadeTipo: 'ocorrencias_producao',
          entidadeId: ocorrencia.id,
          dadosAnteriores: { status: StatusOcorrencia.ABERTA },
          dadosNovos: {
            status: StatusOcorrencia.RESOLVIDA,
            resolucaoDescricao: ocorrencia.resolucaoDescricao,
            descricao: `Ocorrência "${ocorrencia.titulo}" resolvida.`,
          },
        });
      });

      // Emitir eventos via WebSocket isolados por planta
      webSocketService.emit('gargalo:update', { action: 'resolve', data: ocorrencia }, plantaIdOcorrencia ?? undefined);
      if (plantaIdOcorrencia) {
        webSocketService.emit(
          'dashboard:update',
          { action: 'ocorrencia:resolvida', ocorrenciaId: ocorrencia.id, ordemTesteId: ocorrencia.ordemTesteId },
          plantaIdOcorrencia,
        );
        webSocketService.emit(
          'ordem:atualizada',
          { ordemTesteId: ocorrencia.ordemTesteId, acao: 'OCORRENCIA_RESOLVIDA', ocorrenciaId: ocorrencia.id },
          plantaIdOcorrencia,
        );
      }

      return res.json(ocorrencia);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[OcorrenciasController] Erro ao resolver ocorrencia:');
      return res.status(500).json({ error: 'Erro ao resolver ocorrencia' });
    }
  };

  public uploadAnexo = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuario nao autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const { id } =
        (res.locals?.validated?.params as OcorrenciaIdParam | undefined) ??
        ocorrenciaIdParamSchema.parse(req.params ?? {});
      if (!req.file) {
        return res.status(400).json({ error: 'Nenhum arquivo enviado.', code: 'FILE_MISSING' });
      }

      const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
      const ocorrencia = await ocorrenciaRepo.findOne({
        where: { id },
        relations: { ordemTeste: true, setor: true },
      });
      if (!ocorrencia) {
        return res.status(404).json({ error: 'Ocorrencia nao localizada para vincular anexo.', code: 'OCORRENCIA_NOT_FOUND' });
      }
      const plantaIdAnexo = ocorrencia.ordemTeste?.plantaId ?? ocorrencia.setor?.plantaId ?? undefined;
      assertPlantaAccess(req, plantaIdAnexo);

      const anexo = new Anexo();
      anexo.entidadeTipo = 'ocorrencias_producao';
      anexo.entidadeId = id;
      anexo.plantaId = plantaIdAnexo ?? null;
      anexo.nomeArquivo = req.file.originalname;
      anexo.caminhoArquivo = `uploads/${req.file.filename}`;
      anexo.tipoMime = req.file.mimetype;
      anexo.tamanhoBytes = req.file.size;
      anexo.uploadedPorId = req.user.userId;

      const anexoRepo = AppDataSource.getRepository(Anexo);
      const anexoSalvo = await anexoRepo.save(anexo);

      // Emitir eventos via WebSocket isolados por planta
      webSocketService.emit('gargalo:update', { action: 'upload', data: anexoSalvo }, plantaIdAnexo);
      if (plantaIdAnexo) {
        webSocketService.emit(
          'dashboard:update',
          { action: 'ocorrencia:anexo', ocorrenciaId: ocorrencia.id, ordemTesteId: ocorrencia.ordemTesteId },
          plantaIdAnexo,
        );
        webSocketService.emit(
          'ordem:atualizada',
          { ordemTesteId: ocorrencia.ordemTesteId, acao: 'OCORRENCIA_ANEXO', ocorrenciaId: ocorrencia.id },
          plantaIdAnexo,
        );
      }

      return res.status(201).json(anexoSalvo);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        if (req.file?.path) {
          await unlink(req.file.path).catch(() => undefined);
        }
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'params',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[OcorrenciasController] Erro ao fazer upload de anexo:');
      return res.status(500).json({ error: 'Erro ao realizar upload de foto' });
    }
  };
}
