import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/database';
import { getRedisClient, isRedisReady } from '../config/redis';
import { Usuario } from '../entities/Usuario';
import { Planta } from '../entities/Planta';
import { isMultiPlantaAdmin } from './planta-scope';

// ═══════════════════════════════════════════════════════════════════════════
// Middleware de Autenticação JWT — Integração com dass_auth_service
// ═══════════════════════════════════════════════════════════════════════════
// Regra Inegociável: O JWT_SECRET é compartilhado com o dass_auth_service
// (porta 2399) para validar tokens emitidos pelo serviço legado.
// Conforme Seção 10.2 do implementation_plan_4.md

// ═══ Interface do Payload JWT ═══
export interface JwtPayload {
  userId: string;         // UUID do usuario ou ID legado do Unix
  perfilId: string;       // UUID do perfil (RBAC) do banco de dados local
  perfilNome: string;     // Ex: 'REVISORA', 'COORDENADOR_SETOR'
  plantaId: string;       // UUID da planta de lotação (ou contexto efetivo)
  planta_id?: string;     // UUID da planta (contexto multi-tenant Shared Database)
  plantaLotacaoId?: string;
  plantaContextoHeader?: string;
  acessoMultiPlanta?: boolean;
  setorId?: string;       // UUID do setor (opcional)
  nomeCompleto: string;   // Nome para exibição
  usuario?: string;       // Nome de usuário Unix (opcional)
  username?: string;      // Nome de usuário Unix (opcional)
  iss: string;            // 'erp-modelagem' ou 'dass-auth'
  aud: string;            // 'erp-modelagem-users'
  exp: number;            // Expiração
  iat: number;            // Emissão
}

// ═══ Extensão da interface Request do Express ═══
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

// ═══ Validação de Variável de Ambiente Crítica ═══
const JWT_SECRET: string = process.env.JWT_SECRET || '';
if (!JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET não definido nas variáveis de ambiente.');
}

const AUTH_USER_CACHE_TTL_SECONDS = 45;
const AUTH_USER_CACHE_PREFIX = 'auth:user:';

export async function invalidarCacheUsuarioAutenticacao(username?: string): Promise<void> {
  if (!isRedisReady()) return;
  const client = getRedisClient();
  if (!client) return;
  try {
    if (username) {
      await client.del(`${AUTH_USER_CACHE_PREFIX}${username.trim().toLowerCase()}`);
      return;
    }
    const stream = client.scanStream({ match: `${AUTH_USER_CACHE_PREFIX}*`, count: 100 });
    await new Promise<void>((resolve, reject) => {
      stream.on('data', (keys: string[]) => {
        if (!keys.length) return;
        stream.pause();
        void client.del(...keys).finally(() => stream.resume());
      });
      stream.on('end', resolve);
      stream.on('error', reject);
    });
  } catch { /* Cache é descartável; a expiração curta limita dados obsoletos. */ }
}

export async function verificaToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

  if (!token) {
    res.status(401).json({
      error: 'Token de acesso obrigatório.',
      code: 'AUTH_TOKEN_REQUIRED',
    });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { clockTolerance: 120 }) as unknown as JwtPayload;

    // Obtém o nome de usuário (username/usuario) a partir do token legando (Unix)
    const username = String(
      decoded.usuario || decoded.username || decoded.userId || ''
    ).trim().toLowerCase();
    if (!username) {
      res.status(401).json({
        error: 'Identificador de usuário inválido no token.',
        code: 'AUTH_IDENTIFIER_INVALID',
      });
      return;
    }

    const cacheKey = `${AUTH_USER_CACHE_PREFIX}${username}`;
    const client = isRedisReady() ? getRedisClient() : null;
    let userLocal: Usuario | null = null;
    if (client) {
      try {
        const cached = await client.get(cacheKey);
        if (cached) userLocal = JSON.parse(cached) as Usuario;
      } catch { /* Continua com lookup no banco se Redis falhar. */ }
    }
    if (!userLocal) {
      userLocal = await AppDataSource.getRepository(Usuario).findOne({
        where: { usuario: username },
        relations: { perfil: true },
      });
      if (userLocal && client) {
        try { await client.set(cacheKey, JSON.stringify(userLocal), 'EX', AUTH_USER_CACHE_TTL_SECONDS); } catch { /* Cache opcional. */ }
      }
    }

    if (!userLocal) {
      res.status(401).json({
        error: 'Usuário não sincronizado no banco de dados local.',
        code: 'AUTH_USER_NOT_FOUND',
      });
      return;
    }

    if (!userLocal.ativo) {
      res.status(403).json({
        error: 'Usuário inativo.',
        code: 'AUTH_USER_INACTIVE',
      });
      return;
    }

    if (!userLocal.perfil || !userLocal.perfil.ativo) {
      res.status(403).json({
        error: 'O perfil de acesso deste usuário está inativo.',
        code: 'AUTH_PROFILE_INACTIVE',
      });
      return;
    }

    if (!userLocal.plantaId || !String(userLocal.plantaId).trim()) {
      res.status(403).json({
        error: 'Usuário sem planta de lotação associada.',
        code: 'FORBIDDEN_PLANT_SCOPE',
      });
      return;
    }

    const perfilNomeEfetivo = userLocal.perfil?.nome || decoded.perfilNome || '';
    const ehMultiPlanta = isMultiPlantaAdmin({
      perfilNome: perfilNomeEfetivo,
    });

    const rawHeaderPlanta = req.headers['x-planta-id'];
    const headerPlantaId = (Array.isArray(rawHeaderPlanta) ? rawHeaderPlanta[0] : rawHeaderPlanta)?.trim() || '';

    let effectivePlantaId = userLocal.plantaId;
    let plantaContextoHeader: string | undefined;

    if (headerPlantaId && headerPlantaId !== userLocal.plantaId && ehMultiPlanta) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(headerPlantaId)) {
        res.status(400).json({
          error: 'Cabeçalho x-planta-id inválido.',
          code: 'PLANTA_ID_INVALID',
        });
        return;
      }

      const plantaSolicitada = await AppDataSource.getRepository(Planta).findOne({
        where: { id: headerPlantaId, ativo: true },
        select: { id: true, ativo: true },
      });

      if (!plantaSolicitada) {
        res.status(403).json({
          error: 'A unidade solicitada não existe ou está inativa.',
          code: 'PLANTA_INATIVA_OU_INEXISTENTE',
        });
        return;
      }

      effectivePlantaId = plantaSolicitada.id;
      plantaContextoHeader = plantaSolicitada.id;
    }

    // Injeta as claims locais corretas (UUID do PostgreSQL) sobre o payload legado do Unix
    req.user = {
      ...decoded,
      userId: userLocal.id,
      usuario: userLocal.usuario,
      perfilId: userLocal.perfilId,
      perfilNome: perfilNomeEfetivo,
      plantaId: effectivePlantaId,
      planta_id: effectivePlantaId,
      plantaLotacaoId: userLocal.plantaId,
      plantaContextoHeader,
      acessoMultiPlanta: ehMultiPlanta,
      setorId: userLocal.setorId || undefined,
      nomeCompleto: userLocal.nomeCompleto,
    };

    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        error: 'Token expirado. Utilize o refresh token.',
        code: 'AUTH_TOKEN_EXPIRED',
      });
      return;
    }

    if (err instanceof jwt.JsonWebTokenError) {
      res.status(403).json({
        error: 'Token inválido.',
        code: 'AUTH_TOKEN_INVALID',
      });
      return;
    }

    res.status(500).json({
      error: 'Erro interno na verificação do token.',
      code: 'AUTH_INTERNAL_ERROR',
    });
  }
}
