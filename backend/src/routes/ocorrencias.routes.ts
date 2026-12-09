import { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import { unlink } from 'node:fs/promises';
import { OcorrenciasController } from '../controllers/ocorrencias.controller';
import { upload } from '../middlewares/upload.middleware';
import { exigirPermissao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  criarOcorrenciaBodySchema,
  ocorrenciaIdParamSchema,
  pecasContextoQuerySchema,
  resolverOcorrenciaBodySchema,
} from '../schemas/ocorrencias.schema';

const router = Router();
const ocorrenciasController = new OcorrenciasController();
const validarCriarOcorrencia = validateRequest({ body: criarOcorrenciaBodySchema });

const parseMultipartOcorrencia: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }

  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const mensagem = err instanceof Error ? err.message : 'Falha no upload da evidência.';
      res.status(400).json({ error: mensagem, code: 'FILE_UPLOAD_ERROR' });
      return;
    }
    next();
  });
};

const validarCriarOcorrenciaComLimpeza: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
  await Promise.resolve(
    validarCriarOcorrencia(req, res, (err?: unknown) => {
      if (err) {
        if (req.file?.path) {
          void unlink(req.file.path).catch(() => undefined);
        }
        next(err);
        return;
      }
      next();
    }),
  );
  if (res.headersSent && req.file?.path) {
    void unlink(req.file.path).catch(() => undefined);
  }
};

router.get(
  '/pecas-contexto',
  exigirPermissao('TELA_BIPAGEM'),
  validateRequest({ query: pecasContextoQuerySchema }),
  ocorrenciasController.getPecasContexto,
);

/**
 * @swagger
 * /api/ocorrencias:
 *   post:
 *     summary: Registra um novo gargalo ou ocorrência de produção
 *     description: Permite relatar problemas, atrasos ou paradas de máquina com a severidade do gargalo.
 *     tags:
 *       - ocorrencias
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/OcorrenciaCreateInput'
 *     responses:
 *       201:
 *         description: Ocorrência cadastrada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 status: { type: string, example: "ABERTA" }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  parseMultipartOcorrencia,
  validarCriarOcorrenciaComLimpeza,
  ocorrenciasController.createOcorrencia,
);

/**
 * @swagger
 * /api/ocorrencias/{id}/anexos:
 *   post:
 *     summary: Faz o upload de uma foto para a ocorrência
 *     description: Salva a foto no servidor e vincula como anexo à ocorrência de produção.
 *     tags:
 *       - ocorrencias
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
 *         description: Foto salva com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Ocorrência não encontrada
 *       500:
 *         description: Erro no upload
 */
router.post(
  '/:id/anexos',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  validateRequest({ params: ocorrenciaIdParamSchema }),
  upload.single('file'),
  ocorrenciasController.uploadAnexo,
);

/**
 * @swagger
 * /api/ocorrencias:
 *   get:
 *     summary: Retorna a lista de todas as ocorrências de produção ativas
 *     description: Lista todas as falhas operacionais e gargalos em aberto no chão de fábrica.
 *     tags:
 *       - ocorrencias
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de ocorrências retornada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id: { type: string, format: uuid }
 *                   ordemTesteId: { type: string, format: uuid }
 *                   setorId: { type: string, format: uuid }
 *                   tipoOcorrencia: { type: string }
 *                   gravidade: { type: string }
 *                   status: { type: string }
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/', exigirPermissao('TELA_BIPAGEM'), ocorrenciasController.getOcorrencias);

/**
 * @swagger
 * /api/ocorrencias/{id}/resolver:
 *   put:
 *     summary: Finaliza e encerra o status de uma ocorrência
 *     description: Registra a solução de um gargalo ou falha de produção, fechando a ocorrência.
 *     tags:
 *       - ocorrencias
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID da ocorrência de produção
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/OcorrenciaResolverInput'
 *     responses:
 *       200:
 *         description: Ocorrência resolvida com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: string, format: uuid }
 *                 status: { type: string, example: "RESOLVIDA" }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Ocorrência não encontrada
 *       500:
 *         description: Erro interno do servidor
 */
router.put(
  '/:id/resolver',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  validateRequest({ params: ocorrenciaIdParamSchema, body: resolverOcorrenciaBodySchema }),
  ocorrenciasController.resolverOcorrencia,
);

export default router;
