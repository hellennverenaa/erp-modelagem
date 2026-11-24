import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { validateRequest } from '../validateRequest';

function createMockRes() {
  const res = {
    locals: {} as Record<string, unknown>,
    statusCode: 200,
    payload: null as unknown,
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      res.payload = body;
      return res;
    }),
  };
  return res as unknown as Response & { statusCode: number; payload: any };
}

describe('validateRequest middleware', () => {
  it('valida params, query e body com sucesso, atualiza req.body/res.locals.validated e chama next()', async () => {
    const middleware = validateRequest({
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ page: z.coerce.number().int().min(1) }),
      body: z.object({ nome: z.string().trim().min(2) }),
    });

    const req = {
      method: 'POST',
      path: '/api/teste',
      params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      query: { page: '2' },
      body: { nome: '  Gáspea  ' },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.body).toEqual({ nome: 'Gáspea' });
    expect(res.locals.validated).toEqual({
      params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      query: { page: 2 },
      body: { nome: 'Gáspea' },
    });
  });

  it('retorna HTTP 400 com code VALIDATION_ERROR quando o body é inválido', async () => {
    const middleware = validateRequest({
      body: z.object({
        numero: z.string().min(1, 'Número obrigatório.'),
      }),
    });

    const req = {
      method: 'POST',
      path: '/api/pecas',
      params: {},
      query: {},
      body: { numero: '' },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({
      error: 'Dados de entrada inválidos.',
      code: 'VALIDATION_ERROR',
      detalhes: [{ campo: 'numero', mensagem: 'Número obrigatório.' }],
    });
  });

  it('retorna HTTP 400 quando params.id não é um UUID válido sem invocar next()', async () => {
    const middleware = validateRequest({
      params: z.object({ modeloId: z.string().uuid('modeloId inválido') }),
    });

    const req = {
      method: 'GET',
      path: '/api/pecas/modelo/invalido',
      params: { modeloId: 'nao-uuid' },
      query: {},
      body: {},
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({
      error: 'Dados de entrada inválidos.',
      code: 'VALIDATION_ERROR',
      detalhes: [{ campo: 'modeloId', mensagem: 'modeloId inválido' }],
    });
  });
});
