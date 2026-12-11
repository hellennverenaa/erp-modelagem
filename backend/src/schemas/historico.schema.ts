import { z } from 'zod';

/**
 * Converte strings vazias ou apenas espaços (comuns em query params de filtros limpos no frontend)
 * para `undefined` antes da validação de formato.
 */
export function emptyStringToUndefined(val: unknown): unknown {
  return typeof val === 'string' && val.trim() === '' ? undefined : val;
}

const dataIsoSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe uma data no formato AAAA-MM-DD.')
  .refine((valor) => {
    const data = new Date(`${valor}T00:00:00.000Z`);
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
  }, 'A data informada não existe.');

export const moduloHistoricoSchema = z.enum([
  'TODOS',
  'PRODUCAO',
  'MODELAGEM_ROTAS',
  'ORDENS',
  'QUALIDADE',
  'CONFIGURACOES',
  'RBAC',
]);

export const categoriaHistoricoSchema = z.enum([
  'CONFIGURACAO',
  'ORDEM',
  'BIPAGEM',
  'QUALIDADE',
  'OCORRENCIA',
  'RETRABALHO',
  'CHECKLIST',
  'CORTE_APOIO',
  'MODELAGEM_ROTAS',
  'RBAC',
  'TODOS',
  'PRODUCAO',
  'ORDENS',
  'CONFIGURACOES',
]);

export const filtrosOpcoesHistoricoQuerySchema = z
  .object({
    plantaId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }).optional(),
    ),
  })
  .strict();

export const filtrosMovimentacoesHistoricoQuerySchema = z
  .object({
    pagina: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1, 'pagina deve ser um inteiro maior ou igual a 1.').default(1),
    ),
    limite: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1, 'limite deve ser no mínimo 1.').max(100, 'limite máximo é 100.').default(25),
    ),
    dataInicio: z.preprocess(emptyStringToUndefined, dataIsoSchema.optional()),
    dataFim: z.preprocess(emptyStringToUndefined, dataIsoSchema.optional()),
    plantaId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }).optional(),
    ),
    setorId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'setorId deve ser um UUID válido.' }).optional(),
    ),
    categoria: z.preprocess(emptyStringToUndefined, categoriaHistoricoSchema.optional()),
    modulo: z.preprocess(emptyStringToUndefined, moduloHistoricoSchema.optional()),
    busca: z.preprocess(
      emptyStringToUndefined,
      z.string().trim().min(1).max(100, 'busca deve ter no máximo 100 caracteres.').optional(),
    ),
  })
  .strict()
  .superRefine((filtros, contexto) => {
    if (filtros.dataInicio && filtros.dataFim && filtros.dataInicio > filtros.dataFim) {
      contexto.addIssue({
        code: 'custom',
        message: 'A data inicial deve ser anterior ou igual à data final.',
        path: ['dataInicio'],
      });
    }
  });

export const historicoFiltrosQuerySchema = filtrosOpcoesHistoricoQuerySchema;
export const historicoMovimentacoesQuerySchema = filtrosMovimentacoesHistoricoQuerySchema;

export type FiltrosOpcoesHistoricoQuery = z.infer<typeof filtrosOpcoesHistoricoQuerySchema>;
export type FiltrosMovimentacoesHistoricoQuery = z.infer<typeof filtrosMovimentacoesHistoricoQuerySchema>;
