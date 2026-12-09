import { describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent } from 'vue'
import DashboardDetailModal from '../DashboardDetailModal.vue'
import type { DashboardDetailModalPayload } from '../../types/dashboardGerencial'

function mountModal(payload: DashboardDetailModalPayload | null, handlers: Record<string, any> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const Wrapper = defineComponent({
    components: { DashboardDetailModal },
    setup() {
      return { payload, handlers }
    },
    template: `
      <DashboardDetailModal
        :payload="payload"
        @fechar="handlers.onFechar?.()"
        @abrir-galeria="handlers.onAbrirGaleria?.($event)"
        @ir-para-ordem="handlers.onIrParaOrdem?.($event)"
      />
    `,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    container,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('DashboardDetailModal', () => {
  it('renderiza detalhes da ocorrência com OP, SLA, fotos e navegação para Gestão de Ordens', () => {
    const onFechar = vi.fn()
    const onAbrirGaleria = vi.fn()
    const onIrParaOrdem = vi.fn()

    const { container, unmount } = mountModal(
      {
        tipo: 'ocorrencia',
        ocorrencia: {
          id: 'oc-1',
          ordemId: 'ord-1',
          ordemCodigo: 'OP-900',
          modeloNome: 'Sneaker Pro',
          marcaNome: 'Fila',
          titulo: 'Atraso de material',
          descricao: 'Falta de palmilha na linha 1',
          tipoOcorrencia: 'FALTA_MATERIAL',
          gravidade: 'CRITICA',
          status: 'ABERTA',
          dataOcorrencia: '2026-12-02T14:30:00Z',
          criadoEm: '2026-12-02T14:30:00Z',
          setorId: 's-1',
          setor: 'Montagem',
          setorNome: 'Montagem',
          plantaId: 'p-1',
          planta: 'Planta Sul',
          reportadoPor: 'Maria',
          responsavelNome: 'Maria',
          interrompeSla: true,
          pecasAfetadas: [{ id: 'p-1', numero: '010', nome: 'PALMILHA' }],
          totalFotos: 1,
          fotos: ['uploads/foto1.jpg'],
          anexos: ['uploads/foto1.jpg'],
        },
      },
      { onFechar, onAbrirGaleria, onIrParaOrdem },
    )

    expect(container.textContent).toContain('Saúde Operacional · Ocorrência')
    expect(container.textContent).toContain('OP-900')
    expect(container.textContent).toContain('Sneaker Pro')
    expect(container.textContent).toContain('SLA Pausado')
    expect(container.textContent).toContain('010 - PALMILHA')

    const buttons = Array.from(container.querySelectorAll('button'))
    const btnFotos = buttons.find((b) => b.textContent?.includes('Visualizar Fotos'))
    const btnVerOp = buttons.find((b) => b.textContent?.includes('Ver OP OP-900'))
    const btnFechar = buttons.find((b) => b.textContent?.trim() === 'Fechar')

    expect(btnFechar?.className).toContain('bg-[#2563eb]')

    btnFotos?.click()
    expect(onAbrirGaleria).toHaveBeenCalledWith(['uploads/foto1.jpg'])

    btnVerOp?.click()
    expect(onIrParaOrdem).toHaveBeenCalledWith({ ordemId: 'ord-1', ordemCodigo: 'OP-900' })

    btnFechar?.click()
    expect(onFechar).toHaveBeenCalled()

    unmount()
  })

  it('renderiza tabela de WIP Total e emite ir-para-ordem ao clicar em Ver OP', () => {
    const onIrParaOrdem = vi.fn()
    const { container, unmount } = mountModal(
      {
        tipo: 'wip',
        totalOrdensAtivas: 1,
        ordens: [
          {
            ordemId: 'ord-2',
            ordemCodigo: 'OP-202',
            modeloNome: 'Trail X',
            marcaNome: 'Nike',
            tipoLote: 'CAIXA_TESTE',
            setorAtual: 'Corte',
            status: 'EM_CORTE',
            dataInicio: '2026-12-01T08:00:00Z',
          },
        ],
      },
      { onIrParaOrdem },
    )

    expect(container.textContent).toContain('WIP Total · Ordens Ativas')
    expect(container.textContent).toContain('OP-202')
    expect(container.textContent).toContain('Trail X')
    expect(container.textContent).toContain('Caixa Teste')
    expect(container.textContent).toContain('Corte')

    const btnVerOp = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Ver OP'))
    btnVerOp?.click()
    expect(onIrParaOrdem).toHaveBeenCalledWith({ ordemId: 'ord-2', ordemCodigo: 'OP-202' })

    unmount()
  })
})
