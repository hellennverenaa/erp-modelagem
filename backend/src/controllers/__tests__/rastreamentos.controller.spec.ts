import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { Usuario } from '../../entities/Usuario';
import { TicketSetor } from '../../entities/TicketSetor';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { DeclaracaoTransferencia } from '../../entities/EventoTransferencia';
import { TipoLote } from '../../entities/Rastreamento';
import { RastreamentosController } from '../rastreamentos.controller';
import {
  FechamentoEncadeadoBloqueadoError,
  transferenciaFluxoService,
} from '../../services/transferencia-fluxo.service';
import { webSocketService } from '../../services/websocket.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock('../../services/transferencia-fluxo.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/transferencia-fluxo.service')>();
  return {
    ...actual,
    transferenciaFluxoService: {
      processarTransferencia: vi.fn(),
      concluirUltimoSetor: vi.fn(),
      reabrirSetorEncerrado: vi.fn(),
      emitirEventosPosCommit: vi.fn(),
    },
  };
});

vi.mock('../../services/websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('RastreamentosController - Fluxo Parcial, Crachá Obrigatório e Pós-Commit', () => {
  let controller: RastreamentosController;
  let mockUsuarioRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new RastreamentosController();
    mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: '11111111-1111-4111-8111-111111111111',
        ativo: true,
        plantaId: 'planta-1',
      }),
    };
    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) =>
      cb({
        getRepository: (entity: any) => {
          if (entity === TicketSetor) {
            return { findOne: vi.fn().mockResolvedValue({ id: 'tkt-1', ordemTeste: { plantaId: 'planta-1' } }) };
          }
          if (entity === OrdemTeste) {
            return { findOne: vi.fn().mockResolvedValue({ id: 'ord-1', plantaId: 'planta-1' }) };
          }
          return {};
        },
      }),
    );
  });

  it('registrarTransferencia rejeita 400 sem codigoCrachao', async () => {
    const req = {
      user: { userId: 'usr-1' },
      body: {
        codigoTicket: 'TCK-1',
        declaracao: DeclaracaoTransferencia.FINAL,
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.registrarTransferencia(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(AppDataSource.transaction).not.toHaveBeenCalled();
  });

  it('registrarTransferencia rejeita 400 quando PARCIAL sem observacao', async () => {
    const req = {
      user: { userId: 'usr-1' },
      body: {
        codigoTicket: 'TCK-1',
        declaracao: DeclaracaoTransferencia.PARCIAL,
        codigoCrachao: 'CRACHA-01',
        observacao: '   ',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.registrarTransferencia(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(AppDataSource.transaction).not.toHaveBeenCalled();
  });

  it('registrarTransferencia retorna 404 quando codigoCrachao não está cadastrado', async () => {
    mockUsuarioRepo.findOne.mockResolvedValueOnce(null);
    const req = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      body: {
        codigoTicket: 'TCK-1',
        declaracao: DeclaracaoTransferencia.FINAL,
        codigoCrachao: 'CRACHA-INEXISTENTE',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.registrarTransferencia(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'CRACHA_NAO_ENCONTRADO' }));
    expect(transferenciaFluxoService.processarTransferencia).not.toHaveBeenCalled();
  });

  it('registrarTransferencia executa transação e emite WebSocket pós-commit', async () => {
    const resultadoMock = {
      evento: { id: 'evt-1' },
      origemEncerrada: true,
      setorDestinoAberto: true,
      setoresAbertos: ['setor-b'],
      setoresConcluidos: ['setor-a'],
      idempotente: false,
    };
    vi.mocked(transferenciaFluxoService.processarTransferencia).mockResolvedValueOnce(resultadoMock as any);

    const req = {
      user: { userId: 'usr-sessao', plantaId: 'planta-1' },
      body: {
        codigoTicket: 'TCK-1',
        declaracao: DeclaracaoTransferencia.PARCIAL,
        codigoCrachao: 'CRACHA-01',
        observacao: 'Metade das peças',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.registrarTransferencia(req, res);

    expect(transferenciaFluxoService.processarTransferencia).toHaveBeenCalledWith(
      expect.objectContaining({
        operadorId: '11111111-1111-4111-8111-111111111111',
        declaracao: DeclaracaoTransferencia.PARCIAL,
      }),
      expect.anything(),
    );
    expect(transferenciaFluxoService.emitirEventosPosCommit).toHaveBeenCalledWith(resultadoMock);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('concluirUltimoSetor rejeita 400 sem codigoCrachao e mapeia FechamentoEncadeadoBloqueadoError para 409', async () => {
    const reqInvalido = {
      user: { userId: 'usr-1' },
      body: { codigoTicket: 'TCK-ULTIMO' },
    } as unknown as Request;
    const resInvalido = criarResponseMock();

    await controller.concluirUltimoSetor(reqInvalido, resInvalido);
    expect(resInvalido.status).toHaveBeenCalledWith(400);

    vi.mocked(transferenciaFluxoService.concluirUltimoSetor).mockRejectedValueOnce(
      new FechamentoEncadeadoBloqueadoError('setor-a', 'Corte', 'Montagem'),
    );
    const reqBloqueado = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      body: { codigoTicket: 'TCK-ULTIMO', codigoCrachao: 'CRACHA-01' },
    } as unknown as Request;
    const resBloqueado = criarResponseMock();

    await controller.concluirUltimoSetor(reqBloqueado, resBloqueado);
    expect(resBloqueado.status).toHaveBeenCalledWith(409);
    expect(resBloqueado.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'PREDECESSORES_ABERTOS',
        setorBloqueadorId: 'setor-a',
        setorBloqueadorNome: 'Corte',
      }),
    );
    expect(transferenciaFluxoService.emitirEventosPosCommit).not.toHaveBeenCalled();
  });

  it('concluirUltimoSetor executa transação, emite WebSocket pós-commit e retorna 200', async () => {
    const resultadoMock = {
      evento: { id: 'evt-final' },
      origemEncerrada: true,
      setorDestinoAberto: false,
      setoresAbertos: [],
      setoresConcluidos: ['setor-a', 'setor-b'],
      idempotente: false,
    };
    vi.mocked(transferenciaFluxoService.concluirUltimoSetor).mockResolvedValueOnce(resultadoMock as any);

    const req = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      body: {
        codigoTicket: 'TCK-ULTIMO',
        codigoCrachao: 'CRACHA-01',
        observacao: 'Encerrado',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.concluirUltimoSetor(req, res);

    expect(transferenciaFluxoService.emitirEventosPosCommit).toHaveBeenCalledWith(resultadoMock);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('reabrirSetorEncerrado valida justificativa e emite WebSocket pós-commit em sucesso', async () => {
    const reqCurta = {
      user: { userId: 'usr-1' },
      body: {
        ordemTesteId: '22222222-2222-4222-8222-222222222222',
        setorId: '33333333-3333-4333-8333-333333333333',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoCrachao: 'CRACHA-01',
        justificativa: 'abc',
      },
    } as unknown as Request;
    const resCurta = criarResponseMock();

    await controller.reabrirSetorEncerrado(reqCurta, resCurta);
    expect(resCurta.status).toHaveBeenCalledWith(400);

    const resultadoReabertura = {
      ordemTesteId: '22222222-2222-4222-8222-222222222222',
      setorId: '33333333-3333-4333-8333-333333333333',
      tipoLote: TipoLote.LOTE_PRINCIPAL,
      rastreamento: { id: 'rast-1' },
      setoresAbertos: ['33333333-3333-4333-8333-333333333333'],
      setoresConcluidos: [],
    };
    vi.mocked(transferenciaFluxoService.reabrirSetorEncerrado).mockResolvedValueOnce(resultadoReabertura as any);

    const reqOk = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      ip: '127.0.0.1',
      body: {
        ordemTesteId: '22222222-2222-4222-8222-222222222222',
        setorId: '33333333-3333-4333-8333-333333333333',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        codigoCrachao: 'CRACHA-01',
        justificativa: 'Faltou enviar 3 pares do lote',
      },
    } as unknown as Request;
    const resOk = criarResponseMock();

    await controller.reabrirSetorEncerrado(reqOk, resOk);

    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(webSocketService.emit).toHaveBeenCalledWith('transferencia:reaberta', expect.objectContaining({
      ordemTesteId: resultadoReabertura.ordemTesteId,
      setorId: resultadoReabertura.setorId,
    }), undefined);
    expect(webSocketService.emit).toHaveBeenCalledWith('rastreamento:atualizado', {
      action: 'reabertura',
      data: resultadoReabertura.rastreamento,
    }, undefined);
  });

  it('rejeita 403 quando codigoCrachao pertence a operador de outra planta', async () => {
    mockUsuarioRepo.findOne.mockResolvedValueOnce({
      id: 'op-outra-planta',
      ativo: true,
      plantaId: 'planta-2',
    });

    const req = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      body: {
        codigoTicket: 'TCK-1',
        declaracao: DeclaracaoTransferencia.FINAL,
        codigoCrachao: 'CRACHA-OUTRA-PLANTA',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.registrarTransferencia(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'FORBIDDEN_PLANT_SCOPE' }));
    expect(transferenciaFluxoService.processarTransferencia).not.toHaveBeenCalled();
  });

  it('rejeita 404 quando codigoCrachao pertence a operador inativo (ativo: false)', async () => {
    mockUsuarioRepo.findOne.mockResolvedValueOnce(null);

    const req = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      body: {
        codigoTicket: 'TCK-1',
        declaracao: DeclaracaoTransferencia.FINAL,
        codigoCrachao: 'CRACHA-INATIVO',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.registrarTransferencia(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'CRACHA_NAO_ENCONTRADO' }));
    expect(mockUsuarioRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.arrayContaining([
          expect.objectContaining({ ativo: true }),
        ]),
      }),
    );
  });

  it('biparEntrada ignora campo status arbitrário enviado no body', async () => {
    const req = {
      user: { userId: 'usr-1', plantaId: 'planta-1' },
      body: {
        ordemTesteId: '22222222-2222-4222-8222-222222222222',
        setorId: '33333333-3333-4333-8333-333333333333',
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        status: 'EM_RETRABALHO',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    const { rastreamentoOperacaoService } = await import('../../services/rastreamento-operacao.service');
    const spyEntrada = vi
      .spyOn(rastreamentoOperacaoService, 'executarBipagemEntrada')
      .mockResolvedValueOnce({ salvoPopulado: { id: 'rast-1' } as any, statusHttp: 201 });
    vi.spyOn(rastreamentoOperacaoService, 'resolveLocalOperadorId').mockResolvedValueOnce('usr-1');

    await controller.biparEntrada(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(spyEntrada).toHaveBeenCalledWith(
      expect.not.objectContaining({ status: 'EM_RETRABALHO' }),
    );
  });
});
