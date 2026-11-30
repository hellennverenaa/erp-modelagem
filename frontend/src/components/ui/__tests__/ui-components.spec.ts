import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import StatusBadge from '../StatusBadge.vue'
import PageHeader from '../PageHeader.vue'
import FilterBar from '../FilterBar.vue'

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
})
