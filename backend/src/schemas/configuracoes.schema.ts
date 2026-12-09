import { z } from 'zod';

export const atualizarConfiguracaoSchema = z
  .object({
    valor: z.any().refine((val) => val !== undefined && val !== null, {
      message: 'O valor da configuração é obrigatório.',
    }),
    justificativa: z
      .string()
      .trim()
      .min(3, 'A justificativa deve ter pelo menos 3 caracteres.')
      .max(500, 'A justificativa excede o tamanho máximo de 500 caracteres.')
      .optional(),
  })
  .strict();

export const opcaoIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador da opção inválido.' }),
  })
  .strict();

export type OpcaoIdParam = z.infer<typeof opcaoIdParamSchema>;

export const filtrosConfiguracaoSchema = z
  .object({
    categoria: z.string().trim().optional(),
    escopo: z.enum(['global', 'planta', 'setor']).optional(),
    escopoId: z.string().uuid({ message: 'escopoId deve ser um UUID válido.' }).optional(),
    apenasAtivos: z
      .string()
      .transform((val) => val === 'true')
      .optional(),
  })
  .strict();

export const historicoQuerySchema = z
  .object({
    limite: z.coerce
      .number({ message: 'O parâmetro limite deve ser um número inteiro positivo.' })
      .int({ message: 'O parâmetro limite deve ser um número inteiro.' })
      .positive({ message: 'O parâmetro limite deve ser maior que zero.' })
      .max(200, { message: 'O parâmetro limite máximo permitido é 200.' })
      .optional(),
  })
  .strict();

export type HistoricoQuery = z.infer<typeof historicoQuerySchema>;

export const criarOpcaoBodySchema = z
  .object({
    categoria: z
      .string()
      .trim()
      .min(1, 'O campo categoria é obrigatório.')
      .max(100, 'A categoria deve ter no máximo 100 caracteres.'),
    valor: z
      .string()
      .trim()
      .min(1, 'O campo valor é obrigatório.')
      .max(120, 'O valor deve ter no máximo 120 caracteres.'),
    label: z
      .string()
      .trim()
      .min(1, 'O campo label é obrigatório.')
      .max(150, 'O label deve ter no máximo 150 caracteres.'),
    ordem: z.coerce
      .number({ message: 'O campo ordem deve ser um número inteiro.' })
      .int('O campo ordem deve ser um número inteiro.')
      .min(0, 'O campo ordem não pode ser negativo.')
      .optional(),
  })
  .strict();

export type CriarOpcaoBody = z.infer<typeof criarOpcaoBodySchema>;

export const atualizarOpcaoBodySchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, 'O campo label não pode ser vazio.')
      .max(150, 'O label deve ter no máximo 150 caracteres.')
      .optional(),
    ativo: z.boolean({ message: 'O campo ativo deve ser booleano.' }).optional(),
    ordem: z.coerce
      .number({ message: 'O campo ordem deve ser um número inteiro.' })
      .int('O campo ordem deve ser um número inteiro.')
      .min(0, 'O campo ordem não pode ser negativo.')
      .optional(),
  })
  .strict()
  .refine(
    (data) => data.label !== undefined || data.ativo !== undefined || data.ordem !== undefined,
    { message: 'Informe ao menos um campo para atualização (label, ativo ou ordem).' },
  );

export type AtualizarOpcaoBody = z.infer<typeof atualizarOpcaoBodySchema>;
