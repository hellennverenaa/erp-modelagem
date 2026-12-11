import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { PecasService } from '../pecas.service';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { Modelo } from '../../entities/Modelo';
import { OrdemTeste } from '../../entities/OrdemTeste';
import { Peca } from '../../entities/Peca';
import { AuditLog } from '../../entities/AuditLog';
import { cacheService } from '../cache.service';
import * as routeIntegrity from '../route-integrity.service';
import * as modelPieces from '../model-pieces.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock('../cache.service', () => ({
  cacheService: {
    remember: vi.fn((_key: string, _ttl: number, fn: () => Promise<any>) => fn()),
    del: vi.fn(),
    delByPattern: vi.fn(),
  },
}));

describe('PecasService', () => {
  let service: PecasService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PecasService();
  });

  it('invalida caches de peças e rota apenas após commit de salvarPecasDoModelo', async () => {
    const events: string[] = [];
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Modelo) return { findOne: vi.fn().mockResolvedValue({ id: 'mod-1', ativo: true }) };
        if (entity === OrdemTeste) return { findOne: vi.fn().mockResolvedValue(null) };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    vi.spyOn(routeIntegrity, 'lockModelConfiguration').mockResolvedValue(undefined);
    vi.spyOn(modelPieces, 'saveModelPieces').mockResolvedValue([{ id: 'peca-1' }] as any);
    vi.mocked(cacheService.del).mockImplementation(async () => {
      events.push('cache-del');
    });
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => {
      const res = await cb(managerMock);
      events.push('commit');
      return res;
    });

    const result = await service.salvarPecasDoModelo(
      'mod-1',
      [
        { catalogoPecaId: 'cat-1', setorCorteOpcaoId: 'opt-1' },
        { catalogoPecaId: 'cat-2', setorCorteOpcaoId: 'opt-2' },
      ],
      'planta-1',
      { usuarioId: 'usr-1', plantaId: 'planta-1', ipAddress: '127.0.0.1' },
    );

    expect(result).toHaveLength(1);
    expect(events).toEqual(['commit', 'cache-del']);
    expect(cacheService.del).toHaveBeenCalledWith('pecas:modelo:planta-1:mod-1');
    expect(cacheService.delByPattern).toHaveBeenCalledWith('rota:mod-1:planta-1*');
  });

  it('não invalida cache quando criação de peça do catálogo falha na transação', async () => {
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === CatalogoPeca) {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            create: vi.fn((d: any) => d),
            save: vi.fn().mockRejectedValue(new Error('Constraint error')),
          };
        }
        if (entity === AuditLog) return { create: vi.fn(), save: vi.fn() };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };

    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    await expect(
      service.criarPecaCatalogo({ numero: '10', nome: 'Cabedal' }, { usuarioId: 'usr-1', plantaId: 'planta-1' }),
    ).rejects.toThrow('Constraint error');

    expect(cacheService.delByPattern).not.toHaveBeenCalled();
  });

  it('rejeita salvarPecasDoModelo com 409 MODELO_INATIVO quando modelo estiver inativo', async () => {
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === Modelo) return { findOne: vi.fn().mockResolvedValue({ id: 'mod-1', plantaId: 'planta-1', ativo: false }) };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };
    vi.spyOn(routeIntegrity, 'lockModelConfiguration').mockResolvedValue(undefined);
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    await expect(
      service.salvarPecasDoModelo('mod-1', [{ catalogoPecaId: 'cat-1', setorCorteOpcaoId: 'opt-1' }], 'planta-1', {
        usuarioId: 'usr-1',
        plantaId: 'planta-1',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'MODELO_INATIVO' });
  });

  it('bloqueia inativarPecaCatalogo com 409 PECA_CATALOGO_IN_USE quando há modelos ativos vinculados', async () => {
    const pecaQb: any = {
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getCount: vi.fn().mockResolvedValue(2),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === CatalogoPeca) {
          return { findOne: vi.fn().mockResolvedValue({ id: 'cat-1', numero: '10', nome: 'CABEDAL', ativo: true }) };
        }
        if (entity === Peca) return { createQueryBuilder: vi.fn().mockReturnValue(pecaQb) };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    await expect(
      service.inativarPecaCatalogo('cat-1', { usuarioId: 'usr-1', plantaId: 'planta-1' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'PECA_CATALOGO_IN_USE' });
  });

  it('propaga nome/descricao em atualizarPecaCatalogo para modelos sem ordem em andamento e invalida caches', async () => {
    const updateQb: any = {
      update: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      execute: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === CatalogoPeca) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: 'cat-1',
              numero: '10',
              nome: 'CABEDAL ANTIGO',
              codigoOriginal: null,
              descricao: 'Desc antiga',
              ativo: true,
            }),
            save: vi.fn(async (d: any) => d),
          };
        }
        if (entity === Peca) return { createQueryBuilder: vi.fn().mockReturnValue(updateQb) };
        if (entity === AuditLog) return { create: vi.fn((d: any) => d), save: vi.fn(async (d: any) => d) };
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    await service.atualizarPecaCatalogo(
      'cat-1',
      { nome: 'Cabedal Novo', descricao: 'Desc nova' },
      { usuarioId: 'usr-1', plantaId: 'planta-1' },
    );

    expect(updateQb.set).toHaveBeenCalledWith({ nome: 'CABEDAL NOVO', descricao: 'Desc nova' });
    expect(updateQb.execute).toHaveBeenCalled();
    // Catálogo global: propagação sem filtro de planta e invalidação de todas as plantas.
    expect(updateQb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('ot.planta_id = pecas.planta_id'),
      expect.any(Object),
    );
    expect(cacheService.delByPattern).toHaveBeenCalledWith('catalogo_pecas:lista:global:*');
    expect(cacheService.delByPattern).toHaveBeenCalledWith('pecas:modelo:*');
    expect(cacheService.delByPattern).toHaveBeenCalledWith('rota:*');
  });

  it('lista o catálogo global sem filtro de planta', async () => {
    const qb: any = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([{ id: 'cat-1', numero: '10', nome: 'CABEDAL' }]),
    };
    vi.mocked(AppDataSource.getRepository).mockReturnValue({ createQueryBuilder: vi.fn().mockReturnValue(qb) } as any);

    const result = await service.listarCatalogoPecas({});

    expect(result.total).toBe(1);
    expect(qb.where).toHaveBeenCalledWith('p.ativo = true');
    expect(qb.andWhere).not.toHaveBeenCalled();
    expect(cacheService.remember).toHaveBeenCalledWith('catalogo_pecas:lista:global:all:1:50', 3600, expect.any(Function));
  });

  it('rejeita criarPecaCatalogo com 409 quando o número já existe no catálogo global', async () => {
    const save = vi.fn();
    const managerMock: any = {
      getRepository: vi.fn((entity: any) => {
        if (entity === CatalogoPeca) {
          return { findOne: vi.fn().mockResolvedValue({ id: 'cat-existente' }), create: vi.fn(), save };
        }
        throw new Error(`Repositório não mockado: ${entity?.name}`);
      }),
    };
    vi.mocked(AppDataSource.transaction).mockImplementation(async (cb: any) => cb(managerMock));

    await expect(
      service.criarPecaCatalogo({ numero: '10', nome: 'Cabedal' }, { usuarioId: 'usr-1', plantaId: 'planta-2' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'PECA_CATALOGO_DUPLICATE_NUMERO' });
    expect(save).not.toHaveBeenCalled();
  });
});
