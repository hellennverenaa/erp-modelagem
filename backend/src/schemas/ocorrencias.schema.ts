import { z } from 'zod';
import { GravidadeOcorrencia, TipoOcorrencia } from '../entities/OcorrenciaProducao';

export const ocorrenciaIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador de ocorrência inválido.' }),
  })
  .strict();

export const criarOcorrenciaBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID valido.' }),
    rastreamentoId: z.string().uuid({ message: 'rastreamentoId deve ser um UUID valido.' }).optional().nullable(),
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID valido.' }),
    titulo: z.string().trim().min(3, { message: 'O titulo deve conter pelo menos 3 caracteres.' }).max(200),
    descricao: z.string().trim().min(5, { message: 'A descricao deve conter pelo menos 5 caracteres.' }),
    tipoOcorrencia: z.nativeEnum(TipoOcorrencia, { message: 'Tipo de ocorrencia invalido.' }),
    gravidade: z.nativeEnum(GravidadeOcorrencia, { message: 'Gravidade invalida.' }),
    interrompeSla: z.boolean().optional().default(false),
    codigoCrachao: z.string().trim().optional().nullable(),
  })
  .strict();

export const resolverOcorrenciaBodySchema = z
  .object({
    resolucaoDescricao: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export type OcorrenciaIdParam = z.infer<typeof ocorrenciaIdParamSchema>;
export type CriarOcorrenciaBody = z.infer<typeof criarOcorrenciaBodySchema>;
export type ResolverOcorrenciaBody = z.infer<typeof resolverOcorrenciaBodySchema>;
