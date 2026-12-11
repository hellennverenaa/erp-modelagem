import { Router } from 'express';
import { LotesController } from '../controllers/lotes.controller';
import { transicoesFluxoController } from '../controllers/transicoes-fluxo.controller';
import {
  exigirAlgumaPermissao,
  exigirPermissao,
  exigirPermissaoVereditoFinal,
} from '../middlewares/rbac.middleware';
import { verificaToken } from '../middlewares/auth.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import { idempotencyMiddleware } from '../middlewares/idempotency.middleware';
import {
  codigoBarrasTicketParamSchema,
  createLoteBodySchema,
  criarOrdemPcpBodySchema,
  finalizarModelagemBodySchema,
  listarLotesQuerySchema,
  listarLotesRastreamentoTvQuerySchema,
  loteIdParamSchema,
  salvarConfiguracaoPecasBodySchema,
  transicionarOrdemBodySchema,
  updateLoteBodySchema,
  updateManutencaoBodySchema,
  vereditoFinalBodySchema,
} from '../schemas/lotes.schema';
import { finalizarNovoTesteSchema } from '../schemas/novo-teste.schema';

const router = Router();
const lotesController = new LotesController();

/**
 * @swagger
 * /api/ordens-teste/wizard/ordem:
 *   post:
 *     summary: Cria uma ordem de teste pelo PCP e envia para fila da Modelagem
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteCriarOrdemPcpInput'
 *     responses:
 *       201: { description: Ordem criada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.post(
  '/wizard/ordem',
  exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'),
  idempotencyMiddleware(),
  validateRequest({ body: criarOrdemPcpBodySchema }),
  lotesController.criarOrdemPcp,
);

/**
 * @swagger
 * /api/ordens-teste/{id}/modelagem/pecas:
 *   put:
 *     summary: Salva a configuração de peças e decisão de Caixa Teste pela Modelagem
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteSalvarPecasModelagemInput'
 *     responses:
 *       200: { description: Configuração de peças salva }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.put(
  '/:id/modelagem/pecas',
  exigirPermissao('CONFIGURAR_MODELO_ORDEM'),
  validateRequest({ params: loteIdParamSchema, body: salvarConfiguracaoPecasBodySchema }),
  lotesController.salvarConfiguracaoPecasModelagem,
);

/**
 * @swagger
 * /api/ordens-teste/{id}/modelagem/finalizar:
 *   put:
 *     summary: Finaliza a configuração da Modelagem congelando a rota e liberando a ordem
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteFinalizarModelagemInput'
 *     responses:
 *       200: { description: Modelagem concluída }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.put(
  '/:id/modelagem/finalizar',
  exigirPermissao('CONFIGURAR_MODELO_ORDEM'),
  validateRequest({ params: loteIdParamSchema, body: finalizarModelagemBodySchema }),
  lotesController.finalizarConfiguracaoModelagem,
);

/**
 * @swagger
 * /api/ordens-teste/wizard:
 *   post:
 *     summary: Finaliza o Novo Teste com gravação atômica
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteFinalizarWizardInput'
 *     responses:
 *       201: { description: Modelo, peças, rota e ordem foram persistidos }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403: { description: Permissão ou planta não autorizada }
 *       409: { description: Código do produto já cadastrado }
 *       500: { description: Transação não concluída }
 */
router.post(
  '/wizard',
  exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'),
  exigirPermissao('EDITAR_ROTA'),
  validateRequest({ body: finalizarNovoTesteSchema }),
  lotesController.finalizarWizard,
);

/**
 * @swagger
 * /api/lotes:
 *   get:
 *     summary: Lista todas as ordens de teste e lotes cadastrados
 *     description: Retorna a listagem completa de ordens de teste de produção.
 *     tags:
 *       - lotes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100 }
 *       - in: query
 *         name: status
 *         schema: { type: string }
 *       - in: query
 *         name: ativosOnly
 *         schema: { type: boolean }
 *       - in: query
 *         name: q
 *         schema: { type: string, maxLength: 120 }
 *     responses:
 *       200:
 *         description: Lista de ordens de teste retornada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/OrdemTeste'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/', validateRequest({ query: listarLotesQuerySchema }), lotesController.getLotes);

/**
 * @swagger
 * /api/lotes/rastreamento-tv:
 *   get:
 *     summary: Lista ordens ativas projetadas para o painel de Rastreamento TV
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *       - in: query
 *         name: ordemTesteId
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Lista retornada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.get(
  '/rastreamento-tv',
  validateRequest({ query: listarLotesRastreamentoTvQuerySchema }),
  lotesController.getLotesRastreamentoTv,
);

/**
 * @swagger
 * /api/lotes/tickets-setor/codigo/{codigoBarras}:
 *   get:
 *     summary: Localiza um ticket de setor pelo código de barras
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: codigoBarras
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Ticket encontrado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Ticket não encontrado }
 */
router.get(
  '/tickets-setor/codigo/:codigoBarras',
  exigirAlgumaPermissao(['TELA_BIPAGEM', 'EDITAR_TELA_BIPAGEM']),
  validateRequest({ params: codigoBarrasTicketParamSchema }),
  lotesController.getTicketSetorPorCodigo,
);

/**
 * @swagger
 * /api/lotes/{id}/tickets-setor:
 *   get:
 *     summary: Lista todos os tickets de setor gerados para uma ordem de teste
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Tickets da ordem retornados }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Ordem não encontrada }
 */
router.get(
  '/:id/tickets-setor',
  exigirAlgumaPermissao([
    'TELA_GESTAO_ORDENS',
    'EDITAR_TELA_GESTAO_ORDENS',
    'EDITAR_TELA_NOVA_ORDEM_TESTE',
    'TELA_BIPAGEM',
    'EDITAR_TELA_BIPAGEM',
  ]),
  validateRequest({ params: loteIdParamSchema }),
  lotesController.getTicketsSetor,
);

/**
 * @swagger
 * /api/lotes/{id}:
 *   get:
 *     summary: Busca os detalhes de uma ordem de teste pelo ID
 *     description: Retorna os detalhes completos de uma ordem de teste específica do sistema.
 *     tags:
 *       - lotes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID da ordem de teste
 *     responses:
 *       200:
 *         description: Ordem de teste encontrada
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/OrdemTeste'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Ordem de teste não encontrada
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/:id', validateRequest({ params: loteIdParamSchema }), lotesController.getLoteById);

/**
 * @swagger
 * /api/lotes:
 *   post:
 *     summary: Cria uma nova ordem de teste de produção (Lote)
 *     description: Cria uma ordem de teste definindo o modelo, planta, prioridade e se possui caixa teste.
 *     tags:
 *       - lotes
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteCreateInput'
 *     responses:
 *       201:
 *         description: Ordem de teste criada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/OrdemTeste'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/',
  exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'),
  validateRequest({ body: createLoteBodySchema }),
  lotesController.createLote,
);

/**
 * @swagger
 * /api/lotes/{id}:
 *   put:
 *     summary: Atualiza o status e dados de uma ordem de teste
 *     description: Atualiza os dados de uma ordem de teste existente.
 *     tags:
 *       - lotes
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID da ordem de teste
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteUpdateInput'
 *     responses:
 *       200:
 *         description: Ordem de teste atualizada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/OrdemTeste'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Ordem de teste não encontrada
 *       500:
 *         description: Erro interno do servidor
 */
router.put(
  '/:id',
  exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'),
  validateRequest({ params: loteIdParamSchema, body: updateLoteBodySchema }),
  lotesController.updateLote,
);

/**
 * @swagger
 * /api/lotes/{id}/manutencao:
 *   put:
 *     summary: Atualiza configurações operacionais (SLAs, peças remanejadas e avanço parcial) da ordem
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteManutencaoInput'
 *     responses:
 *       200: { description: Configuração salva com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.put(
  '/:id/manutencao',
  verificaToken,
  exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'),
  exigirPermissao('CONFIGURAR_ORDEM_TESTE'),
  validateRequest({ params: loteIdParamSchema, body: updateManutencaoBodySchema }),
  lotesController.updateManutencao,
);

/**
 * @swagger
 * /api/lotes/{id}/auditoria:
 *   get:
 *     summary: Lista os eventos de auditoria de uma ordem de teste
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Histórico de auditoria retornado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.get(
  '/:id/auditoria',
  exigirPermissao('TELA_GESTAO_ORDENS'),
  validateRequest({ params: loteIdParamSchema }),
  lotesController.getAuditoria,
);

/**
 * @swagger
 * /api/lotes/{id}/transicoes:
 *   get:
 *     summary: Lista as próximas transições de ciclo de vida permitidas para a ordem
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Transições permitidas retornadas }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.get(
  '/:id/transicoes',
  validateRequest({ params: loteIdParamSchema }),
  transicoesFluxoController.getTransicoesOrdem,
);

/**
 * @swagger
 * /api/lotes/{id}/transicionar:
 *   post:
 *     summary: Executa uma transição de status de ciclo de vida na ordem de teste
 *     tags: [lotes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoteTransicionarInput'
 *     responses:
 *       200: { description: Transição executada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.post(
  '/:id/transicionar',
  exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'),
  validateRequest({ params: loteIdParamSchema, body: transicionarOrdemBodySchema }),
  transicoesFluxoController.transicionarOrdem,
);

router.get(
  '/:id/aprovacoes-finais',
  exigirAlgumaPermissao(['TELA_GESTAO_ORDENS', 'TELA_RASTREAMENTO']),
  validateRequest({ params: loteIdParamSchema }),
  lotesController.getAprovacoesFinais,
);

router.post(
  '/:id/veredito-final',
  exigirPermissaoVereditoFinal,
  validateRequest({ params: loteIdParamSchema, body: vereditoFinalBodySchema }),
  idempotencyMiddleware(),
  lotesController.registrarVereditoFinal,
);

export default router;
