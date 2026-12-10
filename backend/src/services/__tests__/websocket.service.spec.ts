import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { webSocketService } from '../websocket.service';
import { AppDataSource } from '../../config/database';
import { Usuario } from '../../entities/Usuario';
import { Planta } from '../../entities/Planta';
import { PERFIL_ADMIN_AUTOMACAO, PERFIL_ADMIN_GLOBAL } from '../../config/rbac.constants';
import * as rbacService from '../rbac.service';

vi.mock('../../config/database', () => ({
  AppDataSource: {
    getRepository: vi.fn(),
  },
}));

vi.mock('../rbac.service', () => ({
  obterPermissoesGlobais: vi.fn(),
}));

describe('WebSocketService - Autenticação, Salas, Roteamento de Eventos e Redis Adapter', () => {
  let httpServer: HttpServer;
  const mockJwtSecret = 'test_secret_key_123';

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.JWT_SECRET = mockJwtSecret;
    httpServer = createServer();
  });

  afterEach(async () => {
    await webSocketService.close();
  });

  it('deve inicializar o servidor Socket.IO e configurar fallback in-memory quando em ambiente de testes', () => {
    const io = webSocketService.init(httpServer);
    expect(io).toBeDefined();
    expect(webSocketService.isAdapterActive()).toBe(false);
  });

  it('deve rejeitar conexão quando o token de autenticação estiver ausente', async () => {
    webSocketService.init(httpServer);

    const mockSocket: any = {
      id: 'sock-1',
      handshake: {
        auth: {},
        query: {},
        headers: {},
      },
      data: {},
      join: vi.fn(),
    };

    const next = vi.fn();
    // Recupera o middleware de handshake registrado no namespace padrão
    const middleware = (webSocketService as any).io._nsps.get('/')._fns[0];
    expect(middleware).toBeDefined();

    await middleware(mockSocket, next);

    expect(next).toHaveBeenCalledWith(expect.any(Error));
    expect(next.mock.calls[0][0].message).toBe('TOKEN_EXPIRED');
  });

  it('deve autenticar com sucesso, vincular sala do usuário e salas por permissão RBAC', async () => {
    webSocketService.init(httpServer);

    const token = jwt.sign(
      { userId: 'usr-123', usuario: 'operador.dass' },
      mockJwtSecret
    );

    const mockSocket: any = {
      id: 'sock-2',
      handshake: {
        auth: { token },
        query: {},
        headers: {},
      },
      data: {},
      join: vi.fn(),
    };

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-123',
        usuario: 'operador.dass',
        ativo: true,
        plantaId: 'planta-1',
        perfilId: 'perfil-pcp',
        perfil: { id: 'perfil-pcp', nome: 'PCP', ativo: true },
      }),
    };
    (AppDataSource.getRepository as any).mockReturnValue(mockUsuarioRepo);
    (rbacService.obterPermissoesGlobais as any).mockResolvedValue({
      TELA_TORRE_CONTROLE: true,
      TELA_RASTREAMENTO: true,
    });

    const next = vi.fn();
    const middleware = (webSocketService as any).io._nsps.get('/')._fns[0];

    await middleware(mockSocket, next);

    expect(next).toHaveBeenCalledWith();
    expect(mockSocket.data.user).toBeDefined();
    expect(mockSocket.data.user.userId).toBe('usr-123');

    // Verifica que o socket ingressou na sala exclusiva do usuário, na sala da planta e nas telas autorizadas isoladas por planta
    expect(mockSocket.join).toHaveBeenCalledWith('user:usr-123');
    expect(mockSocket.join).toHaveBeenCalledWith('planta:planta-1');
    expect(mockSocket.join).toHaveBeenCalledWith('planta:planta-1:screen:gerencial');
    expect(mockSocket.join).toHaveBeenCalledWith('planta:planta-1:screen:rastreamento');
  });

  it('deve inscrever socket nas salas screen:ordens, screen:inspecao e screen:historico e rotear gargalo:update para screen:rastreamento', async () => {
    webSocketService.init(httpServer);

    const token = jwt.sign({ userId: 'usr-456', usuario: 'inspetor.dass' }, mockJwtSecret);
    const mockSocket: any = {
      id: 'sock-screens',
      handshake: { auth: { token }, query: {}, headers: {} },
      data: {},
      join: vi.fn(),
    };

    (AppDataSource.getRepository as any).mockReturnValue({
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-456',
        usuario: 'inspetor.dass',
        ativo: true,
        plantaId: 'planta-1',
        perfilId: 'perfil-insp',
        perfil: { id: 'perfil-insp', nome: 'QUALIDADE', ativo: true },
      }),
    });
    (rbacService.obterPermissoesGlobais as any).mockResolvedValue({
      TELA_GESTAO_ORDENS: true,
      TELA_INSPECAO_QUALIDADE: true,
      TELA_HISTORICO_MOVIMENTACOES: true,
    });

    const next = vi.fn();
    const middleware = (webSocketService as any).io._nsps.get('/')._fns[0];
    await middleware(mockSocket, next);

    expect(next).toHaveBeenCalledWith();
    expect(mockSocket.join).toHaveBeenCalledWith('planta:planta-1:screen:ordens');
    expect(mockSocket.join).toHaveBeenCalledWith('planta:planta-1:screen:inspecao');
    expect(mockSocket.join).toHaveBeenCalledWith('planta:planta-1:screen:historico');

    const mockEmitter = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    };
    (webSocketService as any).io.to = mockEmitter.to;
    webSocketService.emit('gargalo:update', { action: 'create' }, 'planta-1');

    expect(mockEmitter.to).toHaveBeenCalledWith('planta:planta-1:screen:rastreamento');
    expect(mockEmitter.to).toHaveBeenCalledWith('planta:planta-1:screen:ordens');
    expect(mockEmitter.to).toHaveBeenCalledWith('planta:planta-1:screen:historico');
  });

  it('deve aceitar troca de planta via x-planta-id no handshake para ADMIN_AUTOMACAO quando planta está ativa, e rejeitar quando inativa', async () => {
    webSocketService.init(httpServer);

    const planta1 = '11111111-1111-4111-8111-111111111111';
    const planta2 = '22222222-2222-4222-8222-222222222222';
    const token = jwt.sign({ userId: 'usr-admin', usuario: 'qualquer.admin' }, mockJwtSecret);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-admin',
        usuario: 'qualquer.admin',
        ativo: true,
        plantaId: planta1,
        perfilId: 'perfil-admin-auto',
        perfil: { id: 'perfil-admin-auto', nome: PERFIL_ADMIN_AUTOMACAO, ativo: true },
      }),
    };
    const mockPlantaRepo = {
      findOne: vi.fn().mockResolvedValueOnce({ id: planta2, ativo: true }).mockResolvedValueOnce(null),
    };

    (AppDataSource.getRepository as any).mockImplementation((entity: any) => {
      if (entity === Usuario) return mockUsuarioRepo;
      if (entity === Planta) return mockPlantaRepo;
      return mockUsuarioRepo;
    });
    (rbacService.obterPermissoesGlobais as any).mockResolvedValue({
      TELA_TORRE_CONTROLE: true,
      TELA_RASTREAMENTO: true,
    });

    const middleware = (webSocketService as any).io._nsps.get('/')._fns[0];

    const socketAtivo: any = {
      id: 'sock-admin-1',
      handshake: { auth: { token }, query: {}, headers: { 'x-planta-id': planta2 } },
      data: {},
      join: vi.fn(),
    };
    const next1 = vi.fn();
    await middleware(socketAtivo, next1);
    expect(next1).toHaveBeenCalledWith();
    expect(socketAtivo.join).toHaveBeenCalledWith(`planta:${planta2}`);
    expect(socketAtivo.join).toHaveBeenCalledWith(`planta:${planta2}:screen:gerencial`);

    const socketInativo: any = {
      id: 'sock-admin-2',
      handshake: { auth: { token, plantaId: planta2 }, query: {}, headers: {} },
      data: {},
      join: vi.fn(),
    };
    const next2 = vi.fn();
    await middleware(socketInativo, next2);
    expect(next2).toHaveBeenCalledWith(expect.objectContaining({ message: 'PLANTA_INATIVA_OU_INEXISTENTE' }));
  });

  it('deve ignorar x-planta-id de outra unidade para usuário comum e ADMIN_GLOBAL no handshake WebSocket', async () => {
    webSocketService.init(httpServer);

    const planta1 = '11111111-1111-4111-8111-111111111111';
    const planta2 = '22222222-2222-4222-8222-222222222222';
    const token = jwt.sign({ userId: 'usr-comum', usuario: 'admin.global' }, mockJwtSecret);

    const mockUsuarioRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'usr-comum',
        usuario: 'admin.global',
        ativo: true,
        plantaId: planta1,
        perfilId: 'perfil-global',
        perfil: { id: 'perfil-global', nome: PERFIL_ADMIN_GLOBAL, ativo: true },
      }),
    };
    (AppDataSource.getRepository as any).mockReturnValue(mockUsuarioRepo);
    (rbacService.obterPermissoesGlobais as any).mockResolvedValue({
      TELA_TORRE_CONTROLE: false,
      TELA_RASTREAMENTO: true,
    });

    const middleware = (webSocketService as any).io._nsps.get('/')._fns[0];
    const mockSocket: any = {
      id: 'sock-comum',
      handshake: { auth: { token, plantaId: planta2 }, query: {}, headers: { 'x-planta-id': planta2 } },
      data: {},
      join: vi.fn(),
    };
    const next = vi.fn();
    await middleware(mockSocket, next);

    expect(next).toHaveBeenCalledWith();
    expect(mockSocket.join).toHaveBeenCalledWith(`planta:${planta1}`);
    expect(mockSocket.join).toHaveBeenCalledWith(`planta:${planta1}:screen:rastreamento`);
    expect(mockSocket.join).not.toHaveBeenCalledWith(`planta:${planta2}`);
  });

  it('deve direcionar emissão para as salas isoladas por planta em eventos mapeados e bloquear emissão sem plantaId', () => {
    webSocketService.init(httpServer);

    const mockEmitter = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    };

    (webSocketService as any).io.to = mockEmitter.to;
    (webSocketService as any).io.emit = mockEmitter.emit;

    webSocketService.emit('peca:avanco', { test: true }, 'planta-1');

    expect(mockEmitter.to).toHaveBeenCalledWith('planta:planta-1:screen:gerencial');
    expect(mockEmitter.to).toHaveBeenCalledWith('planta:planta-1:screen:rastreamento');
    expect(mockEmitter.emit).toHaveBeenCalledWith('peca:avanco', { test: true, plantaId: 'planta-1' });

    mockEmitter.to.mockClear();
    mockEmitter.emit.mockClear();

    // Evento operacional sem plantaId não deve vazar globalmente
    webSocketService.emit('dashboard:update', { test: true });
    expect(mockEmitter.to).not.toHaveBeenCalled();
    expect(mockEmitter.emit).not.toHaveBeenCalled();
  });

  it('deve bloquear emissão global quando o evento não possuir plantaId nem salas mapeadas', () => {
    webSocketService.init(httpServer);

    const mockEmit = vi.fn();
    (webSocketService as any).io.emit = mockEmit;

    webSocketService.emit('evento:customizado', { info: 123 });

    expect(mockEmit).not.toHaveBeenCalled();
  });

  it('deve direcionar evento exclusivamente para a sala do usuário em emitToUser', () => {
    webSocketService.init(httpServer);

    const mockEmitter = {
      emit: vi.fn(),
    };
    (webSocketService as any).io.to = vi.fn().mockReturnValue(mockEmitter);

    webSocketService.emitToUser('usr-999', 'notificacao:privada', { msg: 'PDF pronto' });

    expect((webSocketService as any).io.to).toHaveBeenCalledWith('user:usr-999');
    expect(mockEmitter.emit).toHaveBeenCalledWith('notificacao:privada', { msg: 'PDF pronto' });
  });

  it('deve suportar encerramento gracioso via close()', async () => {
    webSocketService.init(httpServer);
    expect((webSocketService as any).io).not.toBeNull();

    await webSocketService.close();

    expect((webSocketService as any).io).toBeNull();
    expect(webSocketService.isAdapterActive()).toBe(false);
  });
});
