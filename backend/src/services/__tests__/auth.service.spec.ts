import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { AuthService, AuthError } from '../auth.service';
import { AppDataSource } from '../../config/database';
import { Usuario } from '../../entities/Usuario';
import { Perfil } from '../../entities/Perfil';
import { Planta } from '../../entities/Planta';
import { obterPermissoesGlobais, usuarioPodeInterromperSla } from '../rbac.service';
import { garantirSetoresOperacionaisPlantas } from '../setor.service';
import { PERFIL_ADMIN_AUTOMACAO } from '../../config/rbac.constants';

vi.mock('axios');
vi.mock('jsonwebtoken');
vi.mock('../../config/database', () => ({
  AppDataSource: {
    isInitialized: true,
    manager: {},
    getRepository: vi.fn(),
  },
}));
vi.mock('../../config/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));
vi.mock('../rbac.service', () => ({
  obterPermissoesGlobais: vi.fn(),
  perfilPossuiPermissao: vi.fn().mockResolvedValue(false),
  usuarioPodeInterromperSla: vi.fn(),
}));
vi.mock('../setor.service', () => ({
  garantirSetoresOperacionaisPlantas: vi.fn(),
}));

describe('AuthService - Autenticação, Sessão e Validação de Crachá', () => {
  const originalEnv = process.env;
  let mockUsuarioRepo: any;
  let mockPerfilRepo: any;
  let mockPlantaRepo: any;
  let mockQueryBuilder: any;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      DASS_AUTH_URL: 'https://auth.dass.internal',
      JWT_SECRET: 'super-secret-jwt-key-for-tests',
    };
    (AppDataSource as any).isInitialized = true;

    mockQueryBuilder = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getOne: vi.fn(),
    };

    mockUsuarioRepo = {
      createQueryBuilder: vi.fn(() => mockQueryBuilder),
      findOne: vi.fn(),
      create: vi.fn((data: any) => ({
        id: 'user-uuid-1',
        perfilId: data.perfil?.id || 'perfil-uuid-1',
        plantaId: data.planta?.id || 'planta-uuid-1',
        setorId: null,
        gestorId: null,
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
        updatedAt: new Date('2026-01-01T10:00:00.000Z'),
        ...data,
      })),
      save: vi.fn((data: any) =>
        Promise.resolve({
          id: data.id || 'user-uuid-1',
          perfilId: data.perfil?.id || data.perfilId || 'perfil-uuid-1',
          plantaId: data.planta?.id || data.plantaId || 'planta-uuid-1',
          setorId: data.setorId ?? null,
          gestorId: data.gestorId ?? null,
          createdAt: data.createdAt || new Date('2026-01-01T10:00:00.000Z'),
          updatedAt: data.updatedAt || new Date('2026-01-01T10:00:00.000Z'),
          ...data,
        }),
      ),
    };

    mockPerfilRepo = {
      findOne: vi.fn(),
    };

    mockPlantaRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn((data: any) => ({ id: 'planta-default-uuid', ...data })),
      save: vi.fn((data: any) => Promise.resolve({ id: 'planta-default-uuid', ...data })),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo;
      if (entity === Perfil) return mockPerfilRepo;
      if (entity === Planta) return mockPlantaRepo;
      throw new Error(`Repositório não mockado: ${entity?.name}`);
    });

    (obterPermissoesGlobais as any).mockResolvedValue({ VER_PAINEL: true });
    (usuarioPodeInterromperSla as any).mockResolvedValue(false);
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('autenticarLegado', () => {
    it('deve falhar com 500 AUTH_SERVICE_URL_MISSING quando DASS_AUTH_URL não estiver configurada', async () => {
      delete process.env.DASS_AUTH_URL;

      await expect(AuthService.autenticarLegado('operador1', 'senha123')).rejects.toMatchObject({
        statusCode: 500,
        code: 'AUTH_SERVICE_URL_MISSING',
      });
    });

    it('deve autenticar usuário/senha no serviço legado e filtrar apenas cookies de sessão (token e refreshToken)', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-valido' } },
        headers: {
          'set-cookie': [
            'token=jwt-valido; Path=/; HttpOnly',
            'refreshToken=refresh-valido; Path=/; HttpOnly',
            'analytics=ignorar; Path=/',
          ],
        },
      });

      const result = await AuthService.autenticarLegado('operador1', 'senha123');

      expect(axios.post).toHaveBeenCalledWith(
        'https://auth.dass.internal/auth/login',
        { usuario: 'operador1', senha: 'senha123' },
        { timeout: 5000 },
      );
      expect(result.data).toEqual({ data: { token: 'jwt-valido' } });
      expect(result.setCookies).toEqual([
        'token=jwt-valido; Path=/; HttpOnly',
        'refreshToken=refresh-valido; Path=/; HttpOnly',
      ]);
    });

    it('deve lançar 401 AUTH_UNAUTHORIZED quando o serviço legado retornar 401 ou 403 (credenciais inválidas)', async () => {
      (axios.post as any).mockRejectedValueOnce({
        response: { status: 401 },
      });

      await expect(AuthService.autenticarLegado('operador1', 'senhaErrada')).rejects.toMatchObject({
        name: 'AuthError',
        statusCode: 401,
        code: 'AUTH_UNAUTHORIZED',
        message: 'Credenciais inválidas.',
      });
    });

    it('deve lançar 503 AUTH_SERVICE_UNAVAILABLE em timeout ou ausência de resposta do serviço legado', async () => {
      (axios.post as any).mockRejectedValueOnce({
        code: 'ECONNABORTED',
        message: 'timeout of 5000ms exceeded',
      });

      await expect(AuthService.autenticarLegado('operador1', 'senha123')).rejects.toMatchObject({
        statusCode: 503,
        code: 'AUTH_SERVICE_UNAVAILABLE',
      });
    });

    it('deve lançar 502 AUTH_COMMUNICATION_ERROR quando o serviço legado responder erro inesperado (ex: 500)', async () => {
      (axios.post as any).mockRejectedValueOnce({
        response: { status: 500 },
      });

      await expect(AuthService.autenticarLegado('operador1', 'senha123')).rejects.toMatchObject({
        statusCode: 502,
        code: 'AUTH_COMMUNICATION_ERROR',
      });
    });
  });

  describe('renovarSessaoLegada e encerrarSessaoLegada', () => {
    it('deve rejeitar renovação de sessão (401 AUTH_REFRESH_REJECTED) quando não houver cookie refreshToken', async () => {
      await expect(AuthService.renovarSessaoLegada('token=abc; outro=123')).rejects.toMatchObject({
        statusCode: 401,
        code: 'AUTH_REFRESH_REJECTED',
      });
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('deve renovar sessão com sucesso enviando cookies filtrados e retornando novo token', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'novo-jwt-token' } },
        headers: {
          'set-cookie': ['token=novo-jwt-token; Path=/; HttpOnly'],
        },
      });

      const result = await AuthService.renovarSessaoLegada(
        'token=antigo; refreshToken=ref-123; tracking=xyz',
      );

      expect(axios.post).toHaveBeenCalledWith(
        'https://auth.dass.internal/auth/me',
        {},
        {
          headers: { Cookie: 'token=antigo; refreshToken=ref-123' },
          timeout: 5000,
        },
      );
      expect(result).toEqual({
        token: 'novo-jwt-token',
        setCookies: ['token=novo-jwt-token; Path=/; HttpOnly'],
      });
    });

    it('deve lançar 502 AUTH_REFRESH_TOKEN_MISSING quando o serviço legado não retornar token na renovação', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: {},
        headers: {},
      });

      await expect(
        AuthService.renovarSessaoLegada('refreshToken=ref-123'),
      ).rejects.toMatchObject({
        statusCode: 502,
        code: 'AUTH_REFRESH_TOKEN_MISSING',
      });
    });

    it('deve repassar 401 AUTH_REFRESH_REJECTED com setCookies quando o legado invalidar o refreshToken', async () => {
      (axios.post as any).mockRejectedValueOnce({
        response: {
          status: 401,
          headers: { 'set-cookie': ['token=; Max-Age=0', 'refreshToken=; Max-Age=0'] },
        },
      });

      await expect(
        AuthService.renovarSessaoLegada('refreshToken=expirado'),
      ).rejects.toMatchObject({
        statusCode: 401,
        code: 'AUTH_REFRESH_REJECTED',
        details: {
          setCookies: ['token=; Max-Age=0', 'refreshToken=; Max-Age=0'],
        },
      });
    });

    it('deve encerrar sessão legada filtrando cookies e retornando status e setCookies', async () => {
      (axios.post as any).mockResolvedValueOnce({
        status: 200,
        headers: {
          'set-cookie': ['token=; Max-Age=0', 'refreshToken=; Max-Age=0'],
        },
      });

      const result = await AuthService.encerrarSessaoLegada('token=abc; refreshToken=def; foo=bar');

      expect(axios.post).toHaveBeenCalledWith(
        'https://auth.dass.internal/auth/logout',
        {},
        expect.objectContaining({
          headers: { Cookie: 'token=abc; refreshToken=def' },
          timeout: 5000,
        }),
      );
      expect(result).toEqual({
        status: 200,
        setCookies: ['token=; Max-Age=0', 'refreshToken=; Max-Age=0'],
      });
    });
  });

  describe('processarLogin', () => {
    it('deve falhar com 503 DATABASE_UNAVAILABLE se o AppDataSource não estiver inicializado', async () => {
      (AppDataSource as any).isInitialized = false;

      await expect(AuthService.processarLogin('operador1', 'senha123')).rejects.toMatchObject({
        statusCode: 503,
        code: 'DATABASE_UNAVAILABLE',
      });
    });

    it('deve falhar com 401 AUTH_TOKEN_MISSING se o legado não retornar token JWT', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: {} },
        headers: {},
      });

      await expect(AuthService.processarLogin('operador1', 'senha123')).rejects.toMatchObject({
        statusCode: 401,
        code: 'AUTH_TOKEN_MISSING',
      });
    });

    it('deve falhar com 401 AUTH_TOKEN_INVALID se a verificação de assinatura do JWT falhar', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { token: 'token-adulterado' },
        headers: {},
      });
      (jwt.verify as any).mockImplementationOnce(() => {
        throw new Error('invalid signature');
      });

      await expect(AuthService.processarLogin('operador1', 'senha123')).rejects.toMatchObject({
        statusCode: 401,
        code: 'AUTH_TOKEN_INVALID',
      });
    });

    it('deve bloquear login com 403 AUTH_USER_INACTIVE quando o usuário local estiver inativo', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { token: 'jwt-ok' },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'Operador.Inativo',
        nome: 'Operador Inativo',
        funcao: 'Modelista',
      });
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'user-inativo-1',
        usuario: 'operador.inativo',
        ativo: false,
      });

      await expect(
        AuthService.processarLogin('Operador.Inativo', 'senha123'),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'AUTH_USER_INACTIVE',
        message: 'Usuário inativo.',
      });
      expect(mockUsuarioRepo.save).not.toHaveBeenCalled();
    });

    it('deve bloquear login com 403 AUTH_PROFILE_INACTIVE quando o perfil do usuário estiver inativo', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { token: 'jwt-ok' },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'operador.ativo',
        nome: 'Operador Ativo',
      });

      const userComPerfilInativo = {
        id: 'user-1',
        usuario: 'operador.ativo',
        nomeCompleto: 'Operador Ativo',
        ativo: true,
        perfilId: 'perfil-inativo',
        plantaId: 'planta-1',
        perfil: { id: 'perfil-inativo', nome: 'OPERADOR', ativo: false },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockQueryBuilder.getOne.mockResolvedValueOnce(userComPerfilInativo);
      mockUsuarioRepo.findOne.mockResolvedValueOnce(userComPerfilInativo);

      await expect(AuthService.processarLogin('operador.ativo', 'senha123')).rejects.toMatchObject({
        statusCode: 403,
        code: 'AUTH_PROFILE_INACTIVE',
      });
    });

    it('deve provisionar novo usuário ativo com perfil VISUALIZADOR, normalizando crachá/RFID e criando sessão completa', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-novo-user' } },
        headers: {
          'set-cookie': ['token=jwt-novo-user; Path=/; HttpOnly'],
        },
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: '  Maria.Silva ',
        nome: 'Maria Silva',
        funcao: 'Analista de Modelagem',
        rfid: ' 2629318421\r\n ',
        codbarras: ' cracha-9988\t ',
        matricula: '12345',
      });
      (axios.get as any).mockResolvedValueOnce({
        data: { email: 'maria.silva@dass.com.br' },
      });

      mockQueryBuilder.getOne.mockResolvedValueOnce(null);
      mockPerfilRepo.findOne.mockResolvedValueOnce({
        id: 'perfil-vis-id',
        nome: 'VISUALIZADOR',
        ativo: true,
      });
      mockPlantaRepo.findOne.mockResolvedValueOnce(null);

      const result = await AuthService.processarLogin('Maria.Silva', 'senha123');

      expect(garantirSetoresOperacionaisPlantas).toHaveBeenCalledWith(
        AppDataSource.manager,
        'planta-default-uuid',
      );
      expect(mockUsuarioRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          usuario: 'maria.silva',
          nomeCompleto: 'Maria Silva',
          email: 'maria.silva@dass.com.br',
          cargo: 'Analista de Modelagem',
          rfid: '2629318421',
          codigoBarrasCracha: 'CRACHA-9988',
          codigoCrachao: 'CRACHA-9988',
          codigoCracha: 'CRACHA-9988',
          ativo: true,
        }),
      );
      expect(result.token).toBe('jwt-novo-user');
      expect(result.setCookies).toEqual(['token=jwt-novo-user; Path=/; HttpOnly']);
      expect(result.usuario).toMatchObject({
        usuario: 'maria.silva',
        nomeCompleto: 'Maria Silva',
        email: 'maria.silva@dass.com.br',
        perfilId: 'perfil-vis-id',
        perfilNome: 'VISUALIZADOR',
        permissoes: { VER_PAINEL: true },
        podeInterromperSla: false,
      });
      expect(result.usuario).not.toHaveProperty('rfid');
      expect(result.usuario).not.toHaveProperty('codigoBarrasCracha');
      expect(result.usuario).not.toHaveProperty('codigoCrachao');
      expect(result.usuario).not.toHaveProperty('codigoCracha');
    });

    it('deve atualizar usuário existente no login preservando o perfil configurado no banco', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { token: 'jwt-admin-auto' },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'hellen.magalhaes',
        nome: 'Hellen Magalhães',
        funcao: 'Engenharia de Automação',
        rfid: 'rfid-auto-01',
      });

      const perfilVisualizador = { id: 'perfil-antigo', nome: 'VISUALIZADOR', ativo: true };
      const existingUser = {
        id: 'user-hellen',
        usuario: 'hellen.magalhaes',
        nomeCompleto: 'Hellen',
        cargo: 'Automação',
        email: null,
        rfid: null,
        codigoBarrasCracha: null,
        codigoCrachao: null,
        codigoCracha: null,
        ativo: true,
        perfilId: 'perfil-antigo',
        perfil: perfilVisualizador,
        plantaId: 'planta-1',
        setorId: null,
        gestorId: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      };

      mockQueryBuilder.getOne.mockResolvedValueOnce(existingUser);
      mockUsuarioRepo.findOne.mockImplementationOnce(async () => ({
        ...existingUser,
        rfid: 'RFID-AUTO-01',
      }));
      (usuarioPodeInterromperSla as any).mockResolvedValueOnce(false);

      const result = await AuthService.processarLogin('hellen.magalhaes', 'senha123');

      expect(result.usuario.perfilNome).toBe('VISUALIZADOR');
      expect(result.usuario.podeInterromperSla).toBe(false);
      expect(mockUsuarioRepo.save).toHaveBeenCalledWith(expect.objectContaining({ rfid: 'RFID-AUTO-01' }));
      expect(result.usuario).not.toHaveProperty('rfid');
      expect(result.usuario).not.toHaveProperty('codigoBarrasCracha');
      expect(result.usuario).not.toHaveProperty('codigoCrachao');
      expect(result.usuario).not.toHaveProperty('codigoCracha');
    });

    it('deve localizar colaborador pré-cadastrado por LOWER(usuario) no primeiro login e preservar perfilId, plantaId e setorId configurados', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-primeiro-login' } },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'Novo.Admin',
        nome: 'Novo Admin Automação',
        funcao: 'Engenheiro',
        unidade: 'SEST',
        origem: 'LEGADO',
      });

      const perfilCustom = { id: 'perfil-modelista', nome: 'MODELISTA', ativo: true };
      const plantaPreCadastrada = { id: 'planta-sest-uuid', codigo: 'SEST', nome: 'Santo Estêvão', ativo: true };
      const preCadastrado = {
        id: 'usr-pre-1',
        usuario: 'novo.admin',
        nomeCompleto: 'Novo Admin Pré-cadastrado',
        cargo: 'Pré-cadastrado',
        email: null,
        rfid: null,
        codigoBarrasCracha: null,
        codigoCrachao: null,
        codigoCracha: null,
        ativo: true,
        perfilId: 'perfil-modelista',
        perfil: perfilCustom,
        plantaId: 'planta-sest-uuid',
        planta: plantaPreCadastrada,
        setorId: 'setor-modelagem-uuid',
        gestorId: null,
        ultimoAcesso: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      };

      mockQueryBuilder.getOne.mockResolvedValueOnce(preCadastrado);
      mockUsuarioRepo.findOne.mockResolvedValueOnce({
        ...preCadastrado,
        nomeCompleto: 'Novo Admin Automação',
        cargo: 'Engenheiro',
        ultimoAcesso: new Date(),
      });

      const result = await AuthService.processarLogin('Novo.Admin', 'senha123');

      expect(mockQueryBuilder.where).toHaveBeenCalledWith('LOWER(usuario.usuario) = :usuario', {
        usuario: 'novo.admin',
      });
      expect(mockUsuarioRepo.create).not.toHaveBeenCalled();
      expect(mockPerfilRepo.findOne).not.toHaveBeenCalled();
      expect(result.usuario.perfilId).toBe('perfil-modelista');
      expect(result.usuario.perfilNome).toBe('MODELISTA');
      expect(result.usuario.plantaId).toBe('planta-sest-uuid');
      expect(result.usuario.setorId).toBe('setor-modelagem-uuid');
    });
  });

  describe('autenticação multi-unidade e catálogo de unidades', () => {
    it('deve chamar /auth/login quando a unidade for SEST', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-sest' } },
        headers: {},
      });

      await AuthService.autenticar('operador1', 'senha123', 'sest');

      expect(axios.post).toHaveBeenCalledWith(
        'https://auth.dass.internal/auth/login',
        { usuario: 'operador1', senha: 'senha123' },
        { timeout: 5000 },
      );
    });

    it('deve chamar /auth/external/login com unidade normalizada para unidades diferentes de SEST (ex: VDC)', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-vdc' } },
        headers: {
          'set-cookie': ['token=jwt-vdc; Path=/; HttpOnly', 'refreshToken=ref-vdc; Path=/; HttpOnly'],
        },
      });

      const result = await AuthService.autenticar('joao.vdc', 'senha123', ' vdc ');

      expect(axios.post).toHaveBeenCalledWith(
        'https://auth.dass.internal/auth/external/login',
        { unidade: 'VDC', usuario: 'joao.vdc', senha: 'senha123' },
        { timeout: 5000 },
      );
      expect(result.setCookies).toEqual([
        'token=jwt-vdc; Path=/; HttpOnly',
        'refreshToken=ref-vdc; Path=/; HttpOnly',
      ]);
    });

    it.each([
      ['REGISTRATION_PENDING'],
      ['REGISTRATION_REJECTED'],
      ['PASSWORD_CHANGE_REQUIRED'],
    ])('deve preservar código 403 %s retornado pelo DASS Identidades', async (code) => {
      (axios.post as any).mockRejectedValueOnce({
        response: {
          status: 403,
          data: { code, message: `Mensagem ${code}` },
        },
      });

      await expect(AuthService.autenticar('joao.vdc', 'senha123', 'VDC')).rejects.toMatchObject({
        statusCode: 403,
        code,
      });
    });

    it('deve preservar código 429 AUTHENTICATION_RATE_LIMITED quando houver bloqueio por tentativas', async () => {
      (axios.post as any).mockRejectedValueOnce({
        response: {
          status: 429,
          data: { code: 'AUTHENTICATION_RATE_LIMITED', message: 'Muitas tentativas.' },
        },
      });

      await expect(AuthService.autenticar('joao.vdc', 'senha123', 'VDC')).rejects.toMatchObject({
        statusCode: 429,
        code: 'AUTHENTICATION_RATE_LIMITED',
      });
    });

    it('deve vincular usuário externo autenticado em VDC à Planta VDC (plantaId correto na sessão)', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-vdc-user' } },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'maria.vdc',
        nome: 'Maria VDC',
        funcao: 'Modelista',
        unidade: 'VDC',
        origem: 'EXTERNO',
      });

      const plantaVdc = { id: 'planta-vdc-uuid', codigo: 'VDC', nome: 'Vitória da Conquista', ativo: true };
      mockQueryBuilder.getOne.mockResolvedValueOnce(null);
      mockPerfilRepo.findOne.mockResolvedValueOnce({
        id: 'perfil-vis-id',
        nome: 'VISUALIZADOR',
        ativo: true,
      });
      mockPlantaRepo.findOne.mockResolvedValueOnce(plantaVdc);

      const result = await AuthService.processarLogin('maria.vdc', 'senha123', 'VDC');

      expect(mockPlantaRepo.findOne).toHaveBeenCalledWith({
        where: { codigo: 'VDC', ativo: true },
      });
      expect(mockUsuarioRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          usuario: 'maria.vdc',
          planta: plantaVdc,
          plantaId: 'planta-vdc-uuid',
        }),
      );
      expect(result.usuario.plantaId).toBe('planta-vdc-uuid');
      expect(result.usuario.plantaCodigo).toBe('VDC');
      expect(result.usuario.plantaNome).toBe('Vitória da Conquista');
      expect(axios.get).not.toHaveBeenCalled();
    });

    it('deve bloquear login com 403 PLANTA_INATIVA_OU_INEXISTENTE se unidade externa não estiver ativa em plantas', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-vdc-user' } },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'maria.vdc',
        nome: 'Maria VDC',
        unidade: 'VDC',
        origem: 'EXTERNO',
      });
      mockQueryBuilder.getOne.mockResolvedValueOnce(null);
      mockPerfilRepo.findOne.mockResolvedValueOnce({
        id: 'perfil-vis-id',
        nome: 'VISUALIZADOR',
        ativo: true,
      });
      mockPlantaRepo.findOne.mockResolvedValueOnce(null);

      await expect(AuthService.processarLogin('maria.vdc', 'senha123', 'VDC')).rejects.toMatchObject({
        statusCode: 403,
        code: 'PLANTA_INATIVA_OU_INEXISTENTE',
      });
    });

    it('deve bloquear com 403 FORBIDDEN_PLANT_SCOPE se usuário comum tentar autenticar em unidade diferente da claim do JWT', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-sest-user' } },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'operador.vdc',
        nome: 'Operador VDC',
        unidade: 'SEST',
        origem: 'EXTERNO',
      });
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'usr-vdc',
        usuario: 'operador.vdc',
        ativo: true,
        perfilId: 'perf-op',
        plantaId: 'planta-vdc-uuid',
        perfil: { id: 'perf-op', nome: 'OPERADOR', ativo: true },
      });

      await expect(AuthService.processarLogin('operador.vdc', 'senha123', 'VDC')).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN_PLANT_SCOPE',
      });
    });

    it('deve permitir ADMIN_AUTOMACAO (independente do username) autenticar com unidade escolhida e bloquear ADMIN_GLOBAL em outra unidade', async () => {
      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-admin-vdc' } },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'admin.qualquer',
        nome: 'Admin Automação',
        unidade: 'SEST',
        origem: 'LEGADO',
      });
      const plantaVdc = { id: 'planta-vdc-uuid', codigo: 'VDC', nome: 'Vitória da Conquista', ativo: true };
      const adminAutoUser = {
        id: 'usr-admin-auto',
        usuario: 'admin.qualquer',
        nomeCompleto: 'Admin Automação',
        cargo: 'Admin',
        email: null,
        rfid: null,
        codigoBarrasCracha: null,
        codigoCrachao: null,
        codigoCracha: null,
        ativo: true,
        perfilId: 'perf-auto',
        plantaId: 'planta-sest-uuid',
        setorId: null,
        gestorId: null,
        perfil: { id: 'perf-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      };
      mockQueryBuilder.getOne.mockResolvedValueOnce(adminAutoUser);
      mockPlantaRepo.findOne.mockResolvedValueOnce(plantaVdc);
      mockUsuarioRepo.findOne.mockResolvedValueOnce(adminAutoUser);

      const result = await AuthService.processarLogin('admin.qualquer', 'senha123', 'VDC');

      expect(result.usuario.acessoMultiPlanta).toBe(true);
      expect(result.usuario.plantaId).toBe('planta-vdc-uuid');
      expect(result.usuario.plantaCodigo).toBe('VDC');

      (axios.post as any).mockResolvedValueOnce({
        data: { data: { token: 'jwt-admin-global' } },
        headers: {},
      });
      (jwt.verify as any).mockReturnValueOnce({
        usuario: 'admin.global',
        nome: 'Admin Global',
        unidade: 'SEST',
        origem: 'LEGADO',
      });
      const adminGlobalUser = {
        ...adminAutoUser,
        id: 'usr-global',
        usuario: 'admin.global',
        perfilId: 'perf-global',
        perfil: { id: 'perf-global', nome: 'ADMIN_GLOBAL', ativo: true },
      };
      mockQueryBuilder.getOne.mockResolvedValueOnce(adminGlobalUser);

      await expect(AuthService.processarLogin('admin.global', 'senha123', 'VDC')).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN_PLANT_SCOPE',
      });
    });

    it('deve interseccionar plantas ativas com /auth/external/units, ocultar IVT e ordenar SEST primeiro', async () => {
      mockPlantaRepo.find.mockResolvedValueOnce([
        { id: 'p-vdc', codigo: 'VDC', nome: 'Vitória da Conquista' },
        { id: 'p-sest', codigo: 'SEST', nome: 'Santo Estêvão' },
        { id: 'p-ivt', codigo: 'IVT', nome: 'Ivoti' },
        { id: 'p-saj', codigo: 'SAJ', nome: 'Santo Antônio de Jesus' },
      ]);
      (axios.get as any).mockResolvedValueOnce({
        data: { items: [{ codigo: 'VDC' }, { codigo: 'IVT' }] },
      });

      const result = await AuthService.listarUnidadesDisponiveis();

      expect(axios.get).toHaveBeenCalledWith(
        'https://auth.dass.internal/auth/external/units',
        { timeout: 5000 },
      );
      expect(result.externalCatalogUnavailable).toBe(false);
      expect(result.unidades).toEqual([
        { id: 'p-sest', codigo: 'SEST', nome: 'Santo Estêvão' },
        { id: 'p-vdc', codigo: 'VDC', nome: 'Vitória da Conquista' },
      ]);
    });

    it('deve manter SEST disponível quando /auth/external/units falhar', async () => {
      mockPlantaRepo.find.mockResolvedValueOnce([
        { id: 'p-vdc', codigo: 'VDC', nome: 'Vitória da Conquista' },
        { id: 'p-sest', codigo: 'SEST', nome: 'Santo Estêvão' },
      ]);
      (axios.get as any).mockRejectedValueOnce(new Error('Network error'));

      const result = await AuthService.listarUnidadesDisponiveis();

      expect(result.externalCatalogUnavailable).toBe(true);
      expect(result.unidades).toEqual([
        { id: 'p-sest', codigo: 'SEST', nome: 'Santo Estêvão' },
      ]);
    });
  });

  describe('validarCracha', () => {
    const plantaSessaoId = '11111111-1111-4111-8111-111111111111';

    it('deve rejeitar com 403 FORBIDDEN_PLANT_SCOPE quando plantaId não for informada', async () => {
      await expect(AuthService.validarCracha('CRACHA-0091', '')).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN_PLANT_SCOPE',
      });
    });

    it('deve rejeitar com 400 INVALID_CREDENTIAL_FORMAT quando o código do crachá for vazio ou apenas caracteres de controle', async () => {
      await expect(AuthService.validarCracha('   \r\n\t  ', plantaSessaoId)).rejects.toMatchObject({
        name: 'AuthError',
        statusCode: 400,
        code: 'INVALID_CREDENTIAL_FORMAT',
      });
    });

    it('deve buscar por RFID/código de barras normalizado com filtro estrito de plantaId e ativo', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'gestor-uuid-1',
        nomeCompleto: 'Carlos Gestor',
        cargo: 'Coordenador',
        ativo: true,
        perfilId: 'perfil-coord',
        perfil: { nome: 'COORDENADOR' },
        setorId: 'setor-corte',
      });

      const response = await AuthService.validarCracha('  cracha-0091\r\n ', plantaSessaoId);

      expect(mockQueryBuilder.where).toHaveBeenCalledWith('u.ativo = true');
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('u.plantaId = :plantaId', {
        plantaId: plantaSessaoId,
      });
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('UPPER(u.rfid) = :code'),
        { code: 'CRACHA-0091' },
      );
      expect(response).toEqual({
        message: 'Credencial de gestor/coordenador validada com sucesso.',
        usuario: {
          id: 'gestor-uuid-1',
          nomeCompleto: 'Carlos Gestor',
          cargo: 'Coordenador',
          perfilId: 'perfil-coord',
          perfilNome: 'COORDENADOR',
          setorId: 'setor-corte',
        },
      });
    });

    it('deve buscar diretamente por u.id quando a credencial informada for um UUID válido', async () => {
      const validUuid = '550e8400-e29b-41d4-a716-446655440000';
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: validUuid,
        nomeCompleto: 'Gestor UUID',
        cargo: 'Gerente',
        ativo: true,
        perfilId: 'perfil-gerente',
        perfil: { nome: 'GERENTE' },
        setorId: null,
      });

      const response = await AuthService.validarCracha(validUuid, plantaSessaoId);

      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('u.id = :uuid', {
        uuid: validUuid.toUpperCase(),
      });
      expect(response.usuario.id).toBe(validUuid);
    });

    it('deve lançar 404 CREDENCIAL_INVALIDA quando nenhum usuário ativo for encontrado para o crachá', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce(null);

      await expect(AuthService.validarCracha('00009999', plantaSessaoId)).rejects.toThrow(
        new AuthError(
          'Credencial de gestor/coordenador inválida ou crachá não cadastrado.',
          404,
          'CREDENCIAL_INVALIDA',
        ),
      );
    });

    it('deve lançar 403 USUARIO_INATIVO caso o registro retornado esteja marcado como inativo', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'user-inativo',
        nomeCompleto: 'Usuário Inativo',
        ativo: false,
      });

      await expect(AuthService.validarCracha('CRACHA-INATIVO', plantaSessaoId)).rejects.toMatchObject({
        statusCode: 403,
        code: 'USUARIO_INATIVO',
      });
    });
  });
});
