import { Router } from 'express';
import {
  imprimirEtiquetas,
  gerarEtiquetas,
  gerarEtiquetasAsync,
  gerarTicketsSetor,
  gerarTicketsCorte,
  gerarTicketsCompletosDaOrdem,
  gerarTicketsOrdemAsync,
  obterStatusJobEtiqueta,
  downloadJobEtiqueta,
} from '../controllers/etiqueta.controller';
import { exigirAlgumaPermissao, verificarPermissaoSetor } from '../middlewares/rbac.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import {
  etiquetaAsyncQuerySchema,
  etiquetaJobIdParamSchema,
  gerarEtiquetasBodySchema,
  gerarTicketsCorteBodySchema,
  gerarTicketsOrdemBodySchema,
  gerarTicketsSetorBodySchema,
  imprimirEtiquetasBodySchema,
} from '../schemas/etiquetas.schema';

const router = Router();

/**
 * @swagger
 * /api/etiquetas/imprimir:
 *   post:
 *     summary: Imprime PDF de etiquetas a partir de uma lista de DTOs de etiquetas
 *     tags:
 *       - etiquetas
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaImprimirInput'
 *     responses:
 *       200:
 *         description: Documento PDF de etiquetas gerado com sucesso
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Permissão negada
 */
router.post(
  '/imprimir',
  exigirAlgumaPermissao([
    'EDITAR_TELA_GESTAO_ORDENS',
    'EDITAR_TELA_NOVA_ORDEM_TESTE',
    'EDITAR_TELA_BIPAGEM',
  ]),
  validateRequest({ body: imprimirEtiquetasBodySchema }),
  verificarPermissaoSetor('BIPAR_ENTRADA'),
  imprimirEtiquetas,
);

/**
 * @swagger
 * /api/etiquetas/gerar:
 *   post:
 *     summary: Gera um arquivo PDF de etiquetas para impressao
 *     description: Retorna um documento PDF formatado para folha A4 com gabarito de 10 etiquetas destacados (2x5).
 *     tags:
 *       - etiquetas
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: async
 *         schema:
 *           type: string
 *           enum: ['true', 'false']
 *         description: Quando 'true', enfileira a geração assíncrona e retorna 202 Accepted
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaGerarInput'
 *     responses:
 *       200:
 *         description: Documento PDF de etiquetas gerado com sucesso
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       202:
 *         description: Geração enfileirada de forma assíncrona
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT invalido ou ausente
 *       403:
 *         description: Permissao negada para acao IMPRIMIR_ETIQUETA neste setor
 *       404:
 *         description: Nenhuma ordem de teste encontrada
 *       500:
 *         description: Erro interno ao gerar o PDF
 */
router.post(
  '/gerar',
  exigirAlgumaPermissao(['EDITAR_TELA_GESTAO_ORDENS', 'EDITAR_TELA_NOVA_ORDEM_TESTE']),
  validateRequest({ query: etiquetaAsyncQuerySchema, body: gerarEtiquetasBodySchema }),
  gerarEtiquetas,
);

/**
 * @swagger
 * /api/etiquetas/tickets-setor:
 *   post:
 *     summary: Gera PDF com tickets únicos dos setores de uma ordem
 *     description: Usa folha A4 com duas colunas, cinco linhas e início do gabarito a 13 mm do topo.
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaTicketsSetorInput'
 *     responses:
 *       200:
 *         description: PDF de tickets únicos gerado
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403:
 *         description: Planta não autorizada
 *       404:
 *         description: Ordem ou ticket não encontrado
 *       500:
 *         description: Falha ao gerar PDF
 */
router.post(
  '/tickets-setor',
  exigirAlgumaPermissao([
    'EDITAR_TELA_GESTAO_ORDENS',
    'EDITAR_TELA_NOVA_ORDEM_TESTE',
    'EDITAR_TELA_BIPAGEM',
  ]),
  validateRequest({ body: gerarTicketsSetorBodySchema }),
  gerarTicketsSetor,
);

/**
 * @swagger
 * /api/etiquetas/tickets-corte:
 *   post:
 *     summary: Gera PDF com os tickets agrupados por subsetor de Corte da ordem
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaTicketsOrdemInput'
 *     responses:
 *       200:
 *         description: PDF de tickets de corte gerado
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Ordem ou peças de corte não encontradas
 */
router.post(
  '/tickets-corte',
  exigirAlgumaPermissao([
    'EDITAR_TELA_GESTAO_ORDENS',
    'EDITAR_TELA_NOVA_ORDEM_TESTE',
    'EDITAR_TELA_BIPAGEM',
  ]),
  validateRequest({ body: gerarTicketsCorteBodySchema }),
  gerarTicketsCorte,
);

/**
 * @swagger
 * /api/etiquetas/tickets-ordem:
 *   post:
 *     summary: Gera em um único PDF todos os tickets da ordem (Lote Principal, Caixa Teste e Corte)
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: async
 *         schema:
 *           type: string
 *           enum: ['true', 'false']
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaTicketsOrdemInput'
 *     responses:
 *       200:
 *         description: PDF completo de tickets da ordem gerado
 *       202:
 *         description: Geração enfileirada de forma assíncrona
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Ordem ou tickets não encontrados
 */
router.post(
  '/tickets-ordem',
  exigirAlgumaPermissao([
    'EDITAR_TELA_GESTAO_ORDENS',
    'EDITAR_TELA_NOVA_ORDEM_TESTE',
    'EDITAR_TELA_BIPAGEM',
  ]),
  validateRequest({ query: etiquetaAsyncQuerySchema, body: gerarTicketsOrdemBodySchema }),
  gerarTicketsCompletosDaOrdem,
);

/**
 * @swagger
 * /api/etiquetas/gerar-async:
 *   post:
 *     summary: Enfileira geração assíncrona de etiquetas em PDF
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaGerarInput'
 *     responses:
 *       202:
 *         description: Job de etiquetas enfileirado
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.post(
  '/gerar-async',
  exigirAlgumaPermissao(['EDITAR_TELA_GESTAO_ORDENS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'EDITAR_TELA_BIPAGEM']),
  validateRequest({ query: etiquetaAsyncQuerySchema, body: gerarEtiquetasBodySchema }),
  gerarEtiquetasAsync,
);

/**
 * @swagger
 * /api/etiquetas/tickets-ordem-async:
 *   post:
 *     summary: Enfileira geração assíncrona de todos os tickets da ordem
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EtiquetaTicketsOrdemInput'
 *     responses:
 *       202:
 *         description: Job de tickets da ordem enfileirado
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.post(
  '/tickets-ordem-async',
  exigirAlgumaPermissao(['EDITAR_TELA_GESTAO_ORDENS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'EDITAR_TELA_BIPAGEM']),
  validateRequest({ query: etiquetaAsyncQuerySchema, body: gerarTicketsOrdemBodySchema }),
  gerarTicketsOrdemAsync,
);

/**
 * @swagger
 * /api/etiquetas/jobs/{jobId}:
 *   get:
 *     summary: Consulta o status de processamento de um job assíncrono de etiquetas
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Status do job retornado
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Job não encontrado
 */
router.get(
  '/jobs/:jobId',
  exigirAlgumaPermissao(['EDITAR_TELA_GESTAO_ORDENS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'EDITAR_TELA_BIPAGEM']),
  validateRequest({ params: etiquetaJobIdParamSchema }),
  obterStatusJobEtiqueta,
);

/**
 * @swagger
 * /api/etiquetas/jobs/{jobId}/download:
 *   get:
 *     summary: Baixa o PDF gerado por um job assíncrono de etiquetas
 *     tags: [etiquetas]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Arquivo PDF retornado
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         description: Arquivo de etiquetas não encontrado
 */
router.get(
  '/jobs/:jobId/download',
  exigirAlgumaPermissao(['EDITAR_TELA_GESTAO_ORDENS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'EDITAR_TELA_BIPAGEM']),
  validateRequest({ params: etiquetaJobIdParamSchema }),
  downloadJobEtiqueta,
);

export default router;
