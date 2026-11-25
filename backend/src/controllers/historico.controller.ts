import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger';
import { perfilPossuiPermissao } from '../services/rbac.service';
import {
  buscarMovimentacoes,
  buscarOpcoesHistorico,
  buscarPlantaHistorico,
  buscarSetorHistorico,
  CategoriaHistorico,
  EscopoHistorico,
  FiltrosHistorico,
} from '../services/historico.service';
import {
  FiltrosMovimentacoesHistoricoQuery,
  filtrosMovimentacoesHistoricoQuerySchema,
  FiltrosOpcoesHistoricoQuery,
  filtrosOpcoesHistoricoQuerySchema,
} from '../schemas/historico.schema';

class HistoricoRequestError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class HistoricoController {
  private async resolverEscopo(req: Request, plantaIdSolicitada?: string): Promise<EscopoHistorico> {
    if (!req.user) {
      throw new HistoricoRequestError(401, 'AUTH_UNAUTHENTICATED', 'Usuário não autenticado.');
    }

    const acessoTodasPlantas = await perfilPossuiPermissao(req.user.perfilId, 'ACESSAR_TODAS_PLANTAS');
    if (acessoTodasPlantas) {
      if (plantaIdSolicitada && !await buscarPlantaHistorico(plantaIdSolicitada)) {
        throw new HistoricoRequestError(400, 'PLANTA_INVALIDA', 'A planta informada não foi encontrada.');
      }
      return { acessoTodasPlantas: true, plantaId: plantaIdSolicitada ?? null };
    }

    if (!req.user.plantaId) {
      throw new HistoricoRequestError(403, 'PLANTA_NAO_CONFIGURADA', 'O usuário não possui uma planta associada.');
    }
    if (plantaIdSolicitada && plantaIdSolicitada !== req.user.plantaId) {
      throw new HistoricoRequestError(403, 'PLANTA_FORA_DO_ESCOPO', 'O usuário não tem acesso à planta informada.');
    }

    return { acessoTodasPlantas: false, plantaId: req.user.plantaId };
  }

  private responderErro(error: unknown, res: Response, contexto: string): Response {
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        detalhes: error.issues.map((issue) => ({
          campo: issue.path.join('.') || 'query',
          mensagem: issue.message,
        })),
      });
    }
    if (error instanceof HistoricoRequestError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    logger.error({ err: error, contexto }, `[HistoricoController] ${contexto}:`);
    return res.status(500).json({
      error: 'Não foi possível consultar o histórico de movimentações.',
      code: 'HISTORICO_CONSULTA_FAILED',
    });
  }

  public getOpcoes = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as FiltrosOpcoesHistoricoQuery | undefined) ??
        filtrosOpcoesHistoricoQuerySchema.parse(req.query ?? {});
      const escopo = await this.resolverEscopo(req, query.plantaId);
      return res.json(await buscarOpcoesHistorico(escopo));
    } catch (error) {
      return this.responderErro(error, res, 'Erro ao carregar filtros');
    }
  };

  public getMovimentacoes = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as FiltrosMovimentacoesHistoricoQuery | undefined) ??
        filtrosMovimentacoesHistoricoQuerySchema.parse(req.query ?? {});
      const filtros: FiltrosHistorico = {
        ...query,
        categoria: query.categoria as CategoriaHistorico | undefined,
      };
      const escopo = await this.resolverEscopo(req, filtros.plantaId);

      if (filtros.setorId) {
        const setor = await buscarSetorHistorico(filtros.setorId);
        if (!setor) {
          return res.status(400).json({ error: 'O setor informado não foi encontrado.', code: 'SETOR_INVALIDO' });
        }
        if (escopo.plantaId && setor.plantaId !== escopo.plantaId) {
          return res.status(403).json({ error: 'O setor informado está fora do escopo autorizado.', code: 'SETOR_FORA_DO_ESCOPO' });
        }
      }

      return res.json(await buscarMovimentacoes(escopo, filtros));
    } catch (error) {
      return this.responderErro(error, res, 'Erro ao buscar movimentações');
    }
  };
}
