import { z } from 'zod';
import { TipoExecucao } from '../entities/RotaModelo';
import { modeloIdentificacaoSchema } from './modelo.schema';

const uuidSchema = z.string().uuid();

const etapaRotaSchema = z
  .object({
    setorId: uuidSchema,
    ordem: z.number().int().min(1),
    obrigatorio: z.boolean().default(true),
    tipoExecucao: z.nativeEnum(TipoExecucao).default(TipoExecucao.SEQUENCIAL),
    bipagemApenasSaida: z.boolean().default(false),
  })
  .strict();

export const finalizarNovoTesteSchema = z
  .object({
    modelo: modeloIdentificacaoSchema,
    pecas: z
      .array(
        z
          .object({
            catalogoPecaId: uuidSchema,
            setorCorteOpcaoId: uuidSchema,
          })
          .strict(),
      )
      .min(1, 'Adicione ao menos uma peça com sub-setor de corte válido ao modelo.'),
    rota: z.array(etapaRotaSchema).min(1, 'A rota deve conter ao menos um setor.'),
    ordem: z
      .object({
        plantaId: uuidSchema,
        prioridadePcp: z.preprocess(
          (val) => (val === null || (typeof val === 'string' && val.trim() === '') ? undefined : val),
          z.enum(['BAIXA', 'NORMAL', 'MEDIA', 'ALTA', 'URGENTE']).optional().default('NORMAL'),
        ),
        possuiCaixaTeste: z.boolean().default(false),
        permitirAvancoParcial: z.boolean().default(false),
        observacoes: z.string().nullable().optional(),
        slasPorSetor: z.record(z.string(), z.number().int().nonnegative()).nullable().optional(),
      })
      .strict(),
  })
  .strict()
  .superRefine((data, ctx) => {
  const catalogoIds = data.pecas.map((peca) => peca.catalogoPecaId);
  if (new Set(catalogoIds).size !== catalogoIds.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['pecas'],
      message: 'A mesma peça do catálogo não pode ser adicionada mais de uma vez.',
    });
  }
});

export type FinalizarNovoTesteInput = z.infer<typeof finalizarNovoTesteSchema>;
