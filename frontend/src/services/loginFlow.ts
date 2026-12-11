/**
 * Regras puras compartilhadas pela tela de login multi-unidade e por seus testes.
 *
 * A unidade SEST é a única exceção legada: ela autentica no Portal Unix.
 * Todas as demais unidades utilizam o DASS Identidades.
 */

export const LEGACY_UNIT_CODE = 'SEST'
export const HIDDEN_UNIT_CODES = new Set(['IVT'])
export const DEFAULT_PORTAL_UNIX_URL = 'http://10.100.1.43/unix/'
export const DEFAULT_DASS_IDENTITIES_URL = 'http://10.100.1.43/identities/'

export interface LoginUnitOption {
  id?: string
  codigo: string
  nome: string
}

export interface LoginPresentation {
  legacy: boolean
  issuer: 'Portal Unix' | 'DASS Identidades'
  usernameLabel: string
  usernamePlaceholder: string
  cardDescription: string
  registrationUrl: string
  recoveryUrl: string
}

export function normalizeUnitCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase()
}

export function isLegacyUnit(unitCode: unknown): boolean {
  const normalized = normalizeUnitCode(unitCode)
  return !normalized || normalized === LEGACY_UNIT_CODE
}

function withQuery(baseUrl: string | undefined, path: string, unitCode: unknown): string {
  const base = String(baseUrl || DEFAULT_DASS_IDENTITIES_URL).trim().replace(/\/+$/, '')
  const query = new URLSearchParams({ unidade: normalizeUnitCode(unitCode) }).toString()
  return `${base}${path}?${query}`
}

export function buildRegistrationUrl(baseUrl: string | undefined, unitCode: unknown): string {
  return withQuery(baseUrl, '/register', unitCode)
}

export function buildRecoveryUrl(baseUrl: string | undefined, unitCode: unknown): string {
  return withQuery(baseUrl, '/recover', unitCode)
}

export function getLoginPresentation(
  unitCode: unknown,
  urls: { portalUnixUrl?: string; dassIdentitiesUrl?: string } = {},
): LoginPresentation {
  const legacy = isLegacyUnit(unitCode)
  const portalUnixUrl = String(urls.portalUnixUrl || DEFAULT_PORTAL_UNIX_URL).trim()
  const dassIdentitiesUrl = String(urls.dassIdentitiesUrl || DEFAULT_DASS_IDENTITIES_URL).trim()

  return {
    legacy,
    issuer: legacy ? 'Portal Unix' : 'DASS Identidades',
    usernameLabel: legacy ? 'Usuário Unix' : 'Usuário',
    usernamePlaceholder: legacy ? 'Ex: hellen.magalhaes' : 'Ex: nome.usuario',
    cardDescription: legacy
      ? 'Insira suas credenciais do Portal Unix para acessar o ERP Modelagem.'
      : 'Insira suas credenciais do DASS Identidades para acessar o ERP Modelagem.',
    registrationUrl: legacy ? portalUnixUrl : buildRegistrationUrl(dassIdentitiesUrl, unitCode),
    recoveryUrl: legacy ? portalUnixUrl : buildRecoveryUrl(dassIdentitiesUrl, unitCode),
  }
}

export function externalLoginMessage(code?: string | null): string | null {
  switch (code) {
    case 'REGISTRATION_PENDING':
      return 'Seu cadastro está aguardando aprovação no DASS Identidades.'
    case 'REGISTRATION_REJECTED':
      return 'Seu cadastro foi rejeitado no DASS Identidades. Consulte o portal para mais informações.'
    case 'PASSWORD_CHANGE_REQUIRED':
      return 'Sua senha temporária precisa ser alterada no DASS Identidades antes do acesso.'
    default:
      return null
  }
}
