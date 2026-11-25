import { EntityManager, IsNull } from 'typeorm';
import { AppDataSource } from '../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { Setor } from '../entities/Setor';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { Inspecao, TipoInspecao, ResultadoInspecao } from '../entities/Inspecao';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { RotaModelo } from '../entities/RotaModelo';
import { TicketSetor } from '../entities/TicketSetor';
import { getPersistedModelRoute, validatePersistedModelRoute, RouteIntegrityError } from './route-integrity.service';
import { getTipoSetorIdsCorteDaOrdem } from './ordem-pecas.service';

export const SETORES_HANDOFF_AUTOMATICO_VALORES = [
  'ALMOXARIFADO_MODELAGEM',
  'NAVALHA',
  'TELAS',
  'CORTE_DUBLAGEM',
];

// ═══════════════════════════════════════════════════════════════════════════
// ERROS DE DOMÍNIO — ESTEIRA DE RASTREAMENTO & MÁQUINA DE ESTADOS
// ═══════════════════════════════════════════════════════════════════════════

export class TrackingDomainError extends Error {
  constructor(message: string, public readonly code: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = 'TrackingDomainError';
  }
}

export interface ValidarEntradaDTO {
  ordemTesteId: string;
  setorId: string;
  tipoLote: TipoLote;
  pecaId?: string | null;
  status?: RastreamentoStatus;
  codigoTicket?: string;
}

export interface ValidarSaidaDTO {
  ordemTesteId: string;
  setorId: string;
  tipoLote: TipoLote;
  pecaId?: string | null;
  codigoTicket?: string;
}

export interface CalculoSlaResult {
  tempoTotalMin: number;
  tempoPausadoMin: number;
  tempoPermanenciaMin: number;
  ocorrenciasPausadoras: number;
}

export interface HandoffResult {
  aguardandoParalelos: boolean;
  proximosRastreamentos: Rastreamento[];
}

export class TrackingStateMachine {
  private get defaultManager(): EntityManager {
    return AppDataSource.manager;
  }

  /**
   * Valida ticket físico de setor no chão de fábrica se fornecido.
   */
  public async validarCodigoTicket(
    codigoTicket: string | undefined,
    ordemTesteId: string,
    setorId: string,
    tipoLote: TipoLote,
    manager: EntityManager = this.defaultManager
  ): Promise<void> {
    if (!codigoTicket) return;

    const ticketRepo = manager.getRepository(TicketSetor);
    const ticket = await ticketRepo.findOne({
      where: { codigoBarras: codigoTicket.trim().toUpperCase() },
    });

    if (!ticket) {
      throw new TrackingDomainError('Ticket de setor não encontrado.', 'TICKET_SETOR_NOT_FOUND', 404);
    }
    if (ticket.ordemTesteId !== ordemTesteId || ticket.setorId !== setorId || ticket.tipoLote !== tipoLote) {
      throw new TrackingDomainError(
        'O ticket não corresponde à ordem, setor e fluxo informados.',
        'TICKET_CONTEXTO_INVALIDO',
        400
      );
    }
  }

  /**
   * Valida todas as pré-condições da esteira para bipagem de entrada.
   */
  public async validarEntrada(
    dto: ValidarEntradaDTO,
    manager: EntityManager = this.defaultManager
  ): Promise<{
    ordem: OrdemTeste;
    setor: Setor;
    registroPendente: Rastreamento | null;
    etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
    ordemSetorAtual: number;
  }> {
    // 1. Validação de Ticket
    await this.validarCodigoTicket(dto.codigoTicket, dto.ordemTesteId, dto.setorId, dto.tipoLote, manager);

    // 2. Validação do Setor
    const setorRepo = manager.getRepository(Setor);
    const setor = await setorRepo.findOne({ where: { id: dto.setorId } });
    if (!setor) {
      throw new TrackingDomainError('Setor não encontrado.', 'SETOR_NAO_ENCONTRADO', 404);
    }
    if (!setor.ativo) {
      throw new TrackingDomainError('O setor não está ativo para novas bipagens.', 'SETOR_INATIVO', 409);
    }

    // 3. Validação da Ordem de Teste
    const ordemRepo = manager.getRepository(OrdemTeste);
    const ordem = await ordemRepo.findOne({
      where: { id: dto.ordemTesteId },
      relations: { modelo: { pecas: true } },
    });
    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }
    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando a Modelagem configurar peças, Caixa Teste e rota.',
        'MODELAGEM_REQUIRED',
        409
      );
    }
    if (dto.tipoLote === TipoLote.CAIXA_TESTE && !ordem.possuiCaixaTeste) {
      throw new TrackingDomainError('Esta ordem não possui Caixa Teste ativa.', 'CAIXA_TESTE_INATIVA', 409);
    }

    // 4. Integridade da Rota do Modelo
    let versaoRota: number;
    let etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
    try {
      await validatePersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      const rotaPersistida = await getPersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      versaoRota = rotaPersistida.versao;
      etapasRotaAtiva = rotaPersistida.etapas;
    } catch (error) {
      if (error instanceof RouteIntegrityError) {
        throw new TrackingDomainError(
          `A ordem ainda não pode entrar na produção: ${error.message}`,
          'ROTA_INVALIDA',
          409
        );
      }
      throw error;
    }

    // 5. Verificação de Pertencimento à Rota
    const pertenceARota = etapasRotaAtiva.find((etapa) => etapa.setorId === dto.setorId);

    let pertenceAoCorte = false;
    const pecasDaOrdem = ordem.modelo?.pecas || [];
    if (pecasDaOrdem.length > 0 && setor.plantaId === ordem.plantaId) {
      const tiposSetorCorteIds = await getTipoSetorIdsCorteDaOrdem(manager, ordem, pecasDaOrdem);
      pertenceAoCorte = tiposSetorCorteIds.includes(setor.tipoOpcaoId);
    }
    const ordemSetorAtual = pertenceARota?.ordem ?? (pertenceAoCorte ? setor.ordemFluxo : null);

    if (ordemSetorAtual == null) {
      throw new TrackingDomainError(
        'Acesso Negado: Este setor não pertence à rota de produção definida para este modelo.',
        'ROTA_INVALIDA',
        403
      );
    }

    const rastreamentoRepo = manager.getRepository(Rastreamento);

    // 6. Anti-Retrocesso (se não estiver em retrabalho)
    if (dto.status !== RastreamentoStatus.EM_RETRABALHO) {
      const qbRetrocesso = rastreamentoRepo.createQueryBuilder('r')
        .innerJoin(
          RotaModelo,
          'rm',
          'rm.setorId = r.setorId AND rm.modeloId = :modeloId AND rm.plantaId = :plantaId AND rm.versao = :versaoRota',
          { modeloId: ordem.modeloId, plantaId: ordem.plantaId, versaoRota }
        )
        .innerJoin(Setor, 'setorRota', 'setorRota.id = rm.setorId AND setorRota.ativo = TRUE')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId: dto.ordemTesteId })
        .andWhere('r.tipoLote = :tipoLote', { tipoLote: dto.tipoLote })
        .andWhere('r.dataEntrada IS NOT NULL')
        .andWhere('rm.ordem > :ordemAtual', { ordemAtual: ordemSetorAtual });

      if (dto.pecaId) {
        qbRetrocesso.andWhere('r.pecaId = :pecaId', { pecaId: dto.pecaId });
      } else {
        qbRetrocesso.andWhere('r.pecaId IS NULL');
      }

      const retrocesso = await qbRetrocesso.getOne();
      if (retrocesso) {
        throw new TrackingDomainError(
          'Bipagem rejeitada: Este lote já avançou para etapas subsequentes na rota de produção deste modelo.',
          'RETROCESSO_BLOQUEADO',
          400
        );
      }
    }

    // 7. Trava Estrita de Sequência (Anti-Teletransporte)
    if (ordemSetorAtual > 1) {
      const rotaAnterior = etapasRotaAtiva
        .filter((etapa) => etapa.ordem < ordemSetorAtual)
        .sort((a, b) => b.ordem - a.ordem)[0];

      if (rotaAnterior) {
        const rastreamentoAnterior = await rastreamentoRepo.findOne({
          where: {
            ordemTesteId: dto.ordemTesteId,
            setorId: rotaAnterior.setorId,
            status: RastreamentoStatus.CONCLUIDO,
            tipoLote: dto.tipoLote,
            ...(dto.pecaId ? { pecaId: dto.pecaId } : { pecaId: IsNull() }),
          },
          order: { id: 'DESC' },
        });

        if (!rastreamentoAnterior || !rastreamentoAnterior.dataSaida) {
          throw new TrackingDomainError(
            'Falha de Sequência: A peça não pode entrar neste setor pois não teve a saída registrada no setor anterior da rota.',
            'SEQUENCIA_INVALIDA',
            403
          );
        }
      }
    }

    // 8. Trava de Duplicidade / Idempotência
    const registroExistente = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: dto.ordemTesteId,
        setorId: dto.setorId,
        tipoLote: dto.tipoLote,
        ...(dto.pecaId ? { pecaId: dto.pecaId } : { pecaId: IsNull() }),
      },
      order: { id: 'DESC' },
    });

    if (registroExistente) {
      if (registroExistente.status === RastreamentoStatus.CONCLUIDO) {
        throw new TrackingDomainError(
          'Bloqueio: Esta ordem já concluiu o processamento e a saída neste setor.',
          'BIPAGEM_DUPLICADA_SETOR',
          400
        );
      }

      if (registroExistente.dataEntrada !== null) {
        throw new TrackingDomainError(
          'Esta OP já possui uma entrada ativa neste setor e aguarda fechamento/saída.',
          'ENTRY_ALREADY_ACTIVE',
          409
        );
      }

      // Registro pré-criado por handoff aguardando confirmação física
      return {
        ordem,
        setor,
        registroPendente: registroExistente,
        etapasRotaAtiva,
        ordemSetorAtual,
      };
    }

    return {
      ordem,
      setor,
      registroPendente: null,
      etapasRotaAtiva,
      ordemSetorAtual,
    };
  }

  /**
   * Valida todas as pré-condições da esteira para bipagem de saída.
   */
  public async validarSaida(
    dto: ValidarSaidaDTO,
    manager: EntityManager = this.defaultManager
  ): Promise<{
    ordem: OrdemTeste;
    setor: Setor;
    rastreamento: Rastreamento;
    isSetorHandoffAutomatico: boolean;
    inspecaoSaidaId: string | null;
    etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
  }> {
    // 1. Validação de Ticket
    await this.validarCodigoTicket(dto.codigoTicket, dto.ordemTesteId, dto.setorId, dto.tipoLote, manager);

    // 2. Setor
    const setorRepo = manager.getRepository(Setor);
    const setor = await setorRepo.findOne({ where: { id: dto.setorId } });
    if (!setor) {
      throw new TrackingDomainError('Setor não encontrado.', 'SETOR_NAO_ENCONTRADO', 404);
    }
    if (!setor.ativo) {
      throw new TrackingDomainError('O setor não está ativo para novas bipagens.', 'SETOR_INATIVO', 409);
    }

    // 3. Ordem
    const ordemRepo = manager.getRepository(OrdemTeste);
    const ordem = await ordemRepo.findOne({
      where: { id: dto.ordemTesteId },
      relations: { modelo: { pecas: true } },
    });
    if (!ordem) {
      throw new TrackingDomainError('Ordem de teste não encontrada.', 'ORDEM_NOT_FOUND', 404);
    }
    if (ordem.status === OrdemTesteStatus.AGUARDANDO_MODELAGEM) {
      throw new TrackingDomainError(
        'A ordem está aguardando a Modelagem configurar peças, Caixa Teste e rota.',
        'MODELAGEM_REQUIRED',
        409
      );
    }
    if (dto.tipoLote === TipoLote.CAIXA_TESTE && !ordem.possuiCaixaTeste) {
      throw new TrackingDomainError('Esta ordem não possui Caixa Teste ativa.', 'CAIXA_TESTE_INATIVA', 409);
    }

    // 4. Rota do modelo
    let etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'];
    try {
      await validatePersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      const rotaPersistida = await getPersistedModelRoute(manager, ordem.modeloId, ordem.plantaId, ordem.rotaVersao);
      etapasRotaAtiva = rotaPersistida.etapas;
    } catch (error) {
      if (error instanceof RouteIntegrityError) {
        throw new TrackingDomainError(
          `A ordem ainda não pode entrar na produção: ${error.message}`,
          'ROTA_INVALIDA',
          409
        );
      }
      throw error;
    }

    const pertenceARota = etapasRotaAtiva.find((etapa) => etapa.setorId === dto.setorId);
    let pertenceAoCorte = false;
    const pecas = ordem.modelo?.pecas || [];
    if (pecas.length > 0) {
      const tiposSetorCorteIds = await getTipoSetorIdsCorteDaOrdem(manager, ordem, pecas);
      pertenceAoCorte = setor.plantaId === ordem.plantaId && tiposSetorCorteIds.includes(setor.tipoOpcaoId);
    }

    if (!pertenceARota && !pertenceAoCorte) {
      throw new TrackingDomainError(
        'Acesso Negado: Este setor não pertence à rota de produção definida para este modelo.',
        'ROTA_INVALIDA',
        403
      );
    }

    // 5. Trava de Idempotência de Saída
    const rastreamentoRepo = manager.getRepository(Rastreamento);
    const rastreamentoConcluido = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: dto.ordemTesteId,
        setorId: dto.setorId,
        tipoLote: dto.tipoLote,
        ...(dto.pecaId ? { pecaId: dto.pecaId } : {}),
        status: RastreamentoStatus.CONCLUIDO,
      },
      order: { id: 'DESC' },
    });

    if (rastreamentoConcluido) {
      throw new TrackingDomainError(
        'A saída desta OP já foi registrada neste setor. Ação duplicada negada.',
        'SAIDA_JA_REGISTRADA',
        409
      );
    }

    // 6. Rastreamento ativo
    const rastreamento = await rastreamentoRepo.findOne({
      where: {
        ordemTesteId: dto.ordemTesteId,
        setorId: dto.setorId,
        tipoLote: dto.tipoLote,
        ...(dto.pecaId ? { pecaId: dto.pecaId } : {}),
        status: RastreamentoStatus.EM_PROCESSO,
      },
      order: { id: 'DESC' },
    });

    if (!rastreamento || rastreamento.dataEntrada === null) {
      throw new TrackingDomainError(
        'Não é possível registrar a saída. O lote ainda não possui registro de entrada neste setor.',
        'SAIDA_SEM_ENTRADA',
        400
      );
    }

    // 7. Gate de Qualidade Seletiva
    const configOpcaoRepo = manager.getRepository(ConfigOpcao);
    const tipoOpcao = await configOpcaoRepo.findOne({ where: { id: setor.tipoOpcaoId } });
    const isSetorHandoffAutomatico =
      tipoOpcao !== null && SETORES_HANDOFF_AUTOMATICO_VALORES.includes(tipoOpcao.valor);

    let inspecaoSaidaId: string | null = null;
    if (!isSetorHandoffAutomatico) {
      // Categoria B: Gate Obrigatório
      const inspecaoRepo = manager.getRepository(Inspecao);
      const inspecaoAprovada = await inspecaoRepo.findOne({
        where: [
          {
            ordemTesteId: dto.ordemTesteId,
            setorId: dto.setorId,
            tipoLote: dto.tipoLote,
            tipoInspecao: TipoInspecao.SAIDA_SETOR,
            resultado: ResultadoInspecao.APROVADO,
          },
          {
            ordemTesteId: dto.ordemTesteId,
            setorId: dto.setorId,
            tipoLote: dto.tipoLote,
            tipoInspecao: TipoInspecao.SAIDA_SETOR,
            resultado: ResultadoInspecao.APROVADO_CONCESSAO,
          },
          {
            ordemTesteId: dto.ordemTesteId,
            setorId: dto.setorId,
            tipoLote: dto.tipoLote,
            tipoInspecao: TipoInspecao.LABORATORIO,
            resultado: ResultadoInspecao.APROVADO,
          },
          {
            ordemTesteId: dto.ordemTesteId,
            setorId: dto.setorId,
            tipoLote: dto.tipoLote,
            tipoInspecao: TipoInspecao.LABORATORIO,
            resultado: ResultadoInspecao.APROVADO_CONCESSAO,
          },
          {
            ordemTesteId: dto.ordemTesteId,
            setorId: dto.setorId,
            tipoLote: dto.tipoLote,
            tipoInspecao: TipoInspecao.LABORATORIO_APOIO,
            resultado: ResultadoInspecao.APROVADO,
          },
          {
            ordemTesteId: dto.ordemTesteId,
            setorId: dto.setorId,
            tipoLote: dto.tipoLote,
            tipoInspecao: TipoInspecao.LABORATORIO_APOIO,
            resultado: ResultadoInspecao.APROVADO_CONCESSAO,
          },
        ],
      });

      if (inspecaoAprovada) {
        inspecaoSaidaId = inspecaoAprovada.id;
      }
    }

    return {
      ordem,
      setor,
      rastreamento,
      isSetorHandoffAutomatico,
      inspecaoSaidaId,
      etapasRotaAtiva,
    };
  }

  /**
   * Calcula o SLA real da permanência no setor descontando intervalos de pausas com interrompeSla = true.
   */
  public calcularSla(
    dataEntrada: Date,
    dataSaida: Date,
    ocorrenciasPausadoras: OcorrenciaProducao[]
  ): CalculoSlaResult {
    const dataEntradaMs = dataEntrada.getTime();
    const dataSaidaMs = dataSaida.getTime();
    const diferencaBrutaMin = Math.floor(Math.max(0, dataSaidaMs - dataEntradaMs) / 60_000);

    let totalMsPausados = 0;
    for (const oc of ocorrenciasPausadoras) {
      const occStartMs = new Date(oc.dataOcorrencia).getTime();
      const occEndMs = oc.dataResolucao ? new Date(oc.dataResolucao).getTime() : dataSaidaMs;

      const startIntersecao = Math.max(dataEntradaMs, occStartMs);
      const endIntersecao = Math.min(dataSaidaMs, occEndMs);

      if (endIntersecao > startIntersecao) {
        totalMsPausados += endIntersecao - startIntersecao;
      }
    }

    const tempoTotalMin = diferencaBrutaMin;
    const tempoPausadoMin = Math.floor(totalMsPausados / 60_000);
    const tempoPermanenciaMin = tempoTotalMin;

    return {
      tempoTotalMin,
      tempoPausadoMin,
      tempoPermanenciaMin,
      ocorrenciasPausadoras: ocorrenciasPausadoras.length,
    };
  }

  /**
   * Processa o Handoff Automático (Categoria A) e a sincronização de setores paralelos (Handoff Join).
   */
  public async processarHandoffAutomatico(
    ordemTesteId: string,
    setorId: string,
    tipoLote: TipoLote,
    pecaId: string | null | undefined,
    operadorId: string,
    etapasRotaAtiva: Awaited<ReturnType<typeof getPersistedModelRoute>>['etapas'],
    manager: EntityManager = this.defaultManager,
    plantaId?: string
  ): Promise<HandoffResult> {
    const rotaAtual = etapasRotaAtiva.find((etapa) => etapa.setorId === setorId);
    if (!rotaAtual) {
      return { aguardandoParalelos: false, proximosRastreamentos: [] };
    }

    const rastreamentoRepo = manager.getRepository(Rastreamento);

    // 1. Setores Paralelos na mesma ordem (Handoff Join)
    const setoresMesmaOrdem = etapasRotaAtiva.filter((etapa) => etapa.ordem === rotaAtual.ordem);
    if (setoresMesmaOrdem.length > 1) {
      const setoresIdsParalelos = setoresMesmaOrdem.map((s) => s.setorId);

      const qbParalelos = rastreamentoRepo.createQueryBuilder('r')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
        .andWhere('r.tipoLote = :tipoLote', { tipoLote })
        .andWhere('r.setorId IN (:...setoresIds)', { setoresIds: setoresIdsParalelos })
        .andWhere('r.status = :status', { status: RastreamentoStatus.CONCLUIDO })
        .andWhere('r.dataSaida IS NOT NULL');

      if (pecaId) {
        qbParalelos.andWhere('r.pecaId = :pecaId', { pecaId });
      } else {
        qbParalelos.andWhere('r.pecaId IS NULL');
      }

      const concluidos = await qbParalelos.getMany();
      const concluidosIds = new Set(concluidos.map((r) => r.setorId));
      concluidosIds.add(setorId);

      const todosConcluidos = setoresIdsParalelos.every((id) => concluidosIds.has(id));
      if (!todosConcluidos) {
        return { aguardandoParalelos: true, proximosRastreamentos: [] };
      }
    }

    // 2. Determina próxima(s) etapa(s)
    const proximaOrdem = etapasRotaAtiva
      .filter((etapa) => etapa.ordem > rotaAtual.ordem)
      .reduce<number | null>(
        (menor, etapa) => (menor === null ? etapa.ordem : Math.min(menor, etapa.ordem)),
        null
      );

    const proximasRotas = proximaOrdem === null
      ? []
      : etapasRotaAtiva.filter((etapa) => etapa.ordem === proximaOrdem);

    const proximosRastreamentos: Rastreamento[] = [];

    for (const proxima of proximasRotas) {
      const qbExistente = rastreamentoRepo.createQueryBuilder('r')
        .where('r.ordemTesteId = :ordemTesteId', { ordemTesteId })
        .andWhere('r.setorId = :setorId', { setorId: proxima.setorId })
        .andWhere('r.tipoLote = :tipoLote', { tipoLote });

      if (pecaId) {
        qbExistente.andWhere('r.pecaId = :pecaId', { pecaId });
      } else {
        qbExistente.andWhere('r.pecaId IS NULL');
      }

      const jaExiste = await qbExistente.getOne();
      if (!jaExiste) {
        const proximo = rastreamentoRepo.create({
          ordemTesteId,
          ...(plantaId ? { plantaId } : {}),
          setorId: proxima.setorId,
          tipoLote,
          pecaId: pecaId ?? null,
          operadorEntradaId: operadorId,
          dataEntrada: new Date(),
          status: RastreamentoStatus.EM_PROCESSO,
        });

        const salvo = await rastreamentoRepo.save(proximo);
        const populado = await rastreamentoRepo.findOne({
          where: { id: salvo.id },
          relations: { setor: true, estacao: true, operadorEntrada: true, operadorSaida: true },
        }) || salvo;

        proximosRastreamentos.push(populado);
      }
    }

    return {
      aguardandoParalelos: false,
      proximosRastreamentos,
    };
  }
}

export const trackingStateMachine = new TrackingStateMachine();
