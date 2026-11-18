import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { webSocketService } from '../websocket.service';
import { AppDataSource } from '../../config/database';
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

    // Verifica que o socket ingressou na sala exclusiva do usuário e nas telas autorizadas
    expect(mockSocket.join).toHaveBeenCalledWith('user:usr-123');
    expect(mockSocket.join).toHaveBeenCalledWith('screen:gerencial');
    expect(mockSocket.join).toHaveBeenCalledWith('screen:rastreamento');
  });

  it('deve direcionar emissão para as salas corretas em eventos mapeados', () => {
    webSocketService.init(httpServer);

    const mockEmitter = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    };

    (webSocketService as any).io.to = mockEmitter.to;
    (webSocketService as any).io.emit = mockEmitter.emit;

    webSocketService.emit('peca:avanco', { test: true });

    expect(mockEmitter.to).toHaveBeenCalledWith('screen:gerencial');
    expect(mockEmitter.to).toHaveBeenCalledWith('screen:rastreamento');
    expect(mockEmitter.emit).toHaveBeenCalledWith('peca:avanco', { test: true });
  });

  it('deve emitir globalmente quando o evento não possuir salas mapeadas', () => {
    webSocketService.init(httpServer);

    const mockEmit = vi.fn();
    (webSocketService as any).io.emit = mockEmit;

    webSocketService.emit('evento:customizado', { info: 123 });

    expect(mockEmit).toHaveBeenCalledWith('evento:customizado', { info: 123 });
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
