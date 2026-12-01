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
        rfid: '2629318421',
        codigoBarrasCracha: 'CRACHA-9988',
        perfilId: 'perfil-vis-id',
        perfilNome: 'VISUALIZADOR',
        permissoes: { VER_PAINEL: true },
        podeInterromperSla: false,
      });
    });

    it('deve atualizar usuário existente no login e promover ator de automação para PERFIL_ADMIN_AUTOMACAO', async () => {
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

      const perfilAuto = { id: 'perfil-auto-id', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true };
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
        perfil: { id: 'perfil-antigo', nome: 'VISUALIZADOR', ativo: true },
        plantaId: 'planta-1',
        setorId: null,
        gestorId: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      };

      mockQueryBuilder.getOne.mockResolvedValueOnce(existingUser);
      mockPerfilRepo.findOne.mockResolvedValueOnce(perfilAuto);
      mockUsuarioRepo.findOne.mockImplementationOnce(async () => ({
        ...existingUser,
        perfil: perfilAuto,
        perfilId: perfilAuto.id,
        rfid: 'RFID-AUTO-01',
      }));
      (usuarioPodeInterromperSla as any).mockResolvedValueOnce(true);

      const result = await AuthService.processarLogin('hellen.magalhaes', 'senha123');

      expect(result.usuario.perfilNome).toBe(PERFIL_ADMIN_AUTOMACAO);
      expect(result.usuario.podeInterromperSla).toBe(true);
      expect(result.usuario.rfid).toBe('RFID-AUTO-01');
    });
  });

  describe('validarCracha', () => {
    it('deve rejeitar com 400 INVALID_CREDENTIAL_FORMAT quando o código do crachá for vazio ou apenas caracteres de controle', async () => {
      await expect(AuthService.validarCracha('   \r\n\t  ')).rejects.toMatchObject({
        name: 'AuthError',
        statusCode: 400,
        code: 'INVALID_CREDENTIAL_FORMAT',
      });
    });

    it('deve buscar por RFID/código de barras normalizado quando a credencial não for UUID', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'gestor-uuid-1',
        nomeCompleto: 'Carlos Gestor',
        cargo: 'Coordenador',
        ativo: true,
        perfilId: 'perfil-coord',
        perfil: { nome: 'COORDENADOR' },
        setorId: 'setor-corte',
      });

      const response = await AuthService.validarCracha('  cracha-0091\r\n ');

      expect(mockQueryBuilder.where).toHaveBeenCalledWith('u.ativo = true');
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

      const response = await AuthService.validarCracha(validUuid);

      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('u.id = :uuid', {
        uuid: validUuid.toUpperCase(),
      });
      expect(response.usuario.id).toBe(validUuid);
    });

    it('deve lançar 404 CREDENCIAL_INVALIDA quando nenhum usuário ativo for encontrado para o crachá', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce(null);

      await expect(AuthService.validarCracha('00009999')).rejects.toThrow(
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

      await expect(AuthService.validarCracha('CRACHA-INATIVO')).rejects.toMatchObject({
        statusCode: 403,
        code: 'USUARIO_INATIVO',
      });
    });
  });
});
