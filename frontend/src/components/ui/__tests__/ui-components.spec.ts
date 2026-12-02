import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import StatusBadge from '../StatusBadge.vue'
import PageHeader from '../PageHeader.vue'
import PageContainer from '../PageContainer.vue'
import FilterBar from '../FilterBar.vue'
import AppShell from '../AppShell.vue'

function mountComponent(component: any, props: Record<string, any> = {}, withRouter = false) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const Wrapper = defineComponent({
    components: { Target: component },
    setup() {
      return { props }
    },
    template: `<Target v-bind="props" />`,
  })

  const app = createApp(Wrapper)
  if (withRouter) {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
    })
    app.use(router)
  }
  app.mount(container)

  return {
    container,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('UI Base Components', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('StatusBadge resolve rótulo e paleta semântica corretamente', () => {
    const { container, unmount } = mountComponent(StatusBadge, {
      status: 'LIBERADO_PRODUCAO',
      dot: true,
    })

    expect(container.textContent).toContain('Liberado Produção')
    expect(container.innerHTML).toContain('bg-status-success-bg')
    unmount()
  })

  it('PageHeader renderiza título, subtítulo, breadcrumbs e badges', () => {
    const { container, unmount } = mountComponent(
      PageHeader,
      {
        title: 'Gestão de Ordens',
        subtitle: 'Subtítulo de teste',
        breadcrumbs: [{ label: 'Produção' }, { label: 'Ordens' }],
        badges: [{ label: 'Posto Ativo', status: 'ONLINE', dot: true }],
      },
      true,
    )

    expect(container.textContent).toContain('Gestão de Ordens')
    expect(container.textContent).toContain('Subtítulo de teste')
    expect(container.textContent).toContain('Produção')
    expect(container.textContent).toContain('Posto Ativo')
    unmount()
  })

  it('FilterBar aplica debounce de 400ms antes de emitir search', async () => {
    const onSearch = vi.fn()
    const onUpdate = vi.fn()

    const { container, unmount } = mountComponent(FilterBar, {
      modelValue: '',
      debounceMs: 400,
      'onUpdate:modelValue': onUpdate,
      onSearch,
    })

    const input = container.querySelector('input[type="search"]') as HTMLInputElement
    expect(input).toBeTruthy()

    input.value = 'OP-123'
    input.dispatchEvent(new Event('input'))
    await nextTick()

    expect(onUpdate).toHaveBeenCalledWith('OP-123')
    expect(onSearch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(399)
    expect(onSearch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onSearch).toHaveBeenCalledTimes(1)
    expect(onSearch).toHaveBeenCalledWith('OP-123')

    unmount()
  })

  it('AppShell oculta sidebar apenas em rotas fullscreen (login/sessão indisponível) e mantém sidebar visível na bipagem sem indicadores de planta/rede', async () => {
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

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'login', component: { template: '<div>LoginScreen</div>' }, meta: { layout: 'fullscreen' } },
        { path: '/sessao-indisponivel', name: 'sessao-indisponivel', component: { template: '<div>SessaoIndisponivelScreen</div>' }, meta: { layout: 'fullscreen' } },
        { path: '/dashboard/bipagem', name: 'bipagem', component: { template: '<div>BipagemScreen</div>' } },
        { path: '/dashboard/ordens', name: 'ordens', component: { template: '<div>OrdensScreen</div>' } },
      ],
    })

    await router.push('/')
    await router.isReady()

    const container = document.createElement('div')
    document.body.appendChild(container)

    const app = createApp(
      defineComponent({
        components: { AppShell },
        template: `<AppShell><RouterView /></AppShell>`,
      }),
    )
    app.use(router)
    app.mount(container)
    await nextTick()

    expect(container.textContent).toContain('LoginScreen')
    expect(container.querySelector('#main-sidebar')).toBeNull()
    expect(container.querySelector('.app-topbar')).toBeNull()

    await router.push('/sessao-indisponivel')
    await nextTick()
    expect(container.textContent).toContain('SessaoIndisponivelScreen')
    expect(container.querySelector('#main-sidebar')).toBeNull()

    await router.push('/dashboard/bipagem')
    await nextTick()
    expect(container.textContent).toContain('BipagemScreen')
    expect(container.querySelector('#main-sidebar')).not.toBeNull()
    expect(container.querySelector('.app-topbar')).toBeNull()
    expect(container.querySelector('[data-kiosk="true"]')).toBeNull()

    await router.push('/dashboard/ordens')
    await nextTick()
    expect(container.textContent).toContain('OrdensScreen')
    const sidebar = container.querySelector('#main-sidebar')
    expect(sidebar).not.toBeNull()
    expect(container.querySelector('.app-topbar')).toBeNull()
    expect(sidebar?.textContent).not.toContain('REDE ONLINE')
    expect(sidebar?.textContent).not.toContain('REDE OFFLINE')
    expect(sidebar?.textContent).not.toContain('Planta Padrão')
    expect(sidebar?.textContent).not.toContain('Todas as plantas')
    expect(sidebar?.querySelector('.search-input')?.className).toContain('pl-9')

    app.unmount()
    container.remove()
  })

  it('PageContainer renderiza classe page-container fluida e elemento semântico configurável', () => {
    const { container, unmount } = mountComponent(PageContainer, {
      as: 'section',
    })

    const el = container.querySelector('section.page-container')
    expect(el).toBeTruthy()
    unmount()
  })
})
