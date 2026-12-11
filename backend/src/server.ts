import 'reflect-metadata';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { verificaToken } from './middlewares/auth.middleware';
import { serveAuthenticatedUpload } from './middlewares/uploads.middleware';
import { createServer } from 'http';
import { AppDataSource } from './config/database';
import { corsOptions } from './config/cors';
import { globalLimiter, authLimiter, heavyLimiter } from './config/rateLimits';
import { swaggerSetup } from './config/swagger';
import apiRoutes from './routes';
import { errorHandler } from './middlewares/errorHandler';
import { requestLogger } from './middlewares/requestLogger';
import { logger } from './config/logger';
import { webSocketService } from './services/websocket.service';
import { initRedis, closeRedis } from './config/redis';
import { initDocumentosWorker, closeDocumentosWorker } from './workers/documentos.worker';
import { documentosQueueService } from './queues/documentos.queue';
import { PartitionMaintenanceService } from './services/partition-maintenance.service';

// ═══════════════════════════════════════════════════════════════════════════
// ERP Chão de Fábrica v4.0 — Servidor Principal
// ═══════════════════════════════════════════════════════════════════════════
// Cadeia de Middlewares (ordem crítica conforme Seção 10.1 do plano v4.0):
//   1. Request Logger & Correlation ID (X-Request-ID)
//   2. Helmet (headers de segurança)
//   3. CORS (whitelist de origens)
//   4. Rate Limiters (Global, Auth, Heavy)
//   5. Body Parser (JSON com limite de 2MB)
//   6. Swagger UI (documentação pública)
//   7. Rotas públicas (health, auth)
//   8. JWT + Rotas protegidas
//   9. Error Handler (sanitização centralizada)

const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
const port = process.env.ERP_PORT || 3001;

// ═══ CAMADA 0: OBSERVABILIDADE E CORRELATION ID ═══
app.use(requestLogger);

// ═══ CAMADA 1: SEGURANÇA DE TRANSPORTE (Helmet) ═══
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// ═══ CAMADA 2: CORS (Whitelist de Origens do .env) ═══
app.use(cors(corsOptions));

// ═══ CAMADA 3: RATE LIMITING ═══
// Global: cobre também os caminhos sem prefixo encaminhados pelo gateway.
app.use(globalLimiter);
// Auth: 5 tentativas / 15 min para login (brute-force protection)
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/auth/login', authLimiter);
app.use('/auth/register', authLimiter);
// Heavy: 10 operações / 1 hora para relatórios e dossiês
app.use(['/api/relatorios', '/api/dossies', '/relatorios', '/dossies'], heavyLimiter);

// ═══ CAMADA 4: BODY PARSER ═══
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ═══ CAMADA 5: DOCUMENTAÇÃO SWAGGER (pública — sem JWT) ═══
if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER_ENABLED === 'true') {
  swaggerSetup(app);
}

// ═══ CAMADA 6: ROTAS PÚBLICAS (sem JWT) ═══
// Health Check
app.get('/health', async (_req, res) => {
  try {
    if (!AppDataSource.isInitialized) throw new Error('Database is not initialized');
    await AppDataSource.query('SELECT 1');
    res.json({
      status: 'UP',
      timestamp: new Date().toISOString(),
      database: 'CONNECTED',
      version: '4.0.0',
    });
  } catch {
    res.status(503).json({
      status: 'DOWN',
      timestamp: new Date().toISOString(),
      database: 'DISCONNECTED',
      version: '4.0.0',
    });
  }
});

// ═══ CAMADA 7: ROTAS PROTEGIDAS (JWT obrigatório) ═══
app.use(['/uploads', '/api/uploads'], verificaToken, serveAuthenticatedUpload);

app.use('/api', apiRoutes);
// O gateway remove /api/erp-modelagem antes de encaminhar ao ERP.
app.use('/', apiRoutes);

// ═══ CAMADA 8: TRATAMENTO DE ERROS CENTRALIZADO ═══
app.use(errorHandler);

// ═══ INICIALIZAÇÃO ═══
logger.info('🔧 Verificando configurações de ambiente...');

const httpServer = createServer(app);

async function startServer(): Promise<void> {
  try {
    await AppDataSource.initialize();
    if (await AppDataSource.showMigrations()) {
      throw new Error('Há migrações pendentes. Execute npm run migration:run antes de iniciar o backend.');
    }
    logger.info('📦 Banco de dados conectado com sucesso via TypeORM!');

    await PartitionMaintenanceService.garantirParticoesAtivas(1);
    await PartitionMaintenanceService.garantirParticoesRastreamentos(6);
    PartitionMaintenanceService.iniciarAgendadorManutencao();

    await initRedis();
    initDocumentosWorker();

    webSocketService.init(httpServer);
    httpServer.listen(Number(port), '0.0.0.0', () => {
      logger.info(`🚀 Servidor ERP rodando com sucesso na porta ${port}`);
      if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER_ENABLED === 'true') {
        logger.info(`📖 Documentação Swagger disponível em: http://localhost:${port}/api-docs`);
      }
      logger.info('🔒 Helmet, CORS, Rate Limiting e Correlation ID ativos');
    });

    const shutdown = async () => {
      logger.info('🛑 Encerrando servidor ERP...');
      PartitionMaintenanceService.pararAgendadorManutencao();
      await closeDocumentosWorker();
      await documentosQueueService.close();
      await webSocketService.close();
      await closeRedis();
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy().catch(() => undefined);
      }
      process.exit(0);
    };

    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (error: any) {
    logger.fatal({ err: error }, 'Não foi possível iniciar o backend: confirme o PostgreSQL, as migrações e as variáveis de ambiente.');
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy().catch(() => undefined);
    }
    process.exitCode = 1;
  }
}

void startServer();
