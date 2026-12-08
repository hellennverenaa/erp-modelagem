import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger';
import {
  isMultiPlantaAdmin,
  PlantaScopeError,
  resolvePlantaScope,
} from '../middlewares/planta-scope';
import {
  buscarMovimentacoes,
  buscarOpcoesHistorico,
  buscarPlantaHistorico,
  buscarSetorHistorico,
  CategoriaHistorico,
  EscopoHistorico,
  exportarMovimentacoesCsv,
  FiltrosHistorico,
  ModuloHistorico,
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
    const acessoTodasPlantas = isMultiPlantaAdmin(req.user);
    const plantaId = resolvePlantaScope(req, plantaIdSolicitada);

    if (acessoTodasPlantas && plantaIdSolicitada && !await buscarPlantaHistorico(plantaIdSolicitada)) {
      throw new HistoricoRequestError(400, 'PLANTA_INVALIDA', 'A planta informada não foi encontrada.');
    }

    return { acessoTodasPlantas, plantaId };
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
    if (error instanceof HistoricoRequestError || error instanceof PlantaScopeError) {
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
        categoria: query.categoria as CategoriaHistorico | ModuloHistorico | undefined,
        modulo: query.modulo as ModuloHistorico | undefined,
      };
      const escopo = await this.resolverEscopo(req, filtros.plantaId);

      if (filtros.setorId) {
        const setor = await buscarSetorHistorico(filtros.setorId);
        if (!setor) {
          return res.status(400).json({ error: 'O setor informado não foi encontrado.', code: 'SETOR_INVALIDO' });
        }
        if (escopo.plantaId && setor.plantaId !== escopo.plantaId) {
          throw new PlantaScopeError('O setor informado está fora do escopo autorizado.');
        }
      }

      return res.json(await buscarMovimentacoes(escopo, filtros));
    } catch (error) {
      return this.responderErro(error, res, 'Erro ao buscar movimentações');
    }
  };

  public exportarMovimentacoes = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as FiltrosMovimentacoesHistoricoQuery | undefined) ??
        filtrosMovimentacoesHistoricoQuerySchema.parse(req.query ?? {});
      const filtros: FiltrosHistorico = {
        ...query,
        categoria: query.categoria as CategoriaHistorico | ModuloHistorico | undefined,
        modulo: query.modulo as ModuloHistorico | undefined,
      };
      const escopo = await this.resolverEscopo(req, filtros.plantaId);

      if (filtros.setorId) {
        const setor = await buscarSetorHistorico(filtros.setorId);
        if (!setor) {
          return res.status(400).json({ error: 'O setor informado não foi encontrado.', code: 'SETOR_INVALIDO' });
        }
        if (escopo.plantaId && setor.plantaId !== escopo.plantaId) {
          throw new PlantaScopeError('O setor informado está fora do escopo autorizado.');
        }
      }

      const csv = await exportarMovimentacoesCsv(escopo, filtros);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="historico-movimentacoes.csv"');
      return res.status(200).send(`\uFEFF${csv}`);
    } catch (error) {
      return this.responderErro(error, res, 'Erro ao exportar movimentações');
    }
  };
}
