import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CacheService } from '../cache.service';
import * as redisConfig from '../../config/redis';

describe('CacheService - Cache-Aside e Invalidação Resiliente', () => {
  let cacheService: CacheService;
  let mockRedisClient: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockRedisClient = {
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      scanStream: vi.fn(),
      pipeline: vi.fn(() => ({
        del: vi.fn(),
        exec: vi.fn().mockResolvedValue([]),
      })),
    };

    vi.spyOn(redisConfig, 'getRedisClient').mockReturnValue(mockRedisClient as any);
    vi.spyOn(redisConfig, 'isRedisReady').mockReturnValue(true);

    cacheService = new CacheService();
  });

  it('deve retornar null se o Redis não estiver pronto', async () => {
    vi.spyOn(redisConfig, 'isRedisReady').mockReturnValue(false);

    const result = await cacheService.get('minha-chave');
    expect(result).toBeNull();
    expect(mockRedisClient.get).not.toHaveBeenCalled();
  });

  it('deve retornar o dado deserializado quando a chave existir', async () => {
    const mockData = { id: 123, nome: 'Peça Teste' };
    mockRedisClient.get.mockResolvedValue(JSON.stringify(mockData));

    const result = await cacheService.get<{ id: number; nome: string }>('catalogo:123');
    expect(result).toEqual(mockData);
    expect(mockRedisClient.get).toHaveBeenCalledWith('erp:catalogo:123');
  });

  it('deve persistir dado serializado com TTL', async () => {
    const mockData = { id: 1, ativo: true };
    await cacheService.set('item:1', mockData, 300);

    expect(mockRedisClient.set).toHaveBeenCalledWith(
      'erp:item:1',
      JSON.stringify(mockData),
      'EX',
      300
    );
  });

  it('deve implementar Cache-Aside no remember(): servir do cache quando presente', async () => {
    const mockCached = [{ id: 'peca-1', nome: 'Biqueira' }];
    mockRedisClient.get.mockResolvedValue(JSON.stringify(mockCached));

    const fetcher = vi.fn().mockResolvedValue([{ id: 'peca-2', nome: 'Nova' }]);

    const result = await cacheService.remember('catalogo:lista', 600, fetcher);

    expect(result).toEqual(mockCached);
    expect(fetcher).not.toHaveBeenCalled();
    expect(mockRedisClient.set).not.toHaveBeenCalled();
  });

  it('deve implementar Cache-Aside no remember(): buscar no fetcher e gravar no cache em cache miss', async () => {
    mockRedisClient.get.mockResolvedValue(null);
    const freshData = [{ id: 'peca-2', nome: 'Contraforte' }];
    const fetcher = vi.fn().mockResolvedValue(freshData);

    const result = await cacheService.remember('catalogo:lista', 600, fetcher);

    expect(result).toEqual(freshData);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(mockRedisClient.set).toHaveBeenCalledWith(
      'erp:catalogo:lista',
      JSON.stringify(freshData),
      'EX',
      600
    );
  });

  it('deve executar o fetcher() de fallback sem quebrar a aplicação caso o Redis falhe', async () => {
    mockRedisClient.get.mockRejectedValue(new Error('Connection lost'));
    const freshData = [{ id: 'peca-3', nome: 'Palmilha' }];
    const fetcher = vi.fn().mockResolvedValue(freshData);

    const result = await cacheService.remember('catalogo:lista', 600, fetcher);

    expect(result).toEqual(freshData);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('deve chamar del com a chave prefixada', async () => {
    await cacheService.del('modelo:123');
    expect(mockRedisClient.del).toHaveBeenCalledWith('erp:modelo:123');
  });

  it('delByPattern aguarda todos os pipeline.exec() e o evento end antes de resolver', async () => {
    const handlers: Record<string, (...args: any[]) => void> = {};
    const streamMock = {
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        handlers[event] = cb;
        return streamMock;
      }),
    };
    mockRedisClient.scanStream.mockReturnValue(streamMock);

    let pipelineFinished = false;
    const pipelineMock = {
      del: vi.fn(),
      exec: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            setTimeout(() => {
              pipelineFinished = true;
              resolve();
            }, 20);
          }),
      ),
    };
    mockRedisClient.pipeline.mockReturnValue(pipelineMock);

    let resolved = false;
    const promise = cacheService.delByPattern('rota:*:planta-1').then(() => {
      resolved = true;
    });

    handlers.data(['erp:rota:m1:planta-1']);
    handlers.end();

    expect(resolved).toBe(false);
    await promise;
    expect(pipelineFinished).toBe(true);
    expect(resolved).toBe(true);
    expect(pipelineMock.del).toHaveBeenCalledWith('erp:rota:m1:planta-1');
  });
});
