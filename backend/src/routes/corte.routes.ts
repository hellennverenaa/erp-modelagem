import { Router } from 'express';
import { CorteController } from '../controllers/corte.controller';
import { exigirPermissao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import { biparCorteBodySchema, distribuirCorteBodySchema } from '../schemas/corte.schema';

const router = Router();
const corteController = new CorteController();

/**
 * @swagger
 * /api/corte/distribuir:
 *   post:
 *     summary: Distribui o lote de corte para as máquinas automáticas
 *     description: Realiza a distribuição de peças conforme a capacidade operativa de cada máquina de corte.
 *     tags:
 *       - corte
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CorteDistribuirInput'
 *     responses:
 *       201:
 *         description: Distribuição efetuada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message: { type: string }
 *                 distribuidos: { type: integer }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/distribuir',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  validateRequest({ body: distribuirCorteBodySchema }),
  corteController.distribuirCorte,
);

/**
 * @swagger
 * /api/corte/bipar:
 *   post:
 *     summary: Executa a bipagem dupla no processo de corte automático
 *     description: Valida o código de barras da peça contra o código da máquina de corte automático antes de iniciar.
 *     tags:
 *       - corte
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CorteBiparInput'
 *     responses:
 *       201:
 *         description: Dupla bipagem validada e registrada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 bipagemDuplaOk: { type: boolean }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/bipar',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  validateRequest({ body: biparCorteBodySchema }),
  corteController.biparCorte,
);

/**
 * @swagger
 * /api/corte/eficiencia:
 *   get:
 *     summary: Retorna a eficiência operacional das máquinas de corte automático
 *     description: Retorna o balanço de peças processadas e perdas de material.
 *     tags:
 *       - corte
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dados de eficiência retornados com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 eficienciaPercentual: { type: number, example: 92.4 }
 *                 pecasCortadas: { type: integer }
 *                 divergenciasDetectadas: { type: integer }
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/eficiencia', exigirPermissao('TELA_BIPAGEM'), corteController.getEficiencia);

export default router;
