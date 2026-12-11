import type { Usuario } from '../entities/Usuario';

export interface UsuarioResumoDTO {
  id: string;
  nomeCompleto: string;
  usuario: string;
}

/**
 * Converte uma entidade ou objeto parcial de Usuário em um DTO seguro,
 * omitindo senhaHash, credenciais RFID/crachá e demais metadados sensíveis.
 */
export function toUsuarioResumoDTO(
  user?: Partial<Usuario> | null,
): UsuarioResumoDTO | null {
  if (!user || !user.id) {
    return null;
  }

  return {
    id: user.id,
    nomeCompleto: user.nomeCompleto ?? '',
    usuario: user.usuario ?? '',
  };
}

/**
 * Sanitiza os campos de operador (operadorEntrada / operadorSaida) de um rastreamento
 * antes de retornar em endpoints HTTP ou emitir em payloads WebSocket.
 */
export function sanitizeRastreamentoUsuarios<T extends Record<string, any>>(rastreamento: T): T;
export function sanitizeRastreamentoUsuarios<T>(rastreamento: T | null | undefined): T | null | undefined;
export function sanitizeRastreamentoUsuarios<T>(rastreamento: T | null | undefined): T | null | undefined {
  if (!rastreamento || typeof rastreamento !== 'object') {
    return rastreamento;
  }

  const clone: Record<string, any> = { ...(rastreamento as Record<string, any>) };
  if ('operadorEntrada' in clone) {
    clone.operadorEntrada = toUsuarioResumoDTO(clone.operadorEntrada);
  }
  if ('operadorSaida' in clone) {
    clone.operadorSaida = toUsuarioResumoDTO(clone.operadorSaida);
  }
  return clone as T;
}
