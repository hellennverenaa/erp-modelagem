import { z } from 'zod';

/**
 * Converte strings vazias ou apenas espaços (comuns em query params de filtros limpos no frontend)
 * para `undefined` antes da validação de formato.
 */
export function emptyStringToUndefined(val: unknown): unknown {
  return typeof val === 'string' && val.trim() === '' ? undefined : val;
}

const dataFiltroSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data deve usar o formato AAAA-MM-DD.')
  .refine((value) => {
    const data = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === value;
  }, 'A data informada não existe.');

export const filtrosOpcoesDashboardQuerySchema = z
  .object({
    plantaId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }).optional(),
    ),
  })
  .strict();

export const filtrosKpisDashboardQuerySchema = z
  .object({
    plantaId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }).optional(),
    ),
    setorId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'setorId deve ser um UUID válido.' }).optional(),
    ),
    dataInicio: z.preprocess(emptyStringToUndefined, dataFiltroSchema.optional()),
    dataFim: z.preprocess(emptyStringToUndefined, dataFiltroSchema.optional()),
  })
  .strict()
  .superRefine((filtros, ctx) => {
    if (filtros.dataInicio && filtros.dataFim && filtros.dataInicio > filtros.dataFim) {
      ctx.addIssue({
        code: 'custom',
        message: 'A data inicial não pode ser posterior à data final.',
        path: ['dataFim'],
      });
    }
  });

export const dashboardFiltersQuerySchema = filtrosOpcoesDashboardQuerySchema;
export const dashboardKpisQuerySchema = filtrosKpisDashboardQuerySchema;

export type FiltrosOpcoesDashboardQuery = z.infer<typeof filtrosOpcoesDashboardQuerySchema>;
export type FiltrosKpisDashboardQuery = z.infer<typeof filtrosKpisDashboardQuerySchema>;
