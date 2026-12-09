import { Router } from 'express';
import { RastreamentosController } from '../controllers/rastreamentos.controller';
import { exigirPermissao, verificarPermissaoSetor } from '../middlewares/rbac.middleware';
import { idempotencyMiddleware } from '../middlewares/idempotency.middleware';

const router = Router();
const rastreamentosController = new RastreamentosController();

/**
 * @swagger
 * /api/rastreamentos/bipar-entrada:
 *   post:
 *     summary: Registra a bipagem de entrada em um setor
 *     description: |
 *       Cria um registro de rastreamento com data de entrada correspondente ao momento
 *       da requisição. Valida a permissão BIPAR_ENTRADA via RBAC dinâmico (tabela
 *       perfil_permissoes). Zero hardcode de roles ou setores.
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ordemTesteId
 *               - setorId
 *               - tipoLote
 *             properties:
 *               ordemTesteId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *                 description: UUID da Ordem de Teste
 *               setorId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440001"
 *                 description: UUID do Setor destino da bipagem
 *               tipoLote:
 *                 type: string
 *                 enum: [LOTE_PRINCIPAL, CAIXA_TESTE]
 *                 example: "LOTE_PRINCIPAL"
 *               pecaId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *                 example: null
 *                 description: UUID da Peça (null = ordem inteira/lote pós-corte)
 *               estacaoId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *                 example: null
 *                 description: UUID da Estação de Trabalho/Máquina
 *     responses:
 *       201:
 *         description: Bipagem de entrada registrada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Bipagem de entrada registrada com sucesso."
 *                 rastreamento:
 *                   $ref: '#/components/schemas/Rastreamento'
 *       400:
 *         description: Dados de entrada inválidos (schema Zod)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ValidationError'
 *       401:
 *         description: Token JWT ausente ou inválido
 *       403:
 *         description: Permissão BIPAR_ENTRADA negada para este perfil/setor
 *       409:
 *         description: Já existe bipagem de entrada ativa para este setor/lote
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/bipar-entrada',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  verificarPermissaoSetor('BIPAR_ENTRADA', 'body'),
  idempotencyMiddleware(),
  rastreamentosController.biparEntrada
);

/**
 * @swagger
 * /api/rastreamentos/bipar-saida:
 *   post:
 *     summary: Registra a bipagem de saída com Gate de Qualidade Seletiva
 *     description: |
 *       Finaliza o rastreamento ativo calculando SLA dinâmico (descontando pausas
 *       por ocorrências com interrompeSla=true). Aplica o Gate de Qualidade Seletiva:
 *
 *       **Categoria A — Handoff Automático** (Almoxarifado, Navalha, Telas e Dublagem):
 *       conclui o handoff sem checklist.
 *
 *       **Categoria B — Gate Obrigatório** (demais setores): exige inspeção com resultado
 *       APROVADO ou APROVADO_CONCESSAO (tipo SAIDA_SETOR, LABORATORIO ou LABORATORIO_APOIO).
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ordemTesteId
 *               - setorId
 *             properties:
 *               ordemTesteId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *               setorId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440001"
 *               tipoLote:
 *                 type: string
 *                 enum: [LOTE_PRINCIPAL, CAIXA_TESTE]
 *                 default: LOTE_PRINCIPAL
 *                 example: "LOTE_PRINCIPAL"
 *               pecaId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *                 example: null
 *                 description: UUID da peça (se aplicável)
 *     responses:
 *       200:
 *         description: Bipagem de saída registrada com sucesso (handoff concluído)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 rastreamento:
 *                   $ref: '#/components/schemas/Rastreamento'
 *                 sla:
 *                   type: object
 *                   properties:
 *                     tempoTotalMin:
 *                       type: integer
 *                       description: Tempo total bruto em minutos
 *                     tempoPausadoMin:
 *                       type: integer
 *                       description: Tempo pausado por ocorrências (interrompeSla=true)
 *                     tempoPermanenciaMin:
 *                       type: integer
 *                       description: SLA real (bruto menos pausas)
 *                     ocorrenciasPausadoras:
 *                       type: integer
 *                       description: Quantidade de ocorrências que interromperam o SLA
 *       400:
 *         description: Dados inválidos
 *       401:
 *         description: Token JWT ausente ou inválido
 *       403:
 *         description: Permissão negada (RBAC) ou Gate de Qualidade bloqueado
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - type: object
 *                   properties:
 *                     error:
 *                       type: string
 *                       example: "Saída bloqueada. Este setor exige inspeção de qualidade aprovada."
 *                     code:
 *                       type: string
 *                       example: "GATE_QUALIDADE_OBRIGATORIO"
 *       404:
 *         description: Bipagem de entrada ativa não encontrada
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/bipar-saida',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  verificarPermissaoSetor('BIPAR_SAIDA', 'body'),
  idempotencyMiddleware(),
  rastreamentosController.biparSaida
);

/**
 * @swagger
 * /api/rastreamentos/historico/{ordemTesteId}:
 *   get:
 *     summary: Retorna o histórico de movimentação de uma Ordem de Teste
 *     description: |
 *       Lista cronologicamente todas as bipagens (passagens por setores) de uma
 *       ordem de teste, enriquecida com o tipo de setor (config_opcoes) para
 *       exibição no dashboard gerencial.
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: ordemTesteId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: UUID da Ordem de Teste
 *         example: "550e8400-e29b-41d4-a716-446655440000"
 *     responses:
 *       200:
 *         description: Histórico de rastreamento retornado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ordemTesteId:
 *                   type: string
 *                   format: uuid
 *                 total:
 *                   type: integer
 *                 historico:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Rastreamento'
 *       400:
 *         description: ordemTesteId inválido
 *       401:
 *         description: Token JWT ausente ou inválido
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/historico/:ordemTesteId', rastreamentosController.getHistorico);

/**
 * @swagger
 * /api/rastreamentos/transferencias:
 *   post:
 *     summary: Registra transferência declaratória (Parcial ou Final) entre setores (TASK-048)
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 */
router.post('/transferencias', exigirPermissao('EDITAR_TELA_BIPAGEM'), rastreamentosController.registrarTransferencia);

/**
 * @swagger
 * /api/rastreamentos/transferencias/concluir-ultimo-setor:
 *   post:
 *     summary: Conclui o último setor da rota de uma ordem no fluxo parcial
 *     description: |
 *       Registra a conclusão final do último setor da rota para o ticket informado.
 *       Exige a permissão global `EDITAR_TELA_BIPAGEM` (ou `ADMINISTRAR_BIPAGEM` por retrocompatibilidade).
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - codigoTicket
 *               - codigoCrachao
 *             properties:
 *               codigoTicket:
 *                 type: string
 *                 example: "TK-20261001-001"
 *                 description: Código do ticket do setor em andamento
 *               tipoLote:
 *                 type: string
 *                 enum: [LOTE_PRINCIPAL, CAIXA_TESTE]
 *                 example: "LOTE_PRINCIPAL"
 *               chaveIdempotencia:
 *                 type: string
 *                 example: "concluir-550e8400-1700000000"
 *               codigoCrachao:
 *                 type: string
 *                 example: "4819289288001"
 *                 description: Crachá ou RFID do operador responsável pela conclusão
 *               observacao:
 *                 type: string
 *                 nullable: true
 *                 example: "Último setor concluído após conferência final."
 *     responses:
 *       200:
 *         description: Conclusão final do último setor registrada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Conclusão final do último setor registrada com sucesso."
 *                 resultado:
 *                   type: object
 *                   properties:
 *                     evento:
 *                       type: object
 *                     origemEncerrada:
 *                       type: boolean
 *                     setorDestinoAberto:
 *                       type: boolean
 *                     setoresAbertos:
 *                       type: array
 *                       items:
 *                         type: object
 *                     setoresConcluidos:
 *                       type: array
 *                       items:
 *                         type: object
 *                     idempotente:
 *                       type: boolean
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT ausente ou inválido
 *       403:
 *         description: Permissão EDITAR_TELA_BIPAGEM negada ou bloqueio de fluxo/fechamento encadeado
 *       404:
 *         description: Ticket, ordem de teste ou operador não encontrado
 *       409:
 *         description: Conflito de estado ou concorrência na conclusão do último setor
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/transferencias/concluir-ultimo-setor',
  exigirPermissao('EDITAR_TELA_BIPAGEM'),
  rastreamentosController.concluirUltimoSetor,
);

/**
 * @swagger
 * /api/rastreamentos/transferencias/reabrir-setor:
 *   post:
 *     summary: Reabre um setor previamente encerrado no fluxo parcial
 *     description: |
 *       Reabre um setor encerrado de uma ordem de teste mediante justificativa auditável.
 *       Exige a permissão global granular `REABRIR_SETOR_FLUXO` (com retrocompatibilidade para
 *       perfis que possuam `ADMINISTRAR_BIPAGEM` ou ator autorizado de `ADMIN_AUTOMACAO`).
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ordemTesteId
 *               - setorId
 *               - codigoCrachao
 *               - justificativa
 *             properties:
 *               ordemTesteId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *                 description: UUID da Ordem de Teste
 *               setorId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440001"
 *                 description: UUID do Setor encerrado que será reaberto
 *               tipoLote:
 *                 type: string
 *                 enum: [LOTE_PRINCIPAL, CAIXA_TESTE]
 *                 default: LOTE_PRINCIPAL
 *                 example: "LOTE_PRINCIPAL"
 *               codigoCrachao:
 *                 type: string
 *                 example: "4819289288001"
 *                 description: Crachá ou RFID do responsável pela reabertura
 *               justificativa:
 *                 type: string
 *                 minLength: 5
 *                 example: "Necessário retrabalho complementar no setor antes da expedição."
 *                 description: Justificativa obrigatória com no mínimo 5 caracteres
 *     responses:
 *       200:
 *         description: Setor reaberto com sucesso no fluxo parcial
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Setor reaberto com sucesso no fluxo parcial."
 *                 resultado:
 *                   type: object
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT ausente ou inválido
 *       403:
 *         description: Permissão REABRIR_SETOR_FLUXO negada (RBAC_PERMISSION_DENIED)
 *       404:
 *         description: Ordem de teste, setor ou operador não encontrado
 *       409:
 *         description: Conflito de estado ou concorrência ao reabrir o setor
 *       500:
 *         description: Erro interno do servidor
 */
router.post(
  '/transferencias/reabrir-setor',
  exigirPermissao('REABRIR_SETOR_FLUXO'),
  rastreamentosController.reabrirSetorEncerrado,
);

/**
 * @swagger
 * /api/rastreamentos/estado-ordem/{ordemTesteId}:
 *   get:
 *     summary: Consulta o estado multissetorial da ordem (setores abertos simultaneamente e concluídos)
 *     tags:
 *       - rastreamentos
 *     security:
 *       - bearerAuth: []
 */
router.get('/estado-ordem/:ordemTesteId', rastreamentosController.getEstadoFluxoOrdem);

export default router;
