import { z } from 'zod';

export const etapaApoioTipoSchema = z.enum([
  'SERIGRAFIA',
  'BORDADO',
  'COSTURA_PROGRAMADA',
  'LABORATORIO',
]);

export const statusApoioSchema = z.enum([
  'AGUARDANDO_INICIO',
  'EM_ANDAMENTO',
  'CONCLUIDO',
  'SUSPENSO',
]);

export const postEtapaApoioBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
    etapaApoioTipo: etapaApoioTipoSchema,
    status: statusApoioSchema,
  })
  .strict();

export const postLaboratorioApoioBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
    descricaoAnalise: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const apoioOrdemTesteIdParamSchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
  })
  .strict();

export type PostEtapaApoioBody = z.infer<typeof postEtapaApoioBodySchema>;
export type PostLaboratorioApoioBody = z.infer<typeof postLaboratorioApoioBodySchema>;
export type ApoioOrdemTesteIdParam = z.infer<typeof apoioOrdemTesteIdParamSchema>;
