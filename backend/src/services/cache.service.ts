import { getRedisClient, isRedisReady } from '../config/redis';
import { logger } from '../config/logger';

export class CacheService {
  private readonly prefix = 'erp:';

  private formatKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  /**
   * Obtém um valor deserializado do cache.
   * Retorna null se a chave não existir ou se o Redis estiver indisponível.
   */
  public async get<T>(key: string): Promise<T | null> {
    const client = getRedisClient();
    if (!client || !isRedisReady()) return null;

    try {
      const raw = await client.get(this.formatKey(key));
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch (error: any) {
      logger.warn({ err: error.message, key }, '[CacheService] Falha ao recuperar chave do Redis. Prosseguindo sem cache.');
      return null;
    }
  }

  /**
   * Persiste um valor serializado com TTL em segundos (padrão: 1 hora).
   */
  public async set(key: string, value: any, ttlSeconds: number = 3600): Promise<void> {
    const client = getRedisClient();
    if (!client || !isRedisReady()) return;

    try {
      const formattedKey = this.formatKey(key);
      const serialized = JSON.stringify(value);
      if (ttlSeconds > 0) {
        await client.set(formattedKey, serialized, 'EX', ttlSeconds);
      } else {
        await client.set(formattedKey, serialized);
      }
    } catch (error: any) {
      logger.warn({ err: error.message, key }, '[CacheService] Falha ao gravar chave no Redis.');
    }
  }

  /**
   * Remove uma chave específica do cache.
   */
  public async del(key: string): Promise<void> {
    const client = getRedisClient();
    if (!client || !isRedisReady()) return;

    try {
      await client.del(this.formatKey(key));
    } catch (error: any) {
      logger.warn({ err: error.message, key }, '[CacheService] Falha ao deletar chave do Redis.');
    }
  }

  /**
   * Remove chaves em lote usando SCAN para não bloquear a thread do Redis.
   * Exemplo: delByPattern('catalogo_pecas:*')
   */
  public async delByPattern(pattern: string): Promise<void> {
    const client = getRedisClient();
    if (!client || !isRedisReady()) return;

    try {
      const fullPattern = this.formatKey(pattern);
      const stream = client.scanStream({
        match: fullPattern,
        count: 100,
      });

      const pendingDeletes: Promise<unknown>[] = [];

      await new Promise<void>((resolve) => {
        stream.on('data', (keys: string[]) => {
          if (keys.length > 0) {
            const pipeline = client.pipeline();
            keys.forEach((k) => pipeline.del(k));
            pendingDeletes.push(
              pipeline.exec().catch((err) => {
                logger.warn({ err: err.message }, '[CacheService] Erro ao executar pipeline de deleção por padrão.');
              }),
            );
          }
        });

        stream.on('end', () => {
          void Promise.allSettled(pendingDeletes).then(() => resolve());
        });

        stream.on('error', (err: Error) => {
          logger.warn({ err: err.message, pattern }, '[CacheService] Erro durante scanStream de deleção por padrão.');
          void Promise.allSettled(pendingDeletes).then(() => resolve());
        });
      });
    } catch (error: any) {
      logger.warn({ err: error.message, pattern }, '[CacheService] Falha ao remover chaves por padrão do Redis.');
    }
  }

  /**
   * Padrão Cache-Aside:
   * Busca no cache; se presente, retorna imediatamente.
   * Se ausente, executa o fetcher(), grava no cache com o TTL e retorna o resultado.
   * Se o Redis falhar, executa o fetcher() transparentemente sem interrupção.
   */
  public async remember<T>(key: string, ttlSeconds: number, fetcher: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null && cached !== undefined) {
      return cached;
    }

    const fresh = await fetcher();
    if (fresh !== null && fresh !== undefined) {
      await this.set(key, fresh, ttlSeconds);
    }
    return fresh;
  }
}

export const cacheService = new CacheService();
