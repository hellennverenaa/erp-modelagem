import { EntityManager, In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { Divergencia } from '../entities/Divergencia';
import { Inspecao, ResultadoInspecao, TipoInspecao } from '../entities/Inspecao';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { TicketSetor } from '../entities/TicketSetor';
import { EventoTransferencia, DeclaracaoTransferencia } from '../entities/EventoTransferencia';
import {
  EffectiveRouteEtapa,
  RouteIntegrityError,
  findBlockingPredecessor,
  resolveEffectiveOrderRoute,
} from './route-integrity.service';
import {
  TrackingDomainError,
  trackingStateMachine,
} from './tracking-state-machine.service';
import { registrarAuditoria } from './auditoria.service';
import { webSocketService } from './websocket.service';
import { sanitizeRastreamentoUsuarios } from '../utils/usuario-dto';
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

export interface ConcluirUltimoSetorDTO {
  codigoTicket: string;
  tipoLote?: TipoLote;
  chaveIdempotencia?: string;
  operadorId: string;
  observacao?: string;
}

export interface ReabrirSetorEncerradoDTO {
  ordemTesteId: string;
  setorId: string;
  tipoLote: TipoLote;
  operadorId: string;
  justificativa: string;
  ipAddress?: string | null;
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
  idempotente?: boolean;
  rastreamentoOrigem?: Rastreamento | null;
  rastreamentoDestino?: Rastreamento | null;
  ordemTransicionadaFinal?: {
    ordemId: string;
    codigoBarras: string;
    statusAnterior?: OrdemTesteStatus;
    statusNovo?: OrdemTesteStatus;
    usuarioId: string;
  } | null;
}

export interface ResultadoReaberturaSetor {
  ordemTesteId: string;
  setorId: string;
  tipoLote: TipoLote;
  rastreamento: Rastreamento;
  setoresAbertos: string[];
  setoresConcluidos: string[];
}

export class FechamentoEncadeadoBloqueadoError extends TrackingDomainError {
  constructor(
    public readonly setorBloqueadorId: string,
    public readonly setorBloqueadorNome: string,
    public readonly setorOrigemNome: string,
  ) {
    super(
      `Bloqueio de Fechamento: O setor '${setorBloqueadorNome}' ainda está aberto e pode enviar material para '${setorOrigemNome}'. O encerramento definitivo deste setor requer que todos os seus predecessores estejam concluídos.`,
      'PREDECESSORES_ABERTOS',
      409,
    );
    this.name = 'FechamentoEncadeadoBloqueadoError';
  }
}

export class TransferenciaFluxoService {
  private get defaultManager(): EntityManager {
    return AppDataSource.manager;
  }

  private async obterEstadoSetores(
    manager: EntityManager,
    ordemTesteId: string,
    tipoLote: TipoLote,
  ): Promise<{
    todosRastreamentos: Rastreamento[];
    setoresAbertos: string[];
    setoresConcluidos: string[];
  }> {
    const todosRastreamentos = await manager.getRepository(Rastreamento).find({
      where: { ordemTesteId, tipoLote },
    });

    const setoresAbertos = todosRastreamentos
      .filter((r) => r.status === RastreamentoStatus.EM_PROCESSO && r.dataEntrada !== null)
      .map((r) => r.setorId);

    const setoresConcluidos = todosRastreamentos
      .filter((r) => r.status === RastreamentoStatus.CONCLUIDO)
      .map((r) => r.setorId);

    return { todosRastreamentos, setoresAbertos, setoresConcluidos };
  }

  private async montarResultadoIdempotente(
    manager: EntityManager,
    eventoExistente: EventoTransferencia,
  ): Promise<ResultadoTransferencia> {
    const { setoresAbertos, setoresConcluidos } = await this.obterEstadoSetores(
      manager,
      eventoExistente.ordemTesteId,
      eventoExistente.tipoLote,
    );

    const origemEncerrada = setoresConcluidos.includes(eventoExistente.setorOrigemId);
    const setorDestinoAberto =
      eventoExistente.setorOrigemId !== eventoExistente.setorDestinoId &&
      (setoresAbertos.includes(eventoExistente.setorDestinoId) ||
        setoresConcluidos.includes(eventoExistente.setorDestinoId));

    return {
      evento: eventoExistente,
      origemEncerrada,
      setorDestinoAberto,
      setoresAbertos,
      setoresConcluidos,
      idempotente: true,
    };
  }

  /**
   * Garante ordem única de locks (OrdemTeste -> TicketSetor) para evitar deadlocks com bipagem tradicional.
   */
  private async adquirirLocksTransferencia(
    manager: EntityManager,
    codigoTicket: string,
  ): Promise<{ ordem: OrdemTeste; ticket: TicketSetor }> {
    const codigoNormalizado = codigoTicket.trim().toUpperCase();
    const ticketRepo = manager.getRepository(TicketSetor);
    const ordemRepo = manager.getRepository(OrdemTeste);

    const ticketLookup = await ticketRepo.findOne({
      where: { codigoBarras: codigoNormalizado },
      select: { id: true, ordemTesteId: true },
    });

    if (!ticketLookup) {
      throw new TrackingDomainError('Ticket de setor não encontrado.', 'TICKET_SETOR_NOT_FOUND', 404);
    }

    const ordem = await ordemRepo.findOne({
      where: { id: ticketLookup.ordemTesteId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }

    const ticket = await ticketRepo.findOne({
      where: { id: ticketLookup.id },
      lock: { mode: 'pessimistic_write' },
    });

    if (!ticket) {
      throw new TrackingDomainError('Ticket de setor não encontrado.', 'TICKET_SETOR_NOT_FOUND', 404);
    }

    return { ordem, ticket };
  }

  private async resolverRotaEfetivaOrdem(
    manager: EntityManager,
    ordem: OrdemTeste,
  ): Promise<EffectiveRouteEtapa[]> {
    try {
      const rotaEfetiva = await resolveEffectiveOrderRoute(manager, ordem);
      return rotaEfetiva.etapas;
    } catch (error) {
      if (error instanceof RouteIntegrityError) {
        throw new TrackingDomainError(`Rota inválida para esta ordem: ${error.message}`, 'ROTA_INVALIDA', 409);
      }
      throw error;
    }
  }

  /**
   * Gate de qualidade rígido antes de encerrar um setor em fluxo parcial.
   * Avalia sempre a última inspeção cronológica (>= dataEntrada), respeitando
   * QUALIDADE_CHECKLIST_BLOQUEANTE e TransicaoFluxo.exigeChecklist.
   */
  private async validarGateQualidadeEncerramento(
    manager: EntityManager,
    ordemTesteId: string,
    plantaId: string,
    setorId: string,
    tipoLote: TipoLote,
    setorNome: string,
    rastreamento: Rastreamento,
  ): Promise<string | null> {
    const divergenciaAberta = await manager.getRepository(Divergencia).findOne({
      where: {
        ordemTesteId,
        setorId,
        resolvido: false,
      },
      select: { id: true, tipoDivergencia: true },
    });

    if (divergenciaAberta) {
      throw new TrackingDomainError(
        `Bloqueio de Qualidade: O setor '${setorNome}' possui divergência em aberto e não pode ser encerrado.`,
        'DIVERGENCIA_ABERTA_BLOQUEIO',
        409,
      );
    }

    const setor = await manager.getRepository(Setor).findOne({
      where: { id: setorId },
      select: { id: true, nome: true, tipoOpcaoId: true },
    });

    const setoresExigemQualidade = await trackingStateMachine.resolverSetoresQueExigemQualidade(
      manager,
      setor ? [setor] : [{ id: setorId, tipoOpcaoId: null }],
    );

    if (!setoresExigemQualidade.has(setorId)) {
      return null;
    }

    const qualidadeBloqueanteAtiva = await trackingStateMachine.isQualidadeChecklistBloqueanteAtiva(
      manager,
      plantaId,
      setorId,
    );

    const ultimaInspecao = await manager.getRepository(Inspecao).findOne({
      where: {
        ordemTesteId,
        setorId,
        tipoLote,
        tipoInspecao: In([
          TipoInspecao.SAIDA_SETOR,
          TipoInspecao.LABORATORIO,
          TipoInspecao.LABORATORIO_APOIO,
        ]),
      },
      order: { dataInspecao: 'DESC', createdAt: 'DESC' },
      select: { id: true, resultado: true, dataInspecao: true, createdAt: true },
    });

    const dataInspecaoMs = ultimaInspecao
      ? new Date(ultimaInspecao.dataInspecao ?? ultimaInspecao.createdAt).getTime()
      : 0;
    const dataEntradaMs = rastreamento.dataEntrada
      ? new Date(rastreamento.dataEntrada).getTime()
      : 0;

    const inspecaoValidaId =
      ultimaInspecao &&
      (ultimaInspecao.resultado === ResultadoInspecao.APROVADO ||
        ultimaInspecao.resultado === ResultadoInspecao.APROVADO_CONCESSAO) &&
      (!rastreamento.dataEntrada || dataInspecaoMs >= dataEntradaMs)
        ? ultimaInspecao.id
        : null;

    if (qualidadeBloqueanteAtiva && !inspecaoValidaId) {
      throw new TrackingDomainError(
        `Bloqueio de Qualidade: O setor '${setor?.nome || setorNome}' exige inspeção de qualidade aprovada antes do encerramento final.`,
        'INSPECAO_OBRIGATORIA_PENDENTE',
        409,
      );
    }

    return inspecaoValidaId;
  }

  private async encerrarRastreamentoComSla(
    manager: EntityManager,
    rastreamento: Rastreamento,
    operadorId: string,
    inspecaoSaidaId: string | null,
  ): Promise<Rastreamento> {
    const agora = new Date();
    const ocorrenciasPausadoras = await manager.getRepository(OcorrenciaProducao)
      .createQueryBuilder('oc')
      .where('(oc.rastreamentoId = :rastreamentoId OR (oc.ordemTesteId = :ordemTesteId AND oc.setorId = :setorId))', {
        rastreamentoId: rastreamento.id,
        ordemTesteId: rastreamento.ordemTesteId,
        setorId: rastreamento.setorId,
      })
      .andWhere('oc.interrompeSla = true')
      .getMany();

    const sla = trackingStateMachine.calcularSla(rastreamento.dataEntrada!, agora, ocorrenciasPausadoras);

    rastreamento.dataSaida = agora;
    rastreamento.operadorSaidaId = operadorId;
    rastreamento.inspecaoSaidaId = inspecaoSaidaId;
    rastreamento.tempoPermanenciaMin = sla.tempoPermanenciaMin;
    rastreamento.tempoPausadoMin = sla.tempoPausadoMin;
    rastreamento.status = RastreamentoStatus.CONCLUIDO;

    return manager.getRepository(Rastreamento).save(rastreamento);
  }

  /**
   * Emite eventos WebSocket somente após o commit bem-sucedido da transação.
   */
  public emitirEventosPosCommit(resultado: ResultadoTransferencia): void {
    if (resultado.idempotente) {
      return;
    }

    const plantaId = resultado.evento.plantaId;

    webSocketService.emit('transferencia:realizada', {
      ordemTesteId: resultado.evento.ordemTesteId,
      tipoLote: resultado.evento.tipoLote,
      setorOrigemId: resultado.evento.setorOrigemId,
      setorDestinoId: resultado.evento.setorDestinoId,
      declaracao: resultado.evento.declaracao,
      origemEncerrada: resultado.origemEncerrada,
      setoresAbertos: resultado.setoresAbertos,
      setoresConcluidos: resultado.setoresConcluidos,
      timestamp: resultado.evento.createdAt.toISOString(),
    }, plantaId);

    if (resultado.setorDestinoAberto && resultado.rastreamentoDestino) {
      webSocketService.emit(
        'peca:avanco',
        { action: 'entrada', data: sanitizeRastreamentoUsuarios(resultado.rastreamentoDestino) },
        plantaId,
      );
    }
    if (resultado.origemEncerrada && resultado.rastreamentoOrigem) {
      webSocketService.emit(
        'peca:avanco',
        { action: 'saida', data: sanitizeRastreamentoUsuarios(resultado.rastreamentoOrigem) },
        plantaId,
      );
    }
    if (resultado.ordemTransicionadaFinal) {
      webSocketService.emit('ordem:status', {
        ordemId: resultado.ordemTransicionadaFinal.ordemId,
        codigoBarras: resultado.ordemTransicionadaFinal.codigoBarras,
        statusAnterior: resultado.ordemTransicionadaFinal.statusAnterior,
        statusNovo: resultado.ordemTransicionadaFinal.statusNovo,
        acao: 'CONCLUSAO_ULTIMA_ETAPA',
        usuarioId: resultado.ordemTransicionadaFinal.usuarioId,
        timestamp: new Date().toISOString(),
      }, plantaId);
      webSocketService.emit('ordem:atualizada', {
        ordemId: resultado.ordemTransicionadaFinal.ordemId,
        codigoBarras: resultado.ordemTransicionadaFinal.codigoBarras,
        status: resultado.ordemTransicionadaFinal.statusNovo,
      }, plantaId);
      webSocketService.emit('dashboard:update', {}, plantaId);
    }
  }

  /**
   * Processa uma transferência declaratória (Parcial ou Final) entre setores no destino.
   */
  public async processarTransferencia(
    dto: RegistrarTransferenciaDTO,
    manager: EntityManager = this.defaultManager,
  ): Promise<ResultadoTransferencia> {
    const observacaoNormalizada = dto.observacao?.trim() || null;
    if (dto.declaracao === DeclaracaoTransferencia.PARCIAL && !observacaoNormalizada) {
      throw new TrackingDomainError(
        'Uma justificativa/observação é obrigatória para transferências parciais.',
        'OBSERVACAO_OBRIGATORIA_PARCIAL',
        400,
      );
    }

    const eventoRepo = manager.getRepository(EventoTransferencia);
    const chaveInformada = dto.chaveIdempotencia?.trim();

    // 1. Checagem rápida de idempotência ANTES de adquirir locks pessimistas
    if (chaveInformada) {
      const eventoExistente = await eventoRepo.findOne({ where: { chaveIdempotencia: chaveInformada } });
      if (eventoExistente) {
        return this.montarResultadoIdempotente(manager, eventoExistente);
      }
    }

    // 2. Aquisição de locks em ordem canônica (OrdemTeste -> TicketSetor) sem queries duplicadas
    const { ordem, ticket } = await this.adquirirLocksTransferencia(manager, dto.codigoTicket);

    // 3. Re-checagem de idempotência após lock para proteção contra corrida simultânea
    if (chaveInformada) {
      const eventoExistentePosLock = await eventoRepo.findOne({ where: { chaveIdempotencia: chaveInformada } });
      if (eventoExistentePosLock) {
        return this.montarResultadoIdempotente(manager, eventoExistentePosLock);
      }
    }

    const ordemTesteId = ticket.ordemTesteId;
    const setorDestinoId = dto.setorDestinoId || ticket.setorId;
    const tipoLote = dto.tipoLote || ticket.tipoLote;

    if (ticket.setorId !== setorDestinoId || ticket.tipoLote !== tipoLote) {
      throw new TrackingDomainError(
        'O ticket lido não corresponde ao setor de destino e tipo de lote informados.',
        'TICKET_CONTEXTO_INVALIDO',
        400,
      );
    }

    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando configuração da Modelagem e não pode receber transferências.',
        'MODELAGEM_REQUIRED',
        409,
      );
    }

    if (!ordem.permitirAvancoParcial) {
      throw new TrackingDomainError(
        'Esta ordem está configurada para Fluxo Total em bloco e não aceita avanços parciais. Utilize a bipagem de entrada/saída tradicional.',
        'FLUXO_PARCIAL_DESATIVADO',
        400,
      );
    }

    if (tipoLote === TipoLote.CAIXA_TESTE && !ordem.possuiCaixaTeste) {
      throw new TrackingDomainError('Esta ordem não possui Caixa Teste ativa.', 'CAIXA_TESTE_INATIVA', 409);
    }

    // 4. Resolução da Rota Efetiva (prioriza ordem.rotaSnapshot)
    const etapas = await this.resolverRotaEfetivaOrdem(manager, ordem);

    const etapaDestino = etapas.find((e) => e.setorId === setorDestinoId);
    if (!etapaDestino) {
      throw new TrackingDomainError(
        'O setor de destino não pertence à rota ativa configurada para este modelo.',
        'ROTA_INVALIDA',
        403,
      );
    }

    // 5. Determinação e Validação do Setor de Origem
    let setorOrigemId = dto.setorOrigemId;
    if (!setorOrigemId) {
      const predecessores = etapas
        .filter((e) => e.ordem < etapaDestino.ordem)
        .sort((a, b) => b.ordem - a.ordem);

      if (predecessores.length > 0) {
        setorOrigemId = predecessores[0].setorId;
      }
    }

    if (!setorOrigemId) {
      if (etapaDestino.ordem === 1) {
        throw new TrackingDomainError(
          'O primeiro setor da rota deve ser iniciado via bipagem de entrada física.',
          'ENTRADA_INICIAL_NECESSARIA',
          400,
        );
      }
      throw new TrackingDomainError(
        'Não foi possível identificar o setor de origem para esta transferência.',
        'ORIGEM_NAO_IDENTIFICADA',
        400,
      );
    }

    const etapaOrigem = etapas.find((e) => e.setorId === setorOrigemId);
    if (!etapaOrigem) {
      throw new TrackingDomainError(
        'O setor de origem indicado não pertence à rota de produção deste modelo.',
        'ORIGEM_INVALIDA',
        400,
      );
    }

    const setorRepo = manager.getRepository(Setor);
    const rastreamentoRepo = manager.getRepository(Rastreamento);

    const setorOrigemNome =
      etapaOrigem.nome ||
      (await setorRepo.findOne({ where: { id: setorOrigemId }, select: { id: true, nome: true } }))?.nome ||
      setorOrigemId;

    // 6. Verifica se o setor de Origem já possui entrada registrada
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
        `O setor de origem '${setorOrigemNome}' ainda não possui registro de entrada.`,
        'ORIGEM_NAO_INICIADA',
        400,
      );
    }

    if (rastreamentoOrigem.status === RastreamentoStatus.CONCLUIDO) {
      throw new TrackingDomainError(
        `O setor de origem '${setorOrigemNome}' já foi encerrado. Para novas remessas, realize a reabertura controlada.`,
        'ORIGEM_JA_CONCLUIDA',
        409,
      );
    }

    // 7. Processamento do Recebimento no Destino (no FINAL sem nova remessa, mantém destino aberto sem erro)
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
        plantaId: ordem.plantaId,
        setorId: setorDestinoId,
        tipoLote,
        operadorEntradaId: dto.operadorId,
        dataEntrada: new Date(),
        status: RastreamentoStatus.EM_PROCESSO,
      });
      rastreamentoDestino = await rastreamentoRepo.save(rastreamentoDestino);
      setorDestinoAberto = true;
    } else if (rastreamentoDestino.dataEntrada === null) {
      rastreamentoDestino.dataEntrada = new Date();
      rastreamentoDestino.operadorEntradaId = dto.operadorId;
      rastreamentoDestino.status = RastreamentoStatus.EM_PROCESSO;
      rastreamentoDestino = await rastreamentoRepo.save(rastreamentoDestino);
      setorDestinoAberto = true;
    }

    // 8. Tratamento da Declaração: FINAL (fechamento encadeado + gate de qualidade + SLA)
    let origemEncerrada = false;
    let rastreamentoOrigemSalvo: Rastreamento | null = null;
    if (dto.declaracao === DeclaracaoTransferencia.FINAL) {
      const bloqueador = await findBlockingPredecessor(
        manager,
        ordemTesteId,
        tipoLote,
        etapaOrigem.ordem,
        etapas,
      );

      if (bloqueador) {
        throw new FechamentoEncadeadoBloqueadoError(
          bloqueador.setorBloqueadorId,
          bloqueador.setorBloqueadorNome,
          setorOrigemNome,
        );
      }

      const inspecaoSaidaId = await this.validarGateQualidadeEncerramento(
        manager,
        ordemTesteId,
        ordem.plantaId,
        setorOrigemId,
        tipoLote,
        setorOrigemNome,
        rastreamentoOrigem,
      );

      rastreamentoOrigemSalvo = await this.encerrarRastreamentoComSla(
        manager,
        rastreamentoOrigem,
        dto.operadorId,
        inspecaoSaidaId,
      );
      origemEncerrada = true;
    }

    // 9. Persistência do Evento de Transferência
    const chaveIdempotencia =
      chaveInformada ||
      `TX-${ordemTesteId}-${setorDestinoId}-${dto.declaracao}-${uuidv7()}`;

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
      observacao: observacaoNormalizada,
      createdAt: new Date(),
    });

    const eventoSalvo = await eventoRepo.save(evento);

    await registrarAuditoria(manager, {
      usuarioId: dto.operadorId,
      plantaId: ordem.plantaId,
      acao: 'TRANSFERENCIA_REGISTRADA',
      entidadeTipo: 'eventos_transferencia',
      entidadeId: eventoSalvo.id,
      dadosAnteriores: null,
      dadosNovos: {
        ordemTesteId,
        tipoLote,
        declaracao: dto.declaracao,
        setorOrigemId,
        setorDestinoId,
        observacao: observacaoNormalizada,
        descricao: `Transferência ${dto.declaracao.toLowerCase()} registrada na ordem ${ordem.codigoBarras}.`,
      },
    });

    // 10. Estado consolidado real após a operação
    const { setoresAbertos, setoresConcluidos } = await this.obterEstadoSetores(
      manager,
      ordemTesteId,
      tipoLote,
    );

    return {
      evento: eventoSalvo,
      origemEncerrada,
      setorDestinoAberto,
      setoresAbertos,
      setoresConcluidos,
      idempotente: false,
      rastreamentoOrigem: rastreamentoOrigemSalvo,
      rastreamentoDestino: setorDestinoAberto ? rastreamentoDestino : null,
    };
  }

  /**
   * Declara a conclusão final da última etapa da rota no fluxo parcial.
   */
  public async concluirUltimoSetor(
    dto: ConcluirUltimoSetorDTO,
    manager: EntityManager = this.defaultManager,
  ): Promise<ResultadoTransferencia> {
    const eventoRepo = manager.getRepository(EventoTransferencia);
    const chaveInformada = dto.chaveIdempotencia?.trim();

    if (chaveInformada) {
      const eventoExistente = await eventoRepo.findOne({ where: { chaveIdempotencia: chaveInformada } });
      if (eventoExistente) {
        return this.montarResultadoIdempotente(manager, eventoExistente);
      }
    }

    const { ordem, ticket } = await this.adquirirLocksTransferencia(manager, dto.codigoTicket);

    if (chaveInformada) {
      const eventoExistentePosLock = await eventoRepo.findOne({ where: { chaveIdempotencia: chaveInformada } });
      if (eventoExistentePosLock) {
        return this.montarResultadoIdempotente(manager, eventoExistentePosLock);
      }
    }

    const tipoLote = dto.tipoLote || ticket.tipoLote;
    if (ticket.tipoLote !== tipoLote) {
      throw new TrackingDomainError(
        'O ticket lido não corresponde ao tipo de lote informado.',
        'TICKET_CONTEXTO_INVALIDO',
        400,
      );
    }

    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando configuração da Modelagem e não pode concluir etapas.',
        'MODELAGEM_REQUIRED',
        409,
      );
    }

    if (!ordem.permitirAvancoParcial) {
      throw new TrackingDomainError(
        'Esta ordem está configurada para Fluxo Total em bloco. Utilize a bipagem de saída tradicional.',
        'FLUXO_PARCIAL_DESATIVADO',
        400,
      );
    }

    if (tipoLote === TipoLote.CAIXA_TESTE && !ordem.possuiCaixaTeste) {
      throw new TrackingDomainError('Esta ordem não possui Caixa Teste ativa.', 'CAIXA_TESTE_INATIVA', 409);
    }

    const etapas = await this.resolverRotaEfetivaOrdem(manager, ordem);
    const maxOrdem = etapas.reduce((maior, etapa) => Math.max(maior, etapa.ordem), 0);
    const etapaAtual = etapas.find((etapa) => etapa.setorId === ticket.setorId);

    if (!etapaAtual) {
      throw new TrackingDomainError(
        'O setor do ticket não pertence à rota efetiva desta ordem.',
        'ROTA_INVALIDA',
        403,
      );
    }

    if (etapaAtual.ordem !== maxOrdem) {
      throw new TrackingDomainError(
        'A conclusão final direta só é permitida na última etapa da rota. Para etapas intermediárias, utilize a transferência no setor seguinte.',
        'SETOR_NAO_E_ULTIMA_ETAPA',
        400,
      );
    }

    const rastreamentoRepo = manager.getRepository(Rastreamento);
    const rastreamentoAtual = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: ordem.id,
        setorId: ticket.setorId,
        tipoLote,
      },
      order: { id: 'DESC' },
    });

    if (!rastreamentoAtual || rastreamentoAtual.dataEntrada === null) {
      throw new TrackingDomainError(
        'O último setor da rota ainda não possui registro de entrada.',
        'SETOR_NAO_INICIADO',
        400,
      );
    }

    if (rastreamentoAtual.status === RastreamentoStatus.CONCLUIDO) {
      throw new TrackingDomainError(
        'O último setor da rota já foi concluído para este lote.',
        'SETOR_JA_CONCLUIDO',
        409,
      );
    }

    const setorNome =
      etapaAtual.nome ||
      (await manager.getRepository(Setor).findOne({
        where: { id: ticket.setorId },
        select: { id: true, nome: true },
      }))?.nome ||
      ticket.setorId;

    const bloqueador = await findBlockingPredecessor(
      manager,
      ordem.id,
      tipoLote,
      etapaAtual.ordem,
      etapas,
    );

    if (bloqueador) {
      throw new FechamentoEncadeadoBloqueadoError(
        bloqueador.setorBloqueadorId,
        bloqueador.setorBloqueadorNome,
        setorNome,
      );
    }

    const inspecaoSaidaId = await this.validarGateQualidadeEncerramento(
      manager,
      ordem.id,
      ordem.plantaId,
      ticket.setorId,
      tipoLote,
      setorNome,
      rastreamentoAtual,
    );

    const rastreamentoConcluido = await this.encerrarRastreamentoComSla(
      manager,
      rastreamentoAtual,
      dto.operadorId,
      inspecaoSaidaId,
    );

    const chaveIdempotencia =
      chaveInformada ||
      `TX-FINAL-${ordem.id}-${ticket.setorId}-${uuidv7()}`;

    const eventoSalvo = await eventoRepo.save(eventoRepo.create({
      id: uuidv7(),
      chaveIdempotencia,
      ordemTesteId: ordem.id,
      plantaId: ordem.plantaId,
      tipoLote,
      setorOrigemId: ticket.setorId,
      setorDestinoId: ticket.setorId,
      declaracao: DeclaracaoTransferencia.FINAL,
      operadorId: dto.operadorId,
      observacao: dto.observacao?.trim() || null,
      createdAt: new Date(),
    }));

    await registrarAuditoria(manager, {
      usuarioId: dto.operadorId,
      plantaId: ordem.plantaId,
      acao: 'CONCLUSAO_ULTIMO_SETOR',
      entidadeTipo: 'eventos_transferencia',
      entidadeId: eventoSalvo.id,
      dadosAnteriores: null,
      dadosNovos: {
        ordemTesteId: ordem.id,
        tipoLote,
        setorId: ticket.setorId,
        observacao: dto.observacao?.trim() || null,
        descricao: `Conclusão final do último setor registrada na ordem ${ordem.codigoBarras}.`,
      },
    });

    const transicaoFinal = await trackingStateMachine.avaliarTransicaoAguardandoResultadoFinal({
      ordem,
      setorId: ticket.setorId,
      tipoLote,
      aguardandoQualidade: false,
      operadorId: dto.operadorId,
      etapasRotaAtiva: etapas,
      manager,
    });

    const { setoresAbertos, setoresConcluidos } = await this.obterEstadoSetores(
      manager,
      ordem.id,
      tipoLote,
    );

    return {
      evento: eventoSalvo,
      origemEncerrada: true,
      setorDestinoAberto: false,
      setoresAbertos,
      setoresConcluidos,
      idempotente: false,
      rastreamentoOrigem: rastreamentoConcluido,
      rastreamentoDestino: null,
      ordemTransicionadaFinal: transicaoFinal.transicionou
        ? {
            ordemId: ordem.id,
            codigoBarras: ordem.codigoBarras,
            statusAnterior: transicaoFinal.statusAnterior,
            statusNovo: transicaoFinal.statusNovo,
            usuarioId: dto.operadorId,
          }
        : null,
    };
  }

  /**
   * Reabre um setor encerrado de forma controlada no fluxo parcial, preservando os eventos originais.
   */
  public async reabrirSetorEncerrado(
    dto: ReabrirSetorEncerradoDTO,
    manager: EntityManager = this.defaultManager,
  ): Promise<ResultadoReaberturaSetor> {
    const justificativa = dto.justificativa?.trim() || '';
    if (justificativa.length < 5) {
      throw new TrackingDomainError(
        'Uma justificativa com pelo menos 5 caracteres é obrigatória para reabrir o setor.',
        'JUSTIFICATIVA_OBRIGATORIA',
        400,
      );
    }

    const ordem = await manager.getRepository(OrdemTeste).findOne({
      where: { id: dto.ordemTesteId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }

    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando configuração da Modelagem.',
        'MODELAGEM_REQUIRED',
        409,
      );
    }

    if (!ordem.permitirAvancoParcial) {
      throw new TrackingDomainError(
        'A reabertura controlada de setor é permitida apenas para ordens em Fluxo Parcial.',
        'FLUXO_PARCIAL_DESATIVADO',
        400,
      );
    }

    const etapas = await this.resolverRotaEfetivaOrdem(manager, ordem);
    const etapaAtual = etapas.find((etapa) => etapa.setorId === dto.setorId);

    if (!etapaAtual) {
      throw new TrackingDomainError(
        'O setor informado não pertence à rota efetiva desta ordem.',
        'ROTA_INVALIDA',
        403,
      );
    }

    const rastreamentoRepo = manager.getRepository(Rastreamento);
    const rastreamento = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: ordem.id,
        setorId: dto.setorId,
        tipoLote: dto.tipoLote,
      },
      order: { id: 'DESC' },
    });

    if (!rastreamento || rastreamento.status !== RastreamentoStatus.CONCLUIDO) {
      throw new TrackingDomainError(
        'O setor informado não está encerrado e não pode ser reaberto.',
        'SETOR_NAO_CONCLUIDO',
        409,
      );
    }

    const sucessoresIds = new Set(
      etapas.filter((etapa) => etapa.ordem > etapaAtual.ordem).map((etapa) => etapa.setorId),
    );

    if (sucessoresIds.size > 0) {
      const todosRastreamentos = await rastreamentoRepo.find({
        where: { ordemTesteId: ordem.id, tipoLote: dto.tipoLote },
      });

      const sucessorConcluido = todosRastreamentos.find(
        (item) => sucessoresIds.has(item.setorId) && item.status === RastreamentoStatus.CONCLUIDO,
      );

      if (sucessorConcluido) {
        throw new TrackingDomainError(
          'Não é possível reabrir este setor porque um setor subsequente na rota já foi concluído.',
          'SUCESSOR_JA_CONCLUIDO',
          409,
        );
      }
    }

    const dadosAnteriores = {
      setorId: dto.setorId,
      tipoLote: dto.tipoLote,
      status: rastreamento.status,
      dataSaida: rastreamento.dataSaida ? rastreamento.dataSaida.toISOString() : null,
      operadorSaidaId: rastreamento.operadorSaidaId,
      tempoPermanenciaMin: rastreamento.tempoPermanenciaMin,
      tempoPausadoMin: rastreamento.tempoPausadoMin,
      inspecaoSaidaId: rastreamento.inspecaoSaidaId,
    };

    rastreamento.status = RastreamentoStatus.EM_PROCESSO;
    rastreamento.dataSaida = null;
    rastreamento.operadorSaidaId = null;
    rastreamento.tempoPermanenciaMin = null;
    rastreamento.tempoPausadoMin = null;
    rastreamento.inspecaoSaidaId = null;

    const rastreamentoReaberto = await rastreamentoRepo.save(rastreamento);

    await registrarAuditoria(manager, {
      usuarioId: dto.operadorId,
      plantaId: ordem.plantaId,
      ipAddress: dto.ipAddress ?? null,
      acao: 'SETOR_REABERTO_FLUXO_PARCIAL',
      entidadeTipo: 'ordens_teste',
      entidadeId: ordem.id,
      dadosAnteriores,
      dadosNovos: {
        setorId: dto.setorId,
        setorNome: etapaAtual.nome || null,
        tipoLote: dto.tipoLote,
        status: RastreamentoStatus.EM_PROCESSO,
        justificativa,
        responsavelId: dto.operadorId,
      },
    });

    const { setoresAbertos, setoresConcluidos } = await this.obterEstadoSetores(
      manager,
      ordem.id,
      dto.tipoLote,
    );

    return {
      ordemTesteId: ordem.id,
      setorId: dto.setorId,
      tipoLote: dto.tipoLote,
      rastreamento: rastreamentoReaberto,
      setoresAbertos,
      setoresConcluidos,
    };
  }
}

export const transferenciaFluxoService = new TransferenciaFluxoService();
