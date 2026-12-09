import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDataSource } from '../../config/database';
import { PecasService } from '../pecas.service';
import { CatalogoPeca } from '../../entities/CatalogoPeca';
import { Modelo } from '../../entities/Modelo';
import { OrdemTeste } from '../../entities/OrdemTeste';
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
        if (entity === Modelo) return { findOne: vi.fn().mockResolvedValue({ id: 'mod-1' }) };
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
      service.criarPecaCatalogo({ numero: '10', nome: 'Cabedal' }, 'planta-1', { usuarioId: 'usr-1', plantaId: 'planta-1' }),
    ).rejects.toThrow('Constraint error');

    expect(cacheService.delByPattern).not.toHaveBeenCalled();
  });
});
