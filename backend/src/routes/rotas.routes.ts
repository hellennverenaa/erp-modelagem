import { Router } from 'express';
import { RotasController } from '../controllers/rotas.controller';
import { exigirAlgumaPermissaoOuAdminAutomacao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  getRotaQuerySchema,
  rotaModeloIdParamSchema,
  salvarRotaBodySchema,
} from '../schemas/rotas.schema';

const router = Router();
const rotasController = new RotasController();

/**
 * @swagger
 * /api/rotas/modelos:
 *   get:
 *     summary: Lista modelos ativos para configuração de rotas
 *     description: Inclui modelos com ou sem ordem de teste e com ou sem rota cadastrada.
 *     tags: [Rota]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de modelos ativos
 *       401:
 *         description: Não autorizado
 *       403:
 *         description: Acesso negado
 */
router.get(
  '/modelos',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_CONSTRUTOR_ROTA']),
  rotasController.listarModelos,
);

/**
 * @swagger
 * /api/rotas/{modeloId}:
 *   put:
 *     summary: Salva a rota de produção de um modelo em uma planta
 *     tags: [Rota]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: modeloId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RotaSalvarInput'
 *     responses:
 *       200:
 *         description: Rota salva com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Modelo não encontrado
 */
router.put(
  '/:modeloId',
  exigirAlgumaPermissaoOuAdminAutomacao(['EDITAR_TELA_CONSTRUTOR_ROTA', 'CONFIGURAR_MODELO_ORDEM']),
  exigirAlgumaPermissaoOuAdminAutomacao(['EDITAR_ROTA']),
  validateRequest({ params: rotaModeloIdParamSchema, body: salvarRotaBodySchema }),
  rotasController.salvarRota,
);

/**
 * @swagger
 * /api/rotas/{modeloId}:
 *   get:
 *     summary: Obtém a rota de produção de um modelo
 *     tags: [Rota]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: modeloId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: plantaId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Rota de produção do modelo
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Rota não encontrada
 */
router.get(
  '/:modeloId',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_CONSTRUTOR_ROTA', 'TELA_GESTAO_ORDENS', 'TELA_NOVA_ORDEM_TESTE']),
  validateRequest({ params: rotaModeloIdParamSchema, query: getRotaQuerySchema }),
  rotasController.getRota,
);

export default router;
