import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import { Request, Response } from 'express';
import {
  clearIdempotencyMemoryStore,
  idempotencyMiddleware,
} from '../idempotency.middleware';
import * as redisConfig from '../../config/redis';

function createMockReq(headers: Record<string, string> = {}, overrides: Partial<Request> = {}): Request {
  return {
    method: 'POST',
    baseUrl: '/api/ordens-teste',
    path: '/wizard/ordem',
    body: { plantaId: 'planta-1' },
    user: { userId: 'user-1', plantaId: 'planta-1' },
    header: (name: string) => {
      const target = name.toLowerCase();
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === target) return v;
      }
      return undefined;
    },
    ...overrides,
  } as unknown as Request;
}

function createMockRes() {
  const emitter = new EventEmitter();
  const res: any = Object.assign(emitter, {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader: vi.fn((k: string, v: string) => {
      res.headers[k] = v;
    }),
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((payload: unknown) => {
      res.body = payload;
      return res;
    }),
  });
  return res as Response & { headers: Record<string, string>; body: unknown };
}

describe('idempotencyMiddleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearIdempotencyMemoryStore();
    vi.spyOn(redisConfig, 'isRedisReady').mockReturnValue(false);
  });

  it('delega imediatamente para next() quando não há header Idempotency-Key', async () => {
    const mw = idempotencyMiddleware();
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await mw(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('retorna 400 INVALID_IDEMPOTENCY_KEY para header inválido', async () => {
    const mw = idempotencyMiddleware();
    const req = createMockReq({ 'Idempotency-Key': 'chave com espaco!' });
    const res = createMockRes();
    const next = vi.fn();

    await mw(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INVALID_IDEMPOTENCY_KEY' }),
    );
  });

  it('faz replay da resposta 2xx com X-Idempotent-Replayed: true sem reexecutar o handler', async () => {
    const mw = idempotencyMiddleware();
    const req1 = createMockReq({ 'Idempotency-Key': 'key-123' });
    const res1 = createMockRes();
    const next1 = vi.fn();

    await mw(req1, res1, next1);
    expect(next1).toHaveBeenCalledTimes(1);
    res1.status(201).json({ id: 'ordem-1', ok: true });

    await new Promise((r) => setTimeout(r, 10));

    const req2 = createMockReq({ 'Idempotency-Key': 'key-123' });
    const res2 = createMockRes();
    const next2 = vi.fn();

    await mw(req2, res2, next2);
    expect(next2).not.toHaveBeenCalled();
    expect(res2.setHeader).toHaveBeenCalledWith('X-Idempotent-Replayed', 'true');
    expect(res2.status).toHaveBeenCalledWith(201);
    expect(res2.json).toHaveBeenCalledWith({ id: 'ordem-1', ok: true });
  });

  it('retorna 409 IDEMPOTENCY_IN_PROGRESS para requisição concorrente com mesma chave', async () => {
    const mw = idempotencyMiddleware();
    const req1 = createMockReq({ 'Idempotency-Key': 'key-concorrente' });
    const res1 = createMockRes();
    const next1 = vi.fn();

    await mw(req1, res1, next1);
    expect(next1).toHaveBeenCalledTimes(1);

    const req2 = createMockReq({ 'Idempotency-Key': 'key-concorrente' });
    const res2 = createMockRes();
    const next2 = vi.fn();

    await mw(req2, res2, next2);
    expect(next2).not.toHaveBeenCalled();
    expect(res2.status).toHaveBeenCalledWith(409);
    expect(res2.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'IDEMPOTENCY_IN_PROGRESS' }),
    );
  });

  it('libera a chave quando a primeira requisição responde erro 4xx/5xx', async () => {
    const mw = idempotencyMiddleware();
    const req1 = createMockReq({ 'Idempotency-Key': 'key-retry' });
    const res1 = createMockRes();
    const next1 = vi.fn();

    await mw(req1, res1, next1);
    res1.status(400).json({ error: 'Falha de validação' });

    await new Promise((r) => setTimeout(r, 10));

    const req2 = createMockReq({ 'Idempotency-Key': 'key-retry' });
    const res2 = createMockRes();
    const next2 = vi.fn();

    await mw(req2, res2, next2);
    expect(next2).toHaveBeenCalledTimes(1);
  });
});
