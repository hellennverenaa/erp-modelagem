import { z } from 'zod';

export const distribuirCorteBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
  })
  .strict();

export const biparCorteBodySchema = z
  .object({
    codigoPeca: z.string().trim().min(1, 'codigoPeca é obrigatório.').max(120),
    codigoMaquina: z.string().trim().min(1, 'codigoMaquina é obrigatório.').max(120),
  })
  .strict();

export type DistribuirCorteBody = z.infer<typeof distribuirCorteBodySchema>;
export type BiparCorteBody = z.infer<typeof biparCorteBodySchema>;
