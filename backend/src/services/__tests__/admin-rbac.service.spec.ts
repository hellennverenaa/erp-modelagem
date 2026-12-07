import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminRbacService, AdminRbacError } from '../admin-rbac.service';
import { AppDataSource } from '../../config/database';
import { Perfil } from '../../entities/Perfil';
import { Usuario } from '../../entities/Usuario';
import { PerfilPermissao } from '../../entities/PerfilPermissao';
import { Setor } from '../../entities/Setor';
import { Planta } from '../../entities/Planta';
import { AuditLog } from '../../entities/AuditLog';
import { PERFIL_ADMIN_AUTOMACAO } from '../../config/rbac.constants';
import { cacheService } from '../cache.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock('../rbac.service', () => ({
  perfilPossuiPermissao: vi.fn(),
}));

vi.mock('../cache.service', () => ({
  cacheService: {
    delByPattern: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../rbac-catalog.service', () => ({
  carregarCatalogoRbac: vi.fn().mockResolvedValue({
    screens: [
      { viewPermission: 'VER_MODELOS', editPermission: 'EDITAR_MODELOS' },
    ],
    globalActions: [{ acao: 'CRIAR_ORDEM' }],
    sectorActions: [{ acao: 'BIPAR_CORTE' }],
  }),
}));

describe('AdminRbacService - Regras de Segurança e Governança RBAC', () => {
  let mockPerfilRepo: any;
  let mockUsuarioRepo: any;
  let mockPermissaoRepo: any;
  let mockSetorRepo: any;
  let mockPlantaRepo: any;
  let mockAuditRepo: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockPerfilRepo = {
      find: vi.fn(),
      findBy: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'perfil-mock-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
      remove: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockUsuarioRepo = {
      findOne: vi.fn(),
      count: vi.fn(),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    mockPermissaoRepo = {
      findOne: vi.fn(),
      create: vi.fn((data: any) => ({ ...data, id: 'perm-mock-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
    };

    mockSetorRepo = {
      findBy: vi.fn(),
      findOne: vi.fn(),
    };

    mockPlantaRepo = {
      findOne: vi.fn(),
    };

    mockAuditRepo = {
      create: vi.fn((data: any) => data),
      save: vi.fn((data: any) => Promise.resolve(data)),
    };

    const getRepo = (entity: any) => {
      if (entity === Perfil) return mockPerfilRepo;
      if (entity === Usuario) return mockUsuarioRepo;
      if (entity === PerfilPermissao) return mockPermissaoRepo;
      if (entity === Setor) return mockSetorRepo;
      if (entity === Planta) return mockPlantaRepo;
      if (entity === AuditLog) return mockAuditRepo;
      throw new Error(`Repositório não mockado: ${entity.name}`);
    };

    (AppDataSource.getRepository as any).mockImplementation(getRepo);
    (AppDataSource.transaction as any).mockImplementation(async (cb: any) => cb({ getRepository: getRepo }));
  });

  describe('listarPerfis', () => {
    it('deve ocultar o perfil ADMIN_AUTOMACAO se o solicitante não for ator de automação', async () => {
      const perfis = [
        { id: '1', nome: 'ADMIN' },
        { id: '2', nome: PERFIL_ADMIN_AUTOMACAO },
        { id: '3', nome: 'OPERADOR' },
      ];
      mockPerfilRepo.find.mockResolvedValueOnce(perfis);

      const resultado = await AdminRbacService.listarPerfis(false);
      expect(resultado).toHaveLength(2);
      expect(resultado.map((p) => p.nome)).not.toContain(PERFIL_ADMIN_AUTOMACAO);
    });

    it('deve exibir todos os perfis incluindo ADMIN_AUTOMACAO para ator de automação', async () => {
      const perfis = [
        { id: '1', nome: 'ADMIN' },
        { id: '2', nome: PERFIL_ADMIN_AUTOMACAO },
      ];
      mockPerfilRepo.find.mockResolvedValueOnce(perfis);

      const resultado = await AdminRbacService.listarPerfis(true);
      expect(resultado).toHaveLength(2);
      expect(resultado.map((p) => p.nome)).toContain(PERFIL_ADMIN_AUTOMACAO);
    });
  });

  describe('criarPerfil', () => {
    it('deve impedir criação de perfil com nomes reservados do sistema (ADMIN ou ADMIN_AUTOMACAO)', async () => {
      await expect(
        AdminRbacService.criarPerfil({ nome: 'admin' }, { isAutomationActor: false })
      ).rejects.toThrow(new AdminRbacError('Esse nome é reservado a um perfil de sistema.', 409, 'PERFIL_SYSTEM_NAME_RESERVED'));
    });

    it('deve impedir criação de perfil duplicado', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'existente-id', nome: 'MODELISTA' });

      await expect(
        AdminRbacService.criarPerfil({ nome: 'Modelista' }, { isAutomationActor: false })
      ).rejects.toThrow(new AdminRbacError('Já existe um perfil com esse nome.', 409, 'PERFIL_DUPLICATE_NAME'));
    });

    it('deve criar perfil customizado no banco e gravar RBAC_PERFIL_CRIADO em audit_logs', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce(null);

      const criado = await AdminRbacService.criarPerfil(
        { nome: 'Auditor Qualidade', descricao: 'Auditoria de qualidade' },
        { usuarioId: 'usr-admin', plantaId: 'planta-1', ipAddress: '127.0.0.1', isAutomationActor: true },
      );

      expect(criado.nome).toBe('AUDITOR QUALIDADE');
      expect(mockPerfilRepo.save).toHaveBeenCalledTimes(1);
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'RBAC_PERFIL_CRIADO',
          entidadeTipo: 'perfis',
          entidadeId: 'perfil-mock-id',
          usuarioId: 'usr-admin',
          plantaId: 'planta-1',
        }),
      );
    });
  });

  describe('excluirPerfil', () => {
    it('deve excluir perfil customizado sem usuários vinculados, limpar permissões e gravar RBAC_PERFIL_EXCLUIDO', async () => {
      const perfilCustom = { id: 'p-custom', nome: 'AUDITOR_CUSTOM', descricao: 'Custom', ativo: true };
      mockPerfilRepo.findOne.mockResolvedValueOnce(perfilCustom);
      mockUsuarioRepo.count.mockResolvedValueOnce(0);

      const res = await AdminRbacService.excluirPerfil('p-custom', {
        usuarioId: 'usr-admin',
        plantaId: 'planta-1',
        ipAddress: '127.0.0.1',
        isAutomationActor: true,
      });

      expect(res).toEqual({ id: 'p-custom', nome: 'AUDITOR_CUSTOM' });
      expect(mockPermissaoRepo.delete).toHaveBeenCalledWith({ perfilId: 'p-custom' });
      expect(mockPerfilRepo.remove).toHaveBeenCalledWith(perfilCustom);
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'RBAC_PERFIL_EXCLUIDO',
          entidadeTipo: 'perfis',
          entidadeId: 'p-custom',
        }),
      );
      expect(cacheService.delByPattern).toHaveBeenCalledWith('rbac:*');
    });

    it('deve impedir exclusão se houver colaboradores vinculados (409 PERFIL_HAS_USERS)', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-custom', nome: 'AUDITOR_CUSTOM', ativo: true });
      mockUsuarioRepo.count.mockResolvedValueOnce(2);

      await expect(
        AdminRbacService.excluirPerfil('p-custom', { isAutomationActor: true }),
      ).rejects.toThrow(
        new AdminRbacError('Reatribua os colaboradores vinculados antes de excluir este perfil.', 409, 'PERFIL_HAS_USERS'),
      );
    });

    it('deve impedir exclusão de perfis protegidos do sistema', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-vis', nome: 'VISUALIZADOR', ativo: true });

      await expect(
        AdminRbacService.excluirPerfil('p-vis', { isAutomationActor: true }),
      ).rejects.toThrow(
        new AdminRbacError('O perfil VISUALIZADOR é protegido e não pode ser excluído.', 409, 'PERFIL_SYSTEM_PROTECTED'),
      );
    });
  });

  describe('atualizarPermissoes', () => {
    it('deve persistir permissões de perfil customizado, gravar audit_logs e invalidar cache', async () => {
      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-custom', nome: 'AUDITOR_CUSTOM', ativo: true }]);
      mockPermissaoRepo.findOne.mockResolvedValueOnce(null);

      const saved = await AdminRbacService.atualizarPermissoes(
        [{ perfilId: 'p-custom', setorId: null, acao: 'CRIAR_ORDEM', permitido: true }],
        { usuarioId: 'usr-admin', plantaId: 'planta-1', ipAddress: '127.0.0.1', isAutomationActor: true },
      );

      expect(saved).toHaveLength(1);
      expect(mockPermissaoRepo.save).toHaveBeenCalledTimes(1);
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'RBAC_PERMISSAO_ALTERADA',
          entidadeTipo: 'perfil_permissoes',
        }),
      );
      expect(cacheService.delByPattern).toHaveBeenCalledWith('rbac:*');
    });
  });

  describe('atualizarPerfilUsuario', () => {
    it('deve atribuir perfil customizado, setor, planta e status ao colaborador e gravar audit_logs', async () => {
      const userObj: any = {
        id: 'usr-1',
        usuario: 'maria.silva',
        nomeCompleto: 'Maria Silva',
        perfilId: 'p-vis',
        perfil: { id: 'p-vis', nome: 'VISUALIZADOR' },
        setorId: null,
        setor: null,
        plantaId: 'planta-1',
        planta: { id: 'planta-1', nome: 'Santo Estêvão' },
        ativo: true,
      };
      mockUsuarioRepo.findOne.mockResolvedValueOnce(userObj);
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-custom', nome: 'AUDITOR_CUSTOM', ativo: true });
      mockPlantaRepo.findOne.mockResolvedValueOnce({ id: 'planta-2', nome: 'Itabuna', ativo: true });
      mockSetorRepo.findOne.mockResolvedValueOnce({ id: 'setor-2', nome: 'Corte', plantaId: 'planta-2', ativo: true });

      const atualizado = await AdminRbacService.atualizarPerfilUsuario(
        'usr-1',
        'p-custom',
        'setor-2',
        { usuarioId: 'usr-admin', plantaId: 'planta-1', ipAddress: '127.0.0.1', isAutomationActor: true },
        { plantaId: 'planta-2', ativo: false },
      );

      expect(atualizado.perfilId).toBe('p-custom');
      expect(atualizado.plantaId).toBe('planta-2');
      expect(atualizado.setorId).toBe('setor-2');
      expect(atualizado.ativo).toBe(false);
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'RBAC_USUARIO_ATUALIZADO',
          entidadeTipo: 'usuarios',
          entidadeId: 'usr-1',
        }),
      );
      expect(cacheService.delByPattern).toHaveBeenCalledWith('rbac:*');
    });

    it('deve impedir que não-automação transfira colaborador para outra planta (403)', async () => {
      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-1',
        usuario: 'maria.silva',
        perfilId: 'p-vis',
        perfil: { id: 'p-vis', nome: 'VISUALIZADOR' },
        plantaId: 'planta-1',
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-custom', nome: 'AUDITOR_CUSTOM', ativo: true });

      await expect(
        AdminRbacService.atualizarPerfilUsuario(
          'usr-1',
          'p-custom',
          null,
          { usuarioId: 'usr-gestor', plantaId: 'planta-1', isAutomationActor: false },
          { plantaId: 'planta-2' },
        ),
      ).rejects.toThrow('Somente a equipe de automação pode transferir colaboradores entre unidades.');
    });
  });

  describe('atualizarPerfil', () => {
    it('deve bloquear renomeação ou inativação de perfis protegidos do sistema (ADMIN, VISUALIZADOR)', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-1', nome: 'ADMIN', ativo: true });

      await expect(
        AdminRbacService.atualizarPerfil('p-1', { ativo: false }, { isAutomationActor: true })
      ).rejects.toThrow(new AdminRbacError('O perfil ADMIN é protegido e não pode ser renomeado ou desativado.', 409, 'PERFIL_SYSTEM_PROTECTED'));
    });

    it('deve impedir desativação de perfil se ainda houver usuários vinculados', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-operador', nome: 'OPERADOR', ativo: true });
      mockUsuarioRepo.count.mockResolvedValueOnce(3);

      await expect(
        AdminRbacService.atualizarPerfil('p-operador', { ativo: false }, { isAutomationActor: false })
      ).rejects.toThrow(new AdminRbacError('Reatribua os usuários deste perfil antes de desativá-lo.', 409, 'PERFIL_HAS_USERS'));
    });
  });

  describe('atualizarPermissaoPausaSla', () => {
    it('deve rejeitar solicitação se o ator não for ADMIN_AUTOMACAO (403)', async () => {
      await expect(
        AdminRbacService.atualizarPermissaoPausaSla('user-1', true, { isAutomationActor: false })
      ).rejects.toThrow(new AdminRbacError('Somente ADMIN_AUTOMACAO pode definir quem pode interromper o SLA.', 403, 'RBAC_AUTOMACAO_REQUIRED'));
    });

    it('deve impedir alteração de permissão de SLA na conta ADMIN_AUTOMACAO (permanente)', async () => {
      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'user-auto',
        usuario: 'hellen.magalhaes',
        perfil: { nome: PERFIL_ADMIN_AUTOMACAO },
      });

      await expect(
        AdminRbacService.atualizarPermissaoPausaSla('user-auto', false, { isAutomationActor: true })
      ).rejects.toThrow(new AdminRbacError('Contas ADMIN_AUTOMACAO mantêm acesso permanente à interrupção do SLA.', 409, 'RBAC_AUTOMACAO_PERMISSION_PROTECTED'));
    });
  });
});
