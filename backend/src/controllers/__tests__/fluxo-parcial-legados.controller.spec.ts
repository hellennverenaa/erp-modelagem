import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import { OrdemTeste, OrdemTesteStatus } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { Setor } from '../../entities/Setor';
import { PerfilPermissao } from '../../entities/PerfilPermissao';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../../entities/Rastreamento';
import { Inspecao, ResultadoInspecao, TipoInspecao } from '../../entities/Inspecao';
import { CorteController } from '../corte.controller';
import { OcorrenciasController } from '../ocorrencias.controller';
import { InspecoesController } from '../inspecoes.controller';
import * as routeIntegrity from '../../services/route-integrity.service';
import * as ordemPecas from '../../services/ordem-pecas.service';
import { TipoExecucao } from '../../entities/RotaModelo';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
    manager: {},
  },
}));

vi.mock('../../services/rbac.service', () => ({
  usuarioPodeInterromperSla: vi.fn().mockResolvedValue(true),
  perfilPossuiPermissao: vi.fn().mockResolvedValue(true),
  perfilPossuiAlgumaPermissao: vi.fn().mockResolvedValue(true),
}));

vi.mock('../../services/websocket.service', () => ({
  webSocketService: {
    emit: vi.fn(),
  },
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

describe('Controllers Legados alinhados ao Fluxo Parcial e rotaSnapshot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('CorteController.distribuirCorte usa transação com lock pessimista e resolveEffectiveOrderRoute', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const ordemMock = {
      id: ordemId,
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      status: OrdemTesteStatus.EM_CORTE,
      rotaVersao: 1,
      rotaSnapshot: {
        versao: 1,
        plantaId: 'planta-1',
        etapas: [{ setorId: 's-1', ordem: 1, obrigatorio: true, tipoExecucao: TipoExecucao.SEQUENCIAL, bipagemApenasSaida: false }],
        slasPorSetor: {},
      },
    };
    const mockOrdemRepo = { findOne: vi.fn().mockResolvedValue(ordemMock) };
    const mockPecaRepo = { find: vi.fn().mockResolvedValue([{ id: 'peca-1', setorCorteOpcaoId: 'opt-lectra' }]) };
    const mockSetorRepo = { find: vi.fn().mockResolvedValue([{ id: 'setor-lectra', nome: 'Corte Lectra' }]) };
    const mockRastRepo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d: any) => d),
      save: vi.fn(async (d: any) => ({ ...d, id: 'rast-corte-1' })),
    };

    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Peca) return mockPecaRepo;
        if (entity === Setor) return mockSetorRepo;
        if (entity === Rastreamento) return mockRastRepo;
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    const spyResolve = vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(ordemPecas, 'getSetorCorteOpcaoIdsDaOrdem').mockReturnValue(['opt-lectra']);
    vi.spyOn(ordemPecas, 'mapearSubsetoresParaTiposDeSetor').mockResolvedValue(new Map([['opt-lectra', 'tipo-lectra']]));

    const controller = new CorteController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'OPERADOR', plantaId: 'planta-1' },
      body: { ordemTesteId: ordemId },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.distribuirCorte(req, res);

    expect(mockOrdemRepo.findOne).toHaveBeenCalledWith({
      where: { id: ordemId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(spyResolve).toHaveBeenCalledWith(managerMock, ordemMock);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('OcorrenciasController.createOcorrencia rejeita 403 ROTA_INVALIDA quando setorId não pertence à rota efetiva', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const setorId = '22222222-2222-4222-8222-222222222222';

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) {
        return { findOneBy: vi.fn().mockResolvedValue({ id: ordemId, plantaId: 'planta-1', status: OrdemTesteStatus.COSTURA }) } as any;
      }
      if (entity === Setor) {
        return { findOneBy: vi.fn().mockResolvedValue({ id: setorId, plantaId: 'planta-1', ativo: true }) } as any;
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte').mockResolvedValue(false);

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'Admin', usuario: 'admin', plantaId: 'planta-1' },
      body: {
        ordemTesteId: ordemId,
        setorId,
        titulo: 'Falha de costura',
        descricao: 'Linha rompida durante teste',
        tipoOcorrencia: 'GARGALO_MAQUINA',
        gravidade: 'MEDIA',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createOcorrencia(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ROTA_INVALIDA' }));
  });

  it('OcorrenciasController.createOcorrencia rejeita 400 RASTREAMENTO_CONTEXTO_INVALIDO quando rastreamentoId não pertence à ordem/planta', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const setorId = '22222222-2222-4222-8222-222222222222';
    const rastreamentoId = '33333333-3333-4333-8333-333333333333';
    const plantaId = '44444444-4444-4444-8444-444444444444';

    const mockFindRast = vi.fn().mockResolvedValue(null);
    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) {
        return { findOneBy: vi.fn().mockResolvedValue({ id: ordemId, plantaId, status: OrdemTesteStatus.COSTURA }) } as any;
      }
      if (entity === Rastreamento) {
        return { findOne: mockFindRast } as any;
      }
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const controller = new OcorrenciasController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'Admin', usuario: 'admin', plantaId },
      body: {
        ordemTesteId: ordemId,
        rastreamentoId,
        setorId,
        titulo: 'Falha de costura',
        descricao: 'Rastreamento de outra ordem/planta',
        tipoOcorrencia: 'GARGALO_MAQUINA',
        gravidade: 'MEDIA',
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.createOcorrencia(req, res);

    expect(mockFindRast).toHaveBeenCalledWith({
      where: { id: rastreamentoId, ordemTesteId: ordemId, plantaId },
      select: { id: true, createdAt: true },
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'RASTREAMENTO_CONTEXTO_INVALIDO' }));
  });

  it('InspecoesController.getPendentes inclui etapas concluídas e etapas abertas em fluxo parcial ordenadas por setor.ordemFluxo', async () => {
    const qbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    };
    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Rastreamento) return { createQueryBuilder: vi.fn(() => qbMock) } as any;
      if (entity === Inspecao) return { find: vi.fn().mockResolvedValue([]) } as any;
      if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const controller = new InspecoesController();
    const req = {
      user: { userId: 'usr-1', perfilId: 'perf-1', perfilNome: 'QUALIDADE', plantaId: 'planta-1' },
      query: {},
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.getPendentes(req, res);

    expect(qbMock.where).toHaveBeenCalledWith(
      expect.stringContaining('ordemTeste.permitirAvancoParcial = TRUE'),
      {
        statusConcluido: RastreamentoStatus.CONCLUIDO,
        statusEmProcesso: RastreamentoStatus.EM_PROCESSO,
      },
    );
    expect(qbMock.orderBy).toHaveBeenCalledWith('setor.ordemFluxo', 'ASC');
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it('InspecoesController.createInspecao adquire lock pessimista e bloqueia 403/409 por rota e setor não iniciado', async () => {
    const ordemId = '11111111-1111-4111-8111-111111111111';
    const setorId = '22222222-2222-4222-8222-222222222222';

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Setor) return { find: vi.fn().mockResolvedValue([{ id: setorId }]) } as any;
      if (entity === PerfilPermissao) return { find: vi.fn().mockResolvedValue([]) } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const mockOrdemRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: ordemId,
        plantaId: 'planta-1',
        status: OrdemTesteStatus.COSTURA,
        permitirAvancoParcial: true,
      }),
    };
    const mockRastQb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(null),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === OrdemTeste) return mockOrdemRepo;
        if (entity === Rastreamento) return { createQueryBuilder: vi.fn(() => mockRastQb) };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    vi.spyOn(routeIntegrity, 'resolveEffectiveOrderRoute').mockResolvedValue({
      versao: 1,
      etapas: [],
      fromSnapshot: true,
    });
    const spyPertence = vi.spyOn(routeIntegrity, 'setorPertenceARotaOuCorte');

    const controller = new InspecoesController();
    const req = {
      user: { userId: 'usr-1', perfilNome: 'QUALIDADE', plantaId: 'planta-1' },
      body: {
        ordemTesteId: ordemId,
        setorId,
        tipoInspecao: TipoInspecao.SAIDA_SETOR,
        tipoLote: TipoLote.LOTE_PRINCIPAL,
        resultado: ResultadoInspecao.APROVADO,
      },
    } as unknown as Request;

    // Caso 1: setor fora da rota efetiva -> 403
    spyPertence.mockResolvedValueOnce(false);
    const resFora = criarResponseMock();
    await controller.createInspecao(req, resFora);
    expect(mockOrdemRepo.findOne).toHaveBeenCalledWith({
      where: { id: ordemId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(resFora.status).toHaveBeenCalledWith(403);
    expect(resFora.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ROTA_INVALIDA' }));

    // Caso 2: setor na rota, mas sem entrada registrada no fluxo parcial -> 409 SETOR_NAO_INICIADO
    spyPertence.mockResolvedValueOnce(true);
    const resNaoIniciado = criarResponseMock();
    await controller.createInspecao(req, resNaoIniciado);
    expect(resNaoIniciado.status).toHaveBeenCalledWith(409);
    expect(resNaoIniciado.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SETOR_NAO_INICIADO' }));
  });
});
