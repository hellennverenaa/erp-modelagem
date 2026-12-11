import Redis, { RedisOptions } from 'ioredis';
import { logger } from './logger';

const isTest = process.env.NODE_ENV === 'test';
const isRedisExplicitlyDisabled = process.env.REDIS_ENABLED === 'false';

const redisHost = process.env.REDIS_HOST?.trim() || '127.0.0.1';
if (process.env.NODE_ENV === 'production' && !isRedisExplicitlyDisabled && !process.env.REDIS_HOST?.trim()) {
  throw new Error('REDIS_HOST é obrigatório em produção; use REDIS_ENABLED=false para desativar explicitamente.');
}
const redisPort = Number(process.env.REDIS_PORT) || 6379;
const redisPassword = process.env.REDIS_PASSWORD;

let redisInstance: Redis | null = null;
let isConnected = false;

export function getRedisConfig(): RedisOptions {
  return {
    host: redisHost,
    port: redisPort,
    password: redisPassword || undefined,
    lazyConnect: true,
    maxRetriesPerRequest: null, // Compatibilidade com BullMQ / Worker assíncrono
    enableReadyCheck: true,
    retryStrategy(times) {
      if (times > 10) {
        logger.warn({ times }, '[Redis] Limite de tentativas de reconexão atingido. Aguardando...');
        return 10000;
      }
      return Math.min(times * 200, 2000);
    },
  };
}

/**
 * Retorna a instância compartilhada do cliente Redis ou null se desativado/em testes.
 */
export function getRedisClient(): Redis | null {
  if (isTest || isRedisExplicitlyDisabled) {
    return null;
  }

  if (!redisInstance) {
    redisInstance = new Redis(getRedisConfig());

    redisInstance.on('connect', () => {
      logger.info({ host: redisHost, port: redisPort }, '[Redis] Conexão TCP estabelecida.');
    });

    redisInstance.on('ready', () => {
      isConnected = true;
      logger.info('[Redis] Instância pronta para operações de cache e mensageria.');
    });

    redisInstance.on('error', (err) => {
      isConnected = false;
      logger.error({ err: err.message }, '[Redis] Falha ou desconexão:');
    });

    redisInstance.on('close', () => {
      isConnected = false;
      logger.warn('[Redis] Conexão encerrada.');
    });
  }

  return redisInstance;
}

/**
 * Inicializa a conexão com o Redis de forma assíncrona e tolerante a falhas.
 * Não bloqueia a inicialização do backend caso o Redis esteja temporariamente fora.
 */
export async function initRedis(): Promise<Redis | null> {
  if (isTest || isRedisExplicitlyDisabled) {
    logger.info('[Redis] Camada de cache Redis desativada pelo ambiente.');
    return null;
  }

  const client = getRedisClient();
  if (!client) return null;

  try {
    await client.connect();
    return client;
  } catch (error: any) {
    logger.warn({ err: error.message }, '[Redis] Inicialização com fallback: API operará normalmente sem cache distribuído.');
    return null;
  }
}

/**
 * Retorna se o cliente Redis está atualmente conectado e operacional.
 */
export function isRedisReady(): boolean {
  return isConnected && redisInstance !== null && redisInstance.status === 'ready';
}

/**
 * Encerra a conexão com o Redis de forma graciosa (shutdown hook).
 */
export async function closeRedis(): Promise<void> {
  if (redisInstance) {
    try {
      await redisInstance.quit();
    } catch {
      redisInstance.disconnect();
    } finally {
      redisInstance = null;
      isConnected = false;
    }
  }
}
