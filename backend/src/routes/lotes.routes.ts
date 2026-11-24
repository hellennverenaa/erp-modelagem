import { Router } from 'express';
import { LotesController } from '../controllers/lotes.controller';
import { transicoesFluxoController } from '../controllers/transicoes-fluxo.controller';
import { exigirAlgumaPermissao, exigirPermissao } from '../middlewares/rbac.middleware';
import { verificaToken } from '../middlewares/auth.middleware';

const router = Router();
const lotesController = new LotesController();

router.post('/wizard/ordem', exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'), lotesController.criarOrdemPcp);
router.put('/:id/modelagem/pecas', exigirPermissao('CONFIGURAR_MODELO_ORDEM'), lotesController.salvarConfiguracaoPecasModelagem);
router.put('/:id/modelagem/finalizar', exigirPermissao('CONFIGURAR_MODELO_ORDEM'), lotesController.finalizarConfiguracaoModelagem);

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
 *             type: object
 *             required: [modelo, pecas, rota, ordem]
 *             properties:
 *               modelo:
 *                 type: object
 *                 required: [marcaId, codigoProduto, nome]
 *                 properties:
 *                   marcaId: { type: string, format: uuid }
 *                   codigoProduto: { type: string, pattern: '^[0-9]+$' }
 *                   nome: { type: string }
 *               pecas:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [catalogoPecaId, setorCorteOpcaoId]
 *                   properties:
 *                     catalogoPecaId: { type: string, format: uuid }
 *                     setorCorteOpcaoId: { type: string, format: uuid }
 *               rota:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [setorId, ordem]
 *                   properties:
 *                     setorId: { type: string, format: uuid }
 *                     ordem: { type: integer }
 *                     obrigatorio: { type: boolean }
 *                     tipoExecucao: { type: string, enum: [SEQUENCIAL, PARALELO] }
 *                     bipagemApenasSaida: { type: boolean }
 *               ordem:
 *                 type: object
 *                 required: [plantaId, prioridadePcp]
 *                 properties:
 *                   plantaId: { type: string, format: uuid }
 *                   prioridadePcp: { type: string, enum: [BAIXA, MEDIA, ALTA, URGENTE] }
 *                   possuiCaixaTeste: { type: boolean }
 *                   observacoes: { type: string, nullable: true }
 *                   slasPorSetor: { type: object, nullable: true }
 *     responses:
 *       201: { description: Modelo, peças, rota e ordem foram persistidos }
 *       400: { description: Payload inválido ou referência inexistente }
 *       403: { description: Permissão ou planta não autorizada }
 *       409: { description: Código do produto já cadastrado }
 *       500: { description: Transação não concluída }
 */
router.post(
  '/wizard',
  exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'),
  exigirPermissao('EDITAR_ROTA'),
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
 *     responses:
 *       200:
 *         description: Lista de ordens de teste retornada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/OrdemTeste'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/', lotesController.getLotes);
router.get('/rastreamento-tv', lotesController.getLotesRastreamentoTv);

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
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Ordem de teste não encontrada
 *       500:
 *         description: Erro interno do servidor
 */
router.get(
  '/tickets-setor/codigo/:codigoBarras',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  lotesController.getTicketSetorPorCodigo,
);
router.get(
  '/:id/tickets-setor',
  exigirAlgumaPermissao([
    'EDITAR_TELA_GESTAO_ORDENS',
    'EDITAR_TELA_NOVA_ORDEM_TESTE',
    'EDITAR_TELA_BIPAGEM',
  ]),
  lotesController.getTicketsSetor,
);
router.get('/:id', lotesController.getLoteById);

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
 *             type: object
 *             required:
 *               - modeloId
 *               - plantaId
 *               - prioridadePcp
 *             properties:
 *               modeloId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *               plantaId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *               prioridadePcp:
 *                 type: string
 *                 enum: [BAIXA, MEDIA, ALTA]
 *                 example: "ALTA"
 *               possuiCaixaTeste:
 *                 type: boolean
 *                 example: false
 *               observacoes:
 *                 type: string
 *                 example: "Lote piloto de testes"
 *     responses:
 *       201:
 *         description: Ordem de teste criada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/OrdemTeste'
 *       400:
 *         description: Dados de entrada inválidos
 *       401:
 *         description: Token JWT inválido ou ausente
 *       500:
 *         description: Erro interno do servidor
 */
router.post('/', exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'), lotesController.createLote);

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
 *             type: object
 *             properties:
 *               status:
 *                 type: string
 *                 example: "EM_CORTE"
 *               liberadoProducao:
 *                 type: boolean
 *                 example: true
 *               observacoes:
 *                 type: string
 *                 example: "Observação atualizada"
 *     responses:
 *       200:
 *         description: Ordem de teste atualizada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/OrdemTeste'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       404:
 *         description: Ordem de teste não encontrada
 *       500:
 *         description: Erro interno do servidor
 */
router.put('/:id', exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'), lotesController.updateLote);
router.put(
  '/:id/manutencao',
  verificaToken,
  exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'),
  exigirPermissao('CONFIGURAR_ORDEM_TESTE'),
  lotesController.updateManutencao,
);
router.get('/:id/auditoria', exigirPermissao('TELA_GESTAO_ORDENS'), lotesController.getAuditoria);
router.get('/:id/transicoes', transicoesFluxoController.getTransicoesOrdem);
router.post(
  '/:id/transicionar',
  exigirPermissao('EDITAR_TELA_GESTAO_ORDENS'),
  transicoesFluxoController.transicionarOrdem,
);

export default router;
