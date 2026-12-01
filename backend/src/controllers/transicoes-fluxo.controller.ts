import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppDataSource } from '../config/database';
import { OrdemTeste } from '../entities/OrdemTeste';
import { TransicaoFluxo } from '../entities/TransicaoFluxo';
import {
  orderStateMachine,
  TransicaoInvalidaError,
  PreCondicaoChecklistError,
  PreCondicaoDivergenciaError,
  PermissaoInsuficienteTransicaoError,
} from '../services/order-state-machine.service';
import { assertPlantaAccess, PlantaScopeError } from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import {
  AdminIdParam,
  adminIdParamSchema,
  AtualizarTransicaoBody,
  atualizarTransicaoBodySchema,
} from '../schemas/admin.schema';
import {
  LoteIdParam,
  loteIdParamSchema,
  TransicionarOrdemBody,
  transicionarOrdemBodySchema,
} from '../schemas/lotes.schema';

export class TransicoesFluxoController {
  /**
   * GET /api/ordens-teste/:id/transicoes
   * Retorna as transições de fluxo permitidas a partir do status atual da ordem.
   */
  public getTransicoesOrdem = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});
      const ordemRepo = AppDataSource.getRepository(OrdemTeste);
      const ordem = await ordemRepo.findOne({
        where: { id },
        select: { id: true, status: true, codigoBarras: true, plantaId: true },
      });

      if (!ordem) {
        return res.status(404).json({
          error: 'Ordem de teste não encontrada.',
          code: 'ORDEM_NOT_FOUND',
        });
      }

      assertPlantaAccess(req, ordem.plantaId);

      const transicoes = await orderStateMachine.listarProximasTransicoes(ordem.status);

      return res.json({
        ordemId: ordem.id,
        statusAtual: ordem.status,
        transicoesPermitidas: transicoes,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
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
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[TransicoesFluxoController.getTransicoesOrdem] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao consultar transições de fluxo.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  /**
   * POST /api/ordens-teste/:id/transicionar
   * Executa a transição de estado da ordem aplicando validação estrita de máquina de estados.
   */
  public transicionarOrdem = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as LoteIdParam | undefined) ??
        loteIdParamSchema.parse(req.params ?? {});

      const validatedBody = res.locals?.validated?.body as TransicionarOrdemBody | undefined;
      const parseResult = validatedBody
        ? { success: true as const, data: validatedBody }
        : transicionarOrdemBodySchema.safeParse(req.body ?? {});

      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Payload de transição inválido.',
          code: 'VALIDATION_ERROR',
          detalhes: parseResult.error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }

      const { statusDestino, acao, justificativa } = parseResult.data;

      const ordemExistente = await AppDataSource.getRepository(OrdemTeste).findOne({
        where: { id },
        select: { id: true, plantaId: true },
      });
      if (!ordemExistente) {
        return res.status(404).json({
          error: 'Ordem de teste não encontrada.',
          code: 'ORDEM_NOT_FOUND',
        });
      }
      assertPlantaAccess(req, ordemExistente.plantaId);

      const contexto = {
        usuarioId: req.user?.userId || '00000000-0000-0000-0000-000000000000',
        usuarioNome: req.user?.nomeCompleto || req.user?.usuario || 'Operador',
        perfilId: req.user?.perfilId,
        isAutomacao: false,
        justificativa,
      };

      const ordemAtualizada = await orderStateMachine.executarTransicao(
        id,
        statusDestino,
        acao,
        contexto,
      );

      return res.json({
        mensagem: 'Transição de ciclo de vida executada com sucesso.',
        ordem: ordemAtualizada,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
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
      if (error instanceof TransicaoInvalidaError) {
        return res.status(400).json({ error: error.message, code: 'TRANSICAO_INVALIDA' });
      }
      if (error instanceof PreCondicaoChecklistError) {
        return res.status(409).json({ error: error.message, code: 'CHECKLIST_PENDENTE' });
      }
      if (error instanceof PreCondicaoDivergenciaError) {
        return res.status(409).json({ error: error.message, code: 'DIVERGENCIAS_ABERTAS' });
      }
      if (error instanceof PermissaoInsuficienteTransicaoError) {
        return res.status(403).json({ error: error.message, code: 'PERMISSAO_INSUFICIENTE' });
      }

      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[TransicoesFluxoController.transicionarOrdem] Erro:');
      return res.status(500).json({
        error: 'Erro ao executar transição de estado.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  /**
   * GET /api/admin/transicoes-fluxo
   * Retorna a matriz completa de transições de fluxo configuradas no sistema.
   */
  public listarTodasTransicoes = async (req: Request, res: Response): Promise<Response> => {
    try {
      const transicaoRepo = AppDataSource.getRepository(TransicaoFluxo);
      const transicoes = await transicaoRepo.find({
        order: { ordem: 'ASC', statusOrigem: 'ASC' },
      });
      return res.json(transicoes);
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId }, '[TransicoesFluxoController.listarTodasTransicoes] Erro:');
      return res.status(500).json({ error: 'Erro ao listar transições de fluxo.' });
    }
  };

  /**
   * PATCH /api/admin/transicoes-fluxo/:id
   * Atualiza regras e flags operacionais de uma transição de fluxo (exigeChecklist, bloqueiaSeDivergencia, ativo).
   */
  public atualizarTransicao = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});
      const { ativo, exigeChecklist, bloqueiaSeDivergencia, descricao, ordem } =
        (res.locals?.validated?.body as AtualizarTransicaoBody | undefined) ??
        atualizarTransicaoBodySchema.parse(req.body ?? {});

      const transicaoRepo = AppDataSource.getRepository(TransicaoFluxo);
      const transicao = await transicaoRepo.findOne({ where: { id } });

      if (!transicao) {
        return res.status(404).json({ error: 'Transição de fluxo não encontrada.' });
      }

      if (ativo !== undefined) transicao.ativo = ativo;
      if (exigeChecklist !== undefined) transicao.exigeChecklist = exigeChecklist;
      if (bloqueiaSeDivergencia !== undefined) transicao.bloqueiaSeDivergencia = bloqueiaSeDivergencia;
      if (descricao !== undefined) transicao.descricao = descricao;
      if (ordem !== undefined) transicao.ordem = ordem;

      const atualizado = await transicaoRepo.save(transicao);
      return res.json({ mensagem: 'Transição atualizada com sucesso.', transicao: atualizado });
    } catch (error) {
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
      logger.error({ err: error, requestId: req.requestId, params: req.params, body: req.body }, '[TransicoesFluxoController.atualizarTransicao] Erro:');
      return res.status(500).json({ error: 'Erro ao atualizar transição de fluxo.' });
    }
  };
}

export const transicoesFluxoController = new TransicoesFluxoController();
