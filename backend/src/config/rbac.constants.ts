export const PERFIL_ADMIN_AUTOMACAO = 'ADMIN_AUTOMACAO';
export const PERFIL_ADMIN_GLOBAL = 'ADMIN_GLOBAL';

/**
 * Lista nominal usada EXCLUSIVAMENTE para seed/bootstrap inicial (migrations e primeiro provisionamento).
 * PROIBIDO usar esta lista em runtime para checagem de autorização — a fonte da verdade é o perfil no banco.
 */
export const USUARIOS_ADMIN_AUTOMACAO = new Set([
  'hellen.magalhaes',
  'jose.falcao',
  'leone.santana',
]);

export function ehPerfilAdminAutomacao(perfilNome?: string | null): boolean {
  return String(perfilNome || '').trim().toUpperCase() === PERFIL_ADMIN_AUTOMACAO;
}
