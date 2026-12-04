import { z } from 'zod';

export const atualizarConfiguracaoSchema = z.object({
  valor: z.any().refine((val) => val !== undefined && val !== null, {
    message: 'O valor da configuração é obrigatório.',
  }),
  justificativa: z
    .string()
    .trim()
    .min(3, 'A justificativa deve ter pelo menos 3 caracteres.')
    .max(500, 'A justificativa excede o tamanho máximo de 500 caracteres.')
    .optional(),
});

export const opcaoIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador da opção inválido.' }),
  })
  .strict();

export type OpcaoIdParam = z.infer<typeof opcaoIdParamSchema>;

export const filtrosConfiguracaoSchema = z.object({
  categoria: z.string().trim().optional(),
  escopo: z.enum(['global', 'planta', 'setor']).optional(),
  escopoId: z.string().uuid({ message: 'escopoId deve ser um UUID válido.' }).optional(),
  apenasAtivos: z
    .string()
    .transform((val) => val === 'true')
    .optional(),
});
