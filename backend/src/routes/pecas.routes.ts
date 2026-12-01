import { Router } from 'express';
import { z } from 'zod';
import { pecasController } from '../controllers/pecas.controller';
import { exigirAlgumaPermissao, exigirAlgumaPermissaoOuAdminAutomacao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';

const router = Router();

const modeloIdParamsSchema = z.object({
  modeloId: z.string().uuid('modeloId deve ser um UUID válido.'),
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
  exigirAlgumaPermissao(['TELA_CATALOGO_PECAS', 'TELA_NOVA_ORDEM_TESTE']),
  validateRequest({ query: listarCatalogoQuerySchema }),
  pecasController.getCatalogoPecas,
);

router.post(
  '/',
  exigirAlgumaPermissaoOuAdminAutomacao(['ADMINISTRAR_MODELOS']),
  validateRequest({ body: criarCatalogoPecaBodySchema }),
  pecasController.createCatalogoPeca,
);

export default router;
