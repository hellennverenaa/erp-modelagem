import { Request, Response } from 'express';
import { z, ZodError } from 'zod';
import { dashboardKpiService, DashboardRequestError } from '../services/dashboard-kpi.service';
import { PlantaScopeError } from '../middlewares/planta-scope';
import { logger } from '../config/logger';
import {
  FiltrosKpisDashboardQuery,
  filtrosKpisDashboardQuerySchema,
  FiltrosOpcoesDashboardQuery,
  filtrosOpcoesDashboardQuerySchema,
} from '../schemas/dashboard.schema';

function formatZodIssues(error: ZodError) {
  return error.issues.map((issue) => ({
    campo: issue.path.join('.') || 'query',
    mensagem: issue.message,
  }));
}

export class DashboardController {
  public getFilters = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as FiltrosOpcoesDashboardQuery | undefined) ??
        filtrosOpcoesDashboardQuerySchema.parse(req.query ?? {});

      const result = await dashboardKpiService.carregarFiltros(req.user, query.plantaId);
      return res.json(result);
    } catch (error: any) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: formatZodIssues(error),
        });
      }
      if (error instanceof DashboardRequestError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[DashboardController] Erro ao carregar filtros:');
      return res.status(500).json({ error: 'Erro ao carregar filtros do Dashboard' });
    }
  };

  public getAnexosOcorrencia = async (req: Request, res: Response): Promise<Response> => {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) {
      return res.status(400).json({ error: 'Identificador de ocorrência inválido.', code: 'VALIDATION_ERROR' });
    }
    try {
      return res.json(await dashboardKpiService.carregarAnexosOcorrencia(req.user, id.data));
    } catch (error) {
      if (error instanceof DashboardRequestError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId }, '[DashboardController] Erro ao carregar anexos da ocorrência:');
      return res.status(500).json({ error: 'Erro ao carregar anexos da ocorrência.' });
    }
  };

  public getKpis = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query =
        (res.locals?.validated?.query as FiltrosKpisDashboardQuery | undefined) ??
        filtrosKpisDashboardQuerySchema.parse(req.query ?? {});

      const kpis = await dashboardKpiService.carregarKpis(req.user, query);
      return res.json(kpis);
    } catch (error: any) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: formatZodIssues(error),
        });
      }
      if (error instanceof DashboardRequestError || error instanceof PlantaScopeError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[DashboardController] Erro ao carregar KPIs:');
      return res.status(500).json({ error: 'Erro ao carregar KPIs do Dashboard' });
    }
  };
}
