import { Router } from 'express';
import { ApoioController } from '../controllers/apoio.controller';
import { exigirPermissao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  apoioOrdemTesteIdParamSchema,
  postEtapaApoioBodySchema,
  postLaboratorioApoioBodySchema,
} from '../schemas/apoio.schema';

const router = Router();
const apoioController = new ApoioController();

/**
 * @swagger
 * /api/apoio/etapa:
 *   post:
 *     summary: Inicia ou conclui uma etapa no setor de apoio
 *     description: Controla os subprocessos do apoio (Serigrafia, Bordado, Costura Programada ou Lab Interno).
 *     tags:
 *       - apoio
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ApoioEtapaInput'
 *     responses:
 *       201:
 *         description: Etapa do apoio registrada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 status: { type: string }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/etapa',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  validateRequest({ body: postEtapaApoioBodySchema }),
  apoioController.postEtapa,
);

/**
 * @swagger
 * /api/apoio/laboratorio:
 *   post:
 *     summary: Envia uma amostra do lote de teste para o laboratório interno
 *     description: Abre uma solicitação de teste laboratorial específico para o material.
 *     tags:
 *       - apoio
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ApoioLaboratorioInput'
 *     responses:
 *       201:
 *         description: Envio para laboratório registrado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 enviadoParaLab: { type: boolean }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/laboratorio',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  validateRequest({ body: postLaboratorioApoioBodySchema }),
  apoioController.postLaboratorio,
);

/**
 * @swagger
 * /api/apoio/status/{ordemTesteId}:
 *   get:
 *     summary: Retorna o status de processamento do apoio para uma ordem de teste
 *     description: Informa em qual subprocesso do apoio a ordem se encontra e o histórico.
 *     tags:
 *       - apoio
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: ordemTesteId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID da ordem de teste
 *     responses:
 *       200:
 *         description: Status do apoio retornado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ordemTesteId: { type: string, format: uuid }
 *                 etapaApoioTipo: { type: string }
 *                 status: { type: string }
 *                 tempoProcessamentoMin: { type: integer }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.get(
  '/status/:ordemTesteId',
  exigirPermissao('TELA_BIPAGEM'),
  validateRequest({ params: apoioOrdemTesteIdParamSchema }),
  apoioController.getStatus,
);

export default router;
