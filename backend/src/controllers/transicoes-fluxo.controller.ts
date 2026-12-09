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
import { assertPlantaAccess, PlantaScopeError, resolvePlantaScope } from '../middlewares/planta-scope';
import { registrarAuditoria } from '../services/auditoria.service';
import { logger } from '../config/logger';
import {
  AdminIdParam,
  adminIdParamSchema,
  AtualizarTransicaoBody,
  atualizarTransicaoBodySchema,
  CriarTransicaoBody,
  criarTransicaoBodySchema,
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

      const transicoes = await orderStateMachine.listarProximasTransicoes(
        ordem.status,
        undefined,
        ordem.plantaId,
      );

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
      const plantaId = resolvePlantaScope(req);
      const transicaoRepo = AppDataSource.getRepository(TransicaoFluxo);
      const transicoes = await transicaoRepo.find({
        where: { plantaId },
        order: { ordem: 'ASC', statusOrigem: 'ASC' },
      });
      return res.json(transicoes);
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[TransicoesFluxoController.listarTodasTransicoes] Erro:');
      return res.status(500).json({ error: 'Erro ao listar transições de fluxo.' });
    }
  };

  /**
   * POST /api/admin/transicoes-fluxo
   * Cria uma nova regra de transição da esteira gravando auditoria.
   */
  public criarTransicao = async (req: Request, res: Response): Promise<Response> => {
    try {
      const payload =
        (res.locals?.validated?.body as CriarTransicaoBody | undefined) ??
        criarTransicaoBodySchema.parse(req.body ?? {});

      const normalizarCodigo = (valor: string) =>
        valor.trim().toUpperCase().replace(/\s+/g, '_');

      const statusOrigem = normalizarCodigo(payload.statusOrigem);
      const statusDestino = normalizarCodigo(payload.statusDestino);
      const acaoNecessaria = normalizarCodigo(payload.acaoNecessaria);
      const permissaoNecessaria = payload.permissaoNecessaria
        ? normalizarCodigo(payload.permissaoNecessaria)
        : null;
      const setorTipo = payload.setorTipo ? normalizarCodigo(payload.setorTipo) : null;
      const descricao = payload.descricao?.trim() || null;

      const plantaId = resolvePlantaScope(req);
      const ipAddress = req.ip || req.socket?.remoteAddress || null;

      const resultado = await AppDataSource.transaction(async (manager) => {
        const transicaoRepo = manager.getRepository(TransicaoFluxo);

        const existente = await transicaoRepo.findOne({
          where: { plantaId, statusOrigem, statusDestino, acaoNecessaria },
          select: { id: true },
        });
        if (existente) {
          return { duplicada: true as const };
        }

        let ordemFinal = payload.ordem;
        if (ordemFinal === undefined) {
          const rawMax = await transicaoRepo
            .createQueryBuilder('t')
            .select('COALESCE(MAX(t.ordem), 0)', 'maxOrdem')
            .where('t.plantaId = :plantaId', { plantaId })
            .getRawOne<{ maxOrdem?: string | number }>();
          ordemFinal = Number(rawMax?.maxOrdem ?? 0) + 1;
        }

        const nova = transicaoRepo.create({
          plantaId,
          statusOrigem,
          statusDestino,
          acaoNecessaria,
          permissaoNecessaria,
          exigeChecklist: payload.exigeChecklist ?? false,
          bloqueiaSeDivergencia: payload.bloqueiaSeDivergencia ?? false,
          setorTipo,
          descricao,
          ativo: payload.ativo ?? true,
          ordem: ordemFinal,
        });

        const salva = await transicaoRepo.save(nova);

        await registrarAuditoria(manager, {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress,
          acao: 'TRANSICAO_FLUXO_CRIADA',
          entidadeTipo: 'transicoes_fluxo',
          entidadeId: salva.id,
          dadosAnteriores: null,
          dadosNovos: {
            statusOrigem: salva.statusOrigem,
            statusDestino: salva.statusDestino,
            acaoNecessaria: salva.acaoNecessaria,
            permissaoNecessaria: salva.permissaoNecessaria,
            exigeChecklist: salva.exigeChecklist,
            bloqueiaSeDivergencia: salva.bloqueiaSeDivergencia,
            setorTipo: salva.setorTipo,
            ativo: salva.ativo,
            ordem: salva.ordem,
            descricao: salva.descricao,
          },
        });

        return { duplicada: false as const, transicao: salva };
      });

      if (resultado.duplicada) {
        return res.status(409).json({
          error: 'Já existe uma regra da esteira com a mesma etapa atual, próxima etapa e ação.',
          code: 'TRANSICAO_DUPLICADA',
        });
      }

      return res.status(201).json({
        mensagem: 'Regra da esteira criada com sucesso.',
        transicao: resultado.transicao,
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
            campo: issue.path.join('.') || 'body',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[TransicoesFluxoController.criarTransicao] Erro:');
      return res.status(500).json({ error: 'Erro ao criar transição de fluxo.' });
    }
  };

  /**
   * DELETE /api/admin/transicoes-fluxo/:id
   * Exclui uma regra de transição da esteira gravando auditoria.
   */
  public excluirTransicao = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } =
        (res.locals?.validated?.params as AdminIdParam | undefined) ??
        adminIdParamSchema.parse(req.params ?? {});

      const plantaId = resolvePlantaScope(req);
      const ipAddress = req.ip || req.socket?.remoteAddress || null;

      const excluida = await AppDataSource.transaction(async (manager) => {
        const transicaoRepo = manager.getRepository(TransicaoFluxo);
        const transicao = await transicaoRepo.findOne({ where: { id, plantaId } });

        if (!transicao) {
          return null;
        }

        await transicaoRepo.delete({ id: transicao.id });

        await registrarAuditoria(manager, {
          usuarioId: req.user?.userId ?? null,
          plantaId,
          ipAddress,
          acao: 'TRANSICAO_FLUXO_EXCLUIDA',
          entidadeTipo: 'transicoes_fluxo',
          entidadeId: transicao.id,
          dadosAnteriores: {
            statusOrigem: transicao.statusOrigem,
            statusDestino: transicao.statusDestino,
            acaoNecessaria: transicao.acaoNecessaria,
            permissaoNecessaria: transicao.permissaoNecessaria,
            exigeChecklist: transicao.exigeChecklist,
            bloqueiaSeDivergencia: transicao.bloqueiaSeDivergencia,
            ativo: transicao.ativo,
            ordem: transicao.ordem,
          },
          dadosNovos: { excluida: true },
        });

        return {
          id: transicao.id,
          statusOrigem: transicao.statusOrigem,
          statusDestino: transicao.statusDestino,
          acaoNecessaria: transicao.acaoNecessaria,
        };
      });

      if (!excluida) {
        return res.status(404).json({
          error: 'Transição de fluxo não encontrada.',
          code: 'TRANSICAO_NOT_FOUND',
        });
      }

      return res.json({
        mensagem: 'Regra da esteira excluída com sucesso.',
        transicao: excluida,
      });
    } catch (error) {
      if (error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Identificador da regra inválido.',
          code: 'VALIDATION_ERROR',
          detalhes: error.issues.map((issue) => ({
            campo: issue.path.join('.') || 'params',
            mensagem: issue.message,
          })),
        });
      }
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[TransicoesFluxoController.excluirTransicao] Erro:');
      return res.status(500).json({ error: 'Erro ao excluir transição de fluxo.' });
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

      const plantaId = resolvePlantaScope(req);
      const ipAddress = req.ip || req.socket?.remoteAddress || null;

      const atualizado = await AppDataSource.transaction(async (manager) => {
        const transicaoRepo = manager.getRepository(TransicaoFluxo);
        const transicao = await transicaoRepo.findOne({ where: { id, plantaId } });

        if (!transicao) {
          return null;
        }

        const dadosAnteriores = {
          ativo: transicao.ativo,
          exigeChecklist: transicao.exigeChecklist,
          bloqueiaSeDivergencia: transicao.bloqueiaSeDivergencia,
          descricao: transicao.descricao,
          ordem: transicao.ordem,
        };

        if (ativo !== undefined) transicao.ativo = ativo;
        if (exigeChecklist !== undefined) transicao.exigeChecklist = exigeChecklist;
        if (bloqueiaSeDivergencia !== undefined) transicao.bloqueiaSeDivergencia = bloqueiaSeDivergencia;
        if (descricao !== undefined) transicao.descricao = descricao;
        if (ordem !== undefined) transicao.ordem = ordem;

        const saved = await transicaoRepo.save(transicao);
        const dadosNovos = {
          ativo: saved.ativo,
          exigeChecklist: saved.exigeChecklist,
          bloqueiaSeDivergencia: saved.bloqueiaSeDivergencia,
          descricao: saved.descricao,
          ordem: saved.ordem,
        };

        if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosNovos)) {
          await registrarAuditoria(manager, {
            usuarioId: req.user?.userId ?? null,
            plantaId,
            ipAddress,
            acao: 'TRANSICAO_FLUXO_ATUALIZADA',
            entidadeTipo: 'transicoes_fluxo',
            entidadeId: saved.id,
            dadosAnteriores,
            dadosNovos,
          });
        }

        return saved;
      });

      if (!atualizado) {
        return res.status(404).json({
          error: 'Transição de fluxo não encontrada.',
          code: 'TRANSICAO_NOT_FOUND',
        });
      }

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
