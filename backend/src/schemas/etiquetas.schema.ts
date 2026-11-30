import { z } from 'zod';
import { TipoLote } from '../entities/Rastreamento';

export function emptyStringToUndefined(val: unknown): unknown {
  return typeof val === 'string' && val.trim() === '' ? undefined : val;
}

export const etiquetaDtoSchema = z
  .object({
    codigoPeca: z.string().trim().min(1, 'codigoPeca é obrigatório.'),
    tamanho: z.string().trim().min(1, 'tamanho é obrigatório.'),
    quantidade: z.coerce.number().int().min(1, 'quantidade deve ser ao menos 1.'),
    modelo: z.string().trim().min(1, 'modelo é obrigatório.'),
    versao: z.string().trim().min(1, 'versao é obrigatória.'),
    produtoDescricao: z.string(),
    ordemTeste: z.string().trim().min(1, 'ordemTeste é obrigatório.'),
    pacote: z.string(),
    documento: z.string(),
    semana: z.string(),
    material: z.string(),
    itens: z.string(),
    talao: z.string(),
    codigoBarras: z.string().trim().min(1, 'codigoBarras é obrigatório.'),
    possuiCaixaTeste: z.boolean().optional(),
    plantaNome: z.string().optional(),
    tipoLote: z.enum(['CAIXA_TESTE', 'LOTE_PRINCIPAL'] as const).optional(),
    tipoEtiqueta: z.enum(['SETOR', 'CORTE'] as const).optional(),
    setorNome: z.string().optional(),
    detalhe: z.string().optional(),
    ordemEtapa: z.number().int().optional(),
    rotaVersao: z.number().int().optional(),
    copias: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export const imprimirEtiquetasBodySchema = z
  .object({
    setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }).optional(),
    etiquetas: z.array(etiquetaDtoSchema).min(1, 'Informe ao menos uma etiqueta para impressão.'),
  })
  .strict();

export const gerarEtiquetasBodySchema = z
  .object({
    ordemTesteIds: z
      .array(z.string().uuid({ message: 'Os IDs das ordens de teste devem ser UUIDs validos.' }))
      .min(1, {
        message: 'Selecione ao menos uma ordem de teste para gerar etiquetas.',
      }),
    setorId: z.string().uuid({ message: 'O ID do setor deve ser um UUID valido.' }),
    tipoLote: z.enum(['CAIXA_TESTE', 'LOTE_PRINCIPAL'] as const),
  })
  .strict();

export const etiquetaAsyncQuerySchema = z
  .object({
    async: z.preprocess(emptyStringToUndefined, z.enum(['true', 'false']).optional()),
  })
  .strict();

export const gerarTicketsSetorBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'O ID da ordem deve ser um UUID válido.' }),
    ticketIds: z
      .array(z.string().uuid({ message: 'Os IDs dos tickets devem ser UUIDs válidos.' }))
      .min(1)
      .optional(),
    tipoLote: z.nativeEnum(TipoLote).optional(),
  })
  .strict();

export const gerarTicketsOrdemBodySchema = z
  .object({
    ordemTesteId: z.string().uuid({ message: 'O ID da ordem deve ser um UUID válido.' }),
  })
  .strict();

export const gerarTicketsCorteBodySchema = gerarTicketsOrdemBodySchema;

export const etiquetaJobIdParamSchema = z
  .object({
    jobId: z
      .string()
      .trim()
      .min(1, 'jobId é obrigatório.')
      .max(128, 'jobId excede o limite de caracteres.')
      .regex(/^[a-zA-Z0-9_-]+$/, 'jobId contém caracteres inválidos.'),
  })
  .strict();

export type EtiquetaDtoInput = z.infer<typeof etiquetaDtoSchema>;
export type ImprimirEtiquetasBody = z.infer<typeof imprimirEtiquetasBodySchema>;
export type GerarEtiquetasBody = z.infer<typeof gerarEtiquetasBodySchema>;
export type EtiquetaAsyncQuery = z.infer<typeof etiquetaAsyncQuerySchema>;
export type GerarTicketsSetorBody = z.infer<typeof gerarTicketsSetorBodySchema>;
export type GerarTicketsOrdemBody = z.infer<typeof gerarTicketsOrdemBodySchema>;
export type GerarTicketsCorteBody = z.infer<typeof gerarTicketsCorteBodySchema>;
export type EtiquetaJobIdParam = z.infer<typeof etiquetaJobIdParamSchema>;
