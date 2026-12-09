import { Server, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import Redis from 'ioredis';
import { createAdapter } from '@socket.io/redis-adapter';
import { AppDataSource } from '../config/database';
import { Usuario } from '../entities/Usuario';
import { Perfil } from '../entities/Perfil';
import { Planta } from '../entities/Planta';
import { ehUsuarioAdminAutomacao, PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { isMultiPlantaAdmin } from '../middlewares/planta-scope';
import { obterPermissoesGlobais } from './rbac.service';
import { logger } from '../config/logger';
import { isAllowedOrigin } from '../config/cors';
import { getRedisConfig } from '../config/redis';

const ROOMS_BY_EVENT: Record<string, string[]> = {
  'peca:avanco': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:inspecao', 'screen:historico'],
  'rastreamento:atualizado': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:inspecao', 'screen:historico'],
  'gargalo:update': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:historico'],
  'dashboard:update': ['screen:gerencial', 'screen:inspecao', 'screen:historico'],
  'ordem:status': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:inspecao', 'screen:historico'],
  'ordem:atualizada': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:inspecao', 'screen:historico'],
  'transferencia:realizada': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:inspecao', 'screen:historico'],
  'transferencia:reaberta': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens', 'screen:inspecao', 'screen:historico'],
  'dossie:concluido': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens'],
  'dossie:erro': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens'],
  'etiquetas:concluida': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens'],
  'etiquetas:erro': ['screen:gerencial', 'screen:rastreamento', 'screen:ordens'],
};

function normalizePlantaId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

class WebSocketService {
  private io: Server | null = null;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;
  private isRedisAdapterActive = false;

  public init(httpServer: HttpServer): Server {
    this.io = new Server(httpServer, {
      cors: {
        origin: (origin, callback) => {
          if (isAllowedOrigin(origin)) callback(null, true);
          else callback(new Error('Origem não autorizada para WebSocket.'));
        },
        methods: ['GET', 'POST'],
        credentials: true,
      },
      pingTimeout: 60000,
      pingInterval: 25000,
      transports: ['websocket', 'polling'],
    });

    this.configureRedisAdapter();

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET não definido para autenticação do WebSocket.');
    }

    // Middleware de Handshake com Autenticação JWT
    this.io.use(async (socket: Socket, next) => {
      try {
        const tokenRaw =
          socket.handshake.auth?.token ||
          socket.handshake.query?.token ||
          socket.handshake.headers?.authorization;

        const tokenStr = String(tokenRaw || '').replace(/^Bearer\s+/i, '');

        if (!tokenStr) {
          logger.warn({ socketId: socket.id }, '[WebSocket Auth] Rejeitado — Token de autenticação ausente.');
          return next(new Error('TOKEN_EXPIRED'));
        }

        const decoded = jwt.verify(tokenStr, jwtSecret, { clockTolerance: 120 }) as jwt.JwtPayload & {
          usuario?: string;
          username?: string;
          userId?: string;
        };
        const username = String(decoded.usuario || decoded.username || decoded.userId || decoded.sub || '').trim().toLowerCase();
        if (!username) return next(new Error('AUTH_IDENTIFIER_INVALID'));

        const usuarioRepo = AppDataSource.getRepository(Usuario);
        let userLocal = await usuarioRepo.findOne({ where: { usuario: username }, relations: { perfil: true } });
        if (!userLocal || !userLocal.ativo) return next(new Error('AUTH_USER_INACTIVE'));

        if (ehUsuarioAdminAutomacao(userLocal.usuario) && userLocal.perfil?.nome?.trim().toUpperCase() !== PERFIL_ADMIN_AUTOMACAO) {
          const perfilAdminAutomacao = await AppDataSource.getRepository(Perfil).findOne({
            where: { nome: PERFIL_ADMIN_AUTOMACAO, ativo: true },
          });
          if (perfilAdminAutomacao) {
            userLocal.perfil = perfilAdminAutomacao;
            userLocal.perfilId = perfilAdminAutomacao.id;
            userLocal = await usuarioRepo.save(userLocal);
          }
        }

        if (!userLocal.perfil || !userLocal.perfil.ativo) return next(new Error('AUTH_PROFILE_INACTIVE'));

        const ehMultiPlanta = isMultiPlantaAdmin({
          perfilNome: userLocal.perfil.nome,
          usuario: userLocal.usuario,
        });

        const rawPlantaReq =
          socket.handshake.auth?.plantaId ||
          socket.handshake.headers?.['x-planta-id'] ||
          socket.handshake.query?.plantaId;
        const requestedPlantaId = normalizePlantaId(Array.isArray(rawPlantaReq) ? rawPlantaReq[0] : rawPlantaReq);

        let effectivePlantaId = userLocal.plantaId;
        if (requestedPlantaId && requestedPlantaId !== userLocal.plantaId && ehMultiPlanta) {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedPlantaId)) {
            return next(new Error('PLANTA_ID_INVALID'));
          }
          const plantaSolicitada = await AppDataSource.getRepository(Planta).findOne({
            where: { id: requestedPlantaId, ativo: true },
            select: { id: true, ativo: true },
          });
          if (!plantaSolicitada) {
            return next(new Error('PLANTA_INATIVA_OU_INEXISTENTE'));
          }
          effectivePlantaId = plantaSolicitada.id;
        }

        const permissions = await obterPermissoesGlobais(userLocal.perfilId);
        const user = {
          ...decoded,
          userId: userLocal.id,
          usuario: userLocal.usuario,
          perfilId: userLocal.perfilId,
          perfilNome: userLocal.perfil.nome,
          plantaId: effectivePlantaId,
          plantaLotacaoId: userLocal.plantaId,
          acessoMultiPlanta: ehMultiPlanta,
          setorId: userLocal.setorId || undefined,
          permissoes: permissions,
        };

        socket.data.user = user;
        if (user.userId) socket.join(`user:${user.userId}`);
        if (effectivePlantaId) {
          socket.join(`planta:${effectivePlantaId}`);
          if (permissions.TELA_TORRE_CONTROLE === true) socket.join(`planta:${effectivePlantaId}:screen:gerencial`);
          if (permissions.TELA_RASTREAMENTO === true) socket.join(`planta:${effectivePlantaId}:screen:rastreamento`);
          if (permissions.TELA_GESTAO_ORDENS === true) socket.join(`planta:${effectivePlantaId}:screen:ordens`);
          if (permissions.TELA_INSPECAO_QUALIDADE === true) socket.join(`planta:${effectivePlantaId}:screen:inspecao`);
          if (permissions.TELA_HISTORICO_MOVIMENTACOES === true) socket.join(`planta:${effectivePlantaId}:screen:historico`);
        }
        next();
      } catch (err: any) {
        logger.warn({ socketId: socket.id, err: err.message }, '[WebSocket Auth] Rejeitado — Falha no token do Socket:');
        return next(new Error('TOKEN_EXPIRED'));
      }
    });

    this.io.on('connection', (socket) => {
      logger.info({ socketId: socket.id, userId: socket.data?.user?.userId }, '[WebSocket] Cliente autenticado e conectado.');
      socket.on('disconnect', () => {
        logger.info({ socketId: socket.id }, '[WebSocket] Cliente desconectado.');
      });
    });

    return this.io;
  }

  public emit(event: string, data: any, plantaId?: string): void {
    if (!this.io) return;
    const resolvedPlantaId = normalizePlantaId(
      plantaId ?? data?.plantaId ?? data?.data?.plantaId ?? data?.data?.ordemTeste?.plantaId,
    );
    const rooms = ROOMS_BY_EVENT[event];

    if (rooms?.length) {
      if (!resolvedPlantaId) {
        logger.warn({ event }, '[WebSocket] Evento operacional ignorado por ausência de plantaId para isolamento.');
        return;
      }
      let emitter: any = this.io;
      for (const room of rooms) {
        emitter = emitter.to(`planta:${resolvedPlantaId}:${room}`);
      }
      const payload =
        data && typeof data === 'object' && !Array.isArray(data)
          ? { ...data, plantaId: data.plantaId ?? resolvedPlantaId }
          : data;
      emitter.emit(event, payload);
      return;
    }

    if (resolvedPlantaId) {
      this.io.to(`planta:${resolvedPlantaId}`).emit(event, data);
      return;
    }

    logger.warn({ event }, '[WebSocket] Evento sem plantaId ignorado para preservar isolamento estrito entre unidades.');
  }

  public emitToPlanta(plantaId: string, event: string, data: any): void {
    if (!this.io || !plantaId) return;
    this.emit(event, data, plantaId);
  }

  public emitToUser(userId: string, event: string, data: any): void {
    if (!this.io || !userId) return;
    this.io.to(`user:${userId}`).emit(event, data);
  }

  /**
   * Configura o Redis Adapter para distribuição pub/sub horizontal entre múltiplos nós da API.
   */
  private configureRedisAdapter(): void {
    if (process.env.NODE_ENV === 'test' || process.env.REDIS_ENABLED === 'false') {
      logger.info('[WebSocket] Operando com adapter in-memory (Redis desativado pelo ambiente).');
      return;
    }

    try {
      const redisConfig = getRedisConfig();
      this.pubClient = new Redis(redisConfig);
      this.subClient = this.pubClient.duplicate();

      this.pubClient.on('error', (err) => {
        logger.error({ err: err.message }, '[WebSocket Redis Adapter] Erro de conexão no pubClient:');
      });
      this.subClient.on('error', (err) => {
        logger.error({ err: err.message }, '[WebSocket Redis Adapter] Erro de conexão no subClient:');
      });

      Promise.all([this.pubClient.connect(), this.subClient.connect()])
        .then(() => {
          if (this.io && this.pubClient && this.subClient) {
            this.io.adapter(createAdapter(this.pubClient, this.subClient));
            this.isRedisAdapterActive = true;
            logger.info('[WebSocket Redis Adapter] Conectado e ativo para escalabilidade horizontal multi-instância.');
          }
        })
        .catch((err) => {
          logger.warn({ err: err.message }, '[WebSocket Redis Adapter] Falha ao conectar ao Redis. Operando com adapter local.');
          this.isRedisAdapterActive = false;
        });
    } catch (err: any) {
      logger.warn({ err: err.message }, '[WebSocket Redis Adapter] Falha na inicialização do adapter Redis.');
      this.isRedisAdapterActive = false;
    }
  }

  /**
   * Indica se a distribuição horizontal via Redis Adapter está operacional.
   */
  public isAdapterActive(): boolean {
    return this.isRedisAdapterActive;
  }

  /**
   * Encerramento gracioso das conexões pub/sub do Redis e do servidor Socket.IO.
   */
  public async close(): Promise<void> {
    if (this.pubClient) {
      try {
        await this.pubClient.quit();
      } catch (err: any) {
        logger.error({ err: err.message }, '[WebSocket] Erro ao fechar pubClient:');
      }
      this.pubClient = null;
    }

    if (this.subClient) {
      try {
        await this.subClient.quit();
      } catch (err: any) {
        logger.error({ err: err.message }, '[WebSocket] Erro ao fechar subClient:');
      }
      this.subClient = null;
    }

    this.isRedisAdapterActive = false;

    if (this.io) {
      try {
        await new Promise<void>((resolve) => {
          this.io?.close(() => resolve());
        });
      } catch (err: any) {
        logger.error({ err: err.message }, '[WebSocket] Erro ao encerrar Socket.IO:');
      }
      this.io = null;
    }
  }
}

export const webSocketService = new WebSocketService();
