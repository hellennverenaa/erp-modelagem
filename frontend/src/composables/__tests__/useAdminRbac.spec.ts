import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { createApp, nextTick } from 'vue'
import { useAdminRbac } from '../useAdminRbac'

const { apiGetMock, apiPutMock, refreshCurrentUserMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPutMock: vi.fn(),
  refreshCurrentUserMock: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    put: apiPutMock,
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'usr-1', perfilId: 'perf-1', nomeCompleto: 'Admin', plantaId: 'p-1' } },
    isAdminAutomacao: { value: true },
    hasPermission: () => true,
    refreshCurrentUser: refreshCurrentUserMock,
  },
}))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
}))

vi.mock('../useConfirmModal', () => ({
  useConfirmModal: () => ({
    confirm: vi.fn().mockResolvedValue(true),
  }),
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('useAdminRbac - Lazy-load, Debounce e Refresh de Sessão', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null
  let rbac!: ReturnType<typeof useAdminRbac>

  beforeEach(() => {
    vi.useFakeTimers()
    apiGetMock.mockReset()
    apiPutMock.mockReset()
    refreshCurrentUserMock.mockClear()

    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/usuarios') return Promise.resolve({ data: [] })
      if (url === '/admin/perfis') return Promise.resolve({ data: [{ id: 'perf-1', nome: 'ADMIN', descricao: null, ativo: true }] })
      if (url === '/admin/setores') return Promise.resolve({ data: [] })
      if (url === '/admin/plantas') return Promise.resolve({ data: [] })
      if (url === '/admin/permissoes/catalogo') {
        return Promise.resolve({
          data: {
            screens: [{ routeName: 'ordens', routePath: '/dashboard/ordens', label: 'Ordens', viewPermission: 'TELA_GESTAO_ORDENS' }],
            globalActions: [],
            sectorActions: [],
          },
        })
      }
      if (url === '/admin/permissoes/perf-1') {
        return Promise.resolve({ data: [{ perfilId: 'perf-1', setorId: null, acao: 'TELA_GESTAO_ORDENS', permitido: false }] })
      }
      return Promise.resolve({ data: [] })
    })

    apiPutMock.mockResolvedValue({ data: [] })

    const Host = defineComponent({
      setup() {
        rbac = useAdminRbac()
        return () => null
      },
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(Host)
    app.mount(container)
  })

  afterEach(() => {
    vi.useRealTimers()
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('carrega apenas /admin/usuarios no mount inicial e carrega metadados/permissões ao trocar para aba Matriz', async () => {
    await flushPromises()
    const urlsMount = apiGetMock.mock.calls.map((c) => c[0])
    expect(urlsMount).toEqual(['/admin/usuarios'])

    await rbac.switchTab('permissoes')
    await flushPromises()

    const urlsAfterSwitch = apiGetMock.mock.calls.map((c) => c[0])
    expect(urlsAfterSwitch).toContain('/admin/perfis')
    expect(urlsAfterSwitch).toContain('/admin/permissoes/catalogo')
    expect(urlsAfterSwitch).toContain('/admin/permissoes/perf-1')
  })

  it('aplica debounce de 400ms e AbortController na busca de colaboradores', async () => {
    await flushPromises()
    apiGetMock.mockClear()

    rbac.filterText.value = 'ma'
    await nextTick()
    rbac.filterText.value = 'maria'
    await nextTick()

    expect(apiGetMock).not.toHaveBeenCalled()

    vi.advanceTimersByTime(400)
    await flushPromises()

    expect(apiGetMock).toHaveBeenCalledTimes(1)
    expect(apiGetMock).toHaveBeenCalledWith(
      '/admin/usuarios',
      expect.objectContaining({
        params: { q: 'maria' },
        signal: expect.any(AbortSignal),
      }),
    )
  })

  it('chama refreshCurrentUser(true) após salvar permissões do próprio perfil na Matriz', async () => {
    await flushPromises()
    await rbac.switchTab('permissoes')
    await flushPromises()

    rbac.togglePermission(null, 'TELA_GESTAO_ORDENS')
    await rbac.saveConfiguration()
    await flushPromises()

    expect(apiPutMock).toHaveBeenCalledTimes(1)
    expect(refreshCurrentUserMock).toHaveBeenCalledWith(true)
  })
})
