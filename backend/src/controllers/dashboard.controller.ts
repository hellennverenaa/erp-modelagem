import { Request, Response } from 'express';
import { z } from 'zod';
import { dashboardKpiService, DashboardRequestError } from '../services/dashboard-kpi.service';
import { logger } from '../config/logger';

const dataFiltroSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data deve usar o formato AAAA-MM-DD.')
  .refine((value) => {
    const data = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === value;
  }, 'A data informada não existe.');

const filtrosDashboardSchema = z.object({
  plantaId: z.string().uuid().optional(),
  setorId: z.string().uuid().optional(),
  dataInicio: dataFiltroSchema.optional(),
  dataFim: dataFiltroSchema.optional(),
}).superRefine((filtros, ctx) => {
  if (filtros.dataInicio && filtros.dataFim && filtros.dataInicio > filtros.dataFim) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'A data inicial não pode ser posterior à data final.',
      path: ['dataFim'],
    });
  }
});

export class DashboardController {
  public getFilters = async (req: Request, res: Response): Promise<Response> => {
    try {
      const parseResult = z.object({ plantaId: z.string().uuid().optional() }).safeParse(req.query);
      if (!parseResult.success) {
        return res.status(400).json({ error: 'Filtros inválidos.', code: 'DASHBOARD_FILTERS_INVALID' });
      }

      const result = await dashboardKpiService.carregarFiltros(req.user, parseResult.data.plantaId);
      return res.json(result);
    } catch (error: any) {
      if (error instanceof DashboardRequestError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[DashboardController] Erro ao carregar filtros:');
      return res.status(500).json({ error: 'Erro ao carregar filtros do Dashboard' });
    }
  };

  public getKpis = async (req: Request, res: Response): Promise<Response> => {
    try {
      const parseResult = filtrosDashboardSchema.safeParse(req.query);
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Filtros inválidos.',
          code: 'DASHBOARD_FILTERS_INVALID',
          details: parseResult.error.flatten().fieldErrors,
        });
      }

      const kpis = await dashboardKpiService.carregarKpis(req.user, parseResult.data);
      return res.json(kpis);
    } catch (error: any) {
      if (error instanceof DashboardRequestError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, query: req.query }, '[DashboardController] Erro ao carregar KPIs:');
      return res.status(500).json({ error: 'Erro ao carregar KPIs do Dashboard' });
    }
  };
}
