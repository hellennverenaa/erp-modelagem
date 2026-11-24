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
})
