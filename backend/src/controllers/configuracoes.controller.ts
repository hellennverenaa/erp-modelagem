import { Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  configuracoesService,
  ConfigOpcaoError,
  ConfiguracaoNaoEncontradaError,
  ConfiguracaoNaoEditavelError,
  ValorConfiguracaoInvalidoError,
} from '../services/configuracoes.service';
import {
  atualizarConfiguracaoSchema,
  AtualizarOpcaoBody,
  atualizarOpcaoBodySchema,
  CriarOpcaoBody,
  criarOpcaoBodySchema,
  filtrosConfiguracaoSchema,
  HistoricoQuery,
  historicoQuerySchema,
  OpcaoIdParam,
  opcaoIdParamSchema,
} from '../schemas/configuracoes.schema';
import { AppDataSource } from '../config/database';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Setor } from '../entities/Setor';
import { logger } from '../config/logger';
import {
  assertPlantaAccess,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';

export class ConfiguracoesController {
  /**
   * GET /api/configuracoes
   * Lista todas as configurações tipadas salvas no banco.
   */
  public async getConfiguracoes(req: Request, res: Response): Promise<Response> {
    try {
      const parsedQuery = filtrosConfiguracaoSchema.safeParse(req.query);
      if (!parsedQuery.success) {
        return res.status(400).json({ error: 'Parâmetros de filtro inválidos', detalhes: parsedQuery.error.format() });
      }

      const scopedPlantaId = req.user ? resolvePlantaScope(req) : null;

      const configuracoes = await configuracoesService.listar(parsedQuery.data, {
        plantaId: scopedPlantaId,
        acessoTodasPlantas: false,
      });
      return res.json(configuracoes);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[ConfiguracoesController] Erro ao obter configurações:');
      return res.status(500).json({ error: 'Erro ao obter configurações do sistema.' });
    }
  }

  /**
   * GET /api/configuracoes/:chave
   * Obtém uma configuração com fallback de escopo (setor -> planta -> global).
   */
  public async getConfiguracaoPorChave(req: Request, res: Response): Promise<Response> {
    try {
      const chave = String(req.params.chave);
      const requestedPlantaId = typeof req.query.plantaId === 'string' ? req.query.plantaId : undefined;
      const plantaId = (req.user ? resolvePlantaScope(req, requestedPlantaId) : requestedPlantaId) ?? undefined;
      const setorId = typeof req.query.setorId === 'string' ? req.query.setorId : undefined;

      if (setorId && req.user) {
        const setor = await AppDataSource.getRepository(Setor).findOne({
          where: { id: setorId },
          select: { id: true, plantaId: true },
        });
        if (!setor) {
          return res.status(404).json({ error: 'Setor não encontrado.' });
        }
        assertPlantaAccess(req, setor.plantaId, 'O setor informado pertence a outra unidade.');
      }

      const configuracao = await configuracoesService.obterPorChave(chave, { plantaId, setorId });
      return res.json(configuracao);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ConfiguracaoNaoEncontradaError) {
        return res.status(404).json({ error: error.message });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, query: req.query }, '[ConfiguracoesController] Erro ao buscar configuração por chave:');
      return res.status(500).json({ error: 'Erro interno ao consultar configuração.' });
    }
  }

  /**
   * PUT /api/configuracoes/:chave
   * Atualiza o valor de uma configuração tipada, validando o tipo e gravando histórico em transação.
   */
  public async updateConfiguracao(req: Request, res: Response): Promise<Response> {
    try {
      const chave = String(req.params.chave);
      const parseResult = atualizarConfiguracaoSchema.safeParse(req.body);

      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Payload de configuração inválido.',
          detalhes: parseResult.error.issues.map((i) => i.message),
        });
      }

      const usuarioContexto = {
        id: req.user?.userId || '00000000-0000-0000-0000-000000000000',
        nome: req.user?.nomeCompleto || req.user?.usuario || 'Administrador',
        usuario: req.user?.usuario,
      };

      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const configuracaoAtualizada = await configuracoesService.atualizar(
        chave,
        parseResult.data,
        usuarioContexto,
        {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
        req.user ? { plantaId, acessoTodasPlantas: false } : undefined,
      );

      return res.json({
        mensagem: 'Configuração atualizada com sucesso.',
        configuracao: configuracaoAtualizada,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ConfiguracaoNaoEncontradaError) {
        return res.status(404).json({ error: error.message });
      }
      if (error instanceof ConfiguracaoNaoEditavelError) {
        return res.status(403).json({ error: error.message });
      }
      if (error instanceof ValorConfiguracaoInvalidoError) {
        return res.status(400).json({ error: error.message });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[ConfiguracoesController] Erro ao atualizar configuração:');
      return res.status(500).json({ error: 'Erro ao atualizar configuração.' });
    }
  }

  /**
   * GET /api/configuracoes/:chave/historico
   * Retorna a trilha de auditoria e versões da configuração.
   */
  public async getHistoricoConfiguracao(req: Request, res: Response): Promise<Response> {
    try {
      const chave = String(req.params.chave);
      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const historico = await configuracoesService.obterHistorico(
        chave,
        req.user ? { plantaId, acessoTodasPlantas: false } : undefined,
      );
      return res.json(historico);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ConfiguracaoNaoEncontradaError) {
        return res.status(404).json({ error: error.message });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[ConfiguracoesController] Erro ao obter histórico de configuração:');
      return res.status(500).json({ error: 'Erro ao obter histórico da configuração.' });
    }
  }

  /**
   * GET /api/configuracoes/historico
   * Retorna os registros recentes de auditoria de configurações.
   */
  public async getHistoricoGeral(req: Request, res: Response): Promise<Response> {
    try {
      const { limite = 50 } =
        (res.locals?.validated?.query as HistoricoQuery | undefined) ??
        historicoQuerySchema.parse(req.query ?? {});
      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const historico = await configuracoesService.listarHistoricoRecente(
        limite,
        req.user ? { plantaId, acessoTodasPlantas: false } : undefined,
      );
      return res.json(historico);
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Parâmetros de consulta inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'query',
            mensagem: issue.message,
          })),
        });
      }
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[ConfiguracoesController] Erro ao obter histórico geral:');
      return res.status(500).json({ error: 'Erro ao obter histórico recente de configurações.' });
    }
  }

  /**
   * GET /api/configuracoes/categorias
   * Retorna todas as categorias com suas opções para a aba de Catálogos Auxiliares.
   */
  public async getCategorias(req: Request, res: Response): Promise<Response> {
    try {
      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const categorias = await configuracoesService.listarCategoriasComOpcoes(plantaId);
      return res.json(categorias);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[ConfiguracoesController] Erro ao obter categorias e opções:');
      return res.status(500).json({ error: 'Erro ao listar categorias auxiliares.' });
    }
  }

  /**
   * POST /api/configuracoes/opcoes
   * Cria uma nova opção em uma categoria auxiliar.
   */
  public async criarOpcao(req: Request, res: Response): Promise<Response> {
    try {
      const { categoria, valor, label, ordem } =
        (res.locals?.validated?.body as CriarOpcaoBody | undefined) ??
        criarOpcaoBodySchema.parse(req.body ?? {});

      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const opcao = await configuracoesService.criarOpcao(
        categoria,
        { valor, label, ordem },
        {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.status(201).json({ mensagem: 'Opção cadastrada com sucesso.', opcao });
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
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ConfigOpcaoError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error?.code === '23505') {
        return res.status(409).json({
          error: 'Já existe uma opção com este valor nesta categoria.',
          code: 'CONFIG_OPCAO_DUPLICATE',
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[ConfiguracoesController] Erro ao criar opção:');
      return res.status(500).json({
        error: 'Erro ao cadastrar opção auxiliar.',
        code: 'CONFIG_OPCAO_CREATE_FAILED',
      });
    }
  }

  /**
   * PATCH /api/configuracoes/opcoes/:id
   * Atualiza ou alterna status de uma opção auxiliar.
   */
  public async atualizarOpcao(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as OpcaoIdParam | undefined) ??
        opcaoIdParamSchema.parse(req.params ?? {});
      const { label, ativo, ordem } =
        (res.locals?.validated?.body as AtualizarOpcaoBody | undefined) ??
        atualizarOpcaoBodySchema.parse(req.body ?? {});

      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const opcao = await configuracoesService.atualizarOpcao(
        id,
        { label, ativo, ordem },
        {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress: req.ip || req.socket.remoteAddress || null,
        },
      );
      return res.json({ mensagem: 'Opção atualizada com sucesso.', opcao });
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
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ConfigOpcaoError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error?.code === '23505') {
        return res.status(409).json({
          error: 'Já existe uma opção com este valor nesta categoria.',
          code: 'CONFIG_OPCAO_DUPLICATE',
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[ConfiguracoesController] Erro ao atualizar opção:');
      return res.status(500).json({
        error: 'Erro ao atualizar opção auxiliar.',
        code: 'CONFIG_OPCAO_UPDATE_FAILED',
      });
    }
  }

  /**
   * DELETE /api/configuracoes/opcoes/:id
   * Exclui uma opção auxiliar quando não houver registros vinculados, gravando auditoria.
   */
  public async excluirOpcao(req: Request, res: Response): Promise<Response> {
    try {
      const { id } =
        (res.locals?.validated?.params as OpcaoIdParam | undefined) ??
        opcaoIdParamSchema.parse(req.params ?? {});
      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const opcao = await configuracoesService.excluirOpcao(id, {
        usuarioId: req.user?.userId ?? null,
        plantaId,
        ipAddress: req.ip || req.socket.remoteAddress || null,
      });
      return res.json({ mensagem: 'Opção excluída com sucesso.', opcao });
    } catch (error: any) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Identificador da opção inválido.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'params',
            mensagem: issue.message,
          })),
        });
      }
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ConfigOpcaoError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[ConfiguracoesController] Erro ao excluir opção:');
      return res.status(500).json({ error: 'Erro ao excluir opção auxiliar.' });
    }
  }

  /**
   * GET /api/config/opcoes/:categoria
   * Retorna opções ativas filtradas pelo slug da categoria (preservando retrocompatibilidade).
   */
  public async getOpcoesPorCategoria(req: Request, res: Response): Promise<Response> {
    try {
      const { categoria } = req.params;
      const plantaId = req.user ? resolvePlantaScope(req) : null;
      const repo = AppDataSource.getRepository(ConfigOpcao);

      const qb = repo
        .createQueryBuilder('o')
        .innerJoin('o.categoria', 'c')
        .where('c.slug = :categoria', { categoria })
        .andWhere('c.ativo = true')
        .andWhere('o.ativo = true');

      if (plantaId) {
        qb.andWhere('o.plantaId = :plantaId', { plantaId });
      }

      const opcoes = await qb.orderBy('o.ordem', 'ASC').getMany();

      return res.json(opcoes);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[ConfiguracoesController] Erro ao buscar opções por categoria:');
      return res.status(500).json({ error: 'Erro ao buscar opções por categoria.' });
    }
  }
}
