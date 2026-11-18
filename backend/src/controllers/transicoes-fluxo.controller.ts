import { Request, Response } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/database';
import { OrdemTeste } from '../entities/OrdemTeste';
import {
  orderStateMachine,
  TransicaoInvalidaError,
  PreCondicaoChecklistError,
  PreCondicaoDivergenciaError,
  PermissaoInsuficienteTransicaoError,
} from '../services/order-state-machine.service';
import { logger } from '../config/logger';

const transicionarOrdemSchema = z.object({
  statusDestino: z.string().trim().min(1, 'statusDestino é obrigatório'),
  acao: z.string().trim().min(1, 'acao é obrigatória'),
  justificativa: z.string().trim().optional(),
});

export class TransicoesFluxoController {
  /**
   * GET /api/ordens-teste/:id/transicoes
   * Retorna as transições de fluxo permitidas a partir do status atual da ordem.
   */
  public getTransicoesOrdem = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { id } = req.params;
      const ordemRepo = AppDataSource.getRepository(OrdemTeste);
      const ordem = await ordemRepo.findOne({
        where: { id: String(id) },
        select: { id: true, status: true, codigoBarras: true, plantaId: true },
      });

      if (!ordem) {
        return res.status(404).json({
          error: 'Ordem de teste não encontrada.',
          code: 'ORDEM_NOT_FOUND',
        });
      }

      const transicoes = await orderStateMachine.listarProximasTransicoes(ordem.status);

      return res.json({
        ordemId: ordem.id,
        statusAtual: ordem.status,
        transicoesPermitidas: transicoes,
      });
    } catch (error) {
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
      const { id } = req.params;
      const parseResult = transicionarOrdemSchema.safeParse(req.body);

      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Payload de transição inválido.',
          detalhes: parseResult.error.issues.map((i) => i.message),
        });
      }

      const { statusDestino, acao, justificativa } = parseResult.data;

      const contexto = {
        usuarioId: req.user?.userId || '00000000-0000-0000-0000-000000000000',
        usuarioNome: req.user?.nomeCompleto || req.user?.usuario || 'Operador',
        perfilId: req.user?.perfilId,
        isAutomacao: false,
        justificativa,
      };

      const ordemAtualizada = await orderStateMachine.executarTransicao(
        String(id),
        statusDestino,
        acao,
        contexto
      );

      return res.json({
        mensagem: 'Transição de ciclo de vida executada com sucesso.',
        ordem: ordemAtualizada,
      });
    } catch (error) {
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
}

export const transicoesFluxoController = new TransicoesFluxoController();
