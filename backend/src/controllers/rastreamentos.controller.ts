import { Request, Response } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/database';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Usuario } from '../entities/Usuario';
import { TicketSetor } from '../entities/TicketSetor';
import { webSocketService } from '../services/websocket.service';
import {
  trackingStateMachine,
  TrackingDomainError,
  HandoffResult,
} from '../services/tracking-state-machine.service';
import {
  transferenciaFluxoService,
  FechamentoEncadeadoBloqueadoError,
} from '../services/transferencia-fluxo.service';
import { DeclaracaoTransferencia } from '../entities/EventoTransferencia';
import { OrdemTeste } from '../entities/OrdemTeste';
import { logger } from '../config/logger';

const isUuidString = (val: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

async function resolveLocalOperadorId(userObj: any): Promise<string | null> {
  if (!userObj) return null;
  const usuarioRepo = AppDataSource.getRepository(Usuario);
  const candidate = userObj.userId || userObj.id || userObj.usuario || userObj.username;
  if (!candidate || typeof candidate !== 'string') return null;

  if (isUuidString(candidate)) {
    const found = await usuarioRepo.findOne({ where: { id: candidate } });
    if (found) return found.id;
  }

  const foundByUsuario = await usuarioRepo.findOne({ where: { usuario: candidate } });
  if (foundByUsuario) return foundByUsuario.id;

  if (userObj.email && typeof userObj.email === 'string') {
    const foundByEmail = await usuarioRepo.findOne({ where: { email: userObj.email } });
    if (foundByEmail) return foundByEmail.id;
  }

  return null;
}

// ═══ Schemas de Validação Zod ═══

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

async function resolverOperadorPorCrachaObrigatorio(codigoCrachao: string): Promise<string> {
  const crachaoNormalizado = Usuario.normalizarCodigoCrachao(codigoCrachao);
  if (!crachaoNormalizado) {
    throw new TrackingDomainError('O código do crachá é obrigatório.', 'CRACHA_OBRIGATORIO', 400);
  }

  const usuarioRepo = AppDataSource.getRepository(Usuario);
  const operadorReal = await usuarioRepo.findOne({
    where: [
      { codigoCracha: crachaoNormalizado },
      { rfid: crachaoNormalizado },
      { codigoCrachao: crachaoNormalizado },
      { codigoBarrasCracha: crachaoNormalizado },
    ],
  });

  if (!operadorReal) {
    throw new TrackingDomainError('Crachá não cadastrado no sistema.', 'CRACHA_NAO_ENCONTRADO', 404);
  }

  return operadorReal.id;
}

export class RastreamentosController {
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // POST /api/rastreamentos/bipar-entrada
  // Registra a entrada de um lote/peça em um setor via Máquina de Estados
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  public biparEntrada = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = biparEntradaSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { ordemTesteId, setorId, tipoLote, pecaId, estacaoId, codigoCrachao, codigoTicket } = parseResult.data;
    let operadorId = req.user?.userId;

    if (!operadorId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    const localOperadorId = await resolveLocalOperadorId(req.user);
    if (localOperadorId) {
      operadorId = localOperadorId;
    }

    try {
      if (codigoCrachao) {
        const usuarioRepo = AppDataSource.getRepository(Usuario);
        const crachaoNormalizado = Usuario.normalizarCodigoCrachao(codigoCrachao);
        const operadorReal = await usuarioRepo.findOne({
          where: [
            { codigoCracha: crachaoNormalizado },
            { rfid: crachaoNormalizado },
            { codigoCrachao: crachaoNormalizado },
            { codigoBarrasCracha: crachaoNormalizado },
          ],
        });

        if (!operadorReal) {
          return res.status(404).json({
            error: 'Crachá não cadastrado no sistema.',
            code: 'CRACHA_NAO_ENCONTRADO',
          });
        }
        operadorId = operadorReal.id;
      }
      const idOperador = operadorId;

      // Execução atômica com Lock Pessimista na Ordem e Ticket para proteção contra concorrência (Etapa 1.3)
      const { salvoPopulado, statusHttp } = await AppDataSource.transaction(async (manager) => {
        // 1. Lock pessimista na ordem de teste
        const ordemRepo = manager.getRepository(OrdemTeste);
        const ordem = await ordemRepo.findOne({
          where: { id: ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!ordem) {
          throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }

        // 2. Lock pessimista no ticket físico se informado
        if (codigoTicket) {
          await manager.getRepository(TicketSetor).findOne({
            where: { codigoBarras: codigoTicket.trim().toUpperCase() },
            lock: { mode: 'pessimistic_write' },
          });
        }

        // 3. Validação determinística através da Máquina de Estados dentro da transação
        const validacao = await trackingStateMachine.validarEntrada(
          {
            ordemTesteId,
            setorId,
            tipoLote,
            pecaId,
            status: parseResult.data.status,
            codigoTicket,
          },
          manager
        );

        const rastreamentoRepo = manager.getRepository(Rastreamento);

        if (validacao.registroPendente) {
          const registroExistente = validacao.registroPendente;
          registroExistente.dataEntrada = new Date();
          registroExistente.operadorEntradaId = idOperador;
          if (estacaoId) registroExistente.estacaoId = estacaoId;
          registroExistente.status = RastreamentoStatus.EM_PROCESSO;

          const salvo = await rastreamentoRepo.save(registroExistente);
          const salvoPopulado =
            (await rastreamentoRepo.findOne({
              where: { id: salvo.id },
              relations: { setor: true, estacao: true, operadorEntrada: true, operadorSaida: true },
            })) || salvo;

          return { salvoPopulado, statusHttp: 200 };
        }

        // Criação de nova entrada
        const novoRastreamento = rastreamentoRepo.create({
          ordemTesteId,
          setorId,
          tipoLote,
          pecaId: pecaId ?? null,
          estacaoId: estacaoId ?? null,
          operadorEntradaId: idOperador,
          dataEntrada: new Date(),
          status: RastreamentoStatus.EM_PROCESSO,
        });

        const salvo = await rastreamentoRepo.save(novoRastreamento);
        const salvoPopulado =
          (await rastreamentoRepo.findOne({
            where: { id: salvo.id },
            relations: { setor: true, estacao: true, operadorEntrada: true, operadorSaida: true },
          })) || salvo;

        return { salvoPopulado, statusHttp: 201 };
      });

      // WebSocket emitido apenas após o COMMIT da transação
      webSocketService.emit('peca:avanco', { action: 'entrada', data: salvoPopulado });
      webSocketService.emit('rastreamento:atualizado', { action: 'entrada', data: salvoPopulado });

      return res.status(statusHttp).json({
        message: 'Bipagem de entrada registrada com sucesso.',
        rastreamento: salvoPopulado,
      });
    } catch (error) {
      if (error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[RastreamentosController.biparEntrada] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao registrar bipagem de entrada.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // POST /api/rastreamentos/bipar-saida
  // Registra a saída de um lote/peça com cálculo de SLA e Handoff Seletivo
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  public biparSaida = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = biparSaidaSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados de entrada inválidos.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { ordemTesteId, setorId, tipoLote, pecaId, operadorId: bodyOperadorId, operadorSaidaId, codigoTicket } =
      parseResult.data;
    let operadorId = bodyOperadorId || operadorSaidaId || req.user?.userId;

    if (!operadorId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    const localOperadorId = await resolveLocalOperadorId(req.user);
    if (localOperadorId) {
      operadorId = localOperadorId;
    }

    try {
      const { codigoCrachao } = parseResult.data;
      if (codigoCrachao) {
        const usuarioRepo = AppDataSource.getRepository(Usuario);
        const crachaoNormalizado = Usuario.normalizarCodigoCrachao(codigoCrachao);
        const operadorReal = await usuarioRepo.findOne({
          where: [
            { codigoCracha: crachaoNormalizado },
            { rfid: crachaoNormalizado },
            { codigoCrachao: crachaoNormalizado },
            { codigoBarrasCracha: crachaoNormalizado },
          ],
        });

        if (!operadorReal) {
          return res.status(404).json({
            error: 'Crachá não cadastrado no sistema.',
            code: 'CRACHA_NAO_ENCONTRADO',
          });
        }
        operadorId = operadorReal.id;
      }
      const idOperadorSaida = operadorId;

      // Execução atômica com Lock Pessimista na Ordem e Ticket para proteção contra concorrência (Etapa 1.3)
      const {
        atualizadoPopulado,
        sla,
        isSetorHandoffAutomatico,
        handoffResult,
      } = await AppDataSource.transaction(async (manager) => {
        // 1. Lock pessimista na ordem de teste
        const ordemRepo = manager.getRepository(OrdemTeste);
        const ordem = await ordemRepo.findOne({
          where: { id: ordemTesteId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!ordem) {
          throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
        }

        // 2. Lock pessimista no ticket físico se informado
        if (codigoTicket) {
          await manager.getRepository(TicketSetor).findOne({
            where: { codigoBarras: codigoTicket.trim().toUpperCase() },
            lock: { mode: 'pessimistic_write' },
          });
        }

        // 3. Validação determinística através da Máquina de Estados dentro da transação
        const validacao = await trackingStateMachine.validarSaida(
          {
            ordemTesteId,
            setorId,
            tipoLote,
            pecaId,
            codigoTicket,
          },
          manager
        );

        const rastreamento = validacao.rastreamento;
        const agora = new Date();

        // Busca ocorrências de produção pausadoras para cálculo de SLA dinâmico
        const ocorrenciaRepo = manager.getRepository(OcorrenciaProducao);
        const ocorrencias = await ocorrenciaRepo
          .createQueryBuilder('oc')
          .where('(oc.rastreamentoId = :rastreamentoId OR (oc.ordemTesteId = :ordemTesteId AND oc.setorId = :setorId))', {
            rastreamentoId: rastreamento.id,
            ordemTesteId: rastreamento.ordemTesteId,
            setorId: rastreamento.setorId,
          })
          .andWhere('oc.interrompeSla = true')
          .getMany();

        const sla = trackingStateMachine.calcularSla(rastreamento.dataEntrada!, agora, ocorrencias);

        const rastreamentoRepo = manager.getRepository(Rastreamento);
        rastreamento.dataSaida = agora;
        rastreamento.operadorSaidaId = idOperadorSaida;
        rastreamento.inspecaoSaidaId = validacao.inspecaoSaidaId;
        rastreamento.tempoPermanenciaMin = sla.tempoPermanenciaMin;
        rastreamento.tempoPausadoMin = sla.tempoPausadoMin;
        rastreamento.status = RastreamentoStatus.CONCLUIDO;

        const atualizado = await rastreamentoRepo.save(rastreamento);
        const atualizadoPopulado =
          (await rastreamentoRepo.findOne({
            where: { id: atualizado.id },
            relations: { setor: true, estacao: true, operadorEntrada: true, operadorSaida: true },
          })) || atualizado;

        let handoffResult: HandoffResult | null = null;
        if (validacao.isSetorHandoffAutomatico) {
          handoffResult = await trackingStateMachine.processarHandoffAutomatico(
            ordemTesteId,
            setorId,
            tipoLote,
            pecaId,
            idOperadorSaida,
            validacao.etapasRotaAtiva,
            manager
          );
        }

        return {
          atualizadoPopulado,
          sla,
          isSetorHandoffAutomatico: validacao.isSetorHandoffAutomatico,
          handoffResult,
        };
      });

      // WebSocket emitido apenas após o COMMIT da transação
      webSocketService.emit('peca:avanco', { action: 'saida', data: atualizadoPopulado });
      webSocketService.emit('rastreamento:atualizado', { action: 'saida', data: atualizadoPopulado });

      // Handoff Automático (se aplicável ao tipo de setor Categoria A)
      if (isSetorHandoffAutomatico && handoffResult) {
        if (handoffResult.aguardandoParalelos) {
          return res.status(200).json({
            message: 'Bipagem de saída registrada com sucesso. Aguardando a conclusão dos demais setores paralelos.',
            rastreamento: atualizadoPopulado,
            sla,
          });
        }

        for (const prox of handoffResult.proximosRastreamentos) {
          webSocketService.emit('peca:avanco', { action: 'handoff', data: prox });
          webSocketService.emit('rastreamento:atualizado', { action: 'handoff', data: prox });
        }
      }

      return res.status(200).json({
        message: 'Bipagem de saída registrada com sucesso. Handoff concluído.',
        rastreamento: atualizadoPopulado,
        sla,
      });
    } catch (error) {
      if (error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[RastreamentosController.biparSaida] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao registrar bipagem de saída.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GET /api/rastreamentos/historico/:ordemTesteId
  // Retorna o histórico cronológico de movimentação de uma Ordem de Teste
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  public getHistorico = async (req: Request, res: Response): Promise<Response> => {
    const ordemTesteId = req.params['ordemTesteId'] as string;

    if (!ordemTesteId || !/^[0-9a-f-]{36}$/i.test(String(ordemTesteId))) {
      return res.status(400).json({
        error: 'ordemTesteId inválido.',
        code: 'VALIDATION_ERROR',
      });
    }

    try {
      const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);

      const historico = await rastreamentoRepo
        .createQueryBuilder('r')
        .leftJoinAndSelect('r.setor', 'setor')
        .leftJoinAndSelect('r.operadorEntrada', 'operadorEntrada')
        .leftJoinAndSelect('r.operadorSaida', 'operadorSaida')
        .leftJoinAndSelect('r.estacao', 'estacao')
        .leftJoinAndSelect('r.peca', 'peca')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
        .orderBy('r.dataEntrada', 'ASC')
        .getMany();

      const configOpcaoRepo = AppDataSource.getRepository(ConfigOpcao);
      const historicoComTipoSetor = await Promise.all(
        historico.map(async (r) => {
          let tipoSetor: string | null = null;
          if (r.setor?.tipoOpcaoId) {
            const opcao = await configOpcaoRepo.findOne({
              where: { id: r.setor.tipoOpcaoId },
            });
            tipoSetor = opcao?.valor ?? null;
          }
          return {
            ...r,
            operadorEntradaNome: r.operadorEntrada?.nomeCompleto || null,
            operadorSaidaNome: r.operadorSaida?.nomeCompleto || null,
            setor: {
              ...r.setor,
              tipoSetor,
            },
          };
        })
      );

      return res.status(200).json({
        ordemTesteId,
        total: historico.length,
        historico: historicoComTipoSetor,
      });
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[RastreamentosController.getHistorico] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao buscar histórico de rastreamento.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // POST /api/rastreamentos/transferencias
  // Registra transferência declaratória (Parcial ou Final) entre setores (TASK-048)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  public registrarTransferencia = async (req: Request, res: Response): Promise<Response> => {
    const parseResult = registrarTransferenciaSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Dados de transferência inválidos.',
        code: 'VALIDATION_ERROR',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const {
      codigoTicket,
      setorDestinoId,
      setorOrigemId,
      tipoLote,
      declaracao,
      chaveIdempotencia,
      codigoCrachao,
      observacao,
    } = parseResult.data;

    if (!req.user?.userId) {
      return res.status(401).json({ error: 'Usuário não autenticado.', code: 'UNAUTHENTICATED' });
    }

    try {
      const idOperadorTransferencia = await resolverOperadorPorCrachaObrigatorio(codigoCrachao);

      // Execução transacional com lock pessimista para proteção contra concorrência
      const resultado = await AppDataSource.transaction(async (manager) => {
        return await transferenciaFluxoService.processarTransferencia(
          {
            codigoTicket,
            setorDestinoId,
            setorOrigemId,
            tipoLote,
            declaracao,
            chaveIdempotencia,
            operadorId: idOperadorTransferencia,
            observacao: observacao ?? undefined,
          },
          manager
        );
      });

      transferenciaFluxoService.emitirEventosPosCommit(resultado);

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
      if (error instanceof FechamentoEncadeadoBloqueadoError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
          setorBloqueadorId: error.setorBloqueadorId,
          setorBloqueadorNome: error.setorBloqueadorNome,
          setorOrigemNome: error.setorOrigemNome,
        });
      }

      if (error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
        });
      }

      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[RastreamentosController.registrarTransferencia] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao processar transferência de fluxo.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // POST /api/rastreamentos/transferencias/concluir-ultimo-setor
  // Declara a conclusão final da última etapa da rota no fluxo parcial
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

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

    const { codigoTicket, tipoLote, chaveIdempotencia, codigoCrachao, observacao } = parseResult.data;

    try {
      const operadorId = await resolverOperadorPorCrachaObrigatorio(codigoCrachao);

      const resultado = await AppDataSource.transaction(async (manager) => {
        return await transferenciaFluxoService.concluirUltimoSetor(
          {
            codigoTicket,
            tipoLote,
            chaveIdempotencia,
            operadorId,
            observacao: observacao ?? undefined,
          },
          manager,
        );
      });

      transferenciaFluxoService.emitirEventosPosCommit(resultado);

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
      if (error instanceof FechamentoEncadeadoBloqueadoError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
          setorBloqueadorId: error.setorBloqueadorId,
          setorBloqueadorNome: error.setorBloqueadorNome,
          setorOrigemNome: error.setorOrigemNome,
        });
      }

      if (error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
        });
      }

      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[RastreamentosController.concluirUltimoSetor] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao concluir o último setor da rota.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // POST /api/rastreamentos/transferencias/reabrir-setor
  // Reabre um setor encerrado de forma controlada com justificativa e auditoria
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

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

    const { ordemTesteId, setorId, tipoLote, codigoCrachao, justificativa } = parseResult.data;

    try {
      const operadorId = await resolverOperadorPorCrachaObrigatorio(codigoCrachao);

      const resultado = await AppDataSource.transaction(async (manager) => {
        return await transferenciaFluxoService.reabrirSetorEncerrado(
          {
            ordemTesteId,
            setorId,
            tipoLote,
            operadorId,
            justificativa,
            ipAddress: req.ip || null,
          },
          manager,
        );
      });

      webSocketService.emit('transferencia:reaberta', {
        ordemTesteId: resultado.ordemTesteId,
        setorId: resultado.setorId,
        tipoLote: resultado.tipoLote,
        setoresAbertos: resultado.setoresAbertos,
        setoresConcluidos: resultado.setoresConcluidos,
      });
      webSocketService.emit('rastreamento:atualizado', { action: 'reabertura', data: resultado.rastreamento });

      return res.status(200).json({
        message: 'Setor reaberto com sucesso no fluxo parcial.',
        resultado,
      });
    } catch (error) {
      if (error instanceof TrackingDomainError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
        });
      }

      logger.error({ err: error, requestId: req.requestId, body: req.body }, '[RastreamentosController.reabrirSetorEncerrado] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao reabrir setor encerrado.',
        code: 'INTERNAL_ERROR',
      });
    }
  };

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GET /api/rastreamentos/estado-ordem/:ordemTesteId
  // Retorna o status multissetorial da ordem (setores abertos, concluídos e modo)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  public getEstadoFluxoOrdem = async (req: Request, res: Response): Promise<Response> => {
    const { ordemTesteId } = req.params;
    if (!ordemTesteId || !isUuidString(String(ordemTesteId))) {
      return res.status(400).json({ error: 'ordemTesteId inválido.', code: 'VALIDATION_ERROR' });
    }

    try {
      const ordemRepo = AppDataSource.getRepository(OrdemTeste);
      const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);

      const ordem = await ordemRepo.findOne({
        where: { id: String(ordemTesteId) },
        select: {
          id: true,
          status: true,
          codigoBarras: true,
          permitirAvancoParcial: true,
          possuiCaixaTeste: true,
          rotaVersao: true,
          rotaSnapshot: true,
        },
      });

      if (!ordem) {
        return res.status(404).json({ error: 'Ordem de teste não encontrada.', code: 'ORDEM_NOT_FOUND' });
      }

      const rastreamentos = await rastreamentoRepo
        .createQueryBuilder('r')
        .leftJoinAndSelect('r.setor', 'setor')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId: ordem.id })
        .orderBy('r.dataEntrada', 'ASC')
        .getMany();

      const setoresAbertos = rastreamentos
        .filter((r) => r.status === RastreamentoStatus.EM_PROCESSO && r.dataEntrada !== null)
        .map((r) => ({
          setorId: r.setorId,
          setorNome: r.setor?.nome,
          tipoLote: r.tipoLote,
          dataEntrada: r.dataEntrada,
        }));

      const setoresConcluidos = rastreamentos
        .filter((r) => r.status === RastreamentoStatus.CONCLUIDO)
        .map((r) => ({
          setorId: r.setorId,
          setorNome: r.setor?.nome,
          tipoLote: r.tipoLote,
          dataEntrada: r.dataEntrada,
          dataSaida: r.dataSaida,
        }));

      return res.json({
        ordemId: ordem.id,
        codigoBarras: ordem.codigoBarras,
        statusGeral: ordem.status,
        permitirAvancoParcial: ordem.permitirAvancoParcial,
        possuiCaixaTeste: ordem.possuiCaixaTeste,
        setoresAbertos,
        setoresConcluidos,
      });
    } catch (error) {
      logger.error({ err: error, requestId: req.requestId, params: req.params }, '[RastreamentosController.getEstadoFluxoOrdem] Erro:');
      return res.status(500).json({
        error: 'Erro interno ao consultar estado de fluxo da ordem.',
        code: 'INTERNAL_ERROR',
      });
    }
  };
}
