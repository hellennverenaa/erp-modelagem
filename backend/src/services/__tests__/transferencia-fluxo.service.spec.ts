import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  TransferenciaFluxoService,
  FechamentoEncadeadoBloqueadoError,
} from '../transferencia-fluxo.service';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Setor } from '../../entities/Setor';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { EventoTransferencia, DeclaracaoTransferencia } from '../../entities/EventoTransferencia';
import { TipoExecucao } from '../../entities/RotaModelo';
import * as routeIntegrity from '../route-integrity.service';
import { webSocketService } from '../websocket.service';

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
  let mockRastreamentoRepo: any;
  let mockEventoRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockTicketRepo = { findOne: vi.fn() };
    mockOrdemRepo = { findOne: vi.fn() };
    mockSetorRepo = { findOne: vi.fn() };
    mockRastreamentoRepo = {
      findOne: vi.fn(),
      find: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'rast-created-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };
    mockEventoRepo = {
      findOne: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'evt-created-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockManager = {
      getRepository: vi.fn((entity: any) => {
        if (entity === TicketSetor) return mockTicketRepo;
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === Rastreamento) return mockRastreamentoRepo;
        if (entity === EventoTransferencia) return mockEventoRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    service = new TransferenciaFluxoService();
  });

  it('deve rejeitar transferência se a ordem não tiver permitirAvancoParcial ativo (Fluxo Total)', async () => {
    mockTicketRepo.findOne.mockResolvedValue({
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
    });

    mockOrdemRepo.findOne.mockResolvedValue({
      id: 'ord-1',
      status: OrdemTesteStatus.EM_CORTE,
      permitirAvancoParcial: false, // FLUXO TOTAL
    });

    await expect(
      service.processarTransferencia(
        {
          codigoTicket: 'TCK-1',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          declaracao: DeclaracaoTransferencia.PARCIAL,
          operadorId: 'usr-1',
        },
        mockManager
      )
    ).rejects.toMatchObject({
      code: 'FLUXO_PARCIAL_DESATIVADO',
      statusCode: 400,
    });
  });

  it('deve processar Recebimento Parcial abrindo o destino e mantendo a origem aberta', async () => {
    mockTicketRepo.findOne.mockResolvedValue({
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
    });

    mockOrdemRepo.findOne.mockResolvedValue({
      id: 'ord-1',
      status: OrdemTesteStatus.EM_CORTE,
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 1,
      permitirAvancoParcial: true,
    });

    mockEventoRepo.findOne.mockResolvedValue(null);

    vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
    vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
      versao: 1,
      etapas: [
        { setorId: 'setor-a', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        { setorId: 'setor-b', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
      ],
    });

    mockSetorRepo.findOne
      .mockResolvedValueOnce({ id: 'setor-a', nome: 'Corte' })
      .mockResolvedValueOnce({ id: 'setor-b', nome: 'Apoio' });

    // Origem já possui entrada aberta
    const rastreamentoOrigem = {
      id: 'r-origem',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    // Destino ainda não tem rastreamento (será aberto)
    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigem) // busca origem
      .mockResolvedValueOnce(null); // busca destino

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
      },
      mockManager
    );

    expect(res.origemEncerrada).toBe(false);
    expect(res.setorDestinoAberto).toBe(true);
    expect(mockRastreamentoRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        setorId: 'setor-b',
        status: RastreamentoStatus.EM_PROCESSO,
      })
    );
    expect(mockEventoRepo.save).toHaveBeenCalled();
    expect(webSocketService.emit).toHaveBeenCalledWith(
      'transferencia:realizada',
      expect.objectContaining({
        declaracao: DeclaracaoTransferencia.PARCIAL,
        origemEncerrada: false,
      })
    );
  });

  it('deve bloquear Recebimento Final se algum predecessor obrigatório da origem estiver aberto (Fechamento Encadeado)', async () => {
    mockTicketRepo.findOne.mockResolvedValue({
      ordemTesteId: 'ord-1',
      setorId: 'setor-c',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
    });

    mockOrdemRepo.findOne.mockResolvedValue({
      id: 'ord-1',
      status: OrdemTesteStatus.EM_CORTE,
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 1,
      permitirAvancoParcial: true,
    });

    mockEventoRepo.findOne.mockResolvedValue(null);

    vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
    vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
      versao: 1,
      etapas: [
        { setorId: 'setor-a', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        { setorId: 'setor-b', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        { setorId: 'setor-c', ordem: 3, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
      ],
    });

    mockSetorRepo.findOne
      .mockResolvedValueOnce({ id: 'setor-b', nome: 'Apoio' })
      .mockResolvedValueOnce({ id: 'setor-c', nome: 'Costura' })
      .mockResolvedValueOnce({ id: 'setor-a', nome: 'Corte' }); // Setor bloqueador

    // Origem B aberta
    const rastreamentoOrigemB = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:30:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    // Destino C já aberto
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

    // Setor A (predecessor de B) ainda está EM_PROCESSO (não tem dataSaida)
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
        mockManager
      )
    ).rejects.toThrow(FechamentoEncadeadoBloqueadoError);
  });

  it('deve processar Recebimento Final encerrando a origem quando todos os predecessores estiverem concluídos', async () => {
    mockTicketRepo.findOne.mockResolvedValue({
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
    });

    mockOrdemRepo.findOne.mockResolvedValue({
      id: 'ord-1',
      status: OrdemTesteStatus.EM_CORTE,
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      rotaVersao: 1,
      permitirAvancoParcial: true,
    });

    mockEventoRepo.findOne.mockResolvedValue(null);

    vi.spyOn(routeIntegrity, 'validatePersistedModelRoute').mockResolvedValue(undefined);
    vi.spyOn(routeIntegrity, 'getPersistedModelRoute').mockResolvedValue({
      versao: 1,
      etapas: [
        { setorId: 'setor-a', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
        { setorId: 'setor-b', ordem: 2, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false } as any,
      ],
    });

    mockSetorRepo.findOne
      .mockResolvedValueOnce({ id: 'setor-a', nome: 'Corte' })
      .mockResolvedValueOnce({ id: 'setor-b', nome: 'Apoio' });

    // Origem A aberta
    const rastreamentoOrigemA: any = {
      id: 'r-a',
      ordemTesteId: 'ord-1',
      setorId: 'setor-a',
      dataEntrada: new Date('2026-11-17T08:00:00Z'),
      dataSaida: null,
      status: RastreamentoStatus.EM_PROCESSO,
    };
    // Destino B
    const rastreamentoDestinoB: any = {
      id: 'r-b',
      ordemTesteId: 'ord-1',
      setorId: 'setor-b',
      dataEntrada: new Date('2026-11-17T08:40:00Z'),
      status: RastreamentoStatus.EM_PROCESSO,
    };

    mockRastreamentoRepo.findOne
      .mockResolvedValueOnce(rastreamentoOrigemA)
      .mockResolvedValueOnce(rastreamentoDestinoB);

    // Setor A não possui predecessores anteriores (é ordem 1)
    mockRastreamentoRepo.find.mockResolvedValue([rastreamentoOrigemA, rastreamentoDestinoB]);

    const res = await service.processarTransferencia(
      {
        codigoTicket: 'TCK-B',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        declaracao: DeclaracaoTransferencia.FINAL,
        operadorId: 'usr-operador',
      },
      mockManager
    );

    expect(res.origemEncerrada).toBe(true);
    expect(rastreamentoOrigemA.status).toBe(RastreamentoStatus.CONCLUIDO);
    expect(rastreamentoOrigemA.dataSaida).toBeInstanceOf(Date);
    expect(mockRastreamentoRepo.save).toHaveBeenCalledWith(rastreamentoOrigemA);
  });
});
