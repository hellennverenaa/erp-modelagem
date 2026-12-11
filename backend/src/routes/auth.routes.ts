import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { verificaToken } from '../middlewares/auth.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import { loginBodySchema, validarCrachaBodySchema } from '../schemas/auth.schema';

const router = Router();
const authController = new AuthController();

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Autentica o usuário com credenciais do ERP
 *     description: Realiza a autenticação de login e retorna o token JWT e dados cadastrais básicos.
 *     tags:
 *       - auth
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AuthLoginInput'
 *     responses:
 *       200:
 *         description: Login efetuado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LoginResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Credenciais inválidas
 *       500:
 *         description: Erro interno do servidor
 */
/**
 * @swagger
 * /api/auth/unidades:
 *   get:
 *     summary: Lista as unidades disponíveis para autenticação
 *     description: Retorna as plantas ativas do ERP interseccionadas com o catálogo do DASS Identidades (mantendo SEST disponível via Portal Unix).
 *     tags:
 *       - auth
 *     responses:
 *       200:
 *         description: Lista de unidades disponíveis para login
 *       503:
 *         description: Banco de dados indisponível
 */
router.get('/unidades', authController.unidades);

router.post('/login', validateRequest({ body: loginBodySchema }), authController.login);

router.get('/me', verificaToken, authController.me);

/**
 * @swagger
 * /api/auth/refresh:
 *   post:
 *     summary: Renovação de sessão
 *     description: Usa o cookie HttpOnly da sessão DASS para renovar um access token expirado. O refresh token não é enviado no corpo.
 *     tags:
 *       - auth
 *     responses:
 *       200:
 *         description: Token renovado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token:
 *                   type: string
 *                   example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.newAccess..."
 *       401:
 *         description: Sessão DASS inválida, expirada ou revogada
 *       502:
 *         description: Falha de comunicação com o serviço DASS
 *       503:
 *         description: Serviço DASS indisponível
 */
router.post('/refresh', authController.refresh);

/**
 * @swagger
 * /api/auth/logout:
 *   post:
 *     summary: Realiza o logout do sistema invalidando a sessão
 *     description: Invalida o token JWT ativo e encerra a sessão do usuário.
 *     tags:
 *       - auth
 *     responses:
 *       200:
 *         description: Logout realizado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Logout efetuado com sucesso"
 *       502:
 *         description: Não foi possível revogar a sessão no serviço DASS
 */
router.post('/logout', authController.logout);

/**
 * @swagger
 * /api/auth/validar-cracha:
 *   post:
 *     summary: Valida crachá ou tag RFID para liberação em Modo Quiosque
 *     description: Validação agnóstica de hardware (RFID ou código de barras) de credenciais de gestor.
 *     tags:
 *       - auth
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AuthValidarCrachaInput'
 *     responses:
 *       200:
 *         description: Credencial validada com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Credencial não encontrada ou crachá inválido
 */
router.post(
  '/validar-cracha',
  verificaToken,
  validateRequest({ body: validarCrachaBodySchema }),
  authController.validarCracha,
);

export default router;
