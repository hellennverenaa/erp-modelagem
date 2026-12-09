import { z } from 'zod';
import { ResultadoInspecao, TipoInspecao } from '../entities/Inspecao';
import { TipoLote } from '../entities/Rastreamento';

export const inspecaoIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador de inspeção inválido.' }),
  })
  .strict();

export const createInspecaoBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }),
    tipoInspecao: z.nativeEnum(TipoInspecao),
    tipoLote: z.nativeEnum(TipoLote),
    resultado: z.nativeEnum(ResultadoInspecao),
    observacoes: z.string().optional().nullable(),
    setorDestinoId: z.string().uuid({ message: 'setorDestinoId deve ser um UUID válido.' }).optional().nullable(),
    pecaId: z.string().uuid({ message: 'pecaId deve ser um UUID válido.' }).optional().nullable(),
    tipoDivergencia: z.string().optional().default('QUALIDADE'),
    gravidade: z.string().optional().default('ALTA'),
    descricaoDefeito: z.string().optional().nullable(),
    codigoCrachao: z.string().trim().min(1).max(120).optional().nullable(),
    inspetorId: z.string().uuid({ message: 'inspetorId deve ser um UUID válido.' }).optional().nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.resultado === ResultadoInspecao.REPROVADO && !data.setorDestinoId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'O campo setorDestinoId é obrigatório quando o resultado for REPROVADO.',
        path: ['setorDestinoId'],
      });
    }
  });

export const createRetrabalhoBodySchema = z
  .object({
    inspecaoId: z.string().uuid({ message: 'inspecaoId deve ser um UUID válido.' }),
    setorDestinoId: z.string().uuid({ message: 'setorDestinoId deve ser um UUID válido.' }),
    descricaoDefeito: z
      .string()
      .trim()
      .min(5, { message: 'Descrição do defeito deve conter pelo menos 5 caracteres.' }),
    responsavelRetrabalhoId: z
      .string()
      .uuid({ message: 'responsavelRetrabalhoId deve ser um UUID válido.' })
      .optional()
      .nullable(),
  })
  .strict();

export const getPendentesQuerySchema = z
  .object({
    plantaId: z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }).optional(),
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const createInspecoesBatchBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
    setorIds: z
      .array(z.string().uuid({ message: 'setorId deve ser um UUID válido.' }))
      .min(1, { message: 'Informe ao menos um setor.' })
      .max(30, { message: 'Máximo de 30 setores por lote.' }),
    tipoInspecao: z.nativeEnum(TipoInspecao),
    tipoLote: z.nativeEnum(TipoLote),
    resultado: z.enum([ResultadoInspecao.APROVADO, ResultadoInspecao.APROVADO_CONCESSAO]),
    observacoes: z.string().optional().nullable(),
    codigoCrachao: z.string().trim().min(1).max(120).optional().nullable(),
    inspetorId: z.string().uuid({ message: 'inspetorId deve ser um UUID válido.' }).optional().nullable(),
  })
  .strict();

export type InspecaoIdParam = z.infer<typeof inspecaoIdParamSchema>;
export type CreateInspecaoBody = z.infer<typeof createInspecaoBodySchema>;
export type CreateInspecoesBatchBody = z.infer<typeof createInspecoesBatchBodySchema>;
export type CreateRetrabalhoBody = z.infer<typeof createRetrabalhoBodySchema>;
export type GetPendentesQuery = z.infer<typeof getPendentesQuerySchema>;
