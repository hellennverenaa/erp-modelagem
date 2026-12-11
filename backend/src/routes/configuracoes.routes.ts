import { Router } from 'express';
import { ConfiguracoesController } from '../controllers/configuracoes.controller';
import { exigirAlgumaPermissaoOuAdminAutomacao } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  atualizarConfiguracaoSchema,
  atualizarOpcaoBodySchema,
  criarOpcaoBodySchema,
  filtrosConfiguracaoSchema,
  historicoQuerySchema,
  opcaoIdParamSchema,
} from '../schemas/configuracoes.schema';

const router = Router();
const configuracoesController = new ConfiguracoesController();

const LEITURA_CONFIGURACOES_PERMISSOES = [
  'TELA_GESTAO_ORDENS',
  'TELA_CONSTRUTOR_ROTA',
  'TELA_NOVA_ORDEM_TESTE',
  'TELA_BIPAGEM',
  'TELA_GESTAO_RBAC',
  'TELA_TORRE_CONTROLE',
  'TELA_CONFIGURACOES',
  'ADMINISTRAR_CONFIGURACOES',
];

const ESCRITA_CONFIGURACOES_PERMISSOES = [
  'ADMINISTRAR_CONFIGURACOES',
  'TELA_GESTAO_RBAC',
];

/**
 * @swagger
 * /api/configuracoes:
 *   get:
 *     summary: Lista todas as configurações dinâmicas e tipadas do sistema
 *     tags:
 *       - configuracoes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: categoria
 *         schema: { type: string }
 *         description: "Filtrar por categoria (ex: sla, qualidade, etiquetas)"
 *       - in: query
 *         name: escopo
 *         schema: { type: string, enum: [global, planta, setor] }
 *     responses:
 *       200:
 *         description: Lista de configurações retornada com sucesso
 *       401:
 *         description: Não autorizado
 */
router.get(
  '/',
  exigirAlgumaPermissaoOuAdminAutomacao(LEITURA_CONFIGURACOES_PERMISSOES),
  validateRequest({ query: filtrosConfiguracaoSchema }),
  configuracoesController.getConfiguracoes.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/historico:
 *   get:
 *     summary: Retorna histórico recente de auditoria de configurações
 *     tags:
 *       - configuracoes
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Histórico recente de configurações retornado com sucesso
 */
router.get(
  '/historico',
  exigirAlgumaPermissaoOuAdminAutomacao(ESCRITA_CONFIGURACOES_PERMISSOES),
  validateRequest({ query: historicoQuerySchema }),
  configuracoesController.getHistoricoGeral.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/categorias:
 *   get:
 *     summary: Lista todas as categorias e opções auxiliares
 *     tags:
 *       - configuracoes
 *     responses:
 *       200:
 *         description: Categorias auxiliares retornadas com sucesso
 */
router.get(
  '/categorias',
  exigirAlgumaPermissaoOuAdminAutomacao(LEITURA_CONFIGURACOES_PERMISSOES),
  configuracoesController.getCategorias.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/opcoes:
 *   post:
 *     summary: Cadastra uma nova opção em uma categoria auxiliar
 *     tags:
 *       - configuracoes
 */
router.post(
  '/opcoes',
  exigirAlgumaPermissaoOuAdminAutomacao(ESCRITA_CONFIGURACOES_PERMISSOES),
  validateRequest({ body: criarOpcaoBodySchema }),
  configuracoesController.criarOpcao.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/opcoes/{id}:
 *   patch:
 *     summary: Atualiza ou altera status de uma opção auxiliar
 *     tags:
 *       - configuracoes
 */
router.patch(
  '/opcoes/:id',
  exigirAlgumaPermissaoOuAdminAutomacao(ESCRITA_CONFIGURACOES_PERMISSOES),
  validateRequest({ params: opcaoIdParamSchema, body: atualizarOpcaoBodySchema }),
  configuracoesController.atualizarOpcao.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/opcoes/{id}:
 *   delete:
 *     summary: Exclui uma opção auxiliar não vinculada a registros existentes
 *     tags:
 *       - configuracoes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Opção excluída com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Opção não encontrada }
 *       409: { description: Opção em uso por registros vinculados }
 */
router.delete(
  '/opcoes/:id',
  exigirAlgumaPermissaoOuAdminAutomacao(ESCRITA_CONFIGURACOES_PERMISSOES),
  validateRequest({ params: opcaoIdParamSchema }),
  configuracoesController.excluirOpcao.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/opcoes/{categoria}:
 *   get:
 *     summary: "Retorna opções de cadastro por categoria (ex: subsetor_corte)"
 *     tags:
 *       - configuracoes
 *     parameters:
 *       - in: path
 *         name: categoria
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Lista de opções ativas
 */
router.get(
  '/opcoes/:categoria',
  exigirAlgumaPermissaoOuAdminAutomacao(LEITURA_CONFIGURACOES_PERMISSOES),
  configuracoesController.getOpcoesPorCategoria.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/{chave}:
 *   get:
 *     summary: Obtém uma configuração com resolução de escopo (setor -> planta -> global)
 *     tags:
 *       - configuracoes
 *     parameters:
 *       - in: path
 *         name: chave
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Configuração localizada
 *       404:
 *         description: Configuração não encontrada
 */
router.get(
  '/:chave',
  exigirAlgumaPermissaoOuAdminAutomacao(LEITURA_CONFIGURACOES_PERMISSOES),
  configuracoesController.getConfiguracaoPorChave.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/{chave}/historico:
 *   get:
 *     summary: Retorna a trilha de auditoria e versões da configuração
 *     tags:
 *       - configuracoes
 *     parameters:
 *       - in: path
 *         name: chave
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Histórico retornado com sucesso
 */
router.get(
  '/:chave/historico',
  exigirAlgumaPermissaoOuAdminAutomacao(ESCRITA_CONFIGURACOES_PERMISSOES),
  configuracoesController.getHistoricoConfiguracao.bind(configuracoesController)
);

/**
 * @swagger
 * /api/configuracoes/{chave}:
 *   put:
 *     summary: Atualiza o valor de uma configuração dinâmica gravando histórico
 *     tags:
 *       - configuracoes
 *     parameters:
 *       - in: path
 *         name: chave
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - valor
 *             properties:
 *               valor:
 *                 description: Novo valor tipado da configuração
 *               justificativa:
 *                 type: string
 *                 description: Motivo da alteração operacional
 *     responses:
 *       200:
 *         description: Configuração atualizada com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403:
 *         description: Configuração protegida ou permissão negada
 *       404:
 *         description: Configuração não encontrada
 */
router.put(
  '/:chave',
  exigirAlgumaPermissaoOuAdminAutomacao(ESCRITA_CONFIGURACOES_PERMISSOES),
  validateRequest({ body: atualizarConfiguracaoSchema }),
  configuracoesController.updateConfiguracao.bind(configuracoesController)
);

export default router;
