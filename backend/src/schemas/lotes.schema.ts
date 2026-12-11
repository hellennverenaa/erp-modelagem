import { z } from 'zod';
import { OrdemTesteStatus } from '../entities/OrdemTeste';
import { TipoExecucao } from '../entities/RotaModelo';
import { ResultadoAprovacao } from '../entities/AprovacaoFinal';

export function emptyStringToUndefined(val: unknown): unknown {
  return typeof val === 'string' && val.trim() === '' ? undefined : val;
}

function parseOptionalBooleanQuery(val: unknown): unknown {
  const normalized = emptyStringToUndefined(val);
  if (normalized === undefined) return undefined;
  if (typeof normalized === 'boolean') return normalized;
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return normalized;
}

export const loteIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador de ordem de teste inválido.' }),
  })
  .strict();

export const codigoBarrasTicketParamSchema = z
  .object({
    codigoBarras: z
      .string()
      .trim()
      .min(1, 'codigoBarras é obrigatório.')
      .max(120, 'codigoBarras deve ter no máximo 120 caracteres.'),
  })
  .strict();

export const listarLotesQuerySchema = z
  .object({
    page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().min(1).optional()),
    limit: z.preprocess(emptyStringToUndefined, z.coerce.number().int().min(1).max(100).optional()),
    status: z.preprocess(emptyStringToUndefined, z.nativeEnum(OrdemTesteStatus).optional()),
    ativosOnly: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    compact: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    q: z.preprocess(emptyStringToUndefined, z.string().trim().max(120).optional()),
    plantaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
  })
  .strict();

export const listarLotesRastreamentoTvQuerySchema = z
  .object({
    page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().min(1).default(1)),
    limit: z.preprocess(emptyStringToUndefined, z.coerce.number().int().min(1).max(100).default(50)),
    ordemTesteId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }).optional(),
    ),
    plantaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
  })
  .strict();

export const createLoteBodySchema = z
  .object({
    modeloId: z.string().uuid({ message: 'modeloId deve ser um UUID válido.' }),
    plantaId: z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }),
    prioridadePcp: z.preprocess(
      (val) => (val === null || (typeof val === 'string' && val.trim() === '') ? undefined : val),
      z.string().trim().min(1).optional().default('NORMAL'),
    ),
    possuiCaixaTeste: z.boolean().optional().default(false),
    permitirAvancoParcial: z.boolean().optional().default(false),
    observacoes: z.string().optional().nullable(),
    slasPorSetor: z.record(z.string(), z.number().int().min(1).max(10080)).optional().nullable(),
  })
  .strict();

export const criarOrdemPcpBodySchema = z
  .object({
    modeloId: z.string().uuid({ message: 'modeloId deve ser um UUID válido.' }),
    plantaId: z.string().uuid({ message: 'plantaId deve ser um UUID válido.' }).optional(),
    prioridadePcp: z.preprocess(
      (val) => (val === null || (typeof val === 'string' && val.trim() === '') ? undefined : val),
      z.enum(['BAIXA', 'NORMAL', 'MEDIA', 'ALTA', 'URGENTE']).optional().default('NORMAL'),
    ),
    permitirAvancoParcial: z.boolean().optional().default(false),
    dataCorte: z
      .string()
      .nullable()
      .optional()
      .refine(
        (value) => value == null || Number.isFinite(new Date(value).getTime()),
        'Previsão de corte inválida.',
      ),
    observacoes: z.string().trim().nullable().optional(),
  })
  .strict();

export const salvarConfiguracaoPecasBodySchema = z
  .object({
    possuiCaixaTeste: z.boolean(),
    pecas: z
      .array(
        z
          .object({
            id: z.string().uuid().optional(),
            catalogoPecaId: z.string().uuid(),
            setorCorteOpcaoId: z.string().uuid(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const etapaRotaModelagemSchema = z
  .object({
    setorId: z.string().uuid(),
    ordem: z.number().int().min(1),
    slaAlvoMin: z.number().int().min(1).max(10080).optional(),
    obrigatorio: z.boolean().optional(),
    tipoExecucao: z.nativeEnum(TipoExecucao).optional(),
    bipagemApenasSaida: z.boolean().optional(),
  })
  .strict();

export const finalizarModelagemBodySchema = z
  .object({
    possuiCaixaTeste: z.boolean().optional(),
    pecas: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            setorCorteOpcaoId: z.string().uuid(),
            catalogoPecaId: z.string().uuid().optional(),
          })
          .strict(),
      )
      .min(1)
      .optional(),
    rota: z.array(etapaRotaModelagemSchema).min(1).optional(),
    slasPorSetor: z.record(z.string(), z.number().int().min(1).max(10080)).optional().nullable(),
  })
  .strict();

export const updateLoteBodySchema = z
  .object({
    status: z.nativeEnum(OrdemTesteStatus).optional(),
    liberadoProducao: z.boolean().optional(),
    permitirAvancoParcial: z.boolean().optional(),
    observacoes: z.string().optional().nullable(),
  })
  .strict();

export const updateManutencaoBodySchema = z
  .object({
    slasPorSetor: z.record(z.string(), z.number().int().min(1).max(10080)).optional().nullable(),
    slas_por_setor: z.record(z.string(), z.number().int().min(1).max(10080)).optional().nullable(),
    permitirAvancoParcial: z.boolean().optional(),
    pecas: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            setorCorteOpcaoId: z.string().uuid(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

export const transicionarOrdemBodySchema = z
  .object({
    statusDestino: z.string().trim().min(1, 'statusDestino é obrigatório'),
    acao: z.string().trim().min(1, 'acao é obrigatória'),
    justificativa: z.string().trim().optional(),
  })
  .strict();

export const vereditoFinalBodySchema = z
  .object({
    resultado: z.nativeEnum(ResultadoAprovacao),
    justificativa: z.string().trim().max(2000).optional().nullable(),
    setorDestinoId: z.string().uuid('Setor de origem da falha inválido.').optional().nullable(),
    pecaId: z.string().uuid('Peça inválida.').optional().nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.resultado === ResultadoAprovacao.REPROVADO) {
      if (!data.justificativa || data.justificativa.trim().length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['justificativa'],
          message: 'A justificativa com pelo menos 5 caracteres é obrigatória para reprovação.',
        });
      }
      if (!data.setorDestinoId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['setorDestinoId'],
          message: 'Selecione o setor de origem da falha para o retrabalho cirúrgico.',
        });
      }
    }
  });

export type VereditoFinalBody = z.infer<typeof vereditoFinalBodySchema>;

export type LoteIdParam = z.infer<typeof loteIdParamSchema>;
export type CodigoBarrasTicketParam = z.infer<typeof codigoBarrasTicketParamSchema>;
export type ListarLotesQuery = z.infer<typeof listarLotesQuerySchema>;
export type ListarLotesRastreamentoTvQuery = z.infer<typeof listarLotesRastreamentoTvQuerySchema>;
export type CreateLoteBody = z.infer<typeof createLoteBodySchema>;
export type CriarOrdemPcpBody = z.infer<typeof criarOrdemPcpBodySchema>;
export type SalvarConfiguracaoPecasBody = z.infer<typeof salvarConfiguracaoPecasBodySchema>;
export type FinalizarModelagemBody = z.infer<typeof finalizarModelagemBodySchema>;
export type UpdateLoteBody = z.infer<typeof updateLoteBodySchema>;
export type UpdateManutencaoBody = z.infer<typeof updateManutencaoBodySchema>;
export type TransicionarOrdemBody = z.infer<typeof transicionarOrdemBodySchema>;
