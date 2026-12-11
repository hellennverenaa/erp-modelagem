import { Router } from 'express';
import { z } from 'zod';
import { pecasController } from '../controllers/pecas.controller';
import { exigirAlgumaPermissao, exigirAlgumaPermissaoOuAdminAutomacao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';

const router = Router();

const modeloIdParamsSchema = z.object({
  modeloId: z.string().uuid('modeloId deve ser um UUID válido.'),
});

const catalogoPecaIdParamsSchema = z.object({
  id: z.string().uuid('id deve ser um UUID válido.'),
});

const listarCatalogoQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const criarCatalogoPecaBodySchema = z.object({
  numero: z.string().trim().min(1, 'Número da peça é obrigatório.').max(20),
  nome: z.string().trim().min(1, 'Nome da peça é obrigatório.').max(150),
  codigoOriginal: z.string().trim().max(60).optional().nullable(),
  descricao: z.string().trim().max(500).optional().nullable(),
});

const atualizarCatalogoPecaBodySchema = z.object({
  numero: z.string().trim().min(1, 'Número da peça é obrigatório.').max(20).optional(),
  nome: z.string().trim().min(1, 'Nome da peça é obrigatório.').max(150).optional(),
  codigoOriginal: z.string().trim().max(60).optional().nullable(),
  descricao: z.string().trim().max(500).optional().nullable(),
});

router.get(
  '/modelo/:modeloId',
  exigirAlgumaPermissao([
    'TELA_CATALOGO_MODELOS',
    'TELA_CATALOGO_PECAS',
    'TELA_GESTAO_ORDENS',
    'TELA_NOVA_ORDEM_TESTE',
  ]),
  validateRequest({ params: modeloIdParamsSchema }),
  pecasController.getPecasPorModelo,
);

router.post(
  '/modelo/:modeloId',
  exigirAlgumaPermissao(['EDITAR_TELA_CATALOGO_MODELOS', 'CONFIGURAR_MODELO_ORDEM']),
  validateRequest({ params: modeloIdParamsSchema }),
  pecasController.postPecasPorModelo,
);

router.get(
  '/',
  exigirAlgumaPermissao(['TELA_CATALOGO_PECAS', 'TELA_CATALOGO_MODELOS', 'TELA_NOVA_ORDEM_TESTE']),
  validateRequest({ query: listarCatalogoQuerySchema }),
  pecasController.getCatalogoPecas,
);

router.post(
  '/',
  exigirAlgumaPermissaoOuAdminAutomacao(['EDITAR_TELA_CATALOGO_PECAS', 'ADMINISTRAR_MODELOS']),
  validateRequest({ body: criarCatalogoPecaBodySchema }),
  pecasController.createCatalogoPeca,
);

router.put(
  '/:id',
  exigirAlgumaPermissaoOuAdminAutomacao(['EDITAR_TELA_CATALOGO_PECAS', 'ADMINISTRAR_MODELOS']),
  validateRequest({ params: catalogoPecaIdParamsSchema, body: atualizarCatalogoPecaBodySchema }),
  pecasController.updateCatalogoPeca,
);

router.delete(
  '/:id',
  exigirAlgumaPermissaoOuAdminAutomacao(['EDITAR_TELA_CATALOGO_PECAS', 'ADMINISTRAR_MODELOS']),
  validateRequest({ params: catalogoPecaIdParamsSchema }),
  pecasController.deleteCatalogoPeca,
);

export default router;
