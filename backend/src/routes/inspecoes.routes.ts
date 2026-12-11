import { Router } from 'express';
import { upload } from '../middlewares/upload.middleware';
import { InspecoesController } from '../controllers/inspecoes.controller';
import { exigirPermissao, verificarPermissaoSetor } from '../middlewares/rbac.middleware';
import { idempotencyMiddleware } from '../middlewares/idempotency.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  createInspecaoBodySchema,
  createInspecoesBatchBodySchema,
  createRetrabalhoBodySchema,
  getPendentesQuerySchema,
  inspecaoIdParamSchema,
} from '../schemas/inspecoes.schema';

const router = Router();
const inspecoesController = new InspecoesController();

/**
 * @swagger
 * /api/inspecoes:
 *   post:
 *     summary: Registra uma nova inspeção de qualidade de lote/peça
 *     description: Cria o registro de inspeção, abrindo divergências e ordens de retrabalho se o resultado for REPROVADO.
 *     tags:
 *       - inspecoes
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/InspecaoCreateInput'
 *     responses:
 *       201:
 *         description: Inspeção de qualidade registrada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Inspeção de qualidade registrada com sucesso."
 *                 inspecao:
 *                   type: object
 *                   properties:
 *                     id: { type: string, format: uuid }
 *                     ordemTesteId: { type: string, format: uuid }
 *                     setorId: { type: string, format: uuid }
 *                     tipoInspecao: { type: string }
 *                     tipoLote: { type: string }
 *                     resultado: { type: string }
 *                     observacoes: { type: string, nullable: true }
 *                     inspetorId: { type: string, format: uuid }
 *                     dataInspecao: { type: string, format: date-time }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/',
  exigirPermissao('EDITAR_TELA_INSPECAO_QUALIDADE'),
  validateRequest({ body: createInspecaoBodySchema }),
  verificarPermissaoSetor('INSPECIONAR_SETOR', 'body'),
  idempotencyMiddleware(),
  inspecoesController.createInspecao,
);

/**
 * @swagger
 * /api/inspecoes/pendentes:
 *   get:
 *     summary: Lista os rastreamentos pendentes em setores de Gate Obrigatório (Categoria B)
 *     tags:
 *       - inspecoes
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de rastreamentos pendentes de inspeção
 */
router.post(
  '/batch',
  exigirPermissao('EDITAR_TELA_INSPECAO_QUALIDADE'),
  validateRequest({ body: createInspecoesBatchBodySchema }),
  idempotencyMiddleware(),
  inspecoesController.createInspecoesBatch,
);

router.get(
  '/pendentes',
  validateRequest({ query: getPendentesQuerySchema }),
  inspecoesController.getPendentes,
);

/**
 * @swagger
 * /api/inspecoes/divergencias:
 *   get:
 *     summary: Lista as divergências registradas nas inspeções
 *     description: Retorna as divergências ou falhas de qualidade catalogadas nas inspeções.
 *     tags:
 *       - inspecoes
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de divergências retornada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id: { type: string, format: uuid }
 *                   ordemTesteId: { type: string, format: uuid }
 *                   inspecaoId: { type: string, format: uuid, nullable: true }
 *                   pecaId: { type: string, format: uuid, nullable: true }
 *                   setorId: { type: string, format: uuid }
 *                   reportadoPorId: { type: string, format: uuid }
 *                   descricao: { type: string }
 *                   tipoDivergencia: { type: string }
 *                   gravidade: { type: string }
 *                   resolvido: { type: boolean }
 *                   dataResolucao: { type: string, format: date-time, nullable: true }
 *                   resolvidoPorId: { type: string, format: uuid, nullable: true }
 *                   createdAt: { type: string, format: date-time }
 *                   updatedAt: { type: string, format: date-time }
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/divergencias', inspecoesController.getDivergencias);

/**
 * @swagger
 * /api/inspecoes/retrabalho:
 *   post:
 *     summary: Solicita o envio de um lote/peça defeituoso para retrabalho em um setor anterior
 *     description: Cria uma ordem de retrabalho com o diagnóstico de defeito e define o setor de destino para correção.
 *     tags:
 *       - inspecoes
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/InspecaoRetrabalhoInput'
 *     responses:
 *       201:
 *         description: Ordem de retrabalho aberta com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 resolvido: { type: boolean, example: false }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/retrabalho',
  exigirPermissao('EDITAR_TELA_INSPECAO_QUALIDADE'),
  validateRequest({ body: createRetrabalhoBodySchema }),
  inspecoesController.createRetrabalho,
);

/**
 * @swagger
 * /api/inspecoes/{id}/anexos:
 *   get:
 *     summary: Lista as fotos anexadas a uma inspeção
 *     tags:
 *       - inspecoes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Lista de anexos da inspeção
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Inspeção não encontrada
 *   post:
 *     summary: Faz o upload de uma foto de evidência para a inspeção
 *     tags:
 *       - inspecoes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Anexo salvo com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Inspeção não encontrada
 */
router.get(
  '/:id/anexos',
  validateRequest({ params: inspecaoIdParamSchema }),
  inspecoesController.validarAcessoAnexos,
  inspecoesController.getAnexos,
);
router.post(
  '/:id/anexos',
  exigirPermissao('EDITAR_TELA_INSPECAO_QUALIDADE'),
  validateRequest({ params: inspecaoIdParamSchema }),
  inspecoesController.validarAcessoAnexos,
  (req, res, next) => {
    upload.single('file')(req, res, (error) => {
      if (error) {
        const limite = error.code === 'LIMIT_FILE_SIZE';
        res.status(limite ? 413 : 400).json({
          error: limite ? 'A imagem excede o limite de 10 MB.' : 'Envie uma imagem JPEG, PNG, GIF ou WebP no campo file.',
          code: limite ? 'FILE_TOO_LARGE' : 'FILE_INVALID',
        });
        return;
      }
      next();
    });
  },
  inspecoesController.uploadAnexo,
);

export default router;
