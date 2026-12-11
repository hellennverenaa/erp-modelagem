import { z } from 'zod';
import { GravidadeOcorrencia, TipoOcorrencia } from '../entities/OcorrenciaProducao';

export const ocorrenciaIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador de ocorrência inválido.' }),
  })
  .strict();

export const pecasContextoQuerySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID valido.' }),
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID valido.' }),
  })
  .strict();

const emptyToNull = (val: unknown) => (val === '' ? null : val);

const parseBooleanFormField = (val: unknown): unknown => {
  if (val === undefined || val === null || val === '') return false;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return val;
};

const parsePecasAfetadasIds = (val: unknown): unknown => {
  if (val === undefined || val === null || val === '') return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return val;
      }
    }
    return [trimmed];
  }
  return val;
};

export const criarOcorrenciaBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID valido.' }),
    rastreamentoId: z.preprocess(
      emptyToNull,
      z.string().uuid({ message: 'rastreamentoId deve ser um UUID valido.' }).optional().nullable(),
    ),
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID valido.' }),
    titulo: z.string().trim().min(3, { message: 'O titulo deve conter pelo menos 3 caracteres.' }).max(200),
    descricao: z.string().trim().min(5, { message: 'A descricao deve conter pelo menos 5 caracteres.' }),
    tipoOcorrencia: z.nativeEnum(TipoOcorrencia, { message: 'Tipo de ocorrencia invalido.' }),
    gravidade: z.nativeEnum(GravidadeOcorrencia, { message: 'Gravidade invalida.' }),
    interrompeSla: z.preprocess(parseBooleanFormField, z.boolean().optional().default(false)),
    codigoCrachao: z.preprocess(emptyToNull, z.string().trim().optional().nullable()),
    pecasAfetadasIds: z.preprocess(
      parsePecasAfetadasIds,
      z
        .array(z.string().uuid({ message: 'Cada peça afetada deve ser um UUID válido.' }))
        .max(200)
        .optional()
        .default([]),
    ),
  })
  .strict();

export const resolverOcorrenciaBodySchema = z
  .object({
    resolucaoDescricao: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export type OcorrenciaIdParam = z.infer<typeof ocorrenciaIdParamSchema>;
export type PecasContextoQuery = z.infer<typeof pecasContextoQuerySchema>;
export type CriarOcorrenciaBody = z.infer<typeof criarOcorrenciaBodySchema>;
export type ResolverOcorrenciaBody = z.infer<typeof resolverOcorrenciaBodySchema>;
