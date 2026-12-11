import { z } from 'zod';

export const gerarDossieBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
  })
  .strict();

export const dossieIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador de dossiê inválido.' }),
  })
  .strict();

export const dossieIdParamsSchema = dossieIdParamSchema;

export const ordemTesteIdParamSchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'Identificador de ordem de teste inválido.' }),
  })
  .strict();

export type GerarDossieBody = z.infer<typeof gerarDossieBodySchema>;
export type DossieIdParam = z.infer<typeof dossieIdParamSchema>;
export type OrdemTesteIdParam = z.infer<typeof ordemTesteIdParamSchema>;
