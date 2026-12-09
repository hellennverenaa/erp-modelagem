import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, reactive } from 'vue'
import BipagemOcorrenciaModal, {
  type OcorrenciaFormModel,
  type PecaOcorrenciaOption,
} from '../BipagemOcorrenciaModal.vue'

function mountModal(overrides: Record<string, unknown> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const form = reactive<OcorrenciaFormModel>({
    ordemTesteId: 'ord-1',
    setorId: 'set-1',
    titulo: '',
    descricao: '',
    tipoOcorrencia: 'GARGALO_MAQUINA',
    gravidade: 'MEDIA',
    interrompeSla: false,
    pecasAfetadasIds: [],
  })

  const state = reactive({
    show: true,
    loadingOcorrencia: false,
    ordemCodigoBarras: 'OP-2026-001',
    setorNome: 'Corte Balancim',
    podeInterromperSla: true,
    fotoPreview: null as string | null,
    loadingPecas: false,
    filtradoPorSetorCorte: true,
    errorMessage: null as string | null,
    pecasDisponiveis: [
      { id: 'p-1', numero: '010', nome: 'GÁSPEA', setorCorteLabel: 'Balancim' },
      { id: 'p-2', numero: '020', nome: 'LINGUETA', setorCorteLabel: 'Balancim' },
      { id: 'p-3', numero: '030', nome: 'BIQUEIRA', setorCorteLabel: 'Balancim' },
    ] as PecaOcorrenciaOption[],
    ...overrides,
  })

  const onUpdateForm = vi.fn((next: OcorrenciaFormModel) => {
    Object.assign(form, next)
  })
  const onClose = vi.fn()
  const onSubmit = vi.fn()

  const Wrapper = defineComponent({
    components: { BipagemOcorrenciaModal },
    setup() {
      return { form, state, onUpdateForm, onClose, onSubmit }
    },
    template: `
      <BipagemOcorrenciaModal
        :show="state.show"
        :loading-ocorrencia="state.loadingOcorrencia"
        :form="form"
        :ordem-codigo-barras="state.ordemCodigoBarras"
        :setor-nome="state.setorNome"
        :pode-interromper-sla="state.podeInterromperSla"
        :foto-preview="state.fotoPreview"
        :pecas-disponiveis="state.pecasDisponiveis"
        :loading-pecas="state.loadingPecas"
        :filtrado-por-setor-corte="state.filtradoPorSetorCorte"
        :error-message="state.errorMessage"
        @update:form="onUpdateForm"
        @close="onClose"
        @submit="onSubmit"
      />
    `,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    container,
    form,
    state,
    onUpdateForm,
    onClose,
    onSubmit,
    unmount() {
      app.unmount()
      container.remove()
    },
  }
}

describe('BipagemOcorrenciaModal', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.()
    }
  })

  it('exibe OP e Setor em linha discreta no cabeçalho sem inputs readonly', () => {
    const mounted = mountModal()
    cleanups.push(mounted.unmount)

    expect(mounted.container.textContent).toContain('OP-2026-001')
    expect(mounted.container.textContent).toContain('Corte Balancim')
    expect(mounted.container.querySelectorAll('input[readonly]')).toHaveLength(0)
  })

  it('permite seleção múltipla de peças emitindo update:form sem mutar a prop diretamente', async () => {
    const mounted = mountModal()
    cleanups.push(mounted.unmount)

    const botoes = Array.from(mounted.container.querySelectorAll('button'))
    const btnGaspea = botoes.find((btn) => btn.textContent?.includes('GÁSPEA'))
    const btnBiqueira = botoes.find((btn) => btn.textContent?.includes('BIQUEIRA'))

    expect(btnGaspea).toBeDefined()
    expect(btnBiqueira).toBeDefined()

    btnGaspea?.click()
    await nextTick()
    expect(mounted.onUpdateForm).toHaveBeenLastCalledWith(
      expect.objectContaining({ pecasAfetadasIds: ['p-1'] }),
    )

    btnBiqueira?.click()
    await nextTick()
    expect(mounted.onUpdateForm).toHaveBeenLastCalledWith(
      expect.objectContaining({ pecasAfetadasIds: ['p-1', 'p-3'] }),
    )

    expect(btnGaspea?.className).toContain('border-blue-500')
    expect(btnBiqueira?.className).toContain('bg-blue-50')
  })

  it('exibe busca rápida quando há mais de 6 peças e filtra por nome ou número', async () => {
    const muitasPecas: PecaOcorrenciaOption[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `p-${idx + 1}`,
      numero: `00${idx + 1}`,
      nome: idx === 7 ? 'CONTRAFORTE' : `PEÇA ${idx + 1}`,
      setorCorteLabel: 'Balancim',
    }))

    const mounted = mountModal({ pecasDisponiveis: muitasPecas })
    cleanups.push(mounted.unmount)

    const searchInput = mounted.container.querySelector('input[type="search"]') as HTMLInputElement | null
    expect(searchInput).not.toBeNull()

    searchInput!.value = 'CONTRA'
    searchInput!.dispatchEvent(new Event('input'))
    await nextTick()

    expect(mounted.container.textContent).toContain('CONTRAFORTE')
    expect(mounted.container.textContent).not.toContain('PEÇA 1')
  })

  it('renderiza botões Cancelar neutro e Registrar Ocorrência azul e controla SLA por permissão', async () => {
    const mounted = mountModal({ podeInterromperSla: false })
    cleanups.push(mounted.unmount)

    expect(mounted.container.querySelector('#modal-sla-toggle')).toBeNull()

    const botoes = Array.from(mounted.container.querySelectorAll('button'))
    const btnCancelar = botoes.find((b) => b.textContent?.trim() === 'Cancelar')
    const btnRegistrar = botoes.find((b) => b.textContent?.includes('Registrar Ocorrência'))

    expect(btnCancelar?.className).toContain('bg-white')
    expect(btnCancelar?.className).toContain('border-slate-200')
    expect(btnRegistrar?.className).toContain('bg-blue-600')

    btnCancelar?.click()
    expect(mounted.onClose).toHaveBeenCalledTimes(1)

    mounted.state.podeInterromperSla = true
    await nextTick()
    expect(mounted.container.querySelector('#modal-sla-toggle')).not.toBeNull()
  })

  it('exibe erro inline com role="alert", muda texto para Registrando... em loading e dispara submit ao clicar', async () => {
    const mounted = mountModal({ errorMessage: 'Falha ao registrar ocorrência.' })
    cleanups.push(mounted.unmount)

    const alertEl = mounted.container.querySelector('[role="alert"]')
    expect(alertEl?.textContent).toContain('Falha ao registrar ocorrência.')

    const formEl = mounted.container.querySelector('form')
    expect(formEl).not.toBeNull()
    formEl?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(mounted.onSubmit).toHaveBeenCalledTimes(1)

    mounted.state.loadingOcorrencia = true
    await nextTick()
    const btnSubmit = mounted.container.querySelector('button[type="submit"]') as HTMLButtonElement | null
    expect(btnSubmit?.disabled).toBe(true)
    expect(btnSubmit?.textContent).toContain('Registrando...')
  })
})
