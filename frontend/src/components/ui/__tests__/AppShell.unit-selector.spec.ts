import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AppShell from '../AppShell.vue'
import { authStore } from '../../../api/auth.store'
import { configStore } from '../../../api/config.store'
import api from '../../../api/axios'

vi.mock('../../../api/axios', async () => {
  const actual = await vi.importActual<typeof import('../../../api/axios')>('../../../api/axios')
  return {
    ...actual,
    default: {
      ...actual.default,
      get: vi.fn(),
      post: vi.fn(),
    },
  }
})

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}

async function mountShell() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/dashboard/ordens', name: 'ordens', component: { template: '<div>Ordens</div>' } },
    ],
  })

  await router.push('/dashboard/ordens')
  await router.isReady()

  const container = document.createElement('div')
  document.body.appendChild(container)

  const app = createApp(
    defineComponent({
      components: { AppShell },
      template: '<AppShell><RouterView /></AppShell>',
    }),
  )
  app.use(router)
  app.mount(container)
  await flushPromises()

  return {
    container,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('AppShell — Seletor Automático de Unidade na Sidebar', () => {
  beforeEach(() => {
    localStorage.clear()
    configStore.invalidateAll(true)
    vi.clearAllMocks()

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    configStore.invalidateAll(true)
  })

  it('oculta o seletor quando há apenas 1 planta ativa, mesmo para ADMIN_AUTOMACAO', async () => {
    authStore.login('token-123', {
      id: 'u1',
      nomeCompleto: 'Admin Automação',
      usuario: 'admin.auto',
      perfilNome: 'ADMIN_AUTOMACAO',
      acessoMultiPlanta: true,
      plantaId: 'planta-1',
    })

    vi.mocked(api.get).mockResolvedValueOnce({
      data: [{ id: 'planta-1', nome: 'Santo Estêvão', ativo: true }],
    })

    const { container, unmount } = await mountShell()

    expect(container.querySelector('[data-testid="sidebar-unit-selector"]')).toBeNull()
    unmount()
  })

  it('oculta o seletor quando há 2+ plantas ativas mas o usuário é ADMIN_GLOBAL ou comum', async () => {
    authStore.login('token-123', {
      id: 'u2',
      nomeCompleto: 'Admin Global',
      usuario: 'admin.global',
      perfilNome: 'ADMIN_GLOBAL',
      acessoMultiPlanta: false,
      plantaId: 'planta-1',
    })
    configStore.setPlantasCache([
      { id: 'planta-1', nome: 'Santo Estêvão', ativo: true },
      { id: 'planta-2', nome: 'Itabuna', ativo: true },
    ])

    const { container, unmount } = await mountShell()

    expect(container.querySelector('[data-testid="sidebar-unit-selector"]')).toBeNull()
    unmount()
  })

  it('exibe o seletor automaticamente para ADMIN_AUTOMACAO com 2+ plantas ativas e permite trocar a unidade ativa', async () => {
    authStore.login('token-123', {
      id: 'u1',
      nomeCompleto: 'Admin Automação',
      usuario: 'novo.admin',
      perfilNome: 'ADMIN_AUTOMACAO',
      acessoMultiPlanta: true,
      plantaId: 'planta-1',
    })

    vi.mocked(api.get).mockResolvedValueOnce({
      data: [
        { id: 'planta-1', nome: 'Santo Estêvão', cidade: 'Santo Estêvão', estado: 'BA', ativo: true },
        { id: 'planta-2', nome: 'Itabuna', cidade: 'Itabuna', estado: 'BA', ativo: true },
      ],
    })

    const { container, unmount } = await mountShell()

    const selectorBtn = container.querySelector('[data-testid="sidebar-unit-selector"]') as HTMLButtonElement | null
    expect(selectorBtn).not.toBeNull()
    expect(selectorBtn?.textContent).toContain('Unidade: Santo Estêvão')

    selectorBtn?.click()
    await nextTick()

    const modalTitle = document.body.querySelector('#unit-modal-title')
    expect(modalTitle?.textContent).toContain('Trocar Unidade')

    const buttons = Array.from(document.body.querySelectorAll('button'))
    const itabunaBtn = buttons.find((btn) => btn.textContent?.includes('Itabuna'))
    expect(itabunaBtn).toBeTruthy()
    itabunaBtn?.click()
    await nextTick()

    expect(authStore.plantaAtivaId.value).toBe('planta-2')
    expect(localStorage.getItem('erp_planta_id')).toBe('planta-2')
    expect(selectorBtn?.textContent).toContain('Unidade: Itabuna')
    expect(document.body.querySelector('#unit-modal-title')).toBeNull()

    unmount()
  })

  it('separa visibilidade de /dashboard/rbac e /dashboard/configuracoes na sidebar', async () => {
    authStore.login('token-123', {
      id: 'u-config',
      nomeCompleto: 'Gestor Config',
      usuario: 'gestor.config',
      perfilNome: 'GESTOR_CONFIG',
      plantaId: 'planta-1',
      permissoes: { ADMINISTRAR_CONFIGURACOES: true },
    })

    const mountedConfig = await mountShell()
    const linksConfig = Array.from(mountedConfig.container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href'),
    )
    expect(linksConfig).toContain('/dashboard/configuracoes')
    expect(linksConfig).not.toContain('/dashboard/rbac')
    mountedConfig.unmount()

    authStore.login('token-123', {
      id: 'u-rbac',
      nomeCompleto: 'Gestor RBAC',
      usuario: 'gestor.rbac',
      perfilNome: 'GESTOR_RBAC',
      plantaId: 'planta-1',
      permissoes: { TELA_GESTAO_RBAC: true },
    })

    const mountedRbac = await mountShell()
    const linksRbac = Array.from(mountedRbac.container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href'),
    )
    expect(linksRbac).toContain('/dashboard/rbac')
    expect(linksRbac).not.toContain('/dashboard/configuracoes')
    mountedRbac.unmount()
  })
})
