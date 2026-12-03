import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, reactive } from 'vue'
import WizardStepPecas from '../WizardStepPecas.vue'

function mountStepPecas(overrides: Record<string, unknown> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const state = reactive({
    selectedOrder: {
      id: 'ord-1',
      modeloId: 'mod-1',
      plantaId: 'planta-1',
      codigoBarras: 'OT-100',
      status: 'AGUARDANDO_MODELAGEM',
      possuiCaixaTeste: null as boolean | null,
      planta: { id: 'planta-1', nome: 'Santo Estêvão', cidade: null },
    },
    formModelo: {
      nome: 'TENIS TESTE',
      codigoProduto: '9988',
      marcaId: 'marca-1',
      dataCorte: '2026-12-01',
    },
    errorModelagem: '',
    errorMaquinas: '',
    caixaTeste: null as boolean | null,
    maquinasCorte: [
      { id: 'op-lectra', label: 'Corte Lectra', valor: 'LECTRA' },
      { id: 'op-ponte', label: 'Corte Ponte', valor: 'PONTE' },
    ],
    pecasSelecionadas: [
      {
        id: 'p-1',
        catalogoPecaId: 'cat-1',
        numero: '026',
        nome: 'GASPEA',
        codigoOriginal: null,
        setorCorteOpcaoId: 'op-lectra',
      },
      {
        id: 'p-2',
        catalogoPecaId: 'cat-2',
        numero: '050',
        nome: 'LINGUETA',
        codigoOriginal: null,
        setorCorteOpcaoId: 'op-ponte',
      },
    ],
    resumoSubsetoresCorte: [
      { id: 'op-lectra', label: 'Corte Lectra', count: 1 },
      { id: 'op-ponte', label: 'Corte Ponte', count: 1 },
    ],
    rotaAgrupadaModelagem: [
      {
        key: 'ordem-1',
        ordem: 1,
        label: 'Corte Lectra · Corte Ponte',
        sublabel: 'Em paralelo',
        setorIds: ['set-lectra', 'set-ponte'],
        slaHoras: 4,
        isParallel: true,
      },
      {
        key: 'ordem-2',
        ordem: 2,
        label: 'Costura',
        sublabel: null,
        setorIds: ['set-costura'],
        slaHoras: 8,
        isParallel: false,
      },
    ],
    slasConfiguradosNaImportacao: true,
    loadingMaquinas: false,
    loadingDetalhesModelagem: false,
    loadingModelagem: false,
    ...overrides,
  })

  const onUpdateCaixa = vi.fn((val: boolean) => {
    state.caixaTeste = val
  })
  const onUpdateSetorPeca = vi.fn()
  const onUpdateSlaGrupo = vi.fn()
  const onVoltar = vi.fn()
  const onSalvar = vi.fn()

  const Wrapper = defineComponent({
    components: { WizardStepPecas },
    setup() {
      return { state, onUpdateCaixa, onUpdateSetorPeca, onUpdateSlaGrupo, onVoltar, onSalvar }
    },
    template: `
      <WizardStepPecas
        :selected-order="state.selectedOrder"
        :form-modelo="state.formModelo"
        :error-modelagem="state.errorModelagem"
        :error-maquinas="state.errorMaquinas"
        :caixa-teste="state.caixaTeste"
        :maquinas-corte="state.maquinasCorte"
        :pecas-selecionadas="state.pecasSelecionadas"
        :resumo-subsetores-corte="state.resumoSubsetoresCorte"
        :rota-agrupada-modelagem="state.rotaAgrupadaModelagem"
        :slas-configurados-na-importacao="state.slasConfiguradosNaImportacao"
        :loading-maquinas="state.loadingMaquinas"
        :loading-detalhes-modelagem="state.loadingDetalhesModelagem"
        :loading-modelagem="state.loadingModelagem"
        @update:caixa-teste="onUpdateCaixa"
        @update-setor-peca="onUpdateSetorPeca"
        @update-sla-grupo="onUpdateSlaGrupo"
        @voltar="onVoltar"
        @salvar="onSalvar"
      />
    `,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    container,
    onUpdateCaixa,
    onUpdateSetorPeca,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('WizardStepPecas', () => {
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
  })

  it('remove bloco em massa, exibe Caixa Teste no topo, peças recolhíveis e rota fechada por padrão com selo de tempos configurados', async () => {
    const mounted = mountStepPecas()
    cleanup = mounted.unmount

    const text = mounted.container.textContent || ''
    expect(text).not.toContain('Aplicar mesmo sub-setor para todas as peças')
    expect(text).not.toContain('Aplicar a todas')

    expect(text).toContain('Este modelo possui Caixa Teste?')
    expect(text).toContain('Gera fluxo e tickets de Caixa Teste junto com o Lote Principal.')
    expect(text).toContain('2 peças do corte')
    expect(text).toContain('Tempos já configurados — abra apenas se precisar ajustar')

    // Rota começa fechada (sem input de horas visível inicialmente)
    expect(mounted.container.querySelector('input[type="number"]')).toBeNull()

    // Peças começam abertas com 1 select por peça
    expect(mounted.container.querySelectorAll('select.maquina-select')).toHaveLength(2)

    // Recolhe peças pelo botão "Recolher" -> texto muda para "Abrir"
    const toggleBtns = Array.from(mounted.container.querySelectorAll('button.btn-toggle-section'))
    expect(toggleBtns).toHaveLength(2)
    expect(toggleBtns[0].textContent).toContain('Recolher')
    expect(toggleBtns[1].textContent).toContain('Abrir')

    ;(toggleBtns[0] as HTMLButtonElement).click()
    await nextTick()
    expect(mounted.container.querySelectorAll('select.maquina-select')).toHaveLength(0)
    expect(toggleBtns[0].textContent).toContain('Abrir')

    // Abre rota pelo botão "Abrir" -> exibe campos de SLA em horas inteiras
    ;(toggleBtns[1] as HTMLButtonElement).click()
    await nextTick()
    const slaInputs = mounted.container.querySelectorAll('input[type="number"]')
    expect(slaInputs).toHaveLength(2)
    expect((slaInputs[0] as HTMLInputElement).value).toBe('4')
    expect((slaInputs[1] as HTMLInputElement).value).toBe('8')
  })
})
