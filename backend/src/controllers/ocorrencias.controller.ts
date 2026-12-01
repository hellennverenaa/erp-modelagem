import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppDataSource } from '../config/database';
import { OcorrenciaProducao, StatusOcorrencia } from '../entities/OcorrenciaProducao';
import { Anexo } from '../entities/Anexo';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Rastreamento } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { Usuario } from '../entities/Usuario';
import { webSocketService } from '../services/websocket.service';
import {
  RouteIntegrityError,
  resolveEffectiveOrderRoute,
  setorPertenceARotaOuCorte,
} from '../services/route-integrity.service';
import { perfilPossuiPermissao, usuarioPodeInterromperSla } from '../services/rbac.service';
import { logger } from '../config/logger';
import {
  CriarOcorrenciaBody,
  criarOcorrenciaBodySchema,
  OcorrenciaIdParam,
  ocorrenciaIdParamSchema,
  ResolverOcorrenciaBody,
  resolverOcorrenciaBodySchema,
} from '../schemas/ocorrencias.schema';

export class OcorrenciasController {
  public createOcorrencia = async (req: Request, res: Response): Promise<Response> => {
    try {
      let operadorId = req.user?.userId;
      if (!operadorId) {
        return res.status(401).json({ error: 'Usuario nao autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const validatedBody = res.locals?.validated?.body as CriarOcorrenciaBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : criarOcorrenciaBodySchema.safeParse(req.body ?? {});
      if (!parseResult.success) {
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
        return res.status(403).json({
          error: 'Sua conta não tem permissão para interromper o SLA.',
          code: 'SLA_PAUSE_PERMISSION_DENIED',
        });
      }

      // Integracao com Seguranca RFID
      if (data.codigoCrachao) {
        const usuarioRepo = AppDataSource.getRepository(Usuario);
        const crachaoNormalizado = Usuario.normalizarCodigoCrachao(data.codigoCrachao);
        
        // Busca híbrida cobrindo todas as possíveis colunas físicas
        const operadorReal = await usuarioRepo.findOne({
          where: [
            { codigoCracha: crachaoNormalizado },
            { rfid: crachaoNormalizado },
            { codigoCrachao: crachaoNormalizado },
            { codigoBarrasCracha: crachaoNormalizado }
          ]
        });
        
        if (!operadorReal) {
          return res.status(404).json({
            error: 'Crachá não cadastrado no sistema.',
            code: 'CRACHA_NAO_ENCONTRADO'
          });
        }
        operadorId = operadorReal.id;
      }

      const otRepo = AppDataSource.getRepository(OrdemTeste);
      const ot = await otRepo.findOneBy({ id: data.ordemTesteId });
      if (!ot) {
        return res.status(404).json({ error: 'Ordem de teste nao localizada.', code: 'ORDEM_NOT_FOUND' });
      }
      if (ot.status === 'AGUARDANDO_MODELAGEM') {
        return res.status(409).json({ error: 'A ordem aguarda a configuração da Modelagem e não pode receber eventos de produção.', code: 'MODELAGEM_REQUIRED' });
      }
      if (req.user?.perfilId && req.user?.plantaId && ot.plantaId !== req.user.plantaId) {
        const acessoTodasPlantas = await perfilPossuiPermissao(req.user.perfilId, 'ACESSAR_TODAS_PLANTAS');
        if (!acessoTodasPlantas) {
          return res.status(403).json({
            error: 'O usuário não tem acesso à planta desta ordem de teste.',
            code: 'PLANTA_FORA_DO_ESCOPO',
          });
        }
      }

      let rastreamentoCreatedAt: Date | null = null;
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
          return res.status(400).json({
            error: 'O rastreamento informado não pertence à ordem de teste e planta desta ocorrência.',
            code: 'RASTREAMENTO_CONTEXTO_INVALIDO',
          });
        }
        rastreamentoCreatedAt = rastreamentoVinculado.createdAt;
      }

      let etapasRota: Awaited<ReturnType<typeof resolveEffectiveOrderRoute>>['etapas'];
      try {
        const rotaEfetiva = await resolveEffectiveOrderRoute(AppDataSource.manager, ot);
        etapasRota = rotaEfetiva.etapas;
      } catch (error) {
        if (error instanceof RouteIntegrityError) return res.status(409).json({ error: `A ordem ainda não pode entrar na produção: ${error.message}`, code: 'ROTA_INVALIDA' });
        throw error;
      }

      const setorRepo = AppDataSource.getRepository(Setor);
      const setor = await setorRepo.findOneBy({ id: data.setorId });
      if (!setor) {
        return res.status(404).json({ error: 'Setor nao localizado.', code: 'SETOR_NOT_FOUND' });
      }
      if (!setor.ativo) {
        return res.status(409).json({ error: 'O setor não está ativo para novos eventos.', code: 'SETOR_INATIVO' });
      }
      if (!await setorPertenceARotaOuCorte(AppDataSource.manager, ot, data.setorId, etapasRota)) {
        return res.status(403).json({
          error: 'O setor informado não pertence à rota efetiva desta ordem.',
          code: 'ROTA_INVALIDA',
        });
      }

      const ocorrencia = new OcorrenciaProducao();
      ocorrencia.ordemTesteId = data.ordemTesteId;
      ocorrencia.rastreamentoId = data.rastreamentoId || null;
      ocorrencia.rastreamentoCreatedAt = rastreamentoCreatedAt;
      ocorrencia.setorId = data.setorId;
      ocorrencia.reportadoPorId = operadorId;
      ocorrencia.titulo = data.titulo;
      ocorrencia.descricao = data.descricao;
      ocorrencia.tipoOcorrencia = data.tipoOcorrencia;
      ocorrencia.gravidade = data.gravidade;
      ocorrencia.interrompeSla = data.interrompeSla;
      ocorrencia.status = StatusOcorrencia.ABERTA;
      ocorrencia.dataOcorrencia = new Date();

      const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
      const ocorrenciaSalva = await ocorrenciaRepo.save(ocorrencia);

      // Emitir evento via WebSocket
      webSocketService.emit('gargalo:update', { action: 'create', data: ocorrenciaSalva });

      return res.status(201).json(ocorrenciaSalva);
    } catch (error: any) {
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[OcorrenciasController] Erro ao criar ocorrencia:');
      return res.status(500).json({ error: 'Erro ao registrar ocorrencia de producao' });
    }
  };

  public getOcorrencias = async (req: Request, res: Response): Promise<Response> => {
    try {
      const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
      const ocorrencias = await ocorrenciaRepo.find({
        relations: {
          ordemTeste: { modelo: true },
          setor: true,
          reportadoPor: true
        },
        order: { dataOcorrencia: 'DESC' }
      });
      return res.json(ocorrencias);
    } catch (error: any) {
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
      const ocorrencia = await ocorrenciaRepo.findOneBy({ id });
      if (!ocorrencia) {
        return res.status(404).json({ error: 'Ocorrencia nao localizada.', code: 'OCORRENCIA_NOT_FOUND' });
      }

      ocorrencia.status = StatusOcorrencia.RESOLVIDA;
      ocorrencia.dataResolucao = new Date();
      ocorrencia.resolvidoPorId = req.user.userId;
      ocorrencia.resolucaoDescricao = resolucaoDescricao || 'Resolvido pelo operador';

      await ocorrenciaRepo.save(ocorrencia);

      // Emitir evento via WebSocket
      webSocketService.emit('gargalo:update', { action: 'resolve', data: ocorrencia });

      return res.json(ocorrencia);
    } catch (error: any) {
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
      const ocorrencia = await ocorrenciaRepo.findOneBy({ id });
      if (!ocorrencia) {
        return res.status(404).json({ error: 'Ocorrencia nao localizada para vincular anexo.', code: 'OCORRENCIA_NOT_FOUND' });
      }

      const anexo = new Anexo();
      anexo.entidadeTipo = 'ocorrencias_producao';
      anexo.entidadeId = id;
      anexo.nomeArquivo = req.file.originalname;
      anexo.caminhoArquivo = `uploads/${req.file.filename}`;
      anexo.tipoMime = req.file.mimetype;
      anexo.tamanhoBytes = req.file.size;
      anexo.uploadedPorId = req.user.userId;

      const anexoRepo = AppDataSource.getRepository(Anexo);
      const anexoSalvo = await anexoRepo.save(anexo);

      // Emitir evento via WebSocket
      webSocketService.emit('gargalo:update', { action: 'upload', data: anexoSalvo });

      return res.status(201).json(anexoSalvo);
    } catch (error: any) {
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
