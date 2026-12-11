import { Router } from 'express';
import { DossieController } from '../controllers/dossie.controller';
import { exigirAlgumaPermissao, exigirPermissao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  dossieIdParamSchema,
  gerarDossieBodySchema,
  ordemTesteIdParamSchema,
} from '../schemas/dossie.schema';

const router = Router();
const dossieController = new DossieController();

/**
 * @swagger
 * /api/dossies/gerar:
 *   post:
 *     summary: Inicia a geração automatizada do dossiê final em PDF
 *     description: Consolida todos os dados do lote de testes de produção em um relatório executivo formatado em PDF.
 *     tags:
 *       - dossie
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/DossieGerarInput'
 *     responses:
 *       201:
 *         description: Geração do dossiê iniciada/concluída com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 urlDocumento: { type: string }
 *                 status: { type: string }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/gerar',
  exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'),
  validateRequest({ body: gerarDossieBodySchema }),
  dossieController.gerarDossie,
);

/**
 * @swagger
 * /api/dossies/download/{id}:
 *   get:
 *     summary: Faz o download do arquivo PDF do dossiê de testes
 *     tags:
 *       - dossie
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID do dossiê de testes
 *     responses:
 *       200:
 *         description: Arquivo PDF retornado com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Dossiê ou arquivo PDF não encontrado
 *       500:
 *         description: Erro interno do servidor
 */
router.get(
  '/ordem/:ordemTesteId/pdf',
  exigirAlgumaPermissao(['TELA_GESTAO_ORDENS', 'TELA_RASTREAMENTO']),
  validateRequest({ params: ordemTesteIdParamSchema }),
  dossieController.downloadDossiePorOrdem,
);

router.get(
  '/download/:id',
  exigirAlgumaPermissao(['TELA_GESTAO_ORDENS', 'TELA_RASTREAMENTO']),
  validateRequest({ params: dossieIdParamSchema }),
  dossieController.downloadDossie,
);

/**
 * @swagger
 * /api/dossies/{id}:
 *   get:
 *     summary: Busca o registro do dossiê de testes pelo ID
 *     description: Permite obter os links para download do PDF consolidado.
 *     tags:
 *       - dossie
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID do dossiê de testes
 *     responses:
 *       200:
 *         description: Dossiê localizado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 urlDocumento: { type: string }
 *                 status: { type: string }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Dossiê não encontrado
 *       500:
 *         description: Erro interno do servidor
 */
router.get(
  '/:id',
  exigirAlgumaPermissao(['TELA_GESTAO_ORDENS', 'TELA_RASTREAMENTO']),
  validateRequest({ params: dossieIdParamSchema }),
  dossieController.getDossieById,
);

export default router;
