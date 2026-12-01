import type { Request } from 'express';
import { PERFIL_ADMIN_AUTOMACAO } from '../config/rbac.constants';

export const FORBIDDEN_PLANT_SCOPE_CODE = 'FORBIDDEN_PLANT_SCOPE';

export interface PlantaScopeUser {
  userId?: string;
  perfilId?: string;
  perfilNome?: string | null;
  plantaId?: string | null;
  planta_id?: string | null;
  usuario?: string | null;
}

export class PlantaScopeError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 403,
    public readonly code: string = FORBIDDEN_PLANT_SCOPE_CODE,
  ) {
    super(message);
    this.name = 'PlantaScopeError';
  }
}

function normalizePlantaId(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isAdminAutomacao(user?: PlantaScopeUser | null): boolean {
  return String(user?.perfilNome || '').trim().toUpperCase() === PERFIL_ADMIN_AUTOMACAO;
}

export function resolvePlantaScopeFromUser(
  user?: PlantaScopeUser | null,
  requestedPlantaId?: string | null,
): string | null {
  if (!user) {
    throw new PlantaScopeError('Usuário não autenticado.', 401, 'AUTH_UNAUTHENTICATED');
  }

  const userPlantaId = normalizePlantaId(user.plantaId ?? user.planta_id);

  if (isAdminAutomacao(user)) {
    return normalizePlantaId(requestedPlantaId) ?? userPlantaId ?? null;
  }

  if (!userPlantaId) {
    throw new PlantaScopeError(
      'Usuário sem planta de lotação associada.',
      403,
      FORBIDDEN_PLANT_SCOPE_CODE,
    );
  }

  // Para qualquer usuário comum, ignora qualquer plantaId enviado e força req.user.plantaId.
  return userPlantaId;
}

export function resolvePlantaScope(
  req: Pick<Request, 'user'>,
  requestedPlantaId?: string | null,
): string | null {
  return resolvePlantaScopeFromUser(req.user, requestedPlantaId);
}

export function assertPlantaAccess(
  reqOrUser: Pick<Request, 'user'> | PlantaScopeUser | null | undefined,
  resourcePlantaId: string | null | undefined,
  message?: string,
): void {
  const user: PlantaScopeUser | null | undefined =
    reqOrUser && typeof reqOrUser === 'object' && 'user' in reqOrUser
      ? (reqOrUser as Pick<Request, 'user'>).user
      : (reqOrUser as PlantaScopeUser | null | undefined);

  if (!user) {
    throw new PlantaScopeError('Usuário não autenticado.', 401, 'AUTH_UNAUTHENTICATED');
  }

  if (isAdminAutomacao(user)) {
    return;
  }

  const userPlantaId = normalizePlantaId(user.plantaId ?? user.planta_id);
  const targetPlantaId = normalizePlantaId(resourcePlantaId);

  if (!userPlantaId || !targetPlantaId || targetPlantaId !== userPlantaId) {
    throw new PlantaScopeError(
      message || 'Acesso negado: recurso pertence a outra unidade.',
      403,
      FORBIDDEN_PLANT_SCOPE_CODE,
    );
  }
}

export function assertPlantaScopeMatch(
  scopedPlantaId: string | null | undefined,
  resourcePlantaId: string | null | undefined,
  isGlobalAdmin = false,
  message?: string,
): void {
  if (isGlobalAdmin) {
    return;
  }

  const expectedPlantaId = normalizePlantaId(scopedPlantaId);
  const targetPlantaId = normalizePlantaId(resourcePlantaId);

  if (!expectedPlantaId || !targetPlantaId || targetPlantaId !== expectedPlantaId) {
    throw new PlantaScopeError(
      message || 'Acesso negado: recurso pertence a outra unidade.',
      403,
      FORBIDDEN_PLANT_SCOPE_CODE,
    );
  }
}
