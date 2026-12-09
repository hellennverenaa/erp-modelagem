import { NextFunction, Request, Response } from 'express';
import { isRedisReady } from '../config/redis';
import { cacheService } from '../services/cache.service';
import { logger } from '../config/logger';

interface IdempotencyInProgressRecord {
  status: 'IN_PROGRESS';
  createdAt: number;
}

interface IdempotencyCompletedRecord {
  status: 'COMPLETED';
  statusCode: number;
  body: unknown;
  createdAt: number;
}

type IdempotencyRecord = IdempotencyInProgressRecord | IdempotencyCompletedRecord;

interface MemoryEntry {
  record: IdempotencyRecord;
  expiresAt: number;
}

const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{1,128}$/;
const DEFAULT_TTL_SECONDS = 300;
const IN_PROGRESS_TTL_SECONDS = 60;
const MAX_MEMORY_ENTRIES = 1000;

const memoryStore = new Map<string, MemoryEntry>();

function pruneMemoryStore(now: number): void {
  for (const [k, entry] of memoryStore.entries()) {
    if (entry.expiresAt <= now) {
      memoryStore.delete(k);
    }
  }
  if (memoryStore.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey) memoryStore.delete(oldestKey);
  }
}

async function readRecord(cacheKey: string): Promise<IdempotencyRecord | null> {
  if (isRedisReady()) {
    return cacheService.get<IdempotencyRecord>(cacheKey);
  }
  const now = Date.now();
  const entry = memoryStore.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    memoryStore.delete(cacheKey);
    return null;
  }
  return entry.record;
}

async function writeRecord(cacheKey: string, record: IdempotencyRecord, ttlSeconds: number): Promise<void> {
  if (isRedisReady()) {
    await cacheService.set(cacheKey, record, ttlSeconds);
    return;
  }
  const now = Date.now();
  pruneMemoryStore(now);
  memoryStore.set(cacheKey, {
    record,
    expiresAt: now + ttlSeconds * 1000,
  });
}

async function deleteRecord(cacheKey: string): Promise<void> {
  if (isRedisReady()) {
    await cacheService.del(cacheKey);
    return;
  }
  memoryStore.delete(cacheKey);
}

export function clearIdempotencyMemoryStore(): void {
  memoryStore.clear();
}

export interface IdempotencyOptions {
  ttlSeconds?: number;
  inProgressTtlSeconds?: number;
}

/**
 * Middleware leve de idempotência baseado no header `Idempotency-Key`.
 * Se o header estiver ausente, delega normalmente para o handler.
 */
export function idempotencyMiddleware(options: IdempotencyOptions = {}) {
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const inProgressTtlSeconds = options.inProgressTtlSeconds ?? IN_PROGRESS_TTL_SECONDS;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawKey = req.header('Idempotency-Key')?.trim();
    if (!rawKey) {
      next();
      return;
    }

    if (!IDEMPOTENCY_KEY_REGEX.test(rawKey)) {
      res.status(400).json({
        error: 'Header Idempotency-Key inválido.',
        code: 'INVALID_IDEMPOTENCY_KEY',
      });
      return;
    }

    const plantaScope =
      req.user?.plantaId ??
      (typeof req.body?.plantaId === 'string' ? req.body.plantaId : 'global');
    const userId = req.user?.userId ?? 'anonymous';
    const routePath = `${req.baseUrl || ''}${req.path || ''}`;
    const cacheKey = `idempotency:${plantaScope}:${userId}:${req.method}:${routePath}:${rawKey}`;

    try {
      const existing = await readRecord(cacheKey);
      if (existing) {
        if (existing.status === 'IN_PROGRESS') {
          res.status(409).json({
            error: 'Requisição com esta Idempotency-Key já está em processamento.',
            code: 'IDEMPOTENCY_IN_PROGRESS',
          });
          return;
        }
        res.setHeader('X-Idempotent-Replayed', 'true');
        res.status(existing.statusCode).json(existing.body);
        return;
      }

      await writeRecord(cacheKey, { status: 'IN_PROGRESS', createdAt: Date.now() }, inProgressTtlSeconds);
    } catch (err: any) {
      logger.warn({ err: err?.message, cacheKey }, '[Idempotency] Falha ao consultar chave; prosseguindo sem bloqueio.');
      next();
      return;
    }

    let settled = false;
    const originalJson = res.json.bind(res);

    res.json = ((body: unknown) => {
      if (!settled) {
        settled = true;
        const statusCode = res.statusCode || 200;
        if (statusCode >= 200 && statusCode < 300) {
          void writeRecord(
            cacheKey,
            {
              status: 'COMPLETED',
              statusCode,
              body,
              createdAt: Date.now(),
            },
            ttlSeconds,
          ).catch((err) => {
            logger.warn({ err: err?.message, cacheKey }, '[Idempotency] Falha ao persistir resposta.');
          });
        } else {
          void deleteRecord(cacheKey).catch(() => {});
        }
      }
      return originalJson(body);
    }) as Response['json'];

    res.on('close', () => {
      if (!settled) {
        settled = true;
        void deleteRecord(cacheKey).catch(() => {});
      }
    });

    next();
  };
}
