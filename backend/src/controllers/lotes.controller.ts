import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { perfilPossuiPermissao } from '../services/rbac.service';
import {
  assertPlantaAccess,
  isMultiPlantaAdmin,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';
import { finalizarNovoTeste, NovoTesteServiceError } from '../services/novo-teste.service';
import { RouteIntegrityError } from '../services/route-integrity.service';
import { FinalizarNovoTesteInput, finalizarNovoTesteSchema } from '../schemas/novo-teste.schema';
import { ModelPiecesError } from '../services/model-pieces.service';
import { TicketService, TicketServiceError } from '../services/ticket.service';
import { loteQueryService, LoteQueryError } from '../services/lote-query.service';
import { loteCommandService, LoteCommandError } from '../services/lote-command.service';
import { aprovacaoFinalService } from '../services/aprovacao-final.service';
import { TrackingDomainError } from '../services/tracking-state-machine.service';
import { logger } from '../config/logger';
import {
  CodigoBarrasTicketParam,
  codigoBarrasTicketParamSchema,
  CreateLoteBody,
  createLoteBodySchema,
  CriarOrdemPcpBody,
  criarOrdemPcpBodySchema,
  FinalizarModelagemBody,
  finalizarModelagemBodySchema,
  ListarLotesQuery,
  listarLotesQuerySchema,
  ListarLotesRastreamentoTvQuery,
  listarLotesRastreamentoTvQuerySchema,
  LoteIdParam,
  loteIdParamSchema,
  SalvarConfiguracaoPecasBody,
  salvarConfiguracaoPecasBodySchema,
  UpdateLoteBody,
  updateLoteBodySchema,
  UpdateManutencaoBody,
  updateManutencaoBodySchema,
  VereditoFinalBody,
  vereditoFinalBodySchema,
} from '../schemas/lotes.schema';

function responderErroValidacao(res: Response, error: ZodError, fallbackField: string): Response {
  return res.status(400).json({
    error: 'Dados de entrada inválidos.',
    code: 'VALIDATION_ERROR',
    detalhes: error.issues.map((issue) => ({
      campo: issue.path.join('.') || fallbackField,
      mensagem: issue.message,
    })),
  });
}

function possuiAcessoTodasPlantas(req: Request): Promise<boolean> {
  return Promise.resolve(isMultiPlantaAdmin(req.user));
}

export class LotesController {
  public criarOrdemPcp = async (req: Request, res: Response): Promise<Response> => {
    if (!req.user) return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });

    const validatedBody = res.locals?.validated?.body as CriarOrdemPcpBody | undefined;
    const parsed = validatedBody
      ? { success: true as const, data: validatedBody }
      : criarOrdemPcpBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos para criar a ordem.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
        detalhes: parsed.error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'body',
          mensagem: issue.message,
        })),
      });
    }

    try {
      if (parsed.data.plantaId) {
        assertPlantaAccess(req, parsed.data.plantaId, 'Não é permitido criar uma ordem em outra planta.');
      }
      const plantaId = resolvePlantaScope(req, parsed.data.plantaId ?? null);
      if (!plantaId) {
        return res.status(400).json({
          error: 'Informe a planta de destino para criar a ordem.',
          code: 'PLANTA_OBRIGATORIA',
        });
      }
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const ordem = await loteCommandService.criarOrdemPcp(
        { ...parsed.data, plantaId },
        {
          userId: req.user.userId,
          perfilId: req.user.perfilId,
          plantaId: req.user.plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
        acessoTodasPlantas,
      );
      return res.status(201).json({ message: 'Ordem criada e enviada para a fila da Modelagem.', ordem, lote: ordem });
    } catch (error: any) {
      if (error instanceof LoteCommandError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code, ...('extra' in error && error.extra ? error.extra : {}) });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao criar ordem do PCP:');
      return res.status(500).json({ error: 'Erro ao criar a ordem do PCP.', code: 'PCP_ORDER_CREATE_FAILED' });
    }
  };

  public salvarConfiguracaoPecasModelagem = async (req: Request, res: Response): Promise<Response> => {
    const validatedParams = res.locals?.validated?.params as LoteIdParam | undefined;
    const idParsed = validatedParams
      ? { success: true as const, data: validatedParams }
      : loteIdParamSchema.safeParse(req.params ?? {});

    const validatedBody = res.locals?.validated?.body as SalvarConfiguracaoPecasBody | undefined;
    const parsed = validatedBody
      ? { success: true as const, data: validatedBody }
      : salvarConfiguracaoPecasBodySchema.safeParse(req.body ?? {});

    if (!idParsed.success || !parsed.success) {
      return res.status(400).json({
        error: 'Informe peças, sub-setores e decisão de Caixa Teste válidos.',
        code: 'VALIDATION_ERROR',
        details: parsed.success ? undefined : parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const scopedPlantaId = resolvePlantaScope(req);
      const result = await loteCommandService.salvarConfiguracaoPecasModelagem(
        idParsed.data.id,
        parsed.data,
        scopedPlantaId ?? undefined,
        acessoTodasPlantas,
        {
          usuarioId: req.user?.userId ?? null,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.json({ message: 'Peças e decisão de Caixa Teste salvas.', ordem: result.ordem, pecas: result.pecas, totalPecas: result.pecas.length });
    } catch (error: any) {
      if (error instanceof ModelPiecesError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof LoteCommandError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao salvar configuração de peças da Modelagem:');
      return res.status(500).json({ error: 'Erro ao salvar as peças da Modelagem.', code: 'MODELAGEM_PIECES_SAVE_FAILED' });
    }
  };

  public finalizarConfiguracaoModelagem = async (req: Request, res: Response): Promise<Response> => {
    const validatedParams = res.locals?.validated?.params as LoteIdParam | undefined;
    const idParsed = validatedParams
      ? { success: true as const, data: validatedParams }
      : loteIdParamSchema.safeParse(req.params ?? {});

    const validatedBody = res.locals?.validated?.body as FinalizarModelagemBody | undefined;
    const parsed = validatedBody
      ? { success: true as const, data: validatedBody }
      : finalizarModelagemBodySchema.safeParse(req.body ?? {});

    if (!idParsed.success || !parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos para finalizar a configuração da Modelagem.',
        code: 'VALIDATION_ERROR',
        detalhes: [
          ...(idParsed.success ? [] : idParsed.error.issues),
          ...(parsed.success ? [] : parsed.error.issues),
        ].map((issue) => ({
          campo: issue.path.join('.') || 'body',
          mensagem: issue.message,
        })),
      });
    }

    try {
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const scopedPlantaId = resolvePlantaScope(req);
      const ordem = await loteCommandService.finalizarConfiguracaoModelagem(
        idParsed.data.id,
        parsed.data,
        scopedPlantaId ?? undefined,
        acessoTodasPlantas,
        {
          usuarioId: req.user?.userId ?? null,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.json({ message: 'Modelagem concluída. A ordem foi liberada para produção.', ordem });
    } catch (error: any) {
      if (error instanceof RouteIntegrityError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof LoteCommandError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao finalizar configuração da Modelagem:');
      return res.status(500).json({ error: 'Erro ao finalizar a configuração da Modelagem.', code: 'MODELAGEM_FINALIZE_FAILED' });
    }
  };

  public getLotes = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as ListarLotesQuery | undefined) ??
        listarLotesQuerySchema.parse(req.query ?? {});
      const acessoTodasPlantas = isMultiPlantaAdmin(req.user);
      const plantaUsuarioId = resolvePlantaScope(req, query.plantaId);
      const page = query.page;
      const limit = query.limit;
      const status = query.status;
      const ativosOnly = Boolean(query.ativosOnly);
      const q = query.q;

      const { lotes, total } = await loteQueryService.listarLotes({
        acessoTodasPlantas,
        plantaUsuarioId,
        page,
        limit,
        status,
        ativosOnly,
        q,
      });

      res.setHeader('X-Total-Count', total);

      if (page !== undefined || limit !== undefined) {
        const take = limit || 20;
        return res.json({
          data: lotes,
          total,
          page: page || 1,
          limit: take,
          totalPages: Math.ceil(total / take),
        });
      }

      return res.json(lotes);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      if (error instanceof LoteQueryError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao buscar ordens de teste:');
      return res.status(500).json({ error: 'Erro ao listar ordens de teste' });
    }
  };

  public getLotesRastreamentoTv = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as ListarLotesRastreamentoTvQuery | undefined) ??
        listarLotesRastreamentoTvQuerySchema.parse(req.query ?? {});
      const acessoTodasPlantas = isMultiPlantaAdmin(req.user);
      const plantaUsuarioId = resolvePlantaScope(req, query.plantaId);

      const resultado = await loteQueryService.listarLotesRastreamentoTv({
        acessoTodasPlantas,
        plantaUsuarioId,
        page: query.page,
        limit: query.limit,
        ordemTesteId: query.ordemTesteId,
      });

      res.setHeader('X-Total-Count', resultado.total);
      return res.json(resultado);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      if (error instanceof LoteQueryError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController.getLotesRastreamentoTv] Erro:');
      return res.status(500).json({ error: 'Erro ao carregar ordens para rastreamento' });
    }
  };

  public getLoteById = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const resultado = await loteQueryService.buscarLotePorId({
        id,
        acessoTodasPlantas,
        plantaUsuarioId: req.user?.plantaId,
      });
      return res.json(resultado);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof LoteQueryError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao buscar ordem de teste:');
      return res.status(500).json({ error: 'Erro ao buscar ordem de teste' });
    }
  };

  public getTicketsSetor = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const resultado = await TicketService.obterTicketsOrdem(id, req.user?.plantaId, acessoTodasPlantas);
      return res.json(resultado);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof TicketServiceError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao buscar tickets por setor:');
      return res.status(500).json({ error: 'Erro ao buscar tickets por setor.' });
    }
  };

  public getTicketSetorPorCodigo = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { codigoBarras } =
        (res.locals?.validated?.params as CodigoBarrasTicketParam | undefined) ??
        codigoBarrasTicketParamSchema.parse(req.params ?? {});
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const resultado = await TicketService.obterTicketPorCodigo(codigoBarras, req.user?.plantaId, acessoTodasPlantas);
      return res.json({ ticket: resultado });
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof TicketServiceError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao resolver ticket por código:');
      return res.status(500).json({ error: 'Erro ao localizar o ticket de setor.' });
    }
  };

  public finalizarWizard = async (req: Request, res: Response): Promise<Response> => {
    if (!req.user) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
    }

    const validatedBody = res.locals?.validated?.body as FinalizarNovoTesteInput | undefined;
    const parseResult = validatedBody
      ? { success: true as const, data: validatedBody }
      : finalizarNovoTesteSchema.safeParse(req.body ?? {});
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados inválidos para finalizar o novo teste.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
        detalhes: parseResult.error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'body',
          mensagem: issue.message,
        })),
      });
    }

    const { plantaId } = parseResult.data.ordem;
    try {
      assertPlantaAccess(req, plantaId, 'Não é permitido criar uma ordem em outra planta.');
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      throw error;
    }

    try {
      const resultado = await finalizarNovoTeste(
        parseResult.data,
        req.user.userId,
        req.ip || req.socket.remoteAddress || null,
      );
      return res.status(201).json({
        message: 'Novo teste finalizado com sucesso.',
        modelo: resultado.modelo,
        lote: resultado.ordem,
        totalPecas: resultado.totalPecas,
        totalEtapasRota: resultado.totalEtapasRota,
      });
    } catch (error) {
      if (error instanceof RouteIntegrityError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof NovoTesteServiceError) {
        return res.status(error.status).json({
          error: error.message,
          code: error.code,
          ...(error.details ? { details: error.details } : {}),
        });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao finalizar wizard:');
      return res.status(500).json({
        error: 'Erro ao finalizar o novo teste. Nenhuma etapa foi confirmada.',
        code: 'NEW_TEST_FINALIZATION_FAILED',
      });
    }
  };

  public createLote = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const validatedBody = res.locals?.validated?.body as CreateLoteBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : createLoteBodySchema.safeParse(req.body ?? {});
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

      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const savedLote = await loteCommandService.criarLote({
        ...parseResult.data,
        userId: req.user.userId,
        plantaUsuarioId: req.user.plantaId,
        acessoTodasPlantas,
      });

      return res.status(201).json({
        message: 'Ordem de teste criada com sucesso.',
        lote: savedLote,
      });
    } catch (error: any) {
      if (error instanceof LoteCommandError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code, ...('extra' in error && error.extra ? error.extra : {}) });
      }
      if (error instanceof RouteIntegrityError) {
        return res.status(400).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao criar ordem de teste:');
      return res.status(400).json({ error: error.message || 'Erro ao criar ordem de teste.', code: 'LOTE_CREATE_FAILED' });
    }
  };

  public updateLote = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});

      const validatedBody = res.locals?.validated?.body as UpdateLoteBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : updateLoteBodySchema.safeParse(req.body ?? {});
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

      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const lote = await loteCommandService.atualizarLote({
        id,
        acessoTodasPlantas,
        plantaUsuarioId: req.user?.plantaId,
        ...parseResult.data,
      });

      return res.json({ message: 'Ordem de teste atualizada com sucesso.', lote });
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof LoteCommandError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController] Erro ao atualizar ordem de teste:');
      return res.status(400).json({ error: error.message || 'Erro ao atualizar ordem de teste.', code: 'LOTE_UPDATE_FAILED' });
    }
  };

  public updateManutencao = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});

      const validatedBody = res.locals?.validated?.body as UpdateManutencaoBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : updateManutencaoBodySchema.safeParse(req.body && typeof req.body === 'object' ? req.body : {});
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Dados de configuração inválidos.',
          code: 'VALIDATION_ERROR',
          details: parseResult.error.flatten().fieldErrors,
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const slasPorSetor =
        parseResult.data.slasPorSetor !== undefined
          ? parseResult.data.slasPorSetor
          : parseResult.data.slas_por_setor;

      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const podeEditarRota = req.user ? await perfilPossuiPermissao(req.user.perfilId, 'EDITAR_ROTA') : false;

      const lote = await loteCommandService.atualizarManutencaoLote({
        id,
        acessoTodasPlantas,
        podeEditarRota,
        plantaUsuarioId: req.user?.plantaId,
        userId: req.user?.userId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
        slasPorSetor,
        permitirAvancoParcial: parseResult.data.permitirAvancoParcial,
        pecas: parseResult.data.pecas,
      });

      return res.json({
        message: 'Configuração da ordem salva com sucesso.',
        lote,
      });
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof LoteCommandError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController.updateManutencao] Erro:');
      return res.status(500).json({ error: 'Erro ao salvar a configuração da ordem.', code: 'CONFIGURACAO_ORDEM_FAILED' });
    }
  };

  public getAuditoria = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});
      const acessoTodasPlantas = await possuiAcessoTodasPlantas(req);
      const result = await loteQueryService.listarAuditoriaLote({
        id,
        acessoTodasPlantas,
        plantaUsuarioId: req.user?.plantaId,
      });
      return res.json(result);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof LoteQueryError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController.getAuditoria] Erro:');
      return res.status(500).json({ error: error.message || 'Erro ao buscar histórico de auditoria.', code: 'AUDITORIA_FETCH_FAILED' });
    }
  };

  public registrarVereditoFinal = async (req: Request, res: Response): Promise<Response> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Usuário não autenticado.', code: 'AUTH_UNAUTHENTICATED' });
      }

      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});

      const validatedBody = res.locals?.validated?.body as VereditoFinalBody | undefined;
      const body = validatedBody ?? vereditoFinalBodySchema.parse(req.body ?? {});

      const resultado = await aprovacaoFinalService.registrarVereditoFinal({
        ordemTesteId: id,
        resultado: body.resultado,
        justificativa: body.justificativa,
        setorDestinoId: body.setorDestinoId,
        pecaId: body.pecaId,
        usuarioId: req.user.userId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
        requestId: req.requestId,
        user: req.user,
      });

      return res.status(200).json({
        message: 'Veredito final registrado com sucesso.',
        ...resultado,
      });
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController.registrarVereditoFinal] Erro:');
      return res.status(500).json({
        error: error.message || 'Erro ao registrar veredito final.',
        code: 'VEREDITO_FINAL_FAILED',
      });
    }
  };

  public getAprovacoesFinais = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});

      const aprovacoes = await aprovacaoFinalService.listarAprovacoesFinais(id, req.user);
      return res.json(aprovacoes);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof PlantaScopeError || error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[LotesController.getAprovacoesFinais] Erro:');
      return res.status(500).json({
        error: error.message || 'Erro ao buscar aprovações finais.',
        code: 'APROVACOES_FETCH_FAILED',
      });
    }
  };
}
