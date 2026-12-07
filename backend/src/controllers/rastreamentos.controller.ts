import { Request, Response } from 'express';
import { z } from 'zod';
import { RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { DeclaracaoTransferencia } from '../entities/EventoTransferencia';
import { TrackingDomainError } from '../services/tracking-state-machine.service';
import { FechamentoEncadeadoBloqueadoError } from '../services/transferencia-fluxo.service';
import { rastreamentoOperacaoService } from '../services/rastreamento-operacao.service';
import { logger } from '../config/logger';
import { PlantaScopeError } from '../middlewares/planta-scope';

const isUuidString = (val: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

const biparEntradaSchema = z.object({
  ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
  setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }),
  tipoLote: z.nativeEnum(TipoLote),
  status: z.nativeEnum(RastreamentoStatus).optional(),
  operadorId: z.string().uuid({ message: 'operadorId deve ser um UUID válido.' }).optional().nullable(),
  operadorEntradaId: z.string().uuid({ message: 'operadorEntradaId deve ser um UUID válido.' }).optional().nullable(),
  codigoCrachao: z.string().optional().nullable(),
  pecaId: z.string().uuid().optional().nullable(),
  estacaoId: z.string().uuid().optional().nullable(),
  codigoTicket: z.string().trim().min(1).max(64).optional(),
});

const biparSaidaSchema = z.object({
  ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
  setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }),
  tipoLote: z.nativeEnum(TipoLote).optional().default(TipoLote.LOTE_PRINCIPAL),
  operadorId: z.string().uuid({ message: 'operadorId deve ser um UUID válido.' }).optional().nullable(),
  operadorSaidaId: z.string().uuid({ message: 'operadorSaidaId deve ser um UUID válido.' }).optional().nullable(),
  codigoCrachao: z.string().optional().nullable(),
  pecaId: z.string().uuid().optional().nullable(),
  codigoTicket: z.string().trim().min(1).max(64).optional(),
});

const registrarTransferenciaSchema = z.object({
  codigoTicket: z.string().trim().min(1, 'codigoTicket é obrigatório'),
  setorDestinoId: z.string().uuid().optional(),
  setorOrigemId: z.string().uuid().optional(),
  tipoLote: z.nativeEnum(TipoLote).optional().default(TipoLote.LOTE_PRINCIPAL),
  declaracao: z.nativeEnum(DeclaracaoTransferencia),
  chaveIdempotencia: z.string().trim().optional(),
  codigoCrachao: z.string().trim().min(1, 'codigoCrachao é obrigatório'),
  observacao: z.string().trim().optional().nullable(),
}).superRefine((data, ctx) => {
  if (
    data.declaracao === DeclaracaoTransferencia.PARCIAL &&
    (!data.observacao || data.observacao.trim().length === 0)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Uma justificativa/observação é obrigatória para transferências parciais.',
      path: ['observacao'],
    });
  }
});

const concluirUltimoSetorSchema = z.object({
  codigoTicket: z.string().trim().min(1, 'codigoTicket é obrigatório'),
  tipoLote: z.nativeEnum(TipoLote).optional(),
  chaveIdempotencia: z.string().trim().optional(),
  codigoCrachao: z.string().trim().min(1, 'codigoCrachao é obrigatório'),
  observacao: z.string().trim().optional().nullable(),
});

const reabrirSetorSchema = z.object({
  ordemTesteId: z.string().uuid({ message: 'ordemTesteId deve ser um UUID válido.' }),
  setorId: z.string().uuid({ message: 'setorId deve ser um UUID válido.' }),
  tipoLote: z.nativeEnum(TipoLote).optional().default(TipoLote.LOTE_PRINCIPAL),
  codigoCrachao: z.string().trim().min(1, 'codigoCrachao é obrigatório'),
  justificativa: z.string().trim().min(5, 'A justificativa deve conter pelo menos 5 caracteres.'),
});

function responderErroDominio(res: Response, error: unknown, req: Request, contexto: string, mensagemInterna: string): Response {
  if (error instanceof FechamentoEncadeadoBloqueadoError) {
    return res.status(error.statusCode).json({
      error: error.message,
      code: error.code,
      setorBloqueadorId: error.setorBloqueadorId,
      setorBloqueadorNome: error.setorBloqueadorNome,
      setorOrigemNome: error.setorOrigemNome,
    });
  }

  if (error instanceof TrackingDomainError || error instanceof PlantaScopeError) {
    return res.status(error.statusCode).json({
      error: error.message,
      code: error.code,
    });
  }

  logger.error({ err: error, requestId: req.requestId, body: req.body, params: req.params }, `[RastreamentosController.${contexto}] Erro:`);
  return res.status(500).json({
    error: mensagemInterna,
    code: 'INTERNAL_ERROR',
  });
}

export class RastreamentosController {
  public biparEntrada = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = biparEntradaSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { ordemTesteId, setorId, tipoLote, pecaId, estacaoId, codigoCrachao, codigoTicket, status } = parseResult.data;
    let operadorId = req.user?.userId;
    if (!operadorId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    const localOperadorId = await rastreamentoOperacaoService.resolveLocalOperadorId(req.user);
    if (localOperadorId) operadorId = localOperadorId;

    try {
      if (codigoCrachao) {
        operadorId = await rastreamentoOperacaoService.resolverOperadorPorCracha(codigoCrachao);
      }

      const { salvoPopulado, statusHttp } = await rastreamentoOperacaoService.executarBipagemEntrada({
        ordemTesteId,
        setorId,
        tipoLote,
        status,
        pecaId,
        estacaoId,
        codigoTicket,
        operadorId,
        user: req.user,
      });

      return res.status(statusHttp).json({
        message: 'Bipagem de entrada registrada com sucesso.',
        rastreamento: salvoPopulado,
      });
    } catch (error) {
      return responderErroDominio(res, error, req, 'biparEntrada', 'Erro interno ao registrar bipagem de entrada.');
    }
  };

  public biparSaida = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = biparSaidaSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { ordemTesteId, setorId, tipoLote, pecaId, operadorId: bodyOperadorId, operadorSaidaId, codigoCrachao, codigoTicket } =
      parseResult.data;
    let operadorId = bodyOperadorId || operadorSaidaId || req.user?.userId;
    if (!operadorId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    const localOperadorId = await rastreamentoOperacaoService.resolveLocalOperadorId(req.user);
    if (localOperadorId) operadorId = localOperadorId;

    try {
      if (codigoCrachao) {
        operadorId = await rastreamentoOperacaoService.resolverOperadorPorCracha(codigoCrachao);
      }

      const {
        atualizadoPopulado,
        sla,
        isSetorHandoffAutomatico,
        aguardandoQualidade,
        handoffResult,
      } = await rastreamentoOperacaoService.executarBipagemSaida({
        ordemTesteId,
        setorId,
        tipoLote,
        pecaId,
        codigoTicket,
        operadorId,
        user: req.user,
      });

      if (aguardandoQualidade) {
        return res.status(200).json({
          message: 'Bipagem de saída registrada com sucesso. Aguardando aprovação da Inspeção de Qualidade.',
          rastreamento: atualizadoPopulado,
          sla,
          aguardandoQualidade: true,
        });
      }

      if (isSetorHandoffAutomatico && handoffResult?.aguardandoParalelos) {
        return res.status(200).json({
          message: 'Bipagem de saída registrada com sucesso. Aguardando a conclusão dos demais setores paralelos.',
          rastreamento: atualizadoPopulado,
          sla,
        });
      }

      return res.status(200).json({
        message: 'Bipagem de saída registrada com sucesso. Handoff concluído.',
        rastreamento: atualizadoPopulado,
        sla,
      });
    } catch (error) {
      return responderErroDominio(res, error, req, 'biparSaida', 'Erro interno ao registrar bipagem de saída.');
    }
  };

  public getHistorico = async (req: Request, res: Response): Promise<Response> => {
    const ordemTesteId = req.params['ordemTesteId'] as string;
    if (!ordemTesteId || !/^[0-9a-f-]{36}$/i.test(String(ordemTesteId))) {
      return res.status(400).json({ error: 'ordemTesteId inválido.', code: 'VALIDATION_ERROR' });
    }

    try {
      const resultado = await rastreamentoOperacaoService.buscarHistoricoOrdem(ordemTesteId, req.user);
      return res.status(200).json(resultado);
    } catch (error) {
      return responderErroDominio(res, error, req, 'getHistorico', 'Erro interno ao buscar histórico de rastreamento.');
    }
  };

  public registrarTransferencia = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = registrarTransferenciaSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados de transferência inválidos.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    if (!req.user?.userId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    try {
      const resultado = await rastreamentoOperacaoService.executarTransferencia({
        ...parseResult.data,
        observacao: parseResult.data.observacao ?? undefined,
        user: req.user,
      });

      return res.status(200).json({
        message: 'Transferência registrada com sucesso.',
        resultado: {
          evento: resultado.evento,
          origemEncerrada: resultado.origemEncerrada,
          setorDestinoAberto: resultado.setorDestinoAberto,
          setoresAbertos: resultado.setoresAbertos,
          setoresConcluidos: resultado.setoresConcluidos,
          idempotente: Boolean(resultado.idempotente),
        },
      });
    } catch (error) {
      return responderErroDominio(res, error, req, 'registrarTransferencia', 'Erro interno ao processar transferência de fluxo.');
    }
  };

  public concluirUltimoSetor = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = concluirUltimoSetorSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados inválidos para conclusão do último setor.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    if (!req.user?.userId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    try {
      const resultado = await rastreamentoOperacaoService.executarConclusaoUltimoSetor({
        ...parseResult.data,
        observacao: parseResult.data.observacao ?? undefined,
        user: req.user,
      });

      return res.status(200).json({
        message: 'Conclusão final do último setor registrada com sucesso.',
        resultado: {
          evento: resultado.evento,
          origemEncerrada: resultado.origemEncerrada,
          setorDestinoAberto: resultado.setorDestinoAberto,
          setoresAbertos: resultado.setoresAbertos,
          setoresConcluidos: resultado.setoresConcluidos,
          idempotente: Boolean(resultado.idempotente),
        },
      });
    } catch (error) {
      return responderErroDominio(res, error, req, 'concluirUltimoSetor', 'Erro interno ao concluir o último setor da rota.');
    }
  };

  public reabrirSetorEncerrado = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = reabrirSetorSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados inválidos para reabertura do setor.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    if (!req.user?.userId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    try {
      const resultado = await rastreamentoOperacaoService.executarReaberturaSetor({
        ...parseResult.data,
        ipAddress: req.ip || null,
        user: req.user,
      });

      return res.status(200).json({
        message: 'Setor reaberto com sucesso no fluxo parcial.',
        resultado,
      });
    } catch (error) {
      return responderErroDominio(res, error, req, 'reabrirSetorEncerrado', 'Erro interno ao reabrir setor encerrado.');
    }
  };

  public getEstadoFluxoOrdem = async (req: Request, res: Response): Promise<Response> => {
    const { ordemTesteId } = req.params;
    if (!ordemTesteId || !isUuidString(String(ordemTesteId))) {
      return res.status(400).json({ error: 'ordemTesteId inválido.', code: 'VALIDATION_ERROR' });
    }

    try {
      const estado = await rastreamentoOperacaoService.buscarEstadoFluxoOrdem(String(ordemTesteId), req.user);
      return res.json(estado);
    } catch (error) {
      return responderErroDominio(res, error, req, 'getEstadoFluxoOrdem', 'Erro interno ao consultar estado de fluxo da ordem.');
    }
  };
}
