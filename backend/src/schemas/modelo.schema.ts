import { z } from 'zod';

export const CODIGO_PRODUTO_REGEX = /^[A-Za-z0-9._/-]+$/;

export const codigoProdutoSchema = z
  .string()
  .trim()
  .min(1, 'Código do produto é obrigatório.')
  .max(50, 'Código do produto deve ter no máximo 50 caracteres.')
  .regex(
    CODIGO_PRODUTO_REGEX,
    'Código do produto deve conter apenas caracteres alfanuméricos (e . _ / -).',
  );

export const modeloIdentificacaoSchema = z
  .object({
    marcaId: z.string().uuid({ message: 'marcaId deve ser um UUID válido.' }),
    codigoProduto: codigoProdutoSchema,
    nome: z.string().trim().min(1, 'Nome do modelo é obrigatório.').max(150),
  })
  .strict();
