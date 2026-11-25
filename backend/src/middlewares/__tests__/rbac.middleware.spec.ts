import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { exigirAlgumaPermissao, exigirPermissao } from '../rbac.middleware';
import { perfilPossuiAlgumaPermissao, perfilPossuiPermissao } from '../../services/rbac.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
  perfilPossuiAlgumaPermissao: vi.fn(),
}));

function createMockRes() {
  const res = {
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

describe('rbac.middleware - REABRIR_SETOR_FLUXO e retrocompatibilidade', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna 401 RBAC_UNAUTHENTICATED quando req.user está ausente', async () => {
    const middleware = exigirPermissao('REABRIR_SETOR_FLUXO');
    const req = { requestId: 'req-1' } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.payload).toEqual({
      error: 'Usuário não autenticado.',
      code: 'RBAC_UNAUTHENTICATED',
    });
  });

  it('nega com 403 RBAC_PERMISSION_DENIED operador comum que possui apenas EDITAR_TELA_BIPAGEM', async () => {
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, acao) => {
      return acao === 'EDITAR_TELA_BIPAGEM';
    });

    const middleware = exigirPermissao('REABRIR_SETOR_FLUXO');
    const req = {
      requestId: 'req-2',
      user: {
        userId: 'usr-op',
        usuario: 'carlos.corte',
        perfilId: 'perfil-operador',
        perfilNome: 'OPERADOR',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.payload).toEqual({
      error: "Acesso negado à permissão 'REABRIR_SETOR_FLUXO'.",
      code: 'RBAC_PERMISSION_DENIED',
      details: { perfilId: 'perfil-operador', acao: 'REABRIR_SETOR_FLUXO' },
    });
    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-operador', 'REABRIR_SETOR_FLUXO');
    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-operador', 'ADMINISTRAR_BIPAGEM');
  });

  it('permite acesso (next) quando o perfil possui REABRIR_SETOR_FLUXO diretamente', async () => {
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, acao) => {
      return acao === 'REABRIR_SETOR_FLUXO';
    });

    const middleware = exigirPermissao('REABRIR_SETOR_FLUXO');
    const req = {
      requestId: 'req-3',
      user: {
        userId: 'usr-sup',
        usuario: 'supervisor.corte',
        perfilId: 'perfil-supervisor',
        perfilNome: 'SUPERVISOR',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  it('permite acesso por retrocompatibilidade quando o perfil possui ADMINISTRAR_BIPAGEM', async () => {
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, acao) => {
      return acao === 'ADMINISTRAR_BIPAGEM';
    });

    const middleware = exigirPermissao('REABRIR_SETOR_FLUXO');
    const req = {
      requestId: 'req-4',
      user: {
        userId: 'usr-bip',
        usuario: 'lider.bipagem',
        perfilId: 'perfil-lider',
        perfilNome: 'LIDER_BIPAGEM',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-lider', 'REABRIR_SETOR_FLUXO');
    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-lider', 'ADMINISTRAR_BIPAGEM');
  });

  it('permite acesso por retrocompatibilidade para ator autorizado de ADMIN_AUTOMACAO sem consultar banco', async () => {
    const middleware = exigirPermissao('REABRIR_SETOR_FLUXO');
    const req = {
      requestId: 'req-5',
      user: {
        userId: 'usr-auto',
        usuario: 'jose.falcao',
        perfilId: 'perfil-auto',
        perfilNome: 'ADMIN_AUTOMACAO',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(perfilPossuiPermissao).not.toHaveBeenCalled();
  });

  it('exigirAlgumaPermissao aplica retrocompatibilidade para REABRIR_SETOR_FLUXO via ADMINISTRAR_BIPAGEM', async () => {
    vi.mocked(perfilPossuiAlgumaPermissao).mockResolvedValueOnce(false);
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, acao) => {
      return acao === 'ADMINISTRAR_BIPAGEM';
    });

    const middleware = exigirAlgumaPermissao(['REABRIR_SETOR_FLUXO']);
    const req = {
      requestId: 'req-6',
      user: {
        userId: 'usr-lider',
        usuario: 'lider.setor',
        perfilId: 'perfil-lider',
        perfilNome: 'LIDER',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(perfilPossuiAlgumaPermissao).toHaveBeenCalledWith('perfil-lider', ['REABRIR_SETOR_FLUXO']);
    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-lider', 'ADMINISTRAR_BIPAGEM');
  });
});
