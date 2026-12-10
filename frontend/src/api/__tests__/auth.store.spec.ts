import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  apiGetMock,
  clearStoredAuthMock,
  isTransientMock,
  revokeRemoteSessionMock,
  storeAccessTokenMock,
} = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  clearStoredAuthMock: vi.fn(),
  isTransientMock: vi.fn(),
  revokeRemoteSessionMock: vi.fn().mockResolvedValue(undefined),
  storeAccessTokenMock: vi.fn(),
}))

vi.mock('../axios', () => ({
  default: {
    get: apiGetMock,
  },
  PLANTA_STORAGE_KEY: 'erp_planta_id',
  getSelectedPlantaId: () => localStorage.getItem('erp_planta_id')?.trim() || null,
  setSelectedPlantaId: (plantaId: string | null) => {
    const normalized = plantaId?.trim() || ''
    if (normalized) localStorage.setItem('erp_planta_id', normalized)
    else localStorage.removeItem('erp_planta_id')
  },
  clearStoredAuth: clearStoredAuthMock,
  isTransientApiFailure: isTransientMock,
  revokeRemoteSession: revokeRemoteSessionMock,
  storeAccessToken: storeAccessTokenMock,
}))

describe('authStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-24T12:00:00.000Z'))
    vi.clearAllMocks()
    localStorage.clear()
    vi.resetModules()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('inicializa retrySessionEndpointAfter com Date.now() + 30s após login evitando GET /auth/me redundante', async () => {
    const { authStore } = await import('../auth.store')

    authStore.login('jwt-token-123', {
      id: 'usr-1',
      nomeCompleto: 'Operador Teste',
      usuario: 'op.teste',
      permissoes: { EDITAR_TELA_BIPAGEM: true },
    })

    expect(storeAccessTokenMock).toHaveBeenCalledWith('jwt-token-123')

    // Chamada imediata e dentro da janela de 30s não devem consultar /auth/me
    await authStore.refreshCurrentUser()
    vi.advanceTimersByTime(29_999)
    await authStore.refreshCurrentUser()

    expect(apiGetMock).not.toHaveBeenCalled()
  })

  it('consulta GET /auth/me após expirar o intervalo de 30s e renova a janela de throttle', async () => {
    const { authStore } = await import('../auth.store')

    authStore.login('jwt-token-123', {
      id: 'usr-1',
      nomeCompleto: 'Operador Teste',
      usuario: 'op.teste',
    })

    apiGetMock.mockResolvedValueOnce({
      data: {
        id: 'usr-1',
        nomeCompleto: 'Operador Atualizado',
        usuario: 'op.teste',
      },
    })

    vi.advanceTimersByTime(30_000)
    await authStore.refreshCurrentUser()

    expect(apiGetMock).toHaveBeenCalledTimes(1)
    expect(apiGetMock).toHaveBeenCalledWith('/auth/me')
    expect(authStore.user.value?.nomeCompleto).toBe('Operador Atualizado')

    // Nova chamada imediata respeita a janela renovada de 30s
    await authStore.refreshCurrentUser()
    expect(apiGetMock).toHaveBeenCalledTimes(1)
  })

  it('refreshCurrentUser(true) ignora o throttle de 30s e consulta GET /auth/me imediatamente', async () => {
    const { authStore } = await import('../auth.store')

    authStore.login('jwt-token-123', {
      id: 'usr-1',
      nomeCompleto: 'Operador Teste',
      usuario: 'op.teste',
      permissoes: { TELA_BIPAGEM: true },
    })

    apiGetMock.mockResolvedValueOnce({
      data: {
        id: 'usr-1',
        nomeCompleto: 'Operador Teste',
        usuario: 'op.teste',
        permissoes: { TELA_BIPAGEM: true, TELA_GESTAO_ORDENS: true },
      },
    })

    await authStore.refreshCurrentUser(true)

    expect(apiGetMock).toHaveBeenCalledTimes(1)
    expect(apiGetMock).toHaveBeenCalledWith('/auth/me')
    expect(authStore.hasPermission('TELA_GESTAO_ORDENS')).toBe(true)
  })

  it('reseta sessão e limpa tokens no logout()', async () => {
    const { authStore } = await import('../auth.store')

    authStore.login('jwt-token-123', {
      id: 'usr-1',
      nomeCompleto: 'Operador Teste',
      usuario: 'op.teste',
    })

    authStore.logout()

    expect(revokeRemoteSessionMock).toHaveBeenCalledTimes(1)
    expect(clearStoredAuthMock).toHaveBeenCalledTimes(1)
  })

  it('permite troca de planta para ADMIN_AUTOMACAO (independente do username), persiste em erp_planta_id e incrementa plantaSwitchVersion', async () => {
    const { authStore } = await import('../auth.store')

    authStore.login('jwt-token-123', {
      id: 'usr-admin',
      nomeCompleto: 'Novo Admin',
      usuario: 'novo.admin',
      perfilNome: 'ADMIN_AUTOMACAO',
      acessoMultiPlanta: true,
      plantaId: 'planta-1',
    })

    expect(authStore.isAdminAutomacao.value).toBe(true)
    expect(authStore.isMultiPlanta.value).toBe(true)
    expect(authStore.plantaAtivaId.value).toBe('planta-1')
    expect(localStorage.getItem('erp_planta_id')).toBe('planta-1')
    const initialVersion = authStore.plantaSwitchVersion.value

    authStore.setPlantaAtiva('planta-2')

    expect(localStorage.getItem('erp_planta_id')).toBe('planta-2')
    expect(authStore.plantaAtivaId.value).toBe('planta-2')
    expect(authStore.plantaSwitchVersion.value).toBe(initialVersion + 1)
  })

  it('ignora troca de planta para ADMIN_GLOBAL e usuário comum (multi-planta exclusivo de ADMIN_AUTOMACAO)', async () => {
    const { authStore } = await import('../auth.store')

    authStore.login('jwt-token-123', {
      id: 'usr-global',
      nomeCompleto: 'Admin Global',
      usuario: 'admin.global',
      perfilNome: 'ADMIN_GLOBAL',
      acessoMultiPlanta: false,
      plantaId: 'planta-1',
    })

    expect(authStore.isAdminAutomacao.value).toBe(false)
    expect(authStore.isMultiPlanta.value).toBe(false)
    authStore.setPlantaAtiva('planta-2')
    expect(localStorage.getItem('erp_planta_id')).toBeNull()
    expect(authStore.plantaAtivaId.value).toBe('planta-1')

    authStore.login('jwt-token-123', {
      id: 'usr-op',
      nomeCompleto: 'Operador Comum',
      usuario: 'op.comum',
      perfilNome: 'OPERADOR',
      plantaId: 'planta-1',
    })

    expect(authStore.isMultiPlanta.value).toBe(false)
    authStore.setPlantaAtiva('planta-2')

    expect(localStorage.getItem('erp_planta_id')).toBeNull()
    expect(authStore.plantaAtivaId.value).toBe('planta-1')
  })

  it('envia header x-planta-id no interceptor do Axios quando erp_planta_id está definido e respeita skipPlantaContext', async () => {
    const actualAxios = await vi.importActual<typeof import('../axios')>('../axios')
    actualAxios.setSelectedPlantaId('planta-ita')

    const handlers = (actualAxios.default.interceptors.request as any).handlers
    const requestHandler = handlers[0].fulfilled

    const configNormal = await requestHandler({ headers: {} })
    expect(configNormal.headers['x-planta-id']).toBe('planta-ita')

    const configGlobal = await requestHandler({ headers: {}, skipPlantaContext: true })
    expect(configGlobal.headers['x-planta-id']).toBeUndefined()
  })
})
