import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminRbacService, AdminRbacError } from '../admin-rbac.service';
import { AppDataSource } from '../../config/database';
import { Perfil } from '../../entities/Perfil';
import { Usuario } from '../../entities/Usuario';
import { PerfilPermissao } from '../../entities/PerfilPermissao';
import { Setor } from '../../entities/Setor';
import { Planta } from '../../entities/Planta';
import { AuditLog } from '../../entities/AuditLog';
import { PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL } from '../../config/rbac.constants';
import { perfilPossuiPermissao } from '../rbac.service';
import { PlantaScopeError } from '../../middlewares/planta-scope';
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

  let mockUsuarioQueryBuilder: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockUsuarioQueryBuilder = {
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      setParameters: vi.fn().mockReturnThis(),
      setLock: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([{ id: 'admin-remanescente' }]),
      getOne: vi.fn().mockResolvedValue(null),
    };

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
      create: vi.fn((data: any) => ({ ...data, id: 'usuario-mock-id' })),
      save: vi.fn((data: any) => Promise.resolve(data)),
      createQueryBuilder: vi.fn(() => mockUsuarioQueryBuilder),
    };

    mockPermissaoRepo = {
      find: vi.fn().mockResolvedValue([]),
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
      findBy: vi.fn().mockResolvedValue([]),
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
    it('deve impedir criação de perfil com nomes reservados do sistema (ADMIN, ADMIN_AUTOMACAO ou ADMIN_GLOBAL)', async () => {
      await expect(
        AdminRbacService.criarPerfil({ nome: 'admin' }, { isAutomationActor: false })
      ).rejects.toThrow(new AdminRbacError('Esse nome é reservado a um perfil de sistema.', 409, 'PERFIL_SYSTEM_NAME_RESERVED'));

      await expect(
        AdminRbacService.criarPerfil({ nome: PERFIL_ADMIN_GLOBAL }, { isAutomationActor: true })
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
    it('deve persistir permissões em lote, gravar audit_logs legíveis em lote e invalidar cache', async () => {
      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-custom', nome: 'AUDITOR_CUSTOM', ativo: true }]);
      mockSetorRepo.findBy.mockResolvedValueOnce([{ id: 'setor-1', nome: 'Corte', plantaId: 'planta-1', ativo: true }]);
      mockPlantaRepo.findBy.mockResolvedValueOnce([{ id: 'planta-1', nome: 'Santo Estêvão' }]);
      mockPermissaoRepo.find.mockResolvedValueOnce([
        { id: 'perm-existente', perfilId: 'p-custom', setorId: null, acao: 'CRIAR_ORDEM', permitido: false },
      ]);
      mockPermissaoRepo.save.mockImplementationOnce(async (items: any[]) =>
        items.map((item, idx) => ({ ...item, id: item.id || `perm-salva-${idx}` })),
      );

      const saved = await AdminRbacService.atualizarPermissoes(
        [
          { perfilId: 'p-custom', setorId: null, acao: 'CRIAR_ORDEM', permitido: true },
          { perfilId: 'p-custom', setorId: 'setor-1', acao: 'BIPAR_CORTE', permitido: true },
        ],
        { usuarioId: 'usr-admin', plantaId: 'planta-1', ipAddress: '127.0.0.1', isAutomationActor: true },
      );

      expect(saved).toHaveLength(2);
      expect(mockPermissaoRepo.find).toHaveBeenCalledTimes(1);
      expect(mockPermissaoRepo.findOne).not.toHaveBeenCalled();
      expect(mockPermissaoRepo.save).toHaveBeenCalledTimes(1);
      expect(mockPermissaoRepo.save).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ acao: 'CRIAR_ORDEM', permitido: true }),
        expect.objectContaining({ acao: 'BIPAR_CORTE', setorId: 'setor-1', permitido: true }),
      ]));
      expect(mockAuditRepo.save).toHaveBeenCalledTimes(1);
      expect(mockAuditRepo.save).toHaveBeenCalledWith([
        expect.objectContaining({
          acao: 'RBAC_PERMISSAO_ALTERADA',
          entidadeTipo: 'perfil_permissoes',
          dadosAnteriores: expect.objectContaining({
            permitido: false,
            perfilNome: 'AUDITOR_CUSTOM',
            setorNome: null,
            plantaNome: 'Santo Estêvão',
          }),
          dadosNovos: expect.objectContaining({
            perfilNome: 'AUDITOR_CUSTOM',
            setorNome: null,
            plantaNome: 'Santo Estêvão',
            acao: 'CRIAR_ORDEM',
            permitido: true,
          }),
        }),
        expect.objectContaining({
          acao: 'RBAC_PERMISSAO_ALTERADA',
          entidadeTipo: 'perfil_permissoes',
          dadosAnteriores: null,
          dadosNovos: expect.objectContaining({
            perfilNome: 'AUDITOR_CUSTOM',
            setorNome: 'Corte',
            plantaNome: 'Santo Estêvão',
            acao: 'BIPAR_CORTE',
            permitido: true,
          }),
        }),
      ]);
      expect(cacheService.delByPattern).toHaveBeenCalledWith('rbac:*');
    });
  });

  describe('listarUsuarios', () => {
    it('mantém retrocompatibilidade retornando array quando page/limit não são informados e aplica busca SQL q', async () => {
      const qbList = {
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue([
          {
            id: 'u-1',
            nomeCompleto: 'Maria Silva',
            usuario: 'maria.silva',
            cargo: 'Analista',
            email: 'maria@example.com',
            ativo: true,
            ultimoAcesso: null,
            perfilId: 'p-1',
            perfil: { id: 'p-1', nome: 'OPERADOR', descricao: 'Operador' },
            setorId: 's-1',
            setor: { id: 's-1', nome: 'Costura' },
            plantaId: 'planta-1',
            planta: { id: 'planta-1', nome: 'Santo Estêvão' },
            podeInterromperSla: false,
          },
        ]),
        getManyAndCount: vi.fn(),
      };
      mockUsuarioRepo.createQueryBuilder.mockReturnValueOnce(qbList);

      const res = await AdminRbacService.listarUsuarios(false, 'planta-1', { q: 'maria' });
      expect(Array.isArray(res)).toBe(true);
      expect(res).toHaveLength(1);
      expect(qbList.andWhere).toHaveBeenCalledWith(
        '(u.nomeCompleto ILIKE :q OR u.usuario ILIKE :q OR u.cargo ILIKE :q OR perfil.nome ILIKE :q OR setor.nome ILIKE :q OR planta.nome ILIKE :q)',
        { q: '%maria%' },
      );
      expect(qbList.getMany).toHaveBeenCalledTimes(1);
      expect(qbList.getManyAndCount).not.toHaveBeenCalled();
    });

    it('retorna resposta paginada quando page ou limit são informados', async () => {
      const qbPaged = {
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getMany: vi.fn(),
        getManyAndCount: vi.fn().mockResolvedValue([[], 42]),
      };
      mockUsuarioRepo.createQueryBuilder.mockReturnValueOnce(qbPaged);

      const res = await AdminRbacService.listarUsuarios(true, null, { page: 2, limit: 15 });
      expect(res).toEqual({
        items: [],
        total: 42,
        page: 2,
        limit: 15,
        totalPages: 3,
      });
      expect(qbPaged.skip).toHaveBeenCalledWith(15);
      expect(qbPaged.take).toHaveBeenCalledWith(15);
      expect(qbPaged.getManyAndCount).toHaveBeenCalledTimes(1);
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
          dadosAnteriores: expect.objectContaining({
            perfilId: 'p-vis',
            perfilNome: 'VISUALIZADOR',
            setorNome: null,
            plantaNome: 'Santo Estêvão',
          }),
          dadosNovos: expect.objectContaining({
            perfilId: 'p-custom',
            perfilNome: 'AUDITOR_CUSTOM',
            setorNome: 'Corte',
            plantaNome: 'Itabuna',
          }),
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
    it('deve bloquear alteração de perfil usado em outra planta por ator local', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-op', nome: 'OPERADOR', ativo: true });
      mockUsuarioRepo.count.mockResolvedValueOnce(2);

      await expect(
        AdminRbacService.atualizarPerfil(
          'p-op',
          { descricao: 'Nova desc' },
          { plantaId: 'planta-1', isAutomationActor: false, isMultiPlantaActor: false },
        ),
      ).rejects.toThrow(PlantaScopeError);
    });

    it('deve bloquear edição de permissões do próprio perfil e escalação de privilégios', async () => {
      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-gestor', nome: 'GESTOR_LOCAL', ativo: true }]);

      await expect(
        AdminRbacService.atualizarPermissoes(
          [{ perfilId: 'p-gestor', setorId: 'setor-1', acao: 'BIPAR_CORTE', permitido: true }],
          {
            usuarioId: 'usr-gestor',
            perfilId: 'p-gestor',
            plantaId: 'planta-1',
            isAutomationActor: false,
            isMultiPlantaActor: false,
          },
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'RBAC_SELF_PERMISSION_EDIT_FORBIDDEN' });

      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-alvo', nome: 'OPERADOR', ativo: true }]);
      mockSetorRepo.findBy.mockResolvedValueOnce([{ id: 'setor-1', plantaId: 'planta-1', ativo: true }]);
      mockPermissaoRepo.find.mockResolvedValueOnce([
        { perfilId: 'p-gestor', setorId: 'setor-1', acao: 'BIPAR_CORTE', permitido: true },
      ]);

      await expect(
        AdminRbacService.atualizarPermissoes(
          [{ perfilId: 'p-alvo', setorId: 'setor-1', acao: 'BIPAR_CORTE', permitido: true }],
          {
            usuarioId: 'usr-gestor',
            perfilId: 'p-gestor',
            plantaId: 'planta-1',
            isAutomationActor: false,
            isMultiPlantaActor: false,
          },
        ),
      ).resolves.toBeDefined();

      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-alvo', nome: 'OPERADOR', ativo: true }]);
      mockSetorRepo.findBy.mockResolvedValueOnce([{ id: 'setor-1', plantaId: 'planta-1', ativo: true }]);
      mockPermissaoRepo.find.mockResolvedValueOnce([]);

      await expect(
        AdminRbacService.atualizarPermissoes(
          [{ perfilId: 'p-alvo', setorId: 'setor-1', acao: 'BIPAR_CORTE', permitido: true }],
          {
            usuarioId: 'usr-gestor',
            perfilId: 'p-gestor',
            plantaId: 'planta-1',
            isAutomationActor: false,
            isMultiPlantaActor: false,
          },
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'RBAC_PRIVILEGE_ESCALATION_FORBIDDEN' });
    });

    it('deve bloquear alteração de permissões em setor de outra planta e permissões globais por gestor local', async () => {
      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-alvo', nome: 'OPERADOR', ativo: true }]);

      await expect(
        AdminRbacService.atualizarPermissoes(
          [{ perfilId: 'p-alvo', setorId: null, acao: 'CRIAR_ORDEM', permitido: true }],
          {
            usuarioId: 'usr-gestor',
            perfilId: 'p-gestor',
            plantaId: 'planta-1',
            isAutomationActor: false,
            isMultiPlantaActor: false,
          },
        ),
      ).rejects.toThrow(PlantaScopeError);

      mockPerfilRepo.findBy.mockResolvedValueOnce([{ id: 'p-alvo', nome: 'OPERADOR', ativo: true }]);
      mockSetorRepo.findBy.mockResolvedValueOnce([{ id: 'setor-planta-2', plantaId: 'planta-2', ativo: true }]);

      await expect(
        AdminRbacService.atualizarPermissoes(
          [{ perfilId: 'p-alvo', setorId: 'setor-planta-2', acao: 'BIPAR_CORTE', permitido: true }],
          {
            usuarioId: 'usr-gestor',
            perfilId: 'p-gestor',
            plantaId: 'planta-1',
            isAutomationActor: false,
            isMultiPlantaActor: false,
          },
        ),
      ).rejects.toThrow(PlantaScopeError);
    });

    it('deve bloquear atribuição de ADMIN_GLOBAL por não multi-planta, auto-edição de perfil e remoção do último admin RBAC', async () => {
      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-gestor',
        usuario: 'gestor.local',
        perfilId: 'p-gestor',
        perfil: { id: 'p-gestor', nome: 'GESTOR_LOCAL' },
        plantaId: 'planta-1',
        ativo: true,
      });

      await expect(
        AdminRbacService.atualizarPerfilUsuario(
          'usr-gestor',
          'p-outro',
          null,
          { usuarioId: 'usr-gestor', perfilId: 'p-gestor', plantaId: 'planta-1', isAutomationActor: false },
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'RBAC_SELF_PROFILE_EDIT_FORBIDDEN' });

      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-1',
        usuario: 'maria.silva',
        perfilId: 'p-vis',
        perfil: { id: 'p-vis', nome: 'VISUALIZADOR' },
        plantaId: 'planta-1',
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-global', nome: PERFIL_ADMIN_GLOBAL, ativo: true });

      await expect(
        AdminRbacService.atualizarPerfilUsuario(
          'usr-1',
          'p-global',
          null,
          {
            usuarioId: 'usr-gestor',
            perfilId: 'p-gestor',
            plantaId: 'planta-1',
            isAutomationActor: false,
            isMultiPlantaActor: false,
          },
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'RBAC_GLOBAL_PROFILE_RESTRICTED' });

      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-ultimo-admin',
        usuario: 'admin.unico',
        perfilId: 'p-admin',
        perfil: { id: 'p-admin', nome: 'ADMIN' },
        plantaId: 'planta-1',
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-admin', nome: 'ADMIN', ativo: true });
      vi.mocked(perfilPossuiPermissao).mockResolvedValueOnce(true);
      mockUsuarioQueryBuilder.getMany.mockResolvedValueOnce([]);

      await expect(
        AdminRbacService.atualizarPerfilUsuario(
          'usr-ultimo-admin',
          'p-admin',
          null,
          { usuarioId: 'usr-auto', isAutomationActor: true },
          { ativo: false },
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: 'RBAC_LAST_ADMIN_PROTECTED' });
      expect(mockUsuarioQueryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write', undefined, ['u']);
    });

    it('permite que qualquer usuário com perfil ADMIN_AUTOMACAO atribua ADMIN_AUTOMACAO a outro colaborador e bloqueia não-admin (403)', async () => {
      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-comum',
        usuario: 'joao.silva',
        nomeCompleto: 'João Silva',
        perfilId: 'p-vis',
        perfil: { id: 'p-vis', nome: 'VISUALIZADOR' },
        plantaId: 'planta-1',
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true });
      vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);

      await expect(
        AdminRbacService.atualizarPerfilUsuario(
          'usr-comum',
          'p-auto',
          null,
          { usuarioId: 'usr-gestor', perfilId: 'p-gestor', plantaId: 'planta-1', isAutomationActor: false },
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'RBAC_AUTOMACAO_ASSIGNMENT_RESTRICTED' });

      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-comum',
        usuario: 'joao.silva',
        nomeCompleto: 'João Silva',
        perfilId: 'p-vis',
        perfil: { id: 'p-vis', nome: 'VISUALIZADOR' },
        plantaId: 'planta-1',
        setorId: null,
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true });
      vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);

      const atualizado = await AdminRbacService.atualizarPerfilUsuario(
        'usr-comum',
        'p-auto',
        null,
        { usuarioId: 'usr-outro-auto', perfilId: 'p-auto', plantaId: 'planta-1', isAutomationActor: true },
      );

      expect(atualizado.perfilId).toBe('p-auto');
      expect(atualizado.perfil?.nome).toBe(PERFIL_ADMIN_AUTOMACAO);
    });

    it('impede rebaixar ou inativar o último usuário ativo com ADMIN_AUTOMACAO e permite quando há outro ativo', async () => {
      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-auto-unico',
        usuario: 'admin.unico',
        perfilId: 'p-auto',
        perfil: { id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO },
        plantaId: 'planta-1',
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-vis', nome: 'VISUALIZADOR', ativo: true });
      vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);
      mockUsuarioQueryBuilder.getMany.mockResolvedValueOnce([]);

      await expect(
        AdminRbacService.atualizarPerfilUsuario(
          'usr-auto-unico',
          'p-vis',
          null,
          { usuarioId: 'usr-outro', isAutomationActor: true },
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: 'RBAC_LAST_ADMIN_PROTECTED' });
      expect(mockUsuarioQueryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write', undefined, ['u']);

      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        id: 'usr-auto-2',
        usuario: 'admin.dois',
        nomeCompleto: 'Admin Dois',
        perfilId: 'p-auto',
        perfil: { id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO },
        plantaId: 'planta-1',
        setorId: null,
        ativo: true,
      });
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true });
      vi.mocked(perfilPossuiPermissao).mockResolvedValue(false);
      mockUsuarioQueryBuilder.getMany.mockResolvedValueOnce([{ id: 'usr-auto-1' }]);

      const inativado = await AdminRbacService.atualizarPerfilUsuario(
        'usr-auto-2',
        'p-auto',
        null,
        { usuarioId: 'usr-auto-1', isAutomationActor: true },
        { ativo: false },
      );

      expect(inativado.ativo).toBe(false);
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
        usuario: 'qualquer.admin',
        perfil: { nome: PERFIL_ADMIN_AUTOMACAO },
      });

      await expect(
        AdminRbacService.atualizarPermissaoPausaSla('user-auto', false, { isAutomationActor: true })
      ).rejects.toThrow(new AdminRbacError('Contas ADMIN_AUTOMACAO mantêm acesso permanente à interrupção do SLA.', 409, 'RBAC_AUTOMACAO_PERMISSION_PROTECTED'));
    });
  });

  describe('criarUsuario (Pré-cadastro de Colaborador)', () => {
    it('deve pré-cadastrar colaborador normalizando usuario em lowercase/trim e gravar RBAC_USUARIO_CRIADO em audit_logs', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-mod', nome: 'MODELISTA', ativo: true });
      mockPlantaRepo.findOne.mockResolvedValueOnce({ id: 'planta-1', nome: 'Santo Estêvão', ativo: true });
      mockSetorRepo.findOne.mockResolvedValueOnce({ id: 'setor-1', nome: 'Modelagem', plantaId: 'planta-1', ativo: true });
      mockUsuarioQueryBuilder.getOne.mockResolvedValueOnce(null);
      vi.mocked(perfilPossuiPermissao).mockResolvedValueOnce(false);

      const criado = await AdminRbacService.criarUsuario(
        {
          usuario: '  Maria.PreCadastro  ',
          nomeCompleto: '  Maria Pré Cadastro  ',
          perfilId: 'p-mod',
          setorId: 'setor-1',
        },
        {
          usuarioId: 'usr-gestor',
          perfilId: 'p-gestor',
          plantaId: 'planta-1',
          ipAddress: '127.0.0.1',
          isAutomationActor: false,
        },
      );

      expect(criado.usuario).toBe('maria.precadastro');
      expect(criado.nomeCompleto).toBe('Maria Pré Cadastro');
      expect(criado.perfilId).toBe('p-mod');
      expect(criado.plantaId).toBe('planta-1');
      expect(criado.setorId).toBe('setor-1');
      expect(criado).not.toHaveProperty('senhaHash');
      expect(mockAuditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          acao: 'RBAC_USUARIO_CRIADO',
          entidadeTipo: 'usuarios',
          entidadeId: 'usuario-mock-id',
          plantaId: 'planta-1',
        }),
      );
      expect(cacheService.delByPattern).toHaveBeenCalledWith('rbac:*');
    });

    it('deve retornar 409 USUARIO_JA_EXISTE quando o login corporativo já existir (case-insensitive)', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-mod', nome: 'MODELISTA', ativo: true });
      mockPlantaRepo.findOne.mockResolvedValueOnce({ id: 'planta-1', nome: 'Santo Estêvão', ativo: true });
      mockUsuarioQueryBuilder.getOne.mockResolvedValueOnce({ id: 'usr-existente', usuario: 'maria.silva' });
      vi.mocked(perfilPossuiPermissao).mockResolvedValueOnce(false);

      await expect(
        AdminRbacService.criarUsuario(
          {
            usuario: 'Maria.Silva',
            nomeCompleto: 'Maria Silva',
            perfilId: 'p-mod',
          },
          { usuarioId: 'usr-auto', plantaId: 'planta-1', isAutomationActor: true },
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: 'USUARIO_JA_EXISTE' });
      expect(mockUsuarioRepo.save).not.toHaveBeenCalled();
    });

    it('deve bloquear pré-cadastro com perfil ADMIN_AUTOMACAO por não-admin (403) e permitir por ADMIN_AUTOMACAO em outra unidade', async () => {
      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true });

      await expect(
        AdminRbacService.criarUsuario(
          {
            usuario: 'novo.automacao',
            nomeCompleto: 'Novo Automação',
            perfilId: 'p-auto',
          },
          { usuarioId: 'usr-gestor', perfilId: 'p-gestor', plantaId: 'planta-1', isAutomationActor: false },
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'RBAC_AUTOMACAO_ASSIGNMENT_RESTRICTED' });

      mockPerfilRepo.findOne.mockResolvedValueOnce({ id: 'p-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true });
      mockPlantaRepo.findOne.mockResolvedValueOnce({ id: 'planta-2', nome: 'Itabuna', ativo: true });
      mockUsuarioQueryBuilder.getOne.mockResolvedValueOnce(null);

      const criadoAuto = await AdminRbacService.criarUsuario(
        {
          usuario: 'novo.automacao',
          nomeCompleto: 'Novo Automação',
          perfilId: 'p-auto',
          plantaId: 'planta-2',
        },
        { usuarioId: 'usr-auto', perfilId: 'p-auto', plantaId: 'planta-1', isAutomationActor: true },
      );

      expect(criadoAuto.perfil?.nome).toBe(PERFIL_ADMIN_AUTOMACAO);
      expect(criadoAuto.plantaId).toBe('planta-2');
    });

    it('deve bloquear não-admin de pré-cadastrar colaborador em outra unidade (403 FORBIDDEN_PLANT_SCOPE)', async () => {
      await expect(
        AdminRbacService.criarUsuario(
          {
            usuario: 'joao.itabuna',
            nomeCompleto: 'João Itabuna',
            perfilId: 'p-mod',
            plantaId: 'planta-2',
          },
          { usuarioId: 'usr-gestor', perfilId: 'p-gestor', plantaId: 'planta-1', isAutomationActor: false },
        ),
      ).rejects.toThrow(PlantaScopeError);
    });
  });
});
