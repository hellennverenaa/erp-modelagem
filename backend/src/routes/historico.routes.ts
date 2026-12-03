import { Router } from 'express';
import { HistoricoController } from '../controllers/historico.controller';
import { validateRequest } from '../middlewares/validateRequest';
import {
  filtrosMovimentacoesHistoricoQuerySchema,
  filtrosOpcoesHistoricoQuerySchema,
} from '../schemas/historico.schema';

const router = Router();
const historicoController = new HistoricoController();

/**
 * @swagger
 * /api/historico/filtros:
 *   get:
 *     summary: Lista as opções de filtro do histórico conforme o escopo de planta autorizado
 *     tags: [historico]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: plantaId
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Plantas, setores e categorias disponíveis
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403:
 *         description: Acesso ou escopo de planta negado
 */
router.get(
  '/filtros',
  validateRequest({ query: filtrosOpcoesHistoricoQuerySchema }),
  historicoController.getOpcoes,
);

/**
 * @swagger
 * /api/historico/movimentacoes:
 *   get:
 *     summary: Consulta o histórico global de auditoria e movimentações operacionais
 *     tags: [historico]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: pagina
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limite
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 25 }
 *       - in: query
 *         name: dataInicio
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: dataFim
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: plantaId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: setorId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: categoria
 *         schema:
 *           type: string
 *           enum: [CONFIGURACAO, ORDEM, BIPAGEM, QUALIDADE, OCORRENCIA, RETRABALHO, CHECKLIST, CORTE_APOIO]
 *       - in: query
 *         name: busca
 *         schema: { type: string, maxLength: 100 }
 *     responses:
 *       200:
 *         description: Página de eventos ordenados por data decrescente
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403:
 *         description: Acesso ou escopo de planta negado
 */
router.get(
  '/',
  validateRequest({ query: filtrosMovimentacoesHistoricoQuerySchema }),
  historicoController.getMovimentacoes,
);

router.get(
  '/movimentacoes',
  validateRequest({ query: filtrosMovimentacoesHistoricoQuerySchema }),
  historicoController.getMovimentacoes,
);

router.get(
  '/exportar',
  validateRequest({ query: filtrosMovimentacoesHistoricoQuerySchema }),
  historicoController.exportarMovimentacoes,
);

export default router;
