import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppDataSource } from '../../config/database';
import { Usuario } from '../../entities/Usuario';
import { Planta } from '../../entities/Planta';
import { PerfilPermissao } from '../../entities/PerfilPermissao';
import { PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL } from '../../config/rbac.constants';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn().mockResolvedValue(false),
}));

const PLANTA_SEST = '11111111-1111-4111-8111-111111111111';
const PLANTA_ITABUNA = '22222222-2222-4222-8222-222222222222';
const JWT_SECRET = 'test-jwt-secret-multi-planta';

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('auth.middleware (verificaToken) — Contexto Dinâmico x-planta-id', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.JWT_SECRET = JWT_SECRET;
  });

  it('permite que ADMIN_GLOBAL troque de unidade via x-planta-id quando a planta está ativa no banco', async () => {
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'admin.global' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-global',
        usuario: 'admin.global',
        nomeCompleto: 'Admin Global',
        ativo: true,
        perfilId: 'perf-global',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-global', nome: PERFIL_ADMIN_GLOBAL, ativo: true },
      }),
    };
    const mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: PLANTA_ITABUNA, ativo: true }),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      if (entity === Planta) return mockPlantaRepo as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': PLANTA_ITABUNA,
      },
    } as unknown as Request;
    const res = criarResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);

    expect(mockPlantaRepo.findOne).toHaveBeenCalledWith({
      where: { id: PLANTA_ITABUNA, ativo: true },
      select: { id: true, ativo: true },
    });
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user?.plantaId).toBe(PLANTA_ITABUNA);
    expect(req.user?.plantaLotacaoId).toBe(PLANTA_SEST);
    expect(req.user?.plantaContextoHeader).toBe(PLANTA_ITABUNA);
    expect(req.user?.acessoMultiPlanta).toBe(true);
  });

  it('permite que ADMIN_AUTOMACAO troque de unidade via x-planta-id quando a planta está ativa', async () => {
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'hellen.magalhaes' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-auto',
        usuario: 'hellen.magalhaes',
        nomeCompleto: 'Hellen',
        ativo: true,
        perfilId: 'perf-auto',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true },
      }),
    };
    const mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: PLANTA_ITABUNA, ativo: true }),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      if (entity === Planta) return mockPlantaRepo as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': PLANTA_ITABUNA,
      },
    } as unknown as Request;
    const res = criarResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user?.plantaId).toBe(PLANTA_ITABUNA);
    expect(req.user?.acessoMultiPlanta).toBe(true);
  });

  it('retorna 403 PLANTA_INATIVA_OU_INEXISTENTE para admin quando x-planta-id aponta para planta inativa ou inexistente', async () => {
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'admin.global' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-global',
        usuario: 'admin.global',
        nomeCompleto: 'Admin Global',
        ativo: true,
        perfilId: 'perf-global',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-global', nome: PERFIL_ADMIN_GLOBAL, ativo: true },
      }),
    };
    const mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue(null),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      if (entity === Planta) return mockPlantaRepo as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': PLANTA_ITABUNA,
      },
    } as unknown as Request;
    const res = criarResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PLANTA_INATIVA_OU_INEXISTENTE' }),
    );
  });

  it('retorna 400 PLANTA_ID_INVALID para admin quando x-planta-id não é um UUID válido', async () => {
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'admin.global' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-global',
        usuario: 'admin.global',
        nomeCompleto: 'Admin Global',
        ativo: true,
        perfilId: 'perf-global',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-global', nome: PERFIL_ADMIN_GLOBAL, ativo: true },
      }),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': 'planta-invalida',
      },
    } as unknown as Request;
    const res = criarResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PLANTA_ID_INVALID' }),
    );
  });

  it('ignora x-planta-id de outra unidade para usuário comum e força req.user.plantaId para lotação', async () => {
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'operador.sest' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-comum',
        usuario: 'operador.sest',
        nomeCompleto: 'Operador SEST',
        ativo: true,
        perfilId: 'perf-op',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-op', nome: 'OPERADOR', ativo: true },
      }),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': PLANTA_ITABUNA,
      },
    } as unknown as Request;
    const res = criarResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user?.plantaId).toBe(PLANTA_SEST);
    expect(req.user?.plantaLotacaoId).toBe(PLANTA_SEST);
    expect(req.user?.plantaContextoHeader).toBeUndefined();
    expect(req.user?.acessoMultiPlanta).toBe(false);
  });

  it('permite que perfil customizado com ACESSAR_TODAS_PLANTAS troque de unidade via x-planta-id', async () => {
    const { perfilPossuiPermissao } = await import('../../services/rbac.service');
    vi.mocked(perfilPossuiPermissao).mockResolvedValueOnce(true);
    const { verificaToken } = await import('../auth.middleware');
    const token = jwt.sign({ usuario: 'coordenador.multi' }, JWT_SECRET);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-multi',
        usuario: 'coordenador.multi',
        nomeCompleto: 'Coordenador Multi',
        ativo: true,
        perfilId: 'perf-multi',
        plantaId: PLANTA_SEST,
        setorId: null,
        perfil: { id: 'perf-multi', nome: 'COORDENADOR_CORPORATIVO', ativo: true },
      }),
    };
    const mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValue({ id: PLANTA_ITABUNA, ativo: true }),
    };

    vi.mocked(AppDataSource.getRepository).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo as any;
      if (entity === Planta) return mockPlantaRepo as any;
      if (entity === PerfilPermissao) return { findOne: vi.fn() } as any;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        'x-planta-id': PLANTA_ITABUNA,
      },
    } as unknown as Request;
    const res = criarResponseMock();
    const next = vi.fn() as NextFunction;

    await verificaToken(req, res, next);

    expect(perfilPossuiPermissao).toHaveBeenCalledWith('perf-multi', 'ACESSAR_TODAS_PLANTAS');
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user?.plantaId).toBe(PLANTA_ITABUNA);
    expect(req.user?.acessoMultiPlanta).toBe(true);
  });
});
