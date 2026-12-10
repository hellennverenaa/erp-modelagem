import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { AppDataSource } from '../../config/database';
import {
  exigirAlgumaPermissao,
  exigirAlgumaPermissaoOuAdminAutomacao,
  exigirPermissao,
  verificarPermissaoSetor,
} from '../rbac.middleware';
import { perfilPossuiAlgumaPermissao, perfilPossuiPermissao } from '../../services/rbac.service';
import { cacheService } from '../../services/cache.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
  perfilPossuiAlgumaPermissao: vi.fn(),
}));

vi.mock('../../services/cache.service', () => ({
  cacheService: {
    remember: vi.fn((_key: string, _ttl: number, fetcher: () => Promise<unknown>) => fetcher()),
  },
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

  it('permite acesso por retrocompatibilidade para ator autorizado de ADMIN_AUTOMACAO sem consultar banco (independente do username)', async () => {
    const middleware = exigirPermissao('REABRIR_SETOR_FLUXO');
    const req = {
      requestId: 'req-5',
      user: {
        userId: 'usr-auto',
        usuario: 'qualquer.colaborador',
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

describe('rbac.middleware - Perfis customizados lidos dinamicamente do banco (zero hardcode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('libera acesso em exigirPermissao para perfil customizado que possui a permissão no banco', async () => {
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (perfilId, acao) => {
      return perfilId === 'perfil-auditor-custom' && acao === 'TELA_GESTAO_ORDENS';
    });

    const middleware = exigirPermissao('TELA_GESTAO_ORDENS');
    const req = {
      requestId: 'req-custom-1',
      user: {
        userId: 'usr-custom',
        usuario: 'ana.auditora',
        perfilId: 'perfil-auditor-custom',
        perfilNome: 'AUDITOR_MODELAGEM_CUSTOM',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perfil-auditor-custom', 'TELA_GESTAO_ORDENS');
  });

  it('nega acesso com 403 quando perfil customizado não possui a permissão no banco', async () => {
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);

    const middleware = exigirPermissao('EDITAR_TELA_GESTAO_ORDENS');
    const req = {
      requestId: 'req-custom-2',
      user: {
        userId: 'usr-custom',
        usuario: 'ana.auditora',
        perfilId: 'perfil-auditor-custom',
        perfilNome: 'AUDITOR_MODELAGEM_CUSTOM',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.payload).toMatchObject({ code: 'RBAC_PERMISSION_DENIED' });
  });

  it('libera exigirAlgumaPermissaoOuAdminAutomacao para perfil customizado com TELA_GESTAO_RBAC salva no banco', async () => {
    vi.mocked(perfilPossuiAlgumaPermissao).mockImplementation(async (perfilId, acoes) => {
      return perfilId === 'perfil-gestor-custom' && acoes.includes('TELA_GESTAO_RBAC');
    });

    const middleware = exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']);
    const req = {
      requestId: 'req-custom-3',
      user: {
        userId: 'usr-gestor-custom',
        usuario: 'carlos.gestor',
        perfilId: 'perfil-gestor-custom',
        perfilNome: 'GESTOR_ACESSOS_CUSTOM',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  it('ADMINISTRAR_BIPAGEM NÃO faz bypass em verificarPermissaoSetor(INSPECIONAR_SETOR)', async () => {
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, acao) => {
      return acao === 'ADMINISTRAR_BIPAGEM';
    });

    const findMock = vi.fn().mockResolvedValue([]);
    vi.mocked(AppDataSource.getRepository).mockReturnValue({
      find: findMock,
    } as any);

    const middleware = verificarPermissaoSetor('INSPECIONAR_SETOR', 'body');
    const req = {
      requestId: 'req-insp-bypass',
      body: { setorId: 'setor-1' },
      user: {
        userId: 'usr-bip',
        usuario: 'lider.bipagem',
        perfilId: 'perfil-lider',
        perfilNome: 'LIDER_PRODUCAO',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.payload).toMatchObject({ code: 'RBAC_FORBIDDEN' });
    expect(cacheService.remember).toHaveBeenCalledWith(
      'rbac:permissoes_setor:perfil-lider',
      1800,
      expect.any(Function),
    );
    expect(findMock).toHaveBeenCalledTimes(1);
  });

  it('verificarPermissaoSetor usa cache Redis rbac:permissoes_setor:${perfilId} em hit sem consultar banco', async () => {
    vi.mocked(cacheService.remember).mockResolvedValueOnce({
      'setor-1|INSPECIONAR_SETOR': true,
    });
    const findMock = vi.fn();
    vi.mocked(AppDataSource.getRepository).mockReturnValue({
      find: findMock,
    } as any);

    const middleware = verificarPermissaoSetor('INSPECIONAR_SETOR', 'body');
    const req = {
      requestId: 'req-insp-cache-hit',
      body: { setorId: 'setor-1' },
      user: {
        userId: 'usr-insp',
        usuario: 'inspetor',
        perfilId: 'perfil-insp',
        perfilNome: 'INSPETOR',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(findMock).not.toHaveBeenCalled();
  });

  it('ADMINISTRAR_BIPAGEM continua fazendo bypass em verificarPermissaoSetor(BIPAR_ENTRADA)', async () => {
    vi.mocked(perfilPossuiPermissao).mockImplementation(async (_perfilId, acao) => {
      return acao === 'ADMINISTRAR_BIPAGEM';
    });

    const middleware = verificarPermissaoSetor('BIPAR_ENTRADA', 'body');
    const req = {
      requestId: 'req-bip-bypass',
      body: { setorId: 'setor-1' },
      user: {
        userId: 'usr-bip',
        usuario: 'lider.bipagem',
        perfilId: 'perfil-lider',
        perfilNome: 'LIDER_PRODUCAO',
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });
});
