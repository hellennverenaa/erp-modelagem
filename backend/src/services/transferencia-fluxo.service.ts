import { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { TicketSetor } from '../entities/TicketSetor';
import { EventoTransferencia, DeclaracaoTransferencia } from '../entities/EventoTransferencia';
import { getPersistedModelRoute, validatePersistedModelRoute, RouteIntegrityError } from './route-integrity.service';
import { TrackingDomainError, trackingStateMachine } from './tracking-state-machine.service';
import { webSocketService } from './websocket.service';
import { uuidv7 } from 'uuidv7';

export interface RegistrarTransferenciaDTO {
  codigoTicket: string;
  setorDestinoId?: string;
  setorOrigemId?: string;
  tipoLote: TipoLote;
  declaracao: DeclaracaoTransferencia;
  chaveIdempotencia?: string;
  operadorId: string;
  observacao?: string;
}

export interface SetorStatusResumo {
  setorId: string;
  setorNome: string;
  status: 'NAO_INICIADO' | 'EM_PROCESSO' | 'CONCLUIDO';
  dataEntrada: Date | null;
  dataSaida: Date | null;
}

export interface ResultadoTransferencia {
  evento: EventoTransferencia;
  origemEncerrada: boolean;
  setorDestinoAberto: boolean;
  setoresAbertos: string[];
  setoresConcluidos: string[];
}

export class FechamentoEncadeadoBloqueadoError extends TrackingDomainError {
  constructor(
    public readonly setorBloqueadorId: string,
    public readonly setorBloqueadorNome: string,
    public readonly setorOrigemNome: string
  ) {
    super(
      `Bloqueio de Fechamento: O setor '${setorBloqueadorNome}' ainda está aberto e pode enviar material para '${setorOrigemNome}'. O encerramento definitivo deste setor requer que todos os seus predecessores estejam concluídos.`,
      'PREDECESSORES_ABERTOS',
      409
    );
    this.name = 'FechamentoEncadeadoBloqueadoError';
  }
}

export class TransferenciaFluxoService {
  private get defaultManager(): EntityManager {
    return AppDataSource.manager;
  }

  /**
   * Processa uma transferência declaratória (Parcial ou Final) entre setores no destino.
   */
  public async processarTransferencia(
    dto: RegistrarTransferenciaDTO,
    manager: EntityManager = this.defaultManager
  ): Promise<ResultadoTransferencia> {
    const ticketRepo = manager.getRepository(TicketSetor);
    const ordemRepo = manager.getRepository(OrdemTeste);
    const setorRepo = manager.getRepository(Setor);
    const rastreamentoRepo = manager.getRepository(Rastreamento);
    const eventoRepo = manager.getRepository(EventoTransferencia);

    // 1. Busca e validação do Ticket de setor lido no leitor do destino (com lock pessimista)
    await ticketRepo.findOne({
      where: { codigoBarras: dto.codigoTicket.trim().toUpperCase() },
      lock: { mode: 'pessimistic_write' },
    });

    const ticket = await ticketRepo.findOne({
      where: { codigoBarras: dto.codigoTicket.trim().toUpperCase() },
      relations: { setor: true },
    });

    if (!ticket) {
      throw new TrackingDomainError('Ticket de setor não encontrado.', 'TICKET_SETOR_NOT_FOUND', 404);
    }

    const ordemTesteId = ticket.ordemTesteId;
    const setorDestinoId = dto.setorDestinoId || ticket.setorId;
    const tipoLote = dto.tipoLote || ticket.tipoLote;

    if (ticket.setorId !== setorDestinoId || ticket.tipoLote !== tipoLote) {
      throw new TrackingDomainError(
        'O ticket lido não corresponde ao setor de destino e tipo de lote informados.',
        'TICKET_CONTEXTO_INVALIDO',
        400
      );
    }

    // 2. Busca e validação da Ordem de Teste (com lock pessimista)
    await ordemRepo.findOne({
      where: { id: ordemTesteId },
      lock: { mode: 'pessimistic_write' },
    });

    const ordem = await ordemRepo.findOne({
      where: { id: ordemTesteId },
      relations: { modelo: true, planta: true },
    });

    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }

    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando configuração da Modelagem e não pode receber transferências.',
        'MODELAGEM_REQUIRED',
        409
      );
    }

    if (!ordem.permitirAvancoParcial) {
      throw new TrackingDomainError(
        'Esta ordem está configurada para Fluxo Total em bloco e não aceita avanços parciais. Utilize a bipagem de entrada/saída tradicional.',
        'FLUXO_PARCIAL_DESATIVADO',
        400
      );
    }

    // 3. Validação de Idempotência
    const chaveIdempotencia =
      dto.chaveIdempotencia ||
      `TX-${ordemTesteId}-${setorDestinoId}-${dto.declaracao}-${Date.now()}-${Math.random().toString(36).substring(7)}`;

    const eventoExistente = await eventoRepo.findOne({ where: { chaveIdempotencia } });
    if (eventoExistente) {
      return {
        evento: eventoExistente,
        origemEncerrada: false,
        setorDestinoAberto: true,
        setoresAbertos: [],
        setoresConcluidos: [],
      };
    }

    // 4. Resolução da Rota Ativa Congelada do Modelo
    try {
      await validatePersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
    } catch (error) {
      if (error instanceof RouteIntegrityError) {
        throw new TrackingDomainError(`Rota inválida para esta ordem: ${error.message}`, 'ROTA_INVALIDA', 409);
      }
      throw error;
    }

    const rotaPersistida = await getPersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
    const etapas = rotaPersistida.etapas;

    const etapaDestino = etapas.find((e) => e.setorId === setorDestinoId);
    if (!etapaDestino) {
      throw new TrackingDomainError(
        'O setor de destino não pertence à rota ativa configurada para este modelo.',
        'ROTA_INVALIDA',
        403
      );
    }

    // 5. Determinação e Validação do Setor de Origem
    let setorOrigemId = dto.setorOrigemId;
    if (!setorOrigemId) {
      // Localiza o predecessor ativo imediato na rota (maior ordem menor que a do destino)
      const predecessores = etapas
        .filter((e) => e.ordem < etapaDestino.ordem)
        .sort((a, b) => b.ordem - a.ordem);

      if (predecessores.length > 0) {
        setorOrigemId = predecessores[0].setorId;
      }
    }

    if (!setorOrigemId) {
      // Se não há predecessor e estamos no primeiro setor, trata-se da entrada inicial
      if (etapaDestino.ordem === 1) {
        throw new TrackingDomainError(
          'O primeiro setor da rota deve ser iniciado via bipagem de entrada física.',
          'ENTRADA_INICIAL_NECESSARIA',
          400
        );
      }
      throw new TrackingDomainError(
        'Não foi possível identificar o setor de origem para esta transferência.',
        'ORIGEM_NAO_IDENTIFICADA',
        400
      );
    }

    const etapaOrigem = etapas.find((e) => e.setorId === setorOrigemId);
    if (!etapaOrigem) {
      throw new TrackingDomainError(
        'O setor de origem indicado não pertence à rota de produção deste modelo.',
        'ORIGEM_INVALIDA',
        400
      );
    }

    const setorOrigem = await setorRepo.findOne({ where: { id: setorOrigemId } });

    // 6. Verifica se o setor de Origem já possui entrada registrada (não pode transferir do nada)
    const rastreamentoOrigem = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId,
        setorId: setorOrigemId,
        tipoLote,
      },
      order: { id: 'DESC' },
    });

    if (!rastreamentoOrigem || rastreamentoOrigem.dataEntrada === null) {
      throw new TrackingDomainError(
        `O setor de origem '${setorOrigem?.nome || setorOrigemId}' ainda não possui registro de entrada.`,
        'ORIGEM_NAO_INICIADA',
        400
      );
    }

    let origemEncerrada = false;

    // 7. Processamento do Recebimento no Destino
    // Se o destino ainda não tiver rastreamento ativo, cria/abre a entrada preservando o operador
    let rastreamentoDestino = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId,
        setorId: setorDestinoId,
        tipoLote,
      },
      order: { id: 'DESC' },
    });

    let setorDestinoAberto = false;
    if (!rastreamentoDestino) {
      rastreamentoDestino = rastreamentoRepo.create({
        ordemTesteId,
        setorId: setorDestinoId,
        tipoLote,
        operadorEntradaId: dto.operadorId,
        dataEntrada: new Date(),
        status: RastreamentoStatus.EM_PROCESSO,
      });
      await rastreamentoRepo.save(rastreamentoDestino);
      setorDestinoAberto = true;
    } else if (rastreamentoDestino.dataEntrada === null) {
      rastreamentoDestino.dataEntrada = new Date();
      rastreamentoDestino.operadorEntradaId = dto.operadorId;
      rastreamentoDestino.status = RastreamentoStatus.EM_PROCESSO;
      await rastreamentoRepo.save(rastreamentoDestino);
      setorDestinoAberto = true;
    }

    // 8. Tratamento da Declaração: PARCIAL vs FINAL
    if (dto.declaracao === DeclaracaoTransferencia.FINAL) {
      // 8.1. Regra de Fechamento Encadeado:
      // Para encerrar a Origem, TODOS os predecessores obrigatórios da Origem devem estar concluídos
      const predecessoresDaOrigem = etapas
        .filter((e) => e.ordem < etapaOrigem.ordem && e.obrigatorio !== false);

      if (predecessoresDaOrigem.length > 0) {
        const rastreamentosPredecessores = await rastreamentoRepo.find({
          where: {
            ordemTesteId,
            tipoLote,
          },
        });

        for (const pred of predecessoresDaOrigem) {
          const r = rastreamentosPredecessores.find(
            (item) => item.setorId === pred.setorId && item.status === RastreamentoStatus.CONCLUIDO
          );

          if (!r || !r.dataSaida) {
            const setorBloqueador = await setorRepo.findOne({ where: { id: pred.setorId } });
            throw new FechamentoEncadeadoBloqueadoError(
              pred.setorId,
              setorBloqueador?.nome || pred.setorId,
              setorOrigem?.nome || setorOrigemId
            );
          }
        }
      }

      // Se todos os predecessores estão concluídos, encerra a Origem
      if (rastreamentoOrigem.status !== RastreamentoStatus.CONCLUIDO) {
        const agora = new Date();
        rastreamentoOrigem.dataSaida = agora;
        rastreamentoOrigem.operadorSaidaId = dto.operadorId;
        rastreamentoOrigem.status = RastreamentoStatus.CONCLUIDO;

        const sla = trackingStateMachine.calcularSla(rastreamentoOrigem.dataEntrada!, agora, []);
        rastreamentoOrigem.tempoPermanenciaMin = sla.tempoPermanenciaMin;
        rastreamentoOrigem.tempoPausadoMin = sla.tempoPausadoMin;

        await rastreamentoRepo.save(rastreamentoOrigem);
        origemEncerrada = true;
      }
    }

    // 9. Persistência do Evento de Transferência
    const evento = eventoRepo.create({
      id: uuidv7(),
      chaveIdempotencia,
      ordemTesteId,
      plantaId: ordem.plantaId,
      tipoLote,
      setorOrigemId,
      setorDestinoId,
      declaracao: dto.declaracao,
      operadorId: dto.operadorId,
      observacao: dto.observacao?.trim() || null,
      createdAt: new Date(),
    });

    const eventoSalvo = await eventoRepo.save(evento);

    // 10. Consulta o estado atual de todos os setores da ordem para retorno consolidado
    const todosRastreamentos = await rastreamentoRepo.find({
      where: { ordemTesteId, tipoLote },
    });

    const setoresAbertos = todosRastreamentos
      .filter((r) => r.status === RastreamentoStatus.EM_PROCESSO && r.dataEntrada !== null)
      .map((r) => r.setorId);

    const setoresConcluidos = todosRastreamentos
      .filter((r) => r.status === RastreamentoStatus.CONCLUIDO)
      .map((r) => r.setorId);

    // 11. Emissão de Eventos WebSocket
    webSocketService.emit('transferencia:realizada', {
      ordemTesteId,
      tipoLote,
      setorOrigemId,
      setorDestinoId,
      declaracao: dto.declaracao,
      origemEncerrada,
      setoresAbertos,
      setoresConcluidos,
      timestamp: eventoSalvo.createdAt.toISOString(),
    });

    if (setorDestinoAberto) {
      webSocketService.emit('peca:avanco', { action: 'entrada', data: rastreamentoDestino });
    }
    if (origemEncerrada) {
      webSocketService.emit('peca:avanco', { action: 'saida', data: rastreamentoOrigem });
    }

    return {
      evento: eventoSalvo,
      origemEncerrada,
      setorDestinoAberto,
      setoresAbertos,
      setoresConcluidos,
    };
  }
}

export const transferenciaFluxoService = new TransferenciaFluxoService();
