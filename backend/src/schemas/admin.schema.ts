import { z } from 'zod';
import { TipoExecucao } from '../entities/RotaModelo';
import { codigoProdutoSchema, modeloIdentificacaoSchema } from './modelo.schema';

/**
 * Converte strings vazias ou apenas espaços em `undefined` antes da validação de query params.
 */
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

export const adminIdParamSchema = z
  .object({
    id: z.string().uuid({ message: 'Identificador inválido.' }),
  })
  .strict();

export const adminPerfilIdParamSchema = z
  .object({
    perfilId: z.string().uuid({ message: 'Identificador de perfil inválido.' }),
  })
  .strict();

export const createPerfilBodySchema = z
  .object({
    nome: z.string().trim().min(2, 'Informe um nome com pelo menos 2 caracteres.').max(50),
    descricao: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const updatePerfilBodySchema = z
  .object({
    nome: z.string().trim().min(2, 'Informe um nome com pelo menos 2 caracteres.').max(50).optional(),
    descricao: z.string().trim().max(500).optional().nullable(),
    ativo: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.nome !== undefined || data.descricao !== undefined || data.ativo !== undefined, {
    message: 'Informe ao menos um campo para atualizar.',
  });

export const listarSetoresQuerySchema = z
  .object({
    incluirInativos: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    plantaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
  })
  .strict();

export const patchSetorBodySchema = z
  .object({
    ativo: z.boolean().optional(),
    nome: z.string().trim().min(1, 'O nome do setor é obrigatório.').max(100).optional(),
    ordemFluxo: z.number().int().min(0).max(10000).optional(),
    isCondicional: z.boolean().optional(),
    slaPadraoMin: z
      .number()
      .int('O SLA padrão deve ser um número inteiro em minutos.')
      .min(1, 'O SLA padrão deve ser de pelo menos 1 minuto.')
      .max(10080, 'O SLA padrão não pode exceder 10080 minutos (7 dias).')
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.ativo !== undefined ||
      data.nome !== undefined ||
      data.ordemFluxo !== undefined ||
      data.isCondicional !== undefined ||
      data.slaPadraoMin !== undefined,
    { message: 'Informe ao menos um campo do setor para atualizar.' },
  );

export const configOpcoesQuerySchema = z
  .object({
    categoria: z.preprocess(emptyStringToUndefined, z.string().trim().min(1).max(100).optional()),
  })
  .strict();

export const listarPlantasQuerySchema = z
  .object({
    incluirInativas: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    plantaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
  })
  .strict();

export const listarUsuariosQuerySchema = z
  .object({
    plantaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
    q: z.preprocess(emptyStringToUndefined, z.string().trim().max(120).optional()),
    page: z.preprocess(emptyStringToUndefined, z.coerce.number().int().min(1).optional()),
    limit: z.preprocess(emptyStringToUndefined, z.coerce.number().int().min(1).max(200).optional()),
  })
  .strict();

export type ListarUsuariosQuery = z.infer<typeof listarUsuariosQuerySchema>;

export const patchPlantaBodySchema = z
  .object({
    ativo: z.boolean().optional(),
    nome: z.string().trim().min(1, 'O nome da planta é obrigatório.').max(150).optional(),
    endereco: z.preprocess((val) => (val === null ? '' : val), z.string().trim().max(255).optional()),
    cidade: z.preprocess((val) => (val === null ? '' : val), z.string().trim().max(100).optional()),
    estado: z.preprocess((val) => (val === null ? '' : val), z.string().trim().max(2).optional()),
  })
  .strict()
  .refine(
    (data) =>
      data.ativo !== undefined ||
      data.nome !== undefined ||
      data.endereco !== undefined ||
      data.cidade !== undefined ||
      data.estado !== undefined,
    { message: 'Informe ao menos um campo da planta para atualizar.' },
  );

export const criarTransicaoBodySchema = z
  .object({
    statusOrigem: z.string().trim().min(2, 'Informe a etapa atual.').max(50),
    statusDestino: z.string().trim().min(2, 'Informe a próxima etapa.').max(50),
    acaoNecessaria: z.string().trim().min(2, 'Informe a ação necessária.').max(100),
    permissaoNecessaria: z.preprocess(
      emptyStringToUndefined,
      z.string().trim().min(1).max(100).nullable().optional(),
    ),
    exigeChecklist: z.boolean().optional().default(false),
    bloqueiaSeDivergencia: z.boolean().optional().default(false),
    setorTipo: z.preprocess(
      emptyStringToUndefined,
      z.string().trim().min(1).max(50).nullable().optional(),
    ),
    descricao: z.preprocess(
      emptyStringToUndefined,
      z.string().trim().max(500).nullable().optional(),
    ),
    ordem: z.number().int().min(0).max(10000).optional(),
    ativo: z.boolean().optional().default(true),
  })
  .strict();

export const atualizarTransicaoBodySchema = z
  .object({
    ativo: z.boolean().optional(),
    exigeChecklist: z.boolean().optional(),
    bloqueiaSeDivergencia: z.boolean().optional(),
    descricao: z.string().trim().max(500).nullable().optional(),
    ordem: z.number().int().min(0).max(10000).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.ativo !== undefined ||
      data.exigeChecklist !== undefined ||
      data.bloqueiaSeDivergencia !== undefined ||
      data.descricao !== undefined ||
      data.ordem !== undefined,
    { message: 'Informe ao menos um campo da transição para atualizar.' },
  );

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const corHexSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed.toLowerCase();
    }
    return val;
  },
  z
    .string()
    .regex(HEX_COLOR_REGEX, 'Informe uma cor hexadecimal válida no formato #RRGGBB.')
    .nullable()
    .optional(),
);

export const createMarcaBodySchema = z
  .object({
    nome: z
      .string()
      .trim()
      .min(1, 'O nome da marca é obrigatório.')
      .max(100, 'O nome da marca deve ter no máximo 100 caracteres.'),
    corHex: corHexSchema,
  })
  .strict();

export const updateMarcaBodySchema = z
  .object({
    nome: z
      .string()
      .trim()
      .min(1, 'O nome da marca é obrigatório.')
      .max(100, 'O nome da marca deve ter no máximo 100 caracteres.')
      .optional(),
    ativo: z.boolean().optional(),
    corHex: corHexSchema,
  })
  .strict()
  .refine((data) => data.nome !== undefined || data.ativo !== undefined || data.corHex !== undefined, {
    message: 'Informe o nome, a cor ou o status da marca para atualizar.',
  });

export const createModeloRascunhoBodySchema = z
  .object({
    ...modeloIdentificacaoSchema.shape,
    dataCorte: z
      .string()
      .nullable()
      .optional()
      .refine(
        (value) => value == null || Number.isFinite(new Date(value).getTime()),
        'Informe uma previsão de corte válida.',
      ),
  })
  .strict();

export const updatePrevisaoCorteBodySchema = z
  .object({
    dataCorte: z
      .string()
      .trim()
      .min(1, 'Informe uma previsão de corte válida.')
      .refine((value) => Number.isFinite(new Date(value).getTime()), 'Informe uma previsão de corte válida.'),
  })
  .strict();

export const createModeloBodySchema = z
  .object({
    ...modeloIdentificacaoSchema.shape,
    dataCorte: z.string().optional().nullable(),
    mfmReferenciaUrl: z.string().url().optional().nullable(),
    fichaTecnicaUrl: z.string().url().optional().nullable(),
    pecas: z
      .array(
        z
          .object({
            catalogoPecaId: z.string().uuid(),
            setorCorteOpcaoId: z.string().uuid(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const updateModeloBodySchema = z
  .object({
    marcaId: z.string().uuid('Selecione uma marca válida.').optional(),
    codigoProduto: codigoProdutoSchema.optional(),
    nome: z.string().trim().min(1, 'Nome do modelo é obrigatório.').max(150).optional(),
    dataCorte: z.string().optional().nullable(),
    ativo: z.boolean().optional(),
  })
  .strict();

export const atualizarPecasModeloBodySchema = z
  .object({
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
      .min(1, 'Informe peças e sub-setores válidos para o modelo.'),
  })
  .strict();

export const auditoriaRbacQuerySchema = z
  .object({
    offset: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(0).max(100000).default(0),
    ),
    limit: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100).default(30),
    ),
  })
  .strict();

export const permissaoItemBodySchema = z
  .object({
    perfilId: z.string().uuid({ message: 'Identificador de perfil inválido.' }),
    setorId: z.preprocess(
      (val) => {
        if (val === undefined || val === null || val === '' || val === 'null' || val === 'undefined') {
          return null;
        }
        return val;
      },
      z.string().uuid({ message: 'Identificador de setor inválido.' }).nullable().optional(),
    ),
    acao: z.string().trim().min(1, 'Ação da permissão é obrigatória.'),
    permitido: z.boolean(),
  })
  .strict();

export const updatePermissoesBodySchema = z.union([
  z
    .array(permissaoItemBodySchema)
    .min(1, 'Envie entre 1 e 500 permissões por atualização.')
    .max(500, 'Envie entre 1 e 500 permissões por atualização.'),
  permissaoItemBodySchema,
]);

export const updateUsuarioPerfilBodySchema = z
  .object({
    perfilId: z.string().uuid({ message: 'Identificador de perfil inválido.' }),
    setorId: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().uuid({ message: 'Identificador de setor inválido.' }).nullable().optional(),
    ),
    plantaId: z.string().uuid({ message: 'Identificador de planta inválido.' }).optional(),
    ativo: z.boolean().optional(),
  })
  .strict();

export const createUsuarioBodySchema = z
  .object({
    usuario: z
      .string()
      .trim()
      .min(2, 'Informe o login corporativo com pelo menos 2 caracteres.')
      .max(50, 'O login corporativo deve ter no máximo 50 caracteres.')
      .regex(
        /^[a-zA-Z0-9._-]+$/,
        'Informe um login corporativo válido (apenas letras, números, ponto, hífen ou underscore).',
      )
      .transform((val) => val.toLowerCase()),
    nomeCompleto: z
      .string()
      .trim()
      .min(2, 'Informe o nome completo com pelo menos 2 caracteres.')
      .max(200, 'O nome completo deve ter no máximo 200 caracteres.'),
    perfilId: z.string().uuid({ message: 'Identificador de perfil inválido.' }),
    plantaId: z.preprocess(
      emptyStringToUndefined,
      z.string().uuid({ message: 'Identificador de planta inválido.' }).optional(),
    ),
    setorId: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().uuid({ message: 'Identificador de setor inválido.' }).nullable().optional(),
    ),
  })
  .strict();

export const updateUsuarioPermissaoPausaSlaBodySchema = z
  .object({
    permitido: z.boolean(),
  })
  .strict();

function parseOptionalJsonField<T>(schema: z.ZodType<T>) {
  return z.preprocess((val) => {
    if (val === undefined || val === null || val === '') return undefined;
    if (typeof val === 'string') {
      try {
        return JSON.parse(val);
      } catch {
        return val;
      }
    }
    return val;
  }, schema.optional());
}

export const importarFichaTecnicaFormFieldsSchema = z
  .object({
    plantaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
    marcaId: z.preprocess(emptyStringToUndefined, z.string().uuid().optional()),
    incluirPreFabricado: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    incluirVulcanizado: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    modoAtualizacao: z.preprocess(
      emptyStringToUndefined,
      z.enum(['BLOQUEAR', 'ATUALIZAR_PERMITIDOS']).optional(),
    ),
    pecasOverrides: parseOptionalJsonField(z.record(z.string(), z.string().uuid())),
    slasPorSetor: parseOptionalJsonField(z.record(z.string(), z.number().int().min(1).max(10080))),
  })
  .strict();

export const importarFichaTecnicaJsonBodySchema = z
  .object({
    plantaId: z.string().uuid().optional(),
    marcaId: z.string().uuid({ message: 'marcaId deve ser um UUID válido.' }).nullable().optional(),
    marcaNome: z.string().trim().min(1).max(100).nullable().optional(),
    marcaInferidaNome: z.string().trim().min(1).max(100).nullable().optional(),
    modoAtualizacao: z.enum(['BLOQUEAR', 'ATUALIZAR_PERMITIDOS']).optional(),
    slasPorSetor: z.record(z.string(), z.number().int().min(1).max(10080)).optional().nullable(),
    modelo: z
      .object({
        codigoProduto: z.string().trim().min(1, 'Código do produto é obrigatório.').max(50),
        nome: z.string().trim().min(1, 'Nome do modelo é obrigatório.').max(150),
        referencia: z.string().trim().max(50).nullable().optional(),
        cor: z.string().trim().max(100).nullable().optional(),
      })
      .strict(),
    pecas: z
      .array(
        z
          .object({
            catalogoPecaId: z.string().uuid(),
            setorCorteOpcaoId: z.string().uuid().nullable().optional(),
            descricao: z.string().trim().max(1000).nullable().optional(),
          })
          .strict(),
      )
      .min(1, 'Informe ao menos uma peça válida do catálogo.'),
    rota: z
      .array(
        z
          .object({
            setorId: z.string().uuid().nullable().optional(),
            ordem: z.number().int().min(1),
            slaAlvoMin: z.number().int().min(1).max(10080).optional(),
            obrigatorio: z.boolean().optional(),
            tipoExecucao: z.nativeEnum(TipoExecucao).optional(),
            bipagemApenasSaida: z.boolean().optional(),
            pendenteModelagem: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1, 'Informe ao menos uma etapa na rota.'),
    incluirPreFabricado: z.boolean().optional(),
    incluirVulcanizado: z.boolean().optional(),
  })
  .strict();

export type AdminIdParam = z.infer<typeof adminIdParamSchema>;
export type AdminPerfilIdParam = z.infer<typeof adminPerfilIdParamSchema>;
export type CreatePerfilBody = z.infer<typeof createPerfilBodySchema>;
export type UpdatePerfilBody = z.infer<typeof updatePerfilBodySchema>;
export type ListarSetoresQuery = z.infer<typeof listarSetoresQuerySchema>;
export type PatchSetorBody = z.infer<typeof patchSetorBodySchema>;
export type ConfigOpcoesQuery = z.infer<typeof configOpcoesQuerySchema>;
export type ListarPlantasQuery = z.infer<typeof listarPlantasQuerySchema>;
export type PatchPlantaBody = z.infer<typeof patchPlantaBodySchema>;
export type CriarTransicaoBody = z.infer<typeof criarTransicaoBodySchema>;
export type AtualizarTransicaoBody = z.infer<typeof atualizarTransicaoBodySchema>;
export type CreateMarcaBody = z.infer<typeof createMarcaBodySchema>;
export type UpdateMarcaBody = z.infer<typeof updateMarcaBodySchema>;
export type CreateModeloRascunhoBody = z.infer<typeof createModeloRascunhoBodySchema>;
export type UpdatePrevisaoCorteBody = z.infer<typeof updatePrevisaoCorteBodySchema>;
export type CreateModeloBody = z.infer<typeof createModeloBodySchema>;
export type UpdateModeloBody = z.infer<typeof updateModeloBodySchema>;
export type AtualizarPecasModeloBody = z.infer<typeof atualizarPecasModeloBodySchema>;
export type AuditoriaRbacQuery = z.infer<typeof auditoriaRbacQuerySchema>;
export type PermissaoItemBody = z.infer<typeof permissaoItemBodySchema>;
export type UpdatePermissoesBody = z.infer<typeof updatePermissoesBodySchema>;
export type UpdateUsuarioPerfilBody = z.infer<typeof updateUsuarioPerfilBodySchema>;
export type CreateUsuarioBody = z.infer<typeof createUsuarioBodySchema>;
export type UpdateUsuarioPermissaoPausaSlaBody = z.infer<typeof updateUsuarioPermissaoPausaSlaBodySchema>;
export type ImportarFichaTecnicaFormFields = z.infer<typeof importarFichaTecnicaFormFieldsSchema>;
export type ImportarFichaTecnicaJsonBody = z.infer<typeof importarFichaTecnicaJsonBodySchema>;
