import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppDataSource } from '../../config/database';
import { PERFIL_ADMIN_AUTOMACAO } from '../../config/rbac.constants';
import { DashboardController } from '../../controllers/dashboard.controller';
import { LotesController } from '../../controllers/lotes.controller';
import { AdminController } from '../../controllers/admin.controller';
import { RotasController } from '../../controllers/rotas.controller';
import { PecasController } from '../../controllers/pecas.controller';
import { Usuario } from '../../entities/Usuario';
import { Planta } from '../../entities/Planta';
import { Modelo } from '../../entities/Modelo';
import { Marca } from '../../entities/Marca';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { Setor } from '../../entities/Setor';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    query: vi.fn(),
    transaction: vi.fn(),
    manager: {},
  },
}));

vi.mock('../../config/redis', () => ({
  getRedisClient: vi.fn(() => null),
  isRedisReady: vi.fn(() => false),
}));

vi.mock('../../config/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../services/cache.service', () => ({
  cacheService: {
    remember: vi.fn(async (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn()),
    del: vi.fn(),
    delByPattern: vi.fn(),
  },
}));

const PLANTA_SEST = 'bd502d27-8319-48ce-b760-0b4ed54fc4c5';
const PLANTA_ITAPIPOCA = 'be409e71-9386-4a82-887b-884e5c08d796';
const JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';

function createResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

describe('Regressão — Isolamento Total por Unidade (ADMIN_AUTOMACAO SEST -> Itapipoca)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function autenticarAdminNaUnidade(plantaSelecionadaId: string): Promise<Request> {
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'hellen.magalhaes' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-auto',
        usuario: 'hellen.magalhaes',
        nomeCompleto: 'Hellen Magalhães',
        ativo: true,
        perfilId: 'perf-auto',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true },
      }),
    };
    const mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: plantaSelecionadaId, ativo: true }),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      if (entity === Planta) return mockPlantaRepo as any;
      throw new Error(`Repositório não mockado no auth: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': plantaSelecionadaId,
      },
      query: {},
      params: {},
      body: {},
    } as unknown as Request;
    const res = createResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user?.plantaId).toBe(plantaSelecionadaId);
    return req;
  }

  it('Torre de Controle (getFilters e getKpis): ADMIN_AUTOMACAO em Itapipoca recebe acessoTodasPlantas=false e consulta filtrada por Itapipoca', async () => {
    const req = await autenticarAdminNaUnidade(PLANTA_ITAPIPOCA);
    const controller = new DashboardController();
    const res = createResponseMock();

    const plantaFind = vi.fn().mockResolvedValue([
      { id: PLANTA_ITAPIPOCA, nome: 'Itapipoca', ativo: true },
    ]);
    const setorFind = vi.fn().mockResolvedValue([]);
    const emptyQb: any = {
      leftJoin: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
      getRawMany: vi.fn().mockResolvedValue([]),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Planta) return { find: plantaFind } as any;
      if (entity === Setor) return { find: setorFind } as any;
      return { createQueryBuilder: () => emptyQb, find: vi.fn().mockResolvedValue([]) } as any;
    });
    vi.mocked(AppDataSource.query).mockResolvedValueOnce([
      { total_ordens_ativas: 0, media_caixa_teste: 0, media_lote_principal: 0, grafico: [] },
    ]);

    req.query = { plantaId: PLANTA_SEST };
    await controller.getFilters(req, res);

    expect(plantaFind).toHaveBeenCalledWith({
      where: { id: PLANTA_ITAPIPOCA },
      order: { nome: 'ASC' },
    });
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        acessoTodasPlantas: false,
        plantaId: PLANTA_ITAPIPOCA,
      }),
    );

    const resKpis = createResponseMock();
    await controller.getKpis(req, resKpis);
    const [, paramsExecutados] = vi.mocked(AppDataSource.query).mock.calls[0];
    expect(paramsExecutados).toEqual(['REPROVADO', PLANTA_ITAPIPOCA]);
  });

  it('Gestão de Ordens (listarLotes): filtra estritamente por Itapipoca e retorna vazio quando Itapipoca não tem ordens', async () => {
    const req = await autenticarAdminNaUnidade(PLANTA_ITAPIPOCA);
    const controller = new LotesController();
    const res = createResponseMock();

    const ordemQb: any = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === OrdemTeste) return { createQueryBuilder: () => ordemQb } as any;
      throw new Error(`Repositório inesperado: ${entity?.name}`);
    });

    await controller.getLotes(req, res);

    expect(ordemQb.andWhere).toHaveBeenCalledWith('ordem.plantaId = :plantaId', {
      plantaId: PLANTA_ITAPIPOCA,
    });
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it('Catálogo de Modelos (AdminController.getAllModelos e RotasController.listarModelos): isola por Itapipoca sem vazar modelos de SEST', async () => {
    const req = await autenticarAdminNaUnidade(PLANTA_ITAPIPOCA);
    const adminController = new AdminController();
    const rotasController = new RotasController();

    const modeloQb: any = {
      where: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    };
    const modeloFind = vi.fn().mockResolvedValue([]);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Modelo) return { createQueryBuilder: () => modeloQb, find: modeloFind } as any;
      throw new Error(`Repositório inesperado: ${entity?.name}`);
    });

    const resAdmin = createResponseMock();
    await adminController.getAllModelos(req, resAdmin);
    expect(modeloQb.where).toHaveBeenCalledWith('m.plantaId = :plantaId', {
      plantaId: PLANTA_ITAPIPOCA,
    });
    expect(resAdmin.json).toHaveBeenCalledWith([]);

    const resRotas = createResponseMock();
    await rotasController.listarModelos(req, resRotas);
    expect(modeloFind).toHaveBeenCalledWith({
      select: { id: true, nome: true, codigoProduto: true },
      where: { ativo: true, plantaId: PLANTA_ITAPIPOCA },
      order: { nome: 'ASC' },
    });
    expect(resRotas.json).toHaveBeenCalledWith([]);
  });

  it('Catálogo de Peças (PecasController.getCatalogoPecas): consulta catálogo global sem filtro de planta', async () => {
    const req = await autenticarAdminNaUnidade(PLANTA_ITAPIPOCA);
    const controller = new PecasController();
    const res = createResponseMock();

    const pecasGlobais = [{ id: 'peca-global', numero: '123', nome: 'Peça global' }];
    const catalogoQb: any = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue(pecasGlobais),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === CatalogoPeca) return { createQueryBuilder: () => catalogoQb } as any;
      throw new Error(`Repositório inesperado: ${entity?.name}`);
    });

    await controller.getCatalogoPecas(req, res);

    expect(catalogoQb.getMany).toHaveBeenCalledOnce();
    expect(catalogoQb.where).toHaveBeenCalledWith('p.ativo = true');
    for (const mock of [catalogoQb.where, catalogoQb.andWhere]) {
      expect(mock.mock.calls.some(([sql]: [string]) => /planta/i.test(sql))).toBe(false);
    }
    expect(res.json).toHaveBeenCalledWith(pecasGlobais);
  });

  it('Marcas (AdminController.getMarcas e getTodasMarcas): filtra por Itapipoca e retorna vazio sem vazar marcas de SEST', async () => {
    const req = await autenticarAdminNaUnidade(PLANTA_ITAPIPOCA);
    const controller = new AdminController();
    const marcaFind = vi.fn().mockResolvedValue([]);

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Marca) return { find: marcaFind } as any;
      throw new Error(`Repositório inesperado: ${entity?.name}`);
    });

    const resAtivas = createResponseMock();
    await controller.getMarcas(req, resAtivas);
    expect(marcaFind).toHaveBeenCalledWith({
      where: { plantaId: PLANTA_ITAPIPOCA, ativo: true },
      order: { nome: 'ASC' },
    });
    expect(resAtivas.json).toHaveBeenCalledWith([]);

    const resTodas = createResponseMock();
    await controller.getTodasMarcas(req, resTodas);
    expect(marcaFind).toHaveBeenCalledWith({
      where: { plantaId: PLANTA_ITAPIPOCA },
      order: { nome: 'ASC' },
    });
    expect(resTodas.json).toHaveBeenCalledWith([]);
  });
});
