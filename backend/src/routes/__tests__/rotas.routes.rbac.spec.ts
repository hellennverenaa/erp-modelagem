import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const {
  perfilPossuiAlgumaPermissaoMock,
  perfilPossuiPermissaoMock,
  listarModelosMock,
  getRotaMock,
  salvarRotaMock,
} = vi.hoisted(() => ({
  perfilPossuiAlgumaPermissaoMock: vi.fn(),
  perfilPossuiPermissaoMock: vi.fn(),
  listarModelosMock: vi.fn((_req: Request, res: Response) => res.status(200).json([])),
  getRotaMock: vi.fn((_req: Request, res: Response) => res.status(200).json({ rota: [] })),
  salvarRotaMock: vi.fn((_req: Request, res: Response) => res.status(200).json({ ok: true })),
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiAlgumaPermissao: perfilPossuiAlgumaPermissaoMock,
  perfilPossuiPermissao: perfilPossuiPermissaoMock,
}));

vi.mock('../../controllers/rotas.controller', () => ({
  RotasController: class {
    listarModelos = listarModelosMock;
    getRota = getRotaMock;
    salvarRota = salvarRotaMock;
  },
}));

import rotasRouter from '../rotas.routes';

const PLANTA_ID = '11111111-1111-4111-8111-111111111111';
const MODELO_ID = '22222222-2222-4222-8222-222222222222';
const SETOR_ID = '33333333-3333-4333-8333-333333333333';

function makeUser(overrides: {
  userId: string;
  usuario: string;
  perfilId: string;
  perfilNome: string;
}): NonNullable<Request['user']> {
  return {
    ...overrides,
    nomeCompleto: overrides.usuario,
    plantaId: PLANTA_ID,
    iss: 'test',
    aud: 'test',
    exp: 9999999999,
    iat: 1,
  };
}

function getRouteHandlers(method: 'get' | 'put', path: string): RequestHandler[] {
  const stack = (rotasRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: RequestHandler }> } }> }).stack;
  const layer = stack.find(
    (item) => item.route && item.route.path === path && item.route.methods[method],
  );
  if (!layer?.route) {
    throw new Error(`Rota ${method.toUpperCase()} ${path} não encontrada.`);
  }
  return layer.route.stack.map((s) => s.handle);
}

async function runRoute(
  method: 'get' | 'put',
  path: string,
  reqOverrides: Partial<Request>,
) {
  const handlers = getRouteHandlers(method, path);
  const resState = { statusCode: 200, body: undefined as unknown };
  const res = {
    locals: {},
    status: vi.fn((code: number) => {
      resState.statusCode = code;
      return res;
    }),
    json: vi.fn((payload: unknown) => {
      resState.body = payload;
      return res;
    }),
  } as unknown as Response;

  const req = {
    params: {},
    query: {},
    body: {},
    ...reqOverrides,
  } as Request;

  for (const handler of handlers) {
    let nextCalled = false;
    const next: NextFunction = () => {
      nextCalled = true;
    };
    await handler(req, res, next);
    if (!nextCalled) {
      break;
    }
  }

  return resState;
}

describe('rotas.routes.ts - Restrição rigorosa RBAC', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    perfilPossuiPermissaoMock.mockResolvedValue(false);
  });

  it('retorna 403 em GET /modelos e GET /:modeloId para perfil sem TELA_CONSTRUTOR_ROTA', async () => {
    perfilPossuiAlgumaPermissaoMock.mockResolvedValue(false);

    const user = makeUser({
      userId: 'u-1',
      usuario: 'operador.comum',
      perfilId: 'perfil-operador',
      perfilNome: 'OPERADOR',
    });

    const resModelos = await runRoute('get', '/modelos', { user });
    expect(resModelos.statusCode).toBe(403);
    expect(listarModelosMock).not.toHaveBeenCalled();

    const resGet = await runRoute('get', '/:modeloId', {
      user,
      params: { modeloId: MODELO_ID },
      query: { plantaId: PLANTA_ID },
    });
    expect(resGet.statusCode).toBe(403);
    expect(getRotaMock).not.toHaveBeenCalled();
  });

  it('permite GET para perfil apenas visualizador (TELA_CONSTRUTOR_ROTA) e bloqueia PUT /:modeloId com 403', async () => {
    const perms = new Set(['TELA_CONSTRUTOR_ROTA']);
    perfilPossuiAlgumaPermissaoMock.mockImplementation(
      async (_perfilId: string, acoes: string[]) => acoes.some((a) => perms.has(a)),
    );

    const user = makeUser({
      userId: 'u-2',
      usuario: 'visualizador',
      perfilId: 'perfil-vis',
      perfilNome: 'VISUALIZADOR',
    });

    const resGet = await runRoute('get', '/:modeloId', {
      user,
      params: { modeloId: MODELO_ID },
      query: { plantaId: PLANTA_ID },
    });
    expect(resGet.statusCode).toBe(200);
    expect(getRotaMock).toHaveBeenCalledTimes(1);

    const resPut = await runRoute('put', '/:modeloId', {
      user,
      params: { modeloId: MODELO_ID },
      body: {
        plantaId: PLANTA_ID,
        rota: [{ setorId: SETOR_ID, ordem: 1, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false }],
      },
    });
    expect(resPut.statusCode).toBe(403);
    expect(salvarRotaMock).not.toHaveBeenCalled();
  });

  it('retorna 403 em PUT /:modeloId quando perfil tem EDITAR_TELA_CONSTRUTOR_ROTA mas não tem EDITAR_ROTA', async () => {
    const perms = new Set(['TELA_CONSTRUTOR_ROTA', 'EDITAR_TELA_CONSTRUTOR_ROTA']);
    perfilPossuiAlgumaPermissaoMock.mockImplementation(
      async (_perfilId: string, acoes: string[]) => acoes.some((a) => perms.has(a)),
    );

    const resPut = await runRoute('put', '/:modeloId', {
      user: makeUser({
        userId: 'u-3',
        usuario: 'modelista.parcial',
        perfilId: 'perfil-parcial',
        perfilNome: 'MODELAGEM',
      }),
      params: { modeloId: MODELO_ID },
      body: {
        plantaId: PLANTA_ID,
        rota: [{ setorId: SETOR_ID, ordem: 1, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false }],
      },
    });

    expect(resPut.statusCode).toBe(403);
    expect(salvarRotaMock).not.toHaveBeenCalled();
  });

  it('permite PUT /:modeloId quando perfil possui EDITAR_TELA_CONSTRUTOR_ROTA e EDITAR_ROTA', async () => {
    const perms = new Set(['TELA_CONSTRUTOR_ROTA', 'EDITAR_TELA_CONSTRUTOR_ROTA', 'EDITAR_ROTA']);
    perfilPossuiAlgumaPermissaoMock.mockImplementation(
      async (_perfilId: string, acoes: string[]) => acoes.some((a) => perms.has(a)),
    );

    const resPut = await runRoute('put', '/:modeloId', {
      user: makeUser({
        userId: 'u-4',
        usuario: 'modelista.chefe',
        perfilId: 'perfil-modelagem',
        perfilNome: 'MODELAGEM',
      }),
      params: { modeloId: MODELO_ID },
      body: {
        plantaId: PLANTA_ID,
        rota: [{ setorId: SETOR_ID, ordem: 1, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false }],
        slasPorSetor: { [SETOR_ID]: 120, CORTE_AUTOMATICO: 180 },
        slaCorteAutomaticoMin: 180,
      },
    });

    expect(resPut.statusCode).toBe(200);
    expect(salvarRotaMock).toHaveBeenCalledTimes(1);
  });

  it('permite GET e PUT para conta autorizada ADMIN_AUTOMACAO', async () => {
    perfilPossuiAlgumaPermissaoMock.mockResolvedValue(false);

    const adminUser = makeUser({
      userId: 'u-admin',
      usuario: 'hellen.magalhaes',
      perfilId: 'perfil-admin-auto',
      perfilNome: 'ADMIN_AUTOMACAO',
    });

    const resModelos = await runRoute('get', '/modelos', { user: adminUser });
    expect(resModelos.statusCode).toBe(200);
    expect(listarModelosMock).toHaveBeenCalledTimes(1);

    const resPut = await runRoute('put', '/:modeloId', {
      user: adminUser,
      params: { modeloId: MODELO_ID },
      body: {
        plantaId: PLANTA_ID,
        rota: [{ setorId: SETOR_ID, ordem: 1, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false }],
      },
    });
    expect(resPut.statusCode).toBe(200);
    expect(salvarRotaMock).toHaveBeenCalledTimes(1);
  });
});
