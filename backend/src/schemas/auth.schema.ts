import { z } from 'zod';

export const loginBodySchema = z
  .object({
    usuario: z
      .string({ message: 'Usuário e senha são obrigatórios.' })
      .trim()
      .min(1, 'Usuário e senha são obrigatórios.')
      .max(100, 'Usuário deve ter no máximo 100 caracteres.'),
    senha: z
      .string({ message: 'Usuário e senha são obrigatórios.' })
      .min(1, 'Usuário e senha são obrigatórios.')
      .max(255, 'Senha excede o limite de caracteres.'),
    unidade: z
      .string()
      .trim()
      .min(1, 'Unidade inválida.')
      .max(20, 'Unidade deve ter no máximo 20 caracteres.')
      .regex(/^[A-Za-z0-9_-]+$/, 'Código de unidade inválido.')
      .transform((val) => val.toUpperCase())
      .optional(),
  })
  .strict();

export const validarCrachaBodySchema = z
  .object({
    codigoCredencial: z
      .string({ message: 'O campo codigoCredencial é obrigatório.' })
      .trim()
      .min(1, 'O campo codigoCredencial é obrigatório.')
      .max(120, 'O campo codigoCredencial deve ter no máximo 120 caracteres.'),
  })
  .strict();

export type LoginBody = z.infer<typeof loginBodySchema>;
export type ValidarCrachaBody = z.infer<typeof validarCrachaBodySchema>;
