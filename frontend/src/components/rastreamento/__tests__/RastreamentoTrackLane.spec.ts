import { afterEach, describe, expect, it } from 'vitest'
import { createApp, defineComponent, nextTick, ref } from 'vue'
import RastreamentoTrackLane from '../RastreamentoTrackLane.vue'
import type { NodeTrackItem } from '../../../composables/useRastreamentoTv'

function makeNodes(count: number): NodeTrackItem[] {
  return Array.from({ length: count }, (_, idx) => {
    const ordem = idx + 1
    const isLast = ordem === count
    return {
      key: `node-${ordem}`,
      setorId: `setor-${ordem}`,
      nome: `Setor ${ordem}`,
      dataEntrada: `2026-11-30T0${Math.min(ordem, 9)}:00:00.000Z`,
      dataSaida: isLast ? null : `2026-11-30T0${Math.min(ordem, 9)}:30:00.000Z`,
      status: isLast ? 'EM_PROCESSO' : 'CONCLUIDO',
      ordem,
      tempoPermanenciaMin: isLast ? null : 30,
      slaAlvoMin: 60,
    }
  })
}

describe('RastreamentoTrackLane', () => {
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
  })

  function mountLane(initialExpanded = false, count = 6) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const expanded = ref(initialExpanded)
    const nodes = ref(makeNodes(count))
    let toggleCalls = 0
    let auditedNode: NodeTrackItem | null = null

    const Wrapper = defineComponent({
      components: { RastreamentoTrackLane },
      setup() {
        return {
          expanded,
          nodes,
          onToggle: () => {
            toggleCalls += 1
            expanded.value = !expanded.value
          },
          onAudit: (node: NodeTrackItem) => {
            auditedNode = node
          },
          getElapsedTimeInfo: () => ({ text: '15min 0s', isOverdue: false, totalMins: 15 }),
        }
      },
      template: `
        <RastreamentoTrackLane
          title="Trilha 2 — Lote Principal"
          variant="primary"
          :nodes="nodes"
          :expanded="expanded"
          :get-elapsed-time-info="getElapsedTimeInfo"
          @toggle-expand="onToggle"
          @open-audit="onAudit"
        />
      `,
    })

    const app = createApp(Wrapper)
    app.mount(container)

    cleanup = () => {
      app.unmount()
      container.remove()
    }

    return {
      container,
      expanded,
      getToggleCalls: () => toggleCalls,
      getAuditedNode: () => auditedNode,
    }
  }

  it('recolhe etapas concluídas antigas quando há mais de 4 cards e expande ao clicar', async () => {
    const { container, getToggleCalls } = mountLane(false, 6)

    const toggleBtn = container.querySelector('[data-testid="track-history-toggle"]') as HTMLButtonElement
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn.textContent).toContain('+ 2 etapas concluídas')
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')

    const cardsBefore = container.querySelectorAll('article')
    expect(cardsBefore).toHaveLength(4)
    expect(container.textContent).not.toContain('Setor 1')
    expect(container.textContent).not.toContain('Setor 2')
    expect(container.textContent).toContain('Setor 3')
    expect(container.textContent).toContain('Setor 6')

    toggleBtn.click()
    await nextTick()

    expect(getToggleCalls()).toBe(1)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(toggleBtn.textContent).toContain('Ocultar 2 etapas concluídas')
    expect(container.querySelectorAll('article')).toHaveLength(6)
    expect(container.textContent).toContain('Setor 1')
    expect(container.textContent).toContain('Setor 2')
  })

  it('renderiza conectores horizontais entre os cards com geometria industrial sem rounded-full, SVG diagonal, cores pastéis nem font-mono', () => {
    const { container } = mountLane(false, 6)

    const connectors = container.querySelectorAll('[data-testid="track-step-connector"]')
    // 1 conector entre o botão de histórico recolhido e o 1º card visível + 3 conectores entre os 4 cards visíveis
    expect(connectors).toHaveLength(4)

    const pathSvgs = Array.from(container.querySelectorAll('svg')).filter(
      (svg) => !svg.classList.contains('lucide')
    )
    expect(pathSvgs).toHaveLength(0)
    expect(container.innerHTML).not.toContain('rounded-full')
    expect(container.innerHTML).not.toContain('font-mono')
    expect(container.innerHTML).not.toContain('bg-emerald-')
    expect(container.innerHTML).not.toContain('bg-amber-')
    expect(container.innerHTML).not.toContain('text-emerald-')
    expect(container.innerHTML).not.toContain('text-amber-')
    expect(container.innerHTML).not.toContain('animate-ping')
  })
})
