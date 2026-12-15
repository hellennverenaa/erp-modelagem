import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { ConfigOpcao } from '../../entities/ConfigOpcao';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { TipoLote } from '../../entities/Rastreamento';
import { TicketSetor } from '../../entities/TicketSetor';
import { EtiquetaService } from '../../services/etiqueta.service';
import { gerarTicketsSetor, montarEtiquetasCorte, downloadJobEtiqueta, imprimirEtiquetas } from '../etiqueta.controller';
import { documentosQueueService } from '../../queues/documentos.queue';
import * as ordemPecasService from '../../services/ordem-pecas.service';
import * as ticketSetorService from '../../services/ticket-setor.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
    manager: {},
  },
}));

describe('EtiquetaController - Padronização de Tickets de Corte', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('usa o codigoBarras curto do TicketSetor correspondente ao subsetor de corte quando disponível', async () => {
    const mockOpcaoRepo = {
      find: vi.fn().mockResolvedValue([
        { id: 'sub-lectra', valor: 'LECTRA', label: 'Corte Lectra' },
      ]),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === ConfigOpcao) return mockOpcaoRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    vi.spyOn(ordemPecasService, 'mapearSubsetoresParaTiposDeSetor').mockResolvedValue(
      new Map([['sub-lectra', 'tipo-corte-lectra']]),
    );

    const ordem = {
      id: 'ordem-1',
      plantaId: 'planta-1',
      codigoBarras: 'OT-890123',
      planta: { nome: 'Unidade SJE' },
      modelo: {
        nome: 'Tênis Runner',
        codigoProduto: '123456',
        pecas: [
          { id: 'p-1', nome: 'Gáspea', setorCorteOpcaoId: 'sub-lectra' },
          { id: 'p-2', nome: 'Lingueta', setorCorteOpcaoId: 'sub-lectra' },
        ],
      },
    } as unknown as OrdemTeste;

    const ticketsOrdem = [
      {
        id: 'tkt-1',
        codigoBarras: 'LP-890123-03-A4F9',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        ordemEtapa: 3,
        rotaVersao: 2,
        setor: { id: 's-lectra', plantaId: 'planta-1', ativo: true, tipoOpcaoId: 'tipo-corte-lectra' },
      },
    ] as unknown as TicketSetor[];

    const etiquetas = await montarEtiquetasCorte(ordem, ticketsOrdem);

    expect(etiquetas).toHaveLength(1);
    expect(etiquetas[0].tipoEtiqueta).toBe('CORTE');
    expect(etiquetas[0].codigoBarras).toBe('LP-890123-03-A4F9');
    expect(etiquetas[0].ordemEtapa).toBe(3);
    expect(etiquetas[0].rotaVersao).toBe(2);
    expect(etiquetas[0].versao).toBe('ROTA 2');
  });

  it('rejeita ticket de corte com setor de outra planta', async () => {
    (AppDataSource.getRepository as any).mockReturnValue({ find: vi.fn().mockResolvedValue([]) });
    vi.spyOn(ordemPecasService, 'mapearSubsetoresParaTiposDeSetor').mockResolvedValue(new Map());
    const ordem = {
      id: 'ordem-1', plantaId: 'planta-1',
      modelo: { pecas: [{ id: 'peca-1', nome: 'Peça', setorCorteOpcaoId: 'sub-1' }] },
    } as unknown as OrdemTeste;
    const tickets = [{ setor: { ativo: true, plantaId: 'planta-2' } }] as unknown as TicketSetor[];
    await expect(montarEtiquetasCorte(ordem, tickets))
      .rejects.toMatchObject({ code: 'TICKET_PLANTA_INCONSISTENTE', statusCode: 409 });
  });

  it('mantém fallback para codigoBarras da ordem quando não houver ticket de setor mapeado para o subsetor', async () => {
    const mockOpcaoRepo = {
      find: vi.fn().mockResolvedValue([
        { id: 'sub-atom', valor: 'ATOM', label: 'Corte Atom' },
      ]),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === ConfigOpcao) return mockOpcaoRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    vi.spyOn(ordemPecasService, 'mapearSubsetoresParaTiposDeSetor').mockResolvedValue(new Map());

    const ordem = {
      id: 'ordem-2',
      codigoBarras: 'OT-999000',
      planta: { nome: 'Unidade SJE' },
      modelo: {
        nome: 'Tênis Trail',
        codigoProduto: '654321',
        pecas: [{ id: 'p-1', nome: 'Talon', setorCorteOpcaoId: 'sub-atom' }],
      },
    } as unknown as OrdemTeste;

    const etiquetas = await montarEtiquetasCorte(ordem, []);

    expect(etiquetas).toHaveLength(1);
    expect(etiquetas[0].codigoBarras).toBe('OT-999000');
    expect(etiquetas[0].versao).toBe('CORTE');
  });
});

describe('EtiquetaController - Geração Rápida de Tickets LOTE_PRINCIPAL', () => {
  const createMockRes = () => {
    const res: any = {
      statusCode: 200,
      headers: {} as Record<string, any>,
      body: undefined,
      locals: {},
      setHeader: vi.fn((k: string, v: any) => {
        res.headers[k] = v;
      }),
      status: vi.fn((code: number) => {
        res.statusCode = code;
        return res;
      }),
      json: vi.fn((payload: any) => {
        res.body = payload;
        return res;
      }),
      send: vi.fn((payload: any) => {
        res.body = payload;
        return res;
      }),
    };
    return res;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('evita transação redundante quando todos os tickets de LOTE_PRINCIPAL já existem e gera PDF com código curto', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const ordemMock = {
      id: ordemId,
      plantaId: 'planta-1',
      codigoBarras: 'OT-890123',
      possuiCaixaTeste: false,
      planta: { nome: 'Unidade SJE' },
      modelo: { nome: 'Tênis Runner', codigoProduto: '123456' },
      rotaSnapshot: {
        versao: 2,
        etapas: [
          { setorId: 'setor-1', ordem: 1, nome: 'Almoxarifado' },
          { setorId: 'setor-2', ordem: 2, nome: 'Costura' },
        ],
      },
    } as unknown as OrdemTeste;

    const ticketsExistentes = [
      {
        id: 'tkt-1',
        ordemTesteId: ordemId,
        setorId: 'setor-1',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoBarras: 'LP-890123-01-A4F9',
        ordemEtapa: 1,
        rotaVersao: 2,
        setorNomeSnapshot: 'Almoxarifado',
        setor: { id: 'setor-1', plantaId: 'planta-1', ativo: true },
      },
      {
        id: 'tkt-2',
        ordemTesteId: ordemId,
        setorId: 'setor-2',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoBarras: 'LP-890123-02-B7K2',
        ordemEtapa: 2,
        rotaVersao: 2,
        setorNomeSnapshot: 'Costura',
        setor: { id: 'setor-2', plantaId: 'planta-1', ativo: true },
      },
    ] as unknown as TicketSetor[];

    const mockOrdemRepo = { findOne: vi.fn().mockResolvedValue(ordemMock) };
    const mockTicketRepo = { find: vi.fn().mockResolvedValue(ticketsExistentes) };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return mockOrdemRepo;
      if (entity === TicketSetor) return mockTicketRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const spyPdf = vi.spyOn(EtiquetaService, 'gerarPdfEtiquetas').mockResolvedValue(Buffer.from('%PDF-1.4'));
    const spyGarantir = vi.spyOn(ticketSetorService, 'garantirTicketsSetorDaOrdem');

    const req: any = {
      user: { userId: 'usr-1', plantaId: 'planta-1', acessoTodasPlantas: true },
      body: { ordemTesteId: ordemId, tipoLote: 'LOTE_PRINCIPAL' },
    };
    const res = createMockRes();

    await gerarTicketsSetor(req, res);

    expect(res.statusCode).toBe(200);
    expect(AppDataSource.transaction).not.toHaveBeenCalled();
    expect(spyGarantir).not.toHaveBeenCalled();
    expect(mockTicketRepo.find).toHaveBeenCalledTimes(1);
    expect(spyPdf).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          codigoBarras: 'LP-890123-01-A4F9',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          tipoEtiqueta: 'SETOR',
          copias: 1,
        }),
        expect.objectContaining({
          codigoBarras: 'LP-890123-02-B7K2',
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          tipoEtiqueta: 'SETOR',
          copias: 1,
        }),
      ]),
    );
  });

  it('reconcilia via transação apenas quando houver etapa sem ticket gerado', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const ordemMock = {
      id: ordemId,
      plantaId: 'planta-1',
      codigoBarras: 'OT-890123',
      possuiCaixaTeste: false,
      planta: { nome: 'Unidade SJE' },
      modelo: { nome: 'Tênis Runner', codigoProduto: '123456' },
      rotaSnapshot: {
        versao: 1,
        etapas: [{ setorId: 'setor-1', ordem: 1, nome: 'Almoxarifado' }],
      },
    } as unknown as OrdemTeste;

    const ticketGerado = {
      id: 'tkt-1',
      ordemTesteId: ordemId,
      setorId: 'setor-1',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      codigoBarras: 'LP-890123-01-C8M1',
      ordemEtapa: 1,
      rotaVersao: 1,
      setorNomeSnapshot: 'Almoxarifado',
      setor: { id: 'setor-1', plantaId: 'planta-1', ativo: true },
    } as unknown as TicketSetor;

    const mockOrdemRepo = { findOne: vi.fn().mockResolvedValue(ordemMock) };
    const mockTicketRepo = {
      find: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([ticketGerado]),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return mockOrdemRepo;
      if (entity === TicketSetor) return mockTicketRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb({}));
    vi.spyOn(ticketSetorService, 'garantirTicketsSetorDaOrdem').mockResolvedValue(undefined);
    vi.spyOn(EtiquetaService, 'gerarPdfEtiquetas').mockResolvedValue(Buffer.from('%PDF-1.4'));

    const req: any = {
      user: { userId: 'usr-1', plantaId: 'planta-1', acessoTodasPlantas: true },
      body: { ordemTesteId: ordemId, tipoLote: 'LOTE_PRINCIPAL' },
    };
    const res = createMockRes();

    await gerarTicketsSetor(req, res);

    expect(res.statusCode).toBe(200);
    expect(AppDataSource.transaction).toHaveBeenCalledTimes(1);
    expect(mockTicketRepo.find).toHaveBeenCalledTimes(2);
  });

  it('reconcilia via transação quando existir ticket legado longo (TKT-...) para regenerar código curto', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const ordemMock = {
      id: ordemId,
      plantaId: 'planta-1',
      codigoBarras: 'OT-890123',
      possuiCaixaTeste: false,
      planta: { nome: 'Unidade SJE' },
      modelo: { nome: 'Tênis Runner', codigoProduto: '123456' },
      rotaSnapshot: {
        versao: 1,
        etapas: [{ setorId: 'setor-1', ordem: 1, nome: 'Almoxarifado' }],
      },
    } as unknown as OrdemTeste;

    const ticketLegado = {
      id: 'tkt-1',
      ordemTesteId: ordemId,
      setorId: 'setor-1',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      codigoBarras: 'TKT-LP-01960F12ABCD1234567890ABCDEF12',
      ordemEtapa: 1,
      rotaVersao: 1,
      setorNomeSnapshot: 'Almoxarifado',
      setor: { id: 'setor-1', plantaId: 'planta-1', ativo: true },
    } as unknown as TicketSetor;

    const ticketAtualizado = {
      ...ticketLegado,
      codigoBarras: 'LP-890123-E1-C8M',
    } as unknown as TicketSetor;

    const mockOrdemRepo = { findOne: vi.fn().mockResolvedValue(ordemMock) };
    const mockTicketRepo = {
      find: vi
        .fn()
        .mockResolvedValueOnce([ticketLegado])
        .mockResolvedValueOnce([ticketAtualizado]),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return mockOrdemRepo;
      if (entity === TicketSetor) return mockTicketRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb({}));
    const spyGarantir = vi.spyOn(ticketSetorService, 'garantirTicketsSetorDaOrdem').mockResolvedValue(undefined);
    const spyPdf = vi.spyOn(EtiquetaService, 'gerarPdfEtiquetas').mockResolvedValue(Buffer.from('%PDF-1.4'));

    const req: any = {
      user: { userId: 'usr-1', plantaId: 'planta-1', acessoTodasPlantas: true },
      body: { ordemTesteId: ordemId, tipoLote: 'LOTE_PRINCIPAL' },
    };
    const res = createMockRes();

    await gerarTicketsSetor(req, res);

    expect(res.statusCode).toBe(200);
    expect(AppDataSource.transaction).toHaveBeenCalledTimes(1);
    expect(spyGarantir).toHaveBeenCalledTimes(1);
    expect(mockTicketRepo.find).toHaveBeenCalledTimes(2);
    expect(spyPdf).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          codigoBarras: 'LP-890123-E1-C8M',
        }),
      ]),
    );
  });

  it('downloadJobEtiqueta retorna 404 quando status ou plantaId está ausente (mesmo para ADMIN_GLOBAL) e 403 cross-planta', async () => {
    vi.spyOn(documentosQueueService, 'obterStatusJob').mockResolvedValueOnce(null as any);
    const reqSemStatus: any = {
      user: { userId: 'usr-admin', perfilNome: 'ADMIN_GLOBAL', acessoTodasPlantas: true, plantaId: 'planta-1' },
      params: { jobId: 'job-123' },
    };
    const res404 = createMockRes();
    await downloadJobEtiqueta(reqSemStatus, res404);
    expect(res404.statusCode).toBe(404);

    vi.spyOn(documentosQueueService, 'obterStatusJob').mockResolvedValueOnce({
      jobId: 'job-123',
      status: 'completed',
      plantaId: 'planta-2',
    } as any);
    const reqCrossPlanta: any = {
      user: { userId: 'usr-1', perfilNome: 'OPERADOR', acessoTodasPlantas: false, plantaId: 'planta-1' },
      params: { jobId: 'job-123' },
    };
    const res403 = createMockRes();
    await downloadJobEtiqueta(reqCrossPlanta, res403);
    expect(res403.statusCode).toBe(403);
  });

  it('imprimirEtiquetas bloqueia 403 quando ordemTeste pertence a outra planta', async () => {
    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) {
        return {
          find: vi.fn().mockResolvedValue([
            { id: 'ord-outra', codigoBarras: 'OP-OUTRA', plantaId: 'planta-2' },
          ]),
        };
      }
      if (entity === TicketSetor) {
        return { find: vi.fn().mockResolvedValue([]) };
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req: any = {
      user: { userId: 'usr-1', plantaId: 'planta-1', acessoTodasPlantas: false },
      body: {
        etiquetas: [
          {
            codigoPeca: 'P-1',
            tamanho: '40',
            quantidade: 1,
            modelo: 'Runner',
            versao: 'V1',
            produtoDescricao: 'Tênis',
            ordemTeste: 'OP-OUTRA',
            pacote: '1',
            documento: 'DOC-1',
            semana: 'S40',
            material: 'Couro',
            itens: '1',
            talao: '1',
            codigoBarras: 'OP-OUTRA',
          },
        ],
      },
    };
    const res = createMockRes();
    await imprimirEtiquetas(req, res);

    expect(res.statusCode).toBe(403);
  });
});
