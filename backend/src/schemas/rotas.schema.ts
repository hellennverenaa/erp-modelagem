import { z } from 'zod';
import { TipoExecucao } from '../entities/RotaModelo';

export function emptyStringToUndefined(val: unknown): unknown {
  return typeof val === 'string' && val.trim() === '' ? undefined : val;
}

export const rotaModeloIdParamSchema = z
  .object({
    modeloId: z.string().uuid({ message: 'modeloId inválido.' }),
  })
  .strict();

export const getRotaQuerySchema = z
  .object({
    plantaId: z.preprocess(
      emptyStringToUndefined,
      z.string({ message: 'plantaId é obrigatório.' }).uuid({ message: 'plantaId é obrigatório.' }),
    ),
  })
  .strict();

export const itemRotaSchema = z
  .object({
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }),
    ordem: z.number().int().min(1),
    slaAlvoMin: z
      .number()
      .int('O SLA deve ser um número inteiro em minutos.')
      .min(1, 'O SLA deve ser de pelo menos 1 minuto.')
      .max(10080, 'O SLA não pode exceder 10080 minutos (7 dias).')
      .optional(),
    obrigatorio: z.boolean().optional().default(true),
    tipoExecucao: z.nativeEnum(TipoExecucao).optional().default(TipoExecucao.SEQUENCIAL),
    bipagemApenasSaida: z.boolean().optional().default(false),
  })
  .strict();

export const slasPorSetorKeySchema = z.string().refine(
  (key) => key === 'CORTE_AUTOMATICO' || z.string().uuid().safeParse(key).success,
  { message: 'Chave de SLA inválida. Utilize um UUID de setor ou CORTE_AUTOMATICO.' },
);

export const salvarRotaBodySchema = z
  .object({
    plantaId: z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }),
    rota: z.array(itemRotaSchema).min(1, { message: 'A rota deve conter ao menos um setor.' }),
    slasPorSetor: z
      .record(
        slasPorSetorKeySchema,
        z
          .number()
          .int('O SLA deve ser um número inteiro em minutos.')
          .min(1, 'O SLA deve ser de pelo menos 1 minuto.')
          .max(10080, 'O SLA não pode exceder 10080 minutos (7 dias).'),
      )
      .optional()
      .nullable(),
    slaCorteAutomaticoMin: z
      .number()
      .int('O SLA do corte automático deve ser um número inteiro em minutos.')
      .min(1, 'O SLA do corte automático deve ser de pelo menos 1 minuto.')
      .max(10080, 'O SLA do corte automático não pode exceder 10080 minutos (7 dias).')
      .optional()
      .nullable(),
  })
  .strict();

export type RotaModeloIdParam = z.infer<typeof rotaModeloIdParamSchema>;
export type GetRotaQuery = z.infer<typeof getRotaQuerySchema>;
export type ItemRotaInput = z.infer<typeof itemRotaSchema>;
export type SalvarRotaBody = z.infer<typeof salvarRotaBodySchema>;
