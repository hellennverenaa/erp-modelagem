import { Request, Response } from 'express';
import { z } from 'zod';
import { ehUsuarioAdminAutomacao, PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { carregarCatalogoRbac } from '../services/rbac-catalog.service';
import { modeloIdentificacaoSchema } from '../schemas/modelo.schema';
import { ModelPiecesError, ModelPieceInput } from '../services/model-pieces.service';
import { AdminRbacService, AdminRbacError } from '../services/admin-rbac.service';
import { MarcaService, MarcaServiceError } from '../services/marca.service';
import { adminModelosService, AdminModeloError } from '../services/admin-modelos.service';
import { adminEstruturaService, AdminEstruturaError } from '../services/admin-estrutura.service';
import { logger } from '../config/logger';

function isAutomationActor(req: Request): boolean {
  const user = req.user;
  return (
    !!user &&
    user.perfilNome?.trim().toUpperCase() === PERFIL_ADMIN_AUTOMACAO &&
    ehUsuarioAdminAutomacao(user.usuario || '')
  );
}

const createModeloSchema = z.object({
  ...modeloIdentificacaoSchema.shape,
  dataCorte: z.string().optional().nullable(),
  mfmReferenciaUrl: z.string().url().optional().nullable(),
  fichaTecnicaUrl: z.string().url().optional().nullable(),
  pecas: z.array(
    z.object({
      catalogoPecaId: z.string().uuid(),
      setorCorteOpcaoId: z.string().uuid(),
    }),
  ).min(2),
});

const createMarcaSchema = z.object({
  nome: z.string().trim().min(1, 'O nome da marca é obrigatório.').max(100, 'O nome da marca deve ter no máximo 100 caracteres.'),
});

const createModeloRascunhoSchema = z.object({
  ...modeloIdentificacaoSchema.shape,
  dataCorte: z.string().nullable().optional().refine(
    (value) => value == null || Number.isFinite(new Date(value).getTime()),
    'Informe uma previsão de corte válida.',
  ),
});

const createPerfilSchema = z.object({
  nome: z.string().trim().min(2, 'Informe um nome com pelo menos 2 caracteres.').max(50),
  descricao: z.string().trim().max(500).optional().nullable(),
});

const updatePerfilSchema = z.object({
  nome: z.string().trim().min(2, 'Informe um nome com pelo menos 2 caracteres.').max(50).optional(),
  descricao: z.string().trim().max(500).optional().nullable(),
  ativo: z.boolean().optional(),
}).refine((data) => data.nome !== undefined || data.descricao !== undefined || data.ativo !== undefined, {
  message: 'Informe ao menos um campo para atualizar.',
});

const updateMarcaSchema = z.object({
  nome: z.string().trim().min(1, 'O nome da marca é obrigatório.').max(100, 'O nome da marca deve ter no máximo 100 caracteres.').optional(),
  ativo: z.boolean().optional(),
}).refine((data) => data.nome !== undefined || data.ativo !== undefined, {
  message: 'Informe o nome ou o status da marca para atualizar.',
});

export class AdminController {
  public async createModeloRascunho(req: Request, res: Response): Promise<Response> {
    const parsed = createModeloRascunhoSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos para criar o modelo.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const modelo = await adminModelosService.criarModeloRascunho(parsed.data, {
        usuarioId: req.user?.userId ?? null,
        plantaId: null,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.status(201).json({ message: 'Modelo cadastrado. A ordem pode ser criada pelo PCP.', modelo });
    } catch (error: any) {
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
    const id = z.string().uuid().safeParse(req.params.id);
    const data = z.string().refine((value) => Number.isFinite(new Date(value).getTime()), 'Informe uma previsão de corte válida.').safeParse(req.body.dataCorte);
    if (!id.success || !data.success) {
      return res.status(400).json({ error: 'Informe uma previsão de corte válida.', code: 'VALIDATION_ERROR' });
    }

    try {
      const modelo = await adminModelosService.atualizarPrevisaoCorteModelo(id.data, data.data, {
        usuarioId: req.user?.userId ?? null,
        plantaId: null,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Previsão de corte atualizada.', modelo });
    } catch (error: any) {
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
    const parsed = createPerfilSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos para o perfil.',
        code: 'PERFIL_VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const salvo = await AdminRbacService.criarPerfil(parsed.data, {
        usuarioId: req.user?.userId,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
      });
      return res.status(201).json(salvo);
    } catch (error: any) {
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar perfil:');
      return res.status(500).json({ error: 'Erro ao criar perfil.' });
    }
  }

  public async updatePerfil(req: Request, res: Response): Promise<Response> {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) {
      return res.status(400).json({ error: 'Identificador de perfil inválido.', code: 'PERFIL_ID_INVALID' });
    }

    const parsed = updatePerfilSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos para o perfil.',
        code: 'PERFIL_VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const salvo = await AdminRbacService.atualizarPerfil(id.data, parsed.data, {
        usuarioId: req.user?.userId,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
      });
      return res.json(salvo);
    } catch (error: any) {
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar perfil:');
      return res.status(500).json({ error: 'Erro ao atualizar perfil.' });
    }
  }

  public async getSetores(req: Request, res: Response): Promise<Response> {
    try {
      const incluirInativos = req.query.incluirInativos === 'true';
      return res.json(await adminEstruturaService.listarSetores(incluirInativos));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar setores:');
      return res.status(500).json({ error: 'Erro ao listar setores' });
    }
  }

  public async patchSetor(req: Request, res: Response): Promise<Response> {
    try {
      const atualizado = await adminEstruturaService.atualizarSetor(String(req.params.id), req.body);
      return res.json({ mensagem: 'Setor atualizado com sucesso', setor: atualizado });
    } catch (error: any) {
      if (error instanceof AdminEstruturaError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[AdminController] Erro ao atualizar setor:');
      return res.status(500).json({ error: 'Erro ao atualizar setor' });
    }
  }

  public async getConfigOpcoes(req: Request, res: Response): Promise<Response> {
    try {
      const { categoria } = req.query as { categoria?: string };
      return res.json(await adminEstruturaService.listarConfigOpcoes(categoria));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar config_opcoes:');
      return res.status(500).json({ error: 'Erro ao listar opções de configuração' });
    }
  }

  public async getModelos(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await adminModelosService.listarModelosDisponiveis());
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar modelos disponíveis:');
      return res.status(500).json({ error: 'Erro ao listar modelos' });
    }
  }

  public async getAllModelos(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await adminModelosService.listarTodosModelos());
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar catálogo de modelos:');
      return res.status(500).json({ error: 'Erro ao listar catálogo de modelos' });
    }
  }

  public async getModeloPorId(req: Request, res: Response): Promise<Response> {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) {
      return res.status(400).json({ error: 'Identificador de modelo inválido.', code: 'MODELO_ID_INVALID' });
    }

    try {
      return res.json(await adminModelosService.buscarModeloPorId(id.data));
    } catch (error: any) {
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao buscar modelo por identificador:');
      return res.status(500).json({ error: 'Erro ao buscar modelo.' });
    }
  }

  public async createModelo(req: Request, res: Response): Promise<Response> {
    const parse = createModeloSchema.safeParse(req.body);
    if (!parse.success) {
      return res.status(400).json({
        error: 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
        details: parse.error.flatten().fieldErrors,
      });
    }

    try {
      const saved = await adminModelosService.criarModelo(
        {
          ...parse.data,
          pecas: parse.data.pecas as ModelPieceInput[],
        },
        {
          usuarioId: req.user?.userId ?? null,
          plantaId: null,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.status(201).json({ message: 'Modelo criado com sucesso.', modelo: saved });
    } catch (error: any) {
      if (error instanceof ModelPiecesError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar modelo:');
      return res.status(500).json({ error: 'Erro ao criar modelo.' });
    }
  }

  public async atualizarPecasModelo(req: Request, res: Response): Promise<Response> {
    const modeloId = z.string().uuid().safeParse(req.params.id);
    const parsed = z.object({
      pecas: z.array(z.object({
        id: z.string().uuid().optional(),
        catalogoPecaId: z.string().uuid(),
        setorCorteOpcaoId: z.string().uuid(),
      })).min(2),
    }).safeParse(req.body);

    if (!modeloId.success || !parsed.success) {
      return res.status(400).json({ error: 'Informe peças e sub-setores válidos para o modelo.', code: 'VALIDATION_ERROR' });
    }

    try {
      const pecas = await adminModelosService.atualizarPecasModelo(modeloId.data, parsed.data.pecas, {
        usuarioId: req.user?.userId ?? null,
        plantaId: null,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ message: 'Peças do modelo atualizadas com sucesso.', pecas });
    } catch (error: any) {
      if (error instanceof ModelPiecesError) return res.status(400).json({ error: error.message, code: error.code });
      if (error instanceof AdminModeloError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar peças do modelo:');
      return res.status(500).json({ error: 'Erro ao atualizar as peças do modelo.' });
    }
  }

  public async getMarcas(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await MarcaService.listarMarcas(true));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar marcas:');
      return res.status(500).json({ error: 'Erro ao listar marcas' });
    }
  }

  public async getTodasMarcas(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await MarcaService.listarMarcas(false));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar marcas para administração:');
      return res.status(500).json({ error: 'Erro ao carregar marcas.' });
    }
  }

  public async createMarca(req: Request, res: Response): Promise<Response> {
    const parsed = createMarcaSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos.',
        code: 'MARCA_VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      return res.status(201).json(await MarcaService.criarMarca(parsed.data.nome));
    } catch (error: any) {
      if (error instanceof MarcaServiceError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao criar marca:');
      return res.status(500).json({ error: 'Erro ao cadastrar marca.' });
    }
  }

  public async updateMarca(req: Request, res: Response): Promise<Response> {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) {
      return res.status(400).json({ error: 'Identificador de marca inválido.', code: 'MARCA_ID_INVALID' });
    }

    const parsed = updateMarcaSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Dados inválidos.',
        code: 'MARCA_VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      return res.json(await MarcaService.atualizarMarca(id.data, parsed.data));
    } catch (error: any) {
      if (error instanceof MarcaServiceError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar marca:');
      return res.status(500).json({ error: 'Erro ao atualizar marca.' });
    }
  }

  public async getPlantas(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await adminEstruturaService.listarPlantas(req.query.incluirInativas === 'true'));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar plantas:');
      return res.status(500).json({ error: 'Erro ao listar plantas' });
    }
  }

  public async patchPlanta(req: Request, res: Response): Promise<Response> {
    try {
      const atualizado = await adminEstruturaService.atualizarPlanta(String(req.params.id), req.body);
      return res.json({ mensagem: 'Planta atualizada com sucesso', planta: atualizado });
    } catch (error: any) {
      if (error instanceof AdminEstruturaError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[AdminController] Erro ao atualizar planta:');
      return res.status(500).json({ error: 'Erro ao atualizar planta' });
    }
  }

  public async getUsuarios(req: Request, res: Response): Promise<Response> {
    try {
      return res.json(await adminEstruturaService.listarUsuarios(isAutomationActor(req)));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao listar usuários:');
      return res.status(500).json({ error: 'Erro ao listar usuários' });
    }
  }

  public async getPermissoes(req: Request, res: Response): Promise<Response> {
    try {
      const parsedPerfilId = z.string().uuid().safeParse(req.params.perfilId);
      if (!parsedPerfilId.success) {
        return res.status(400).json({ error: 'Identificador de perfil inválido.', code: 'PERFIL_ID_INVALID' });
      }
      return res.json(await adminEstruturaService.listarPermissoesDoPerfil(parsedPerfilId.data, isAutomationActor(req)));
    } catch (error: any) {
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
      const offset = Math.max(0, Math.min(Number(req.query.offset) || 0, 100000));
      const limit = Math.max(1, Math.min(Number(req.query.limit) || 30, 100));
      return res.json(await adminEstruturaService.listarAuditoriaRbac(offset, limit));
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao carregar auditoria RBAC:');
      return res.status(500).json({ error: 'Erro ao carregar auditoria de acessos.' });
    }
  }

  public async updatePermissoes(req: Request, res: Response): Promise<Response> {
    const rawItems = Array.isArray(req.body) ? req.body : [req.body];
    if (rawItems.length === 0 || rawItems.length > 500) {
      return res.status(400).json({ error: 'Envie entre 1 e 500 permissões por atualização.', code: 'RBAC_BATCH_SIZE_INVALID' });
    }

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
    const normalizedItems = new Map<string, { perfilId: string; setorId: string | null; acao: string; permitido: boolean }>();

    for (const item of rawItems) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return res.status(400).json({ error: 'Cada permissão deve ser um objeto válido.', code: 'RBAC_PERMISSION_INVALID' });
      }

      const perfilId = z.string().uuid().safeParse(item.perfilId);
      const acao = typeof item.acao === 'string' ? item.acao.trim() : '';
      const permitido = item.permitido;
      const setorRaw = item.setorId;
      const setorId =
        setorRaw === null || setorRaw === undefined || setorRaw === '' || setorRaw === 'null' || setorRaw === 'undefined'
          ? null
          : z.string().uuid().safeParse(setorRaw);

      if (!perfilId.success || ![...screenKeys, ...globalKeys, ...sectorKeys].includes(acao) || typeof permitido !== 'boolean' || (setorId !== null && !setorId.success)) {
        return res.status(400).json({ error: 'Dados inválidos para a permissão.', code: 'RBAC_PERMISSION_INVALID' });
      }
      if (((screenKeys.has(acao) || globalKeys.has(acao)) && setorId !== null) || (sectorKeys.has(acao) && setorId === null)) {
        return res.status(400).json({ error: 'Escopo de setor inválido para esta permissão.', code: 'RBAC_PERMISSION_SCOPE_INVALID' });
      }

      const normalized = {
        perfilId: perfilId.data,
        setorId: setorId === null ? null : setorId.data,
        acao,
        permitido,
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
        ipAddress: req.ip || null,
        isAutomationActor: automationActor,
      });
      return res.json(savedItems);
    } catch (error: any) {
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController.updatePermissoes] Erro crítico ao atualizar permissões:');
      return res.status(500).json({ error: 'Erro ao atualizar permissões no banco de dados.' });
    }
  }

  public async updateUsuarioPerfil(req: Request, res: Response): Promise<Response> {
    try {
      const id = String(req.params.id);
      const { perfilId, setorId } = req.body;
      if (!perfilId) return res.status(400).json({ error: 'perfilId é obrigatório.' });

      const perfilIdValidado = z.string().uuid().safeParse(perfilId);
      if (!perfilIdValidado.success) {
        return res.status(400).json({ error: 'Identificador de perfil inválido.', code: 'PERFIL_ID_INVALID' });
      }

      let setorIdFinal: string | null | undefined = undefined;
      if (setorId !== undefined) {
        if (setorId === null || setorId === '') {
          setorIdFinal = null;
        } else {
          const setorIdValidado = z.string().uuid().safeParse(setorId);
          if (!setorIdValidado.success) {
            return res.status(400).json({ error: 'Identificador de setor inválido.', code: 'SETOR_ID_INVALID' });
          }
          setorIdFinal = setorIdValidado.data;
        }
      }

      const atualizado = await AdminRbacService.atualizarPerfilUsuario(id, perfilIdValidado.data, setorIdFinal, {
        usuarioId: req.user?.userId,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
      });

      return res.json({
        message: 'Perfil do usuário atualizado com sucesso.',
        usuario: {
          id: atualizado.id,
          nomeCompleto: atualizado.nomeCompleto,
          usuario: atualizado.usuario,
          perfilId: atualizado.perfilId,
          setorId: atualizado.setorId,
        },
      });
    } catch (error: any) {
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar perfil do usuário:');
      return res.status(500).json({ error: 'Erro ao atualizar perfil do usuário.' });
    }
  }

  public async updateUsuarioPermissaoPausaSla(req: Request, res: Response): Promise<Response> {
    const id = z.string().uuid().safeParse(req.params.id);
    const payload = z.object({ permitido: z.boolean() }).safeParse(req.body);
    if (!id.success) {
      return res.status(400).json({ error: 'Identificador de usuário inválido.', code: 'USUARIO_ID_INVALID' });
    }
    if (!payload.success) {
      return res.status(400).json({ error: 'Informe se a pausa do SLA deve ser permitida.', code: 'RBAC_PERMISSION_INVALID' });
    }

    try {
      const resultado = await AdminRbacService.atualizarPermissaoPausaSla(id.data, payload.data.permitido, {
        usuarioId: req.user?.userId,
        ipAddress: req.ip || null,
        isAutomationActor: isAutomationActor(req),
      });
      return res.json(resultado);
    } catch (error: any) {
      if (error instanceof AdminRbacError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      logger.error({ err: error, requestId: req.requestId }, '[AdminController] Erro ao atualizar permissão individual de pausa do SLA:');
      return res.status(500).json({ error: 'Erro ao atualizar permissão para interromper o SLA.' });
    }
  }
}
