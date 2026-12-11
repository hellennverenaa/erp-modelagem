import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AdminController } from '../admin.controller';
import { adminEstruturaService } from '../../services/admin-estrutura.service';
import { AdminRbacService } from '../../services/admin-rbac.service';
import { perfilPossuiPermissao } from '../../services/rbac.service';
import { carregarCatalogoRbac } from '../../services/rbac-catalog.service';
import { FORBIDDEN_PLANT_SCOPE_CODE, PlantaScopeError } from '../../middlewares/planta-scope';
import { PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL } from '../../config/rbac.constants';

vi.mock('../../services/admin-estrutura.service', () => ({
  AdminEstruturaError: class AdminEstruturaError extends Error {
    constructor(
      public readonly statusCode: number,
      public readonly code: string,
      message: string,
    ) {
      super(message);
    }
  },
  adminEstruturaService: {
    listarPlantas: vi.fn(),
    atualizarPlanta: vi.fn(),
  },
}));

vi.mock('../../services/admin-rbac.service', () => ({
  AdminRbacError: class AdminRbacError extends Error {
    constructor(
      message: string,
      public readonly statusCode = 400,
      public readonly code = 'RBAC_ERROR',
    ) {
      super(message);
    }
  },
  AdminRbacService: {
    atualizarPermissoes: vi.fn(),
  },
}));

vi.mock('../../services/rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

vi.mock('../../services/rbac-catalog.service', () => ({
  carregarCatalogoRbac: vi.fn().mockResolvedValue({
    screens: [{ viewPermission: 'TELA_BIPAGEM', editPermission: 'EDITAR_TELA_BIPAGEM' }],
    globalActions: [{ acao: 'ADMINISTRAR_CONFIGURACOES', label: 'Config' }],
    sectorActions: [{ acao: 'BIPAR_ENTRADA', label: 'Bipar' }],
  }),
}));

function criarResponseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    locals: {},
  } as unknown as Response;
}

const PLANTA_1 = '11111111-1111-4111-8111-111111111111';
const PLANTA_2 = '22222222-2222-4222-8222-222222222222';
const PERFIL_1 = '33333333-3333-4333-8333-333333333333';
const SETOR_2 = '44444444-4444-4444-8444-444444444444';

describe('AdminController — Isolamento Multi-Planta em /admin/plantas e /admin/permissoes', () => {
  const controller = new AdminController();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);
    vi.mocked(carregarCatalogoRbac).mockResolvedValue({
      screens: [{ routeName: 'bipagem', routePath: '/dashboard/bipagem', label: 'Bipagem', viewPermission: 'TELA_BIPAGEM', editPermission: 'EDITAR_TELA_BIPAGEM' }],
      globalActions: [{ acao: 'ADMINISTRAR_CONFIGURACOES', label: 'Config' }],
      sectorActions: [{ acao: 'BIPAR_ENTRADA', label: 'Bipar' }],
    });
  });

  it('bloqueia gestor local e ADMIN_GLOBAL (mesmo com TELA_GESTAO_RBAC) de consultar ou gerenciar outra planta em /admin/plantas', async () => {
    const reqGet = {
      query: { incluirInativas: 'true', plantaId: PLANTA_2 },
      user: {
        userId: 'usr-local',
        perfilId: PERFIL_1,
        perfilNome: 'GESTOR_LOCAL',
        plantaId: PLANTA_1,
        acessoMultiPlanta: false,
      },
    } as unknown as Request;
    const resGet = criarResponseMock();

    await controller.getPlantas(reqGet, resGet);

    expect(resGet.status).toHaveBeenCalledWith(403);
    expect(resGet.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }),
    );
    expect(adminEstruturaService.listarPlantas).not.toHaveBeenCalled();

    const reqPatchGlobal = {
      params: { id: PLANTA_2 },
      body: { ativo: false },
      ip: '127.0.0.1',
      user: {
        userId: 'usr-global',
        perfilId: PERFIL_1,
        perfilNome: PERFIL_ADMIN_GLOBAL,
        plantaId: PLANTA_1,
        acessoMultiPlanta: false,
      },
    } as unknown as Request;
    const resPatch = criarResponseMock();

    await controller.patchPlanta(reqPatchGlobal, resPatch);

    expect(adminEstruturaService.atualizarPlanta).not.toHaveBeenCalled();
    expect(resPatch.status).toHaveBeenCalledWith(403);
    expect(resPatch.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'RBAC_AUTOMACAO_REQUIRED' }),
    );
  });

  it('permite gerenciamento de todas as plantas exclusivamente para ADMIN_AUTOMACAO (independente do username)', async () => {
    vi.mocked(adminEstruturaService.listarPlantas).mockResolvedValueOnce([{ id: PLANTA_1 }, { id: PLANTA_2 }] as any);
    const reqAuto = {
      query: { incluirInativas: 'true' },
      user: {
        userId: 'usr-auto',
        usuario: 'qualquer.admin',
        perfilId: PERFIL_1,
        perfilNome: PERFIL_ADMIN_AUTOMACAO,
        plantaId: PLANTA_1,
        acessoMultiPlanta: true,
      },
    } as unknown as Request;
    const resAuto = criarResponseMock();

    await controller.getPlantas(reqAuto, resAuto);

    expect(adminEstruturaService.listarPlantas).toHaveBeenCalledWith(true, null);

    vi.mocked(adminEstruturaService.atualizarPlanta).mockResolvedValueOnce({ id: PLANTA_2, ativo: true } as any);
    const reqPatchAuto = {
      params: { id: PLANTA_2 },
      body: { ativo: true },
      ip: '127.0.0.1',
      user: {
        userId: 'usr-auto',
        usuario: 'qualquer.admin',
        perfilId: PERFIL_1,
        perfilNome: PERFIL_ADMIN_AUTOMACAO,
        plantaId: PLANTA_1,
        acessoMultiPlanta: true,
      },
    } as unknown as Request;
    const resPatchAuto = criarResponseMock();

    await controller.patchPlanta(reqPatchAuto, resPatchAuto);

    expect(adminEstruturaService.atualizarPlanta).toHaveBeenCalledWith(
      PLANTA_2,
      { ativo: true },
      { plantaId: PLANTA_1, isAdminAutomacao: true },
      expect.any(Object),
    );
  });

  it('retorna 403 FORBIDDEN_PLANT_SCOPE em PUT /admin/permissoes quando AdminRbacService lança PlantaScopeError', async () => {
    vi.mocked(AdminRbacService.atualizarPermissoes).mockRejectedValueOnce(
      new PlantaScopeError('Não é permitido alterar permissões de setores de outra unidade.', 403, FORBIDDEN_PLANT_SCOPE_CODE),
    );

    const req = {
      body: [{ perfilId: PERFIL_1, setorId: SETOR_2, acao: 'BIPAR_ENTRADA', permitido: true }],
      user: {
        userId: 'usr-local',
        perfilId: PERFIL_1,
        perfilNome: 'GESTOR_LOCAL',
        plantaId: PLANTA_1,
        acessoMultiPlanta: false,
      },
    } as unknown as Request;
    const res = criarResponseMock();

    await controller.updatePermissoes(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: FORBIDDEN_PLANT_SCOPE_CODE }),
    );
  });
});
