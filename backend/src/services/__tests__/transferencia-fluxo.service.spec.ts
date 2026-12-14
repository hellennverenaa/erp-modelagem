import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  TransferenciaFluxoService,
  FechamentoEncadeadoBloqueadoError,
} from '../transferencia-fluxo.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Setor } from '../../entities/Setor';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { ConfiguracaoSistema } from '../../entities/ConfiguracaoSistema';
import { Divergencia } from '../../entities/Divergencia';
import { Inspecao, ResultadoInspecao } from '../../entities/Inspecao';
import { TransicaoFluxo } from '../../entities/TransicaoFluxo';
import { OcorrenciaProducao } from '../../entities/OcorrenciaProducao';
import { AuditLog } from '../../entities/AuditLog';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { EventoTransferencia, DeclaracaoTransferencia } from '../../entities/EventoTransferencia';
import { TipoExecucao } from '../../entities/RotaModelo';
import * as routeIntegrity from '../route-integrity.service';
import { webSocketService } from '../websocket.service';
import type { EntityManager } from 'typeorm';
import type { RastreamentoPatch } from '../rastreamento.persistence';

const atualizarRastreamentoMock = vi.hoisted(() =>
  vi.fn(async (
    _manager: EntityManager,
    rastreamento: Rastreamento,
    patch: RastreamentoPatch,
  ) => {
    Object.assign(rastreamento, patch);
    return rastreamento;
  }),
);

vi.mock('../rastreamento.persistence', () => ({
  atualizarRastreamentoExistente: atualizarRastreamentoMock,
}));

vi.mock('../websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
  },
}));

describe('TransferenciaFluxoService - Avanço Parcial e Fechamento Encadeado (TASK-048)', () => {
  let service: TransferenciaFluxoService;
  let mockManager: any;
  let mockTicketRepo: any;
  let mockOrdemRepo: any;
  let mockSetorRepo: any;
  let mockConfigOpcaoRepo: any;
  let mockConfiguracaoRepo: any;
  let mockTransicaoFluxoRepo: any;
  let mockDivergenciaRepo: any;
  let mockInspecaoRepo: any;
  let mockOcorrenciaRepo: any;
  let mockOcorrenciaQb: any;
  let mockRastreamentoRepo: any;
  let mockEventoRepo: any;
  let mockAuditRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockTicketRepo = { findOne: vi.fn() };
    mockOrdemRepo = { findOne: vi.fn(), save: vi.fn((data: any) => Promise.resolve(data)) };
    mockSetorRepo = { findOne: vi.fn() };
    mockConfigOpcaoRepo = {
      findOne: vi.fn().mockResolvedValue({ id: 'opt-cat-a', valor: 'APOIO' }),
      find: vi.fn().mockImplementation(async (opts: any) => {
        const current = await mockConfigOpcaoRepo.findOne(opts);
        return current ? [current] : [];
      }),
    };
    mockConfiguracaoRepo = {
      find: vi.fn().mockResolvedValue([
        { chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE', escopo: 'global', valorJson: true, ativo: true },
      ]),
    };
    mockTransicaoFluxoRepo = {
      find: vi.fn().mockResolvedValue([]),
    };
    mockDivergenciaRepo = { findOne: vi.fn().mockResolvedValue(null) };
    mockInspecaoRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'insp-aprovada-1',
        resultado: ResultadoInspecao.APROVADO,
        dataInspecao: new Date('2099-01-01T00:00:00Z'),
      }),
    };
    mockOcorrenciaQb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    };
    mockOcorrenciaRepo = {
      createQueryBuilder: vi.fn(() => mockOcorrenciaQb),
    };
    mockRastreamentoRepo = {
      findOne: vi.fn(),
      find: vi.fn().mockResolvedValue([]),
      create: vi.fn((data: any) => ({ ...data, id: 'rast-created-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };
    mockEventoRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((data: any) => ({ ...data, id: 'evt-created-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };
    mockAuditRepo = {
      create: vi.fn((data: any) => ({ ...data, id: 'audit-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TicketSetor) return mockTicketRepo;
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === ConfigOpcao) return mockConfigOpcaoRepo;
        if (entity === ConfiguracaoSistema) return mockConfiguracaoRepo;
        if (entity === TransicaoFluxo) return mockTransicaoFluxoRepo;
        if (entity === Divergencia) return mockDivergenciaRepo;
        if (entity === Inspecao) return mockInspecaoRepo;
        if (entity === OcorrenciaProducao) return mockOcorrenciaRepo;
        if (entity === Rastreamento) return mockRastreamentoRepo;
        if (entity === EventoTransferencia) return mockEventoRepo;
        if (entity === AuditLog) return mockAuditRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    service = new TransferenciaFluxoService();
  });

  function setupOrdemETicket(ordemOverrides: Partial<OrdemTeste> = {}, ticketOverrides: Partial<TicketSetor> = {}) {
    const ticket = {
      id: 'tck-1',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      ...ticketOverrides,
    };
    const ordem = {
      id: 'ord-1',
      status: OrdemTesteStatus.EM_CORTE,
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 1,
      permitirAvancoParcial: true,
      possuiCaixaTeste: true,
      rotaSnapshot: {
        versao: 1,
        plantaId: 'planta-1',
        etapas: [
          { setorId: 'setor-a', nome: 'Corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
          { setorId: 'setor-b', nome: 'Costura', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
        ],
        slasPorSetor: {},
      },
      ...ordemOverrides,
    };

    mockTicketRepo.findOne.mockResolvedValue(ticket);
    mockOrdemRepo.findOne.mockResolvedValue(ordem);
    return { ticket, ordem };
  }

  it('deve exigir justificativa/observação obrigatória para transferência PARCIAL', async () => {
    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-1',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.PARCIAL,
          operadorId: 'usr-1',
          observacao: '   ',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'OBSERVACAO_OBRIGATORIA_PARCIAL',
      statusCode: 400,
    });

    expect(mockTicketRepo.findOne).not.toHaveBeenCalled();
    expect(mockOrdemRepo.findOne).not.toHaveBeenCalled();
  });

  it('deve retornar estado real em retry idempotente ANTES de adquirir locks pessimistas', async () => {
    const eventoExistente = {
      id: 'evt-1',
      chaveIdempotencia: 'idem-key-123',
      ordemTesteId: 'ord-1',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      setorOrigemId: 'setor-a',
      setorDestinoId: 'setor-b',
      declaracao: DeclaracaoTransferencia.PARCIAL,
    };
    mockEventoRepo.findOne.mockResolvedValueOnce(eventoExistente);
    mockRastreamentoRepo.find.mockResolvedValueOnce([
      { setorId: 'setor-a', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
      { setorId: 'setor-b', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
    ]);

    const res = await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.PARCIAL,
        chaveIdempotencia: 'idem-key-123',
        operadorId: 'usr-1',
        observacao: 'Lote parcial 1',
      },
      mockManager,
    );

    expect(res.idempotente).toBe(true);
    expect(res.origemEncerrada).toBe(false);
    expect(res.setorDestinoAberto).toBe(true);
    expect(res.setoresAbertos).toEqual(['setor-a', 'setor-b']);
    expect(res.setoresConcluidos).toEqual([]);
    expect(mockOrdemRepo.findOne).not.toHaveBeenCalled();
    expect(mockTicketRepo.findOne).not.toHaveBeenCalled();
  });

  it('deve rejeitar transferência se a ordem não tiver permitirAvancoParcial ativo (Fluxo Total)', async () => {
    setupOrdemETicket({ permitirAvancoParcial: false });

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-1',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.PARCIAL,
          operadorId: 'usr-1',
          observacao: 'Tentativa parcial',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'FLUXO_PARCIAL_DESATIVADO',
      statusCode: 400,
    });
  });

  it('deve priorizar ordem.rotaSnapshot sem consultar rotas persistidas do modelo', async () => {
    setupOrdemETicket();
    const spyPersisted = vi.spyOn(routeIntegrity, 'getPersistedModelRoute');

    const rastreamentoOrigem = {
      id: 'r-origem',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigem)
      .mockResolvedValueOnce(null);

    mockRastreamentoRepo.find.mockResolvedValue([
      rastreamentoOrigem,
      { id: 'r-destino-aberto', setorId: 'setor-b', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
    ]);

    const res = await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.PARCIAL,
        operadorId: 'usr-operador',
        observacao: 'Metade das peças enviada',
      },
      mockManager,
    );

    expect(spyPersisted).not.toHaveBeenCalled();
    expect(res.origemEncerrada).toBe(false);
    expect(res.setorDestinoAberto).toBe(true);
    expect(webSocketService.emit).not.toHaveBeenCalled();

    service.emitirEventosPosCommit(res);
    expect(webSocketService.emit).toHaveBeenCalledWith(
      'transferencia:realizada',
      expect.objectContaining({
        declaracao: DeclaracaoTransferencia.PARCIAL,
        origemEncerrada: false,
      }),
      'planta-1',
    );
  });

  it('deve bloquear Recebimento Final se algum predecessor obrigatório da origem estiver aberto (Fechamento Encadeado)', async () => {
    setupOrdemETicket(
      {
        rotaSnapshot: {
          versao: 1,
          plantaId: 'planta-1',
          etapas: [
            { setorId: 'setor-a', nome: 'Corte', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
            { setorId: 'setor-b', nome: 'Apoio', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
            { setorId: 'setor-c', nome: 'Costura', ordem: 3, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false },
          ],
          slasPorSetor: {},
        },
      },
      { setorId: 'setor-c' },
    );

    const rastreamentoOrigemB = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:30:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    const rastreamentoDestinoC = {
      id: 'r-c',
      ordemTesteId: 'ord-1',
      setorId: 'setor-c',
      dataEntrada: new Date('2026-11-17T09:00:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigemB)
      .mockResolvedValueOnce(rastreamentoDestinoC);

    mockRastreamentoRepo.find.mockResolvedValue([
      { setorId: 'setor-a', status: RastreamentoStatus.EM_PROCESSO, dataSaida: null },
      rastreamentoOrigemB,
      rastreamentoDestinoC,
    ]);

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-C',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.FINAL,
          operadorId: 'usr-operador',
        },
        mockManager,
      ),
    ).rejects.toThrow(FechamentoEncadeadoBloqueadoError);
  });

  it('deve bloquear Recebimento Final se houver divergência em aberto no setor de origem', async () => {
    setupOrdemETicket();
    mockDivergenciaRepo.findOne.mockResolvedValueOnce({ id: 'div-1', tipoDivergencia: 'QUALIDADE' });

    const rastreamentoOrigemA = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    const rastreamentoDestinoB = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:40:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigemA)
      .mockResolvedValueOnce(rastreamentoDestinoB);

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-B',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.FINAL,
          operadorId: 'usr-operador',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'DIVERGENCIA_ABERTA_BLOQUEIO',
      statusCode: 409,
    });
  });

  it('deve bloquear Recebimento Final em setor Categoria B sem inspeção aprovada', async () => {
    setupOrdemETicket();
    mockSetorRepo.findOne.mockResolvedValue({ id: 'setor-a', nome: 'Costura', tipoOpcaoId: 'opt-costura' });
    mockConfigOpcaoRepo.findOne.mockResolvedValue({ id: 'opt-costura', valor: 'COSTURA' });
    mockInspecaoRepo.findOne.mockResolvedValue(null);

    const rastreamentoOrigemA = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    const rastreamentoDestinoB = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:40:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigemA)
      .mockResolvedValueOnce(rastreamentoDestinoB);

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-B',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.FINAL,
          operadorId: 'usr-operador',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'INSPECAO_OBRIGATORIA_PENDENTE',
      statusCode: 409,
    });
  });

  it('deve encerrar origem no Recebimento Final sem nova remessa descontando pausas de SLA e vinculando inspeção', async () => {
    setupOrdemETicket();
    mockSetorRepo.findOne.mockResolvedValue({ id: 'setor-a', nome: 'Costura', tipoOpcaoId: 'opt-costura' });
    mockConfigOpcaoRepo.findOne.mockResolvedValue({ id: 'opt-costura', valor: 'COSTURA' });
    mockInspecaoRepo.findOne.mockResolvedValue({
      id: 'insp-ok-1',
      resultado: ResultadoInspecao.APROVADO,
      dataInspecao: new Date('2099-01-01T00:00:00Z'),
    });

    const entrada = new Date(Date.now() - 60 * 60_000);
    const pausaInicio = new Date(entrada.getTime() + 10 * 60_000);
    const pausaFim = new Date(entrada.getTime() + 25 * 60_000);
    mockOcorrenciaQb.getMany.mockResolvedValueOnce([
      {
        dataOcorrencia: pausaInicio,
        dataResolucao: pausaFim,
        interrompeSla: true,
      },
    ]);

    const rastreamentoOrigemA: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: entrada,
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    // Destino B já estava aberto por um envio PARCIAL anterior
    const rastreamentoDestinoB: any = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date(entrada.getTime() + 20 * 60_000),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigemA)
      .mockResolvedValueOnce(rastreamentoDestinoB);
    mockRastreamentoRepo.find.mockResolvedValue([
      { ...rastreamentoOrigemA, status: RastreamentoStatus.CONCLUIDO },
      rastreamentoDestinoB,
    ]);

    const res = await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.FINAL,
        operadorId: 'usr-operador',
      },
      mockManager,
    );

    expect(res.origemEncerrada).toBe(true);
    expect(res.setorDestinoAberto).toBe(false);
    expect(rastreamentoOrigemA.status).toBe(RastreamentoStatus.CONCLUIDO);
    expect(rastreamentoOrigemA.inspecaoSaidaId).toBe('insp-ok-1');
    expect(rastreamentoOrigemA.tempoPausadoMin).toBe(15);
  });

  it('deve concluir o último setor da rota no fluxo parcial', async () => {
    setupOrdemETicket({}, { setorId: 'setor-b' });
    mockSetorRepo.findOne.mockResolvedValue({ id: 'setor-b', nome: 'Costura', tipoOpcaoId: 'opt-costura' });
    mockConfigOpcaoRepo.findOne.mockResolvedValue({ id: 'opt-costura', valor: 'COSTURA' });
    mockInspecaoRepo.findOne.mockResolvedValue({
      id: 'insp-final-1',
      resultado: ResultadoInspecao.APROVADO,
      dataInspecao: new Date('2099-01-01T00:00:00Z'),
    });

    const rastUltimo: any = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date(Date.now() - 30 * 60_000),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    mockRastreamentoRepo.findOne.mockResolvedValueOnce(rastUltimo);
    mockRastreamentoRepo.find
      .mockResolvedValueOnce([{ setorId: 'setor-a', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() }])
      .mockResolvedValueOnce([
        { setorId: 'setor-a', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
        { ...rastUltimo, status: RastreamentoStatus.CONCLUIDO },
      ]);

    const res = await service.concluirUltimoSetor(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        operadorId: 'usr-1',
        observacao: 'Lote completo finalizado',
      },
      mockManager,
    );

    expect(res.origemEncerrada).toBe(true);
    expect(res.setorDestinoAberto).toBe(false);
    expect(rastUltimo.status).toBe(RastreamentoStatus.CONCLUIDO);
    expect(mockEventoRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        setorOrigemId: 'setor-b',
        setorDestinoId: 'setor-b',
        declaracao: DeclaracaoTransferencia.FINAL,
      }),
    );
  });

  it('deve bloquear concluirUltimoSetor quando o setor não é a última etapa da rota', async () => {
    setupOrdemETicket({}, { setorId: 'setor-a' });

    await expect(
      service.concluirUltimoSetor(
        {
          codigoTicket: 'TCK-A',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          operadorId: 'usr-1',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'SETOR_NAO_E_ULTIMA_ETAPA',
      statusCode: 400,
    });
  });

  it('deve reabrir setor encerrado de forma controlada gravando auditoria imutável', async () => {
    setupOrdemETicket();
    const rastConcluido: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: new Date('2026-11-17T09:00:00Z'),
      operadorSaidaId: 'usr-anterior',
      tempoPermanenciaMin: 60,
      tempoPausadoMin: 0,
      inspecaoSaidaId: 'insp-1',
      status: RastreamentoStatus.CONCLUIDO,
    };

    mockRastreamentoRepo.findOne.mockResolvedValueOnce(rastConcluido);
    mockRastreamentoRepo.find
      .mockResolvedValueOnce([
        rastConcluido,
        { setorId: 'setor-b', status: RastreamentoStatus.EM_PROCESSO },
      ])
      .mockResolvedValueOnce([
        { setorId: 'setor-a', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: rastConcluido.dataEntrada },
        { setorId: 'setor-b', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
      ]);

    const res = await service.reabrirSetorEncerrado(
      {
        ordemTesteId: 'ord-1',
        setorId: 'setor-a',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        operadorId: 'usr-supervisor',
        justificativa: 'Faltou enviar 2 pares para o setor seguinte',
      },
      mockManager,
    );

    expect(res.rastreamento.status).toBe(RastreamentoStatus.EM_PROCESSO);
    expect(res.rastreamento.dataSaida).toBeNull();
    expect(mockAuditRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'SETOR_REABERTO_FLUXO_PARCIAL',
        entidadeTipo: 'ordens_teste',
        entidadeId: 'ord-1',
        usuarioId: 'usr-supervisor',
      }),
    );
  });

  it('deve bloquear reabertura se algum setor subsequente já estiver concluído', async () => {
    setupOrdemETicket();
    const rastConcluido: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      status: RastreamentoStatus.CONCLUIDO,
      dataSaida: new Date(),
    };
    mockRastreamentoRepo.findOne.mockResolvedValueOnce(rastConcluido);
    mockRastreamentoRepo.find.mockResolvedValueOnce([
      rastConcluido,
      { setorId: 'setor-b', status: RastreamentoStatus.CONCLUIDO, dataSaida: new Date() },
    ]);

    await expect(
      service.reabrirSetorEncerrado(
        {
          ordemTesteId: 'ord-1',
          setorId: 'setor-a',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          operadorId: 'usr-supervisor',
          justificativa: 'Tentativa com sucessor já fechado',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'SUCESSOR_JA_CONCLUIDO',
      statusCode: 409,
    });
  });

  it('deve adquirir locks pessimistas na ordem canônica OrdemTeste -> TicketSetor', async () => {
    const { ticket, ordem } = setupOrdemETicket();
    const lockOrder: string[] = [];

    mockTicketRepo.findOne
      .mockImplementationOnce(async () => ({ id: ticket.id, ordemTesteId: ticket.ordemTesteId }))
      .mockImplementationOnce(async (opts: any) => {
        if (opts?.lock?.mode === 'pessimistic_write') lockOrder.push('TicketSetor');
        return ticket;
      });
    mockOrdemRepo.findOne.mockImplementationOnce(async (opts: any) => {
      if (opts?.lock?.mode === 'pessimistic_write') lockOrder.push('OrdemTeste');
      return ordem;
    });

    const rastreamentoOrigem = {
      id: 'r-origem',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigem)
      .mockResolvedValueOnce(null);
    mockRastreamentoRepo.find.mockResolvedValueOnce([
      rastreamentoOrigem,
      { id: 'r-dest', setorId: 'setor-b', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
    ]);

    await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.PARCIAL,
        operadorId: 'usr-1',
        observacao: 'Envio parcial validando ordem de locks',
      },
      mockManager,
    );

    expect(lockOrder).toEqual(['OrdemTeste', 'TicketSetor']);
  });

  it('deve retornar resultado idempotente no re-check pós-lock em corrida simultânea', async () => {
    setupOrdemETicket();
    const eventoExistente = {
      id: 'evt-concorrente',
      chaveIdempotencia: 'idem-race',
      ordemTesteId: 'ord-1',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      setorOrigemId: 'setor-a',
      setorDestinoId: 'setor-b',
      declaracao: DeclaracaoTransferencia.PARCIAL,
    };

    mockEventoRepo.findOne
      .mockResolvedValueOnce(null) // pré-lock
      .mockResolvedValueOnce(eventoExistente); // pós-lock

    mockRastreamentoRepo.find.mockResolvedValueOnce([
      { setorId: 'setor-a', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
      { setorId: 'setor-b', status: RastreamentoStatus.EM_PROCESSO, dataEntrada: new Date() },
    ]);

    const res = await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.PARCIAL,
        chaveIdempotencia: 'idem-race',
        operadorId: 'usr-1',
        observacao: 'Envio duplicado simultâneo',
      },
      mockManager,
    );

    expect(res.idempotente).toBe(true);
    expect(res.evento.id).toBe('evt-concorrente');
    expect(mockEventoRepo.save).not.toHaveBeenCalled();
  });

  it('deve bloquear nova transferência com 409 ORIGEM_JA_CONCLUIDA quando a origem já estiver concluída', async () => {
    setupOrdemETicket();
    mockRastreamentoRepo.findOne.mockResolvedValueOnce({
      id: 'r-origem',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: new Date('2026-11-17T09:00:00Z'),
      status: RastreamentoStatus.CONCLUIDO,
    });

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-B',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.FINAL,
          operadorId: 'usr-1',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'ORIGEM_JA_CONCLUIDA',
      statusCode: 409,
    });
  });

  it('deve liberar Recebimento Final em setor Categoria A sem exigir inspeção cadastrada', async () => {
    setupOrdemETicket();
    mockSetorRepo.findOne.mockResolvedValue({ id: 'setor-a', nome: 'Almoxarifado Modelagem', tipoOpcaoId: 'opt-almox' });
    mockConfigOpcaoRepo.findOne.mockResolvedValue({ id: 'opt-almox', valor: 'ALMOXARIFADO_MODELAGEM' });
    mockInspecaoRepo.findOne.mockResolvedValue(null);

    const rastOrigem: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    const rastDestino: any = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:30:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastOrigem)
      .mockResolvedValueOnce(rastDestino);
    mockRastreamentoRepo.find.mockResolvedValueOnce([
      { ...rastOrigem, status: RastreamentoStatus.CONCLUIDO },
      rastDestino,
    ]);

    const res = await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.FINAL,
        operadorId: 'usr-1',
      },
      mockManager,
    );

    expect(res.origemEncerrada).toBe(true);
    expect(mockInspecaoRepo.findOne).not.toHaveBeenCalled();
    expect(rastOrigem.inspecaoSaidaId).toBeNull();
  });

  it('deve bloquear encerramento quando a última inspeção cronológica for REPROVADO mesmo existindo APROVADO anterior', async () => {
    setupOrdemETicket();
    mockSetorRepo.findOne.mockResolvedValue({ id: 'setor-a', nome: 'Costura', tipoOpcaoId: 'opt-costura' });
    mockConfigOpcaoRepo.findOne.mockResolvedValue({ id: 'opt-costura', valor: 'COSTURA' });
    mockInspecaoRepo.findOne.mockResolvedValue({
      id: 'insp-reprovada-recente',
      resultado: ResultadoInspecao.REPROVADO,
      dataInspecao: new Date('2026-11-17T10:00:00Z'),
    });

    const rastOrigem: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    const rastDestino: any = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:30:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastOrigem)
      .mockResolvedValueOnce(rastDestino);

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-B',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.FINAL,
          operadorId: 'usr-1',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'INSPECAO_OBRIGATORIA_PENDENTE',
      statusCode: 409,
    });
  });

  it('deve bloquear encerramento quando inspeção APROVADO for anterior à dataEntrada do ciclo atual (retrabalho)', async () => {
    setupOrdemETicket();
    mockSetorRepo.findOne.mockResolvedValue({ id: 'setor-a', nome: 'Costura', tipoOpcaoId: 'opt-costura' });
    mockConfigOpcaoRepo.findOne.mockResolvedValue({ id: 'opt-costura', valor: 'COSTURA' });
    mockInspecaoRepo.findOne.mockResolvedValue({
      id: 'insp-antiga',
      resultado: ResultadoInspecao.APROVADO,
      dataInspecao: new Date('2026-11-17T07:00:00Z'),
    });

    const rastOrigem: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T09:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_RETRABALHO,
    };
    const rastDestino: any = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T09:30:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastOrigem)
      .mockResolvedValueOnce(rastDestino);

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-B',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.FINAL,
          operadorId: 'usr-1',
        },
        mockManager,
      ),
    ).rejects.toMatchObject({
      code: 'INSPECAO_OBRIGATORIA_PENDENTE',
      statusCode: 409,
    });
  });
});
