import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { ehPerfilAdminAutomacao } from '../config/rbac.constants';
import { carregarCatalogoRbac } from '../services/rbac-catalog.service';
import { ModelPiecesError, ModelPieceInput } from '../services/model-pieces.service';
import { AdminRbacService, AdminRbacError } from '../services/admin-rbac.service';
import { MarcaService, MarcaServiceError } from '../services/marca.service';
import { adminModelosService, AdminModeloError } from '../services/admin-modelos.service';
import { adminEstruturaService, AdminEstruturaError } from '../services/admin-estrutura.service';
import {
  FichaTecnicaImportError,
  fichaTecnicaImportService,
} from '../services/ficha-tecnica-import.service';
import {
  assertPlantaScopeMatch,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import {
  AdminIdParam,
  adminIdParamSchema,
  AdminPerfilIdParam,
  adminPerfilIdParamSchema,
  AtualizarPecasModeloBody,
  atualizarPecasModeloBodySchema,
  AuditoriaRbacQuery,
  auditoriaRbacQuerySchema,
  ConfigOpcoesQuery,
  configOpcoesQuerySchema,
  CreateMarcaBody,
  createMarcaBodySchema,
  CreateModeloBody,
  createModeloBodySchema,
  CreateModeloRascunhoBody,
  createModeloRascunhoBodySchema,
  CreatePerfilBody,
  createPerfilBodySchema,
  CreateUsuarioBody,
  createUsuarioBodySchema,
  importarFichaTecnicaFormFieldsSchema,
  importarFichaTecnicaJsonBodySchema,
  ListarPlantasQuery,
  listarPlantasQuerySchema,
  ListarSetoresQuery,
  listarSetoresQuerySchema,
  ListarUsuariosQuery,
  listarUsuariosQuerySchema,
  PatchPlantaBody,
  patchPlantaBodySchema,
  PatchSetorBody,
  patchSetorBodySchema,
  UpdateMarcaBody,
  updateMarcaBodySchema,
  UpdateModeloBody,
  updateModeloBodySchema,
  UpdatePerfilBody,
  updatePerfilBodySchema,
  UpdatePermissoesBody,
  updatePermissoesBodySchema,
  UpdatePrevisaoCorteBody,
  updatePrevisaoCorteBodySchema,
  UpdateUsuarioPerfilBody,
  updateUsuarioPerfilBodySchema,
  UpdateUsuarioPermissaoPausaSlaBody,
  updateUsuarioPermissaoPausaSlaBodySchema,
} from '../schemas/admin.schema';

function isAutomationActor(req: Request): boolean {
  return ehPerfilAdminAutomacao(req.user?.perfilNome);
}

async function podeGerenciarTodasPlantas(req: Request): Promise<boolean> {
  return isAutomationActor(req);
}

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

export class AdminController {
  public async createModeloRascunho(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const body =
        (res.locals?.validated?.body as CreateModeloRascunhoBody | undefined) ??
        createModeloRascunhoBodySchema.parse(req.body ?? {});

      const modelo = await adminModelosService.criarModeloRascunho(body, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.status(201).json({ message: 'Modelo cadastrado. A ordem pode ser criada pelo PCP.', modelo });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminModeloError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error?.code === '23505') {
        return res.status(409).json({ error: 'Já existe um modelo com este código de produto.', code: 'MODELO_DUPLICATE_CODE' });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar modelo para o PCP:');
      return res.status(500).json({ error: 'Erro ao cadastrar modelo.', code: 'MODELO_CREATE_FAILED' });
    }
  }

  public async updatePrevisaoCorteModelo(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const { dataCorte } =
        (res.locals?.validated?.body as UpdatePrevisaoCorteBody | undefined) ??
        updatePrevisaoCorteBodySchema.parse(req.body ?? {});

      const modelo = await adminModelosService.atualizarPrevisaoCorteModelo(id, dataCorte, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Previsão de corte atualizada.', modelo });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminModeloError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar previsão de corte:');
      return res.status(500).json({ error: 'Erro ao atualizar a previsão de corte.', code: 'DATA_CORTE_UPDATE_FAILED' });
    }
  }

  public async getPerfis(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await AdminRbacService.listarPerfis(isAutomationActor(req)));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar perfis:');
      return res.status(500).json({ error: 'Erro ao listar perfis' });
    }
  }

  public async createPerfil(req: Request, res: Response): Promise<Response> {
    try {
      const body =
        (res.locals?.validated?.body as CreatePerfilBody | undefined) ??
        createPerfilBodySchema.parse(req.body ?? {});

      const salvo = await AdminRbacService.criarPerfil(body, {
        usuarioId: req.user?.userId,
        perfilId: req.user?.perfilId ?? null,
        plantaId: req.user?.plantaId ?? null,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
        isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
      });
      return res.status(201).json(salvo);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar perfil:');
      return res.status(500).json({ error: 'Erro ao criar perfil.' });
    }
  }

  public async updatePerfil(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const body =
        (res.locals?.validated?.body as UpdatePerfilBody | undefined) ??
        updatePerfilBodySchema.parse(req.body ?? {});

      const salvo = await AdminRbacService.atualizarPerfil(id, body, {
        usuarioId: req.user?.userId,
        perfilId: req.user?.perfilId ?? null,
        plantaId: req.user?.plantaId ?? null,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
        isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
      });
      return res.json(salvo);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar perfil:');
      return res.status(500).json({ error: 'Erro ao atualizar perfil.' });
    }
  }

  public async deletePerfil(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});

      const perfil = await AdminRbacService.excluirPerfil(id, {
        usuarioId: req.user?.userId,
        perfilId: req.user?.perfilId ?? null,
        plantaId: req.user?.plantaId ?? null,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
        isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
      });
      return res.json({ mensagem: 'Perfil excluído com sucesso.', perfil });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao excluir perfil:');
      return res.status(500).json({ error: 'Erro ao excluir perfil.' });
    }
  }

  public async getSetores(req: Request, res: Response): Promise<Response> {
    try {
      const { incluirInativos } =
        (res.locals?.validated?.query as ListarSetoresQuery | undefined) ??
        listarSetoresQuerySchema.parse(req.query ?? {});
      const scopedPlantaId = resolvePlantaScope(req);
      return res.json(await adminEstruturaService.listarSetores(Boolean(incluirInativos), scopedPlantaId));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar setores:');
      return res.status(500).json({ error: 'Erro ao listar setores' });
    }
  }

  public async patchSetor(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const body =
        (res.locals?.validated?.body as PatchSetorBody | undefined) ??
        patchSetorBodySchema.parse(req.body ?? {});

      const scopedPlantaId = resolvePlantaScope(req);
      const atualizado = await adminEstruturaService.atualizarSetor(
        id,
        body,
        {
          plantaId: scopedPlantaId,
          isAdminAutomacao: false,
        },
        {
          usuarioId: req.user?.userId ?? null,
          plantaId: scopedPlantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.json({ mensagem: 'Setor atualizado com sucesso', setor: atualizado });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminEstruturaError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[AdminController] Erro ao atualizar setor:');
      return res.status(500).json({ error: 'Erro ao atualizar setor' });
    }
  }

  public async getConfigOpcoes(req: Request, res: Response): Promise<Response> {
    try {
      const { categoria } =
        (res.locals?.validated?.query as ConfigOpcoesQuery | undefined) ??
        configOpcoesQuerySchema.parse(req.query ?? {});
      const plantaId = resolvePlantaScope(req);
      return res.json(await adminEstruturaService.listarConfigOpcoes(categoria, plantaId));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar config_opcoes:');
      return res.status(500).json({ error: 'Erro ao listar opções de configuração' });
    }
  }

  public async getModelos(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      return res.json(await adminModelosService.listarModelosDisponiveis(plantaId));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar modelos disponíveis:');
      return res.status(500).json({ error: 'Erro ao listar modelos' });
    }
  }

  public async getAllModelos(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const search = typeof req.query?.search === 'string'
        ? req.query.search.trim()
        : typeof req.query?.q === 'string'
          ? req.query.q.trim()
          : undefined;
      const page = req.query?.page !== undefined ? Math.max(1, Number(req.query.page) || 1) : undefined;
      const limit = req.query?.limit !== undefined ? Math.max(1, Math.min(200, Number(req.query.limit) || 50)) : undefined;

      const result = await adminModelosService.listarTodosModelos(plantaId, {
        ...(page !== undefined ? { page } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(search ? { search } : {}),
      });

      const total = Array.isArray(result) ? result.length : result.total;
      res.setHeader('X-Total-Count', total);
      return res.json(result);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar catálogo de modelos:');
      return res.status(500).json({ error: 'Erro ao listar catálogo de modelos' });
    }
  }

  public async getModeloPorId(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      return res.json(await adminModelosService.buscarModeloPorId(id, plantaId));
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao buscar modelo por identificador:');
      return res.status(500).json({ error: 'Erro ao buscar modelo.' });
    }
  }

  public async createModelo(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const body =
        (res.locals?.validated?.body as CreateModeloBody | undefined) ??
        createModeloBodySchema.parse(req.body ?? {});

      const saved = await adminModelosService.criarModelo(
        {
          ...body,
          pecas: body.pecas as ModelPieceInput[],
        },
        plantaId,
        {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.status(201).json({ message: 'Modelo criado com sucesso.', modelo: saved });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof ModelPiecesError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar modelo:');
      return res.status(500).json({ error: 'Erro ao criar modelo.' });
    }
  }

  public async atualizarPecasModelo(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const body =
        (res.locals?.validated?.body as AtualizarPecasModeloBody | undefined) ??
        atualizarPecasModeloBodySchema.parse(req.body ?? {});

      const pecas = await adminModelosService.atualizarPecasModelo(id, body.pecas, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Peças do modelo atualizadas com sucesso.', pecas });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof ModelPiecesError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar peças do modelo:');
      return res.status(500).json({ error: 'Erro ao atualizar as peças do modelo.' });
    }
  }

  public async updateModelo(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const body =
        (res.locals?.validated?.body as UpdateModeloBody | undefined) ??
        updateModeloBodySchema.parse(req.body ?? {});

      const modelo = await adminModelosService.atualizarModelo(id, body, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Modelo atualizado com sucesso.', modelo });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar modelo:');
      return res.status(500).json({ error: 'Erro ao atualizar modelo.' });
    }
  }

  public async inativarModelo(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});

      const modelo = await adminModelosService.inativarModelo(id, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Modelo inativado com sucesso.', modelo });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao inativar modelo:');
      return res.status(500).json({ error: 'Erro ao inativar modelo.' });
    }
  }

  public async previewImportarFichaTecnica(req: Request, res: Response): Promise<Response> {
    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        return res.status(400).json({
          error: 'Envie o arquivo CSV da ficha técnica no campo "arquivo".',
          code: 'CSV_FILE_REQUIRED',
        });
      }

      const fields = importarFichaTecnicaFormFieldsSchema.parse(req.body ?? {});
      const plantaId = resolvePlantaScope(req, fields.plantaId ?? null);
      if (!plantaId) {
        return res.status(400).json({
          error: 'Informe a planta de destino para gerar a prévia da ficha técnica.',
          code: 'PLANTA_OBRIGATORIA',
        });
      }

      const preview = await fichaTecnicaImportService.gerarPrevia(file.buffer, {
        plantaId,
        marcaId: fields.marcaId,
        incluirPreFabricado: fields.incluirPreFabricado,
        incluirVulcanizado: fields.incluirVulcanizado,
        pecasOverrides: fields.pecasOverrides,
        slasPorSetor: fields.slasPorSetor,
      });

      return res.json(preview);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof FichaTecnicaImportError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
          detalhes: error.details,
        });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao gerar prévia da ficha técnica:');
      return res.status(500).json({ error: 'Erro ao processar prévia da ficha técnica.' });
    }
  }

  public async importarFichaTecnica(req: Request, res: Response): Promise<Response> {
    try {
      const auditoria = {
        usuarioId: req.user?.userId ?? null,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      };

      if (req.file && req.file.buffer && req.file.buffer.length > 0) {
        const fields = importarFichaTecnicaFormFieldsSchema.parse(req.body ?? {});
        const plantaId = resolvePlantaScope(req, fields.plantaId ?? null);
        if (!plantaId) {
          return res.status(400).json({
            error: 'Informe a planta de destino para importar a ficha técnica.',
            code: 'PLANTA_OBRIGATORIA',
          });
        }

        const resultado = await fichaTecnicaImportService.importarDeCsv(
          {
            csvBuffer: req.file.buffer,
            plantaId,
            marcaId: fields.marcaId,
            incluirPreFabricado: fields.incluirPreFabricado,
            incluirVulcanizado: fields.incluirVulcanizado,
            modoAtualizacao: fields.modoAtualizacao,
            pecasOverrides: fields.pecasOverrides,
            slasPorSetor: fields.slasPorSetor,
          },
          { ...auditoria, plantaId },
        );

        return res.status(resultado.operacao === 'CRIADO' ? 201 : 200).json(resultado);
      }

      const body = importarFichaTecnicaJsonBodySchema.parse(req.body ?? {});
      const plantaId = resolvePlantaScope(req, body.plantaId ?? null);
      if (!plantaId) {
        return res.status(400).json({
          error: 'Informe a planta de destino para importar a ficha técnica.',
          code: 'PLANTA_OBRIGATORIA',
        });
      }

      const resultado = await fichaTecnicaImportService.importarDePrevia(
        {
          ...body,
          plantaId,
        },
        { ...auditoria, plantaId },
      );

      return res.status(resultado.operacao === 'CRIADO' ? 201 : 200).json(resultado);
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof FichaTecnicaImportError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
          detalhes: error.details,
        });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao importar ficha técnica:');
      return res.status(500).json({ error: 'Erro ao importar ficha técnica.' });
    }
  }

  public async getMarcas(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      return res.json(await MarcaService.listarMarcas(plantaId, true));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar marcas:');
      return res.status(500).json({ error: 'Erro ao listar marcas' });
    }
  }

  public async getTodasMarcas(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      return res.json(await MarcaService.listarMarcas(plantaId, false));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar marcas para administração:');
      return res.status(500).json({ error: 'Erro ao carregar marcas.' });
    }
  }

  public async createMarca(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const body =
        (res.locals?.validated?.body as CreateMarcaBody | undefined) ??
        createMarcaBodySchema.parse(req.body ?? {});

      return res.status(201).json(
        await MarcaService.criarMarca(
          body.nome,
          plantaId,
          {
            usuarioId: req.user?.userId ?? null,
            plantaId,
            ipAddress: req.ip || req.socket.remoteAddress || null,
          },
          body.corHex,
        ),
      );
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof MarcaServiceError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar marca:');
      return res.status(500).json({ error: 'Erro ao cadastrar marca.' });
    }
  }

  public async updateMarca(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const body =
        (res.locals?.validated?.body as UpdateMarcaBody | undefined) ??
        updateMarcaBodySchema.parse(req.body ?? {});

      return res.json(
        await MarcaService.atualizarMarca(id, body, plantaId, {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        }),
      );
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof MarcaServiceError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar marca:');
      return res.status(500).json({ error: 'Erro ao atualizar marca.' });
    }
  }

  public async deleteMarca(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = resolvePlantaScope(req);
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});

      const marca = await MarcaService.excluirMarca(id, plantaId, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });

      return res.json({ mensagem: 'Marca excluída com sucesso.', marca });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof MarcaServiceError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao excluir marca:');
      return res.status(500).json({ error: 'Erro ao excluir marca.' });
    }
  }

  public async getPlantas(req: Request, res: Response): Promise<Response> {
    try {
      const { incluirInativas, plantaId } =
        (res.locals?.validated?.query as ListarPlantasQuery | undefined) ??
        listarPlantasQuerySchema.parse(req.query ?? {});
      const podeVerTodas = await podeGerenciarTodasPlantas(req);
      if (!podeVerTodas && plantaId) {
        assertPlantaScopeMatch(resolvePlantaScope(req), plantaId);
      }
      const scopedPlantaId =
        podeVerTodas && !plantaId && !req.user?.plantaContextoHeader
          ? null
          : resolvePlantaScope(req, plantaId);
      return res.json(await adminEstruturaService.listarPlantas(Boolean(incluirInativas), scopedPlantaId));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar plantas:');
      return res.status(500).json({ error: 'Erro ao listar plantas' });
    }
  }

  public async patchPlanta(req: Request, res: Response): Promise<Response> {
    try {
      if (!isAutomationActor(req)) {
        return res.status(403).json({
          error: 'A gestão e ativação de plantas é restrita ao perfil ADMIN_AUTOMACAO.',
          code: 'RBAC_AUTOMACAO_REQUIRED',
        });
      }

      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const body =
        (res.locals?.validated?.body as PatchPlantaBody | undefined) ??
        patchPlantaBodySchema.parse(req.body ?? {});

      const scopedPlantaId = resolvePlantaScope(req);
      const podeAdministrarTodasPlantas = await podeGerenciarTodasPlantas(req);
      const atualizado = await adminEstruturaService.atualizarPlanta(
        id,
        body,
        {
          plantaId: scopedPlantaId,
          isAdminAutomacao: podeAdministrarTodasPlantas,
        },
        {
          usuarioId: req.user?.userId ?? null,
          plantaId: scopedPlantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.json({ mensagem: 'Planta atualizada com sucesso', planta: atualizado });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminEstruturaError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[AdminController] Erro ao atualizar planta:');
      return res.status(500).json({ error: 'Erro ao atualizar planta' });
    }
  }

  public async getUsuarios(req: Request, res: Response): Promise<Response> {
    try {
      const { plantaId, q, page, limit } =
        (res.locals?.validated?.query as ListarUsuariosQuery | undefined) ??
        listarUsuariosQuerySchema.parse(req.query ?? {});
      const scopedPlantaId = resolvePlantaScope(req, plantaId);
      return res.json(
        await AdminRbacService.listarUsuarios(isAutomationActor(req), scopedPlantaId, {
          q,
          page,
          limit,
        }),
      );
    } catch (error) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar usuários:');
      return res.status(500).json({ error: 'Erro ao listar usuários' });
    }
  }

  public async createUsuario(req: Request, res: Response): Promise<Response> {
    try {
      const body =
        (res.locals?.validated?.body as CreateUsuarioBody | undefined) ??
        createUsuarioBodySchema.parse(req.body ?? {});

      const criado = await AdminRbacService.criarUsuario(body, {
        usuarioId: req.user?.userId,
        perfilId: req.user?.perfilId ?? null,
        plantaId: resolvePlantaScope(req),
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
        isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
      });

      return res.status(201).json({
        message: 'Colaborador pré-cadastrado com sucesso.',
        usuario: criado,
      });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminRbacError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error?.code === '23505') {
        return res.status(409).json({
          error: 'Já existe um colaborador cadastrado com este login corporativo.',
          code: 'USUARIO_JA_EXISTE',
        });
      }
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao pré-cadastrar usuário:');
      return res.status(500).json({ error: 'Erro ao pré-cadastrar colaborador.' });
    }
  }

  public async getPermissoes(req: Request, res: Response): Promise<Response> {
    try {
      const { perfilId } =
        (res.locals?.validated?.params as AdminPerfilIdParam | undefined) ??
        adminPerfilIdParamSchema.parse(req.params ?? {});
      return res.json(await adminEstruturaService.listarPermissoesDoPerfil(perfilId, isAutomationActor(req)));
    } catch (error: any) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'params');
      if (error instanceof AdminEstruturaError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao buscar permissões:');
      return res.status(500).json({ error: 'Erro ao buscar permissões' });
    }
  }

  public async getCatalogoPermissoes(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await carregarCatalogoRbac());
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao carregar catálogo RBAC:');
      return res.status(500).json({ error: 'Erro ao carregar catálogo de permissões.' });
    }
  }

  public async getAuditoriaRbac(req: Request, res: Response): Promise<Response> {
    try {
      const { offset, limit } =
        (res.locals?.validated?.query as AuditoriaRbacQuery | undefined) ??
        auditoriaRbacQuerySchema.parse(req.query ?? {});
      const scopedPlantaId = resolvePlantaScope(req);
      return res.json(await adminEstruturaService.listarAuditoriaRbac(offset, limit, scopedPlantaId));
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'query');
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao carregar auditoria RBAC:');
      return res.status(500).json({ error: 'Erro ao carregar auditoria de acessos.' });
    }
  }

  public async updatePermissoes(req: Request, res: Response): Promise<Response> {
    let rawBody: UpdatePermissoesBody;
    try {
      rawBody =
        (res.locals?.validated?.body as UpdatePermissoesBody | undefined) ??
        updatePermissoesBodySchema.parse(req.body);
    } catch (error) {
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      throw error;
    }

    const rawItems = Array.isArray(rawBody) ? rawBody : [rawBody];

    let catalogo;
    try {
      catalogo = await carregarCatalogoRbac();
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao carregar catálogo RBAC:');
      return res.status(500).json({ error: 'Erro ao validar catálogo de permissões.' });
    }

    const screenKeys = new Set(catalogo.screens.flatMap(({ viewPermission, editPermission }) => [viewPermission, editPermission].filter(Boolean) as string[]));
    const globalKeys = new Set(catalogo.globalActions.map(({ acao }) => acao));
    const sectorKeys = new Set(catalogo.sectorActions.map(({ acao }) => acao));
    const allowedActions = new Set([...screenKeys, ...globalKeys, ...sectorKeys]);
    const normalizedItems = new Map<string, { perfilId: string; setorId: string | null; acao: string; permitido: boolean }>();

    for (const item of rawItems) {
      const acao = item.acao.trim();
      const setorId = item.setorId ?? null;

      if (!allowedActions.has(acao)) {
        return res.status(400).json({ error: 'Dados inválidos para a permissão.', code: 'RBAC_PERMISSION_INVALID' });
      }
      if (((screenKeys.has(acao) || globalKeys.has(acao)) && setorId !== null) || (sectorKeys.has(acao) && setorId === null)) {
        return res.status(400).json({ error: 'Escopo de setor inválido para esta permissão.', code: 'RBAC_PERMISSION_SCOPE_INVALID' });
      }

      const normalized = {
        perfilId: item.perfilId,
        setorId,
        acao,
        permitido: item.permitido,
      };
      normalizedItems.set(`${normalized.perfilId}|${normalized.setorId || ''}|${normalized.acao}`, normalized);
    }

    const automationActor = isAutomationActor(req);
    if (!automationActor && [...normalizedItems.values()].some((item) => item.acao === 'TELA_GESTAO_RBAC')) {
      return res.status(403).json({
        error: 'Somente a equipe de automação pode conceder ou revogar acesso à Matriz de Acessos.',
        code: 'RBAC_MATRIX_ACCESS_AUTOMATION_ONLY',
      });
    }

    try {
      const savedItems = await AdminRbacService.atualizarPermissoes([...normalizedItems.values()], {
        usuarioId: req.user?.userId,
        perfilId: req.user?.perfilId ?? null,
        plantaId: req.user?.plantaId ?? null,
        ipAddress: req.ip || null,
        isAutomationActor: automationActor,
        isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
      });
      return res.json(savedItems);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController.updatePermissoes] Erro crítico ao atualizar permissões:');
      return res.status(500).json({ error: 'Erro ao atualizar permissões no banco de dados.' });
    }
  }

  public async updateUsuarioPerfil(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const { perfilId, setorId, plantaId, ativo } =
        (res.locals?.validated?.body as UpdateUsuarioPerfilBody | undefined) ??
        updateUsuarioPerfilBodySchema.parse(req.body ?? {});

      const atualizado = await AdminRbacService.atualizarPerfilUsuario(
        id,
        perfilId,
        setorId,
        {
          usuarioId: req.user?.userId,
          perfilId: req.user?.perfilId ?? null,
          plantaId: resolvePlantaScope(req),
          ipAddress: req.ip || null,
          isAutomationActor: isAutomationActor(req),
          isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
        },
        { plantaId, ativo },
      );

      return res.json({
        message: 'Perfil do usuário atualizado com sucesso.',
        usuario: {
          id: atualizado.id,
          nomeCompleto: atualizado.nomeCompleto,
          usuario: atualizado.usuario,
          perfilId: atualizado.perfilId,
          setorId: atualizado.setorId,
          plantaId: atualizado.plantaId,
          ativo: atualizado.ativo,
        },
      });
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar perfil do usuário:');
      return res.status(500).json({ error: 'Erro ao atualizar perfil do usuário.' });
    }
  }

  public async updateUsuarioPermissaoPausaSla(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const { permitido } =
        (res.locals?.validated?.body as UpdateUsuarioPermissaoPausaSlaBody | undefined) ??
        updateUsuarioPermissaoPausaSlaBodySchema.parse(req.body ?? {});

      const resultado = await AdminRbacService.atualizarPermissaoPausaSla(id, permitido, {
        usuarioId: req.user?.userId,
        perfilId: req.user?.perfilId ?? null,
        plantaId: resolvePlantaScope(req),
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
        isMultiPlantaActor: await podeGerenciarTodasPlantas(req),
      });
      return res.json(resultado);
    } catch (error: any) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) return responderErroValidacao(res, error, 'body');
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar permissão individual de pausa do SLA:');
      return res.status(500).json({ error: 'Erro ao atualizar permissão para interromper o SLA.' });
    }
  }
}
