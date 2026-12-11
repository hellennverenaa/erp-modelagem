import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, reactive } from 'vue'
import WizardStepPecas from '../WizardStepPecas.vue'
import type { RotaModelagemGrupo } from '../../../composables/useWizardCriacaoTeste'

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
        slaAlvoMin: 240,
        slaHoras: 4,
        isParallel: true,
      },
      {
        key: 'ordem-2',
        ordem: 2,
        label: 'Costura',
        sublabel: null,
        setorIds: ['set-costura'],
        slaAlvoMin: 5,
        slaHoras: 1,
        isParallel: false,
      },
    ] as RotaModelagemGrupo[],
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
    state,
    onUpdateCaixa,
    onUpdateSetorPeca,
    onUpdateSlaGrupo,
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

  it('inicia ambos os blocos 100% recolhidos, sem badges pastel, e permite ajustar SLA em horas ou minutos', async () => {
    const mounted = mountStepPecas()
    cleanup = mounted.unmount

    const text = mounted.container.textContent || ''
    expect(text).toContain('Este modelo possui Caixa Teste?')
    expect(text).toContain('2 peças · Corte Lectra (1) · Corte Ponte (1)')
    expect(text).toContain('Tempos configurados — abra se precisar ajustar')
    expect(text).not.toContain('Tempos já configurados — abra apenas se precisar ajustar')

    // Ambos os blocos começam recolhidos (sem selects e sem inputs numéricos visíveis)
    expect(mounted.container.querySelectorAll('select.maquina-select')).toHaveLength(0)
    expect(mounted.container.querySelector('input[type="number"]')).toBeNull()

    const toggleBtns = Array.from(mounted.container.querySelectorAll('button.btn-toggle-section'))
    expect(toggleBtns).toHaveLength(2)
    expect(toggleBtns[0].textContent).toContain('Abrir')
    expect(toggleBtns[1].textContent).toContain('Abrir')

    // Abre peças -> exibe selects e altera botão para Recolher
    ;(toggleBtns[0] as HTMLButtonElement).click()
    await nextTick()
    expect(mounted.container.querySelectorAll('select.maquina-select')).toHaveLength(2)
    expect(toggleBtns[0].textContent).toContain('Recolher')

    // Abre rota -> exibe SLA em h (240 min -> 4 h) e min (5 min -> 5 min)
    ;(toggleBtns[1] as HTMLButtonElement).click()
    await nextTick()
    const slaInputs = mounted.container.querySelectorAll('input[type="number"]')
    const unitSelects = mounted.container.querySelectorAll('select.sla-unit-select')
    expect(slaInputs).toHaveLength(2)
    expect(unitSelects).toHaveLength(2)
    expect((slaInputs[0] as HTMLInputElement).value).toBe('4')
    expect((unitSelects[0] as HTMLSelectElement).value).toBe('h')
    expect((slaInputs[1] as HTMLInputElement).value).toBe('5')
    expect((unitSelects[1] as HTMLSelectElement).value).toBe('min')

    // Altera valor em minutos
    ;(slaInputs[1] as HTMLInputElement).value = '15'
    slaInputs[1].dispatchEvent(new Event('input'))
    await nextTick()
    expect(mounted.onUpdateSlaGrupo).toHaveBeenCalledWith(['set-costura'], '15', 'min')

    // Alterna unidade do grupo 1 de h para min -> converte 4h para 240min
    ;(unitSelects[0] as HTMLSelectElement).value = 'min'
    unitSelects[0].dispatchEvent(new Event('change'))
    await nextTick()
    expect(mounted.onUpdateSlaGrupo).toHaveBeenCalledWith(['set-lectra', 'set-ponte'], '240', 'min')
  })

  it('exibe contador de pendentes, placeholder "Selecione a máquina..." e bloqueia liberação enquanto houver peça sem máquina', async () => {
    const mounted = mountStepPecas({
      pecasSelecionadas: [
        {
          id: 'p-1',
          catalogoPecaId: 'cat-1',
          numero: '026',
          nome: 'GASPEA',
          codigoOriginal: null,
          setorCorteOpcaoId: '',
        },
        {
          id: 'p-2',
          catalogoPecaId: 'cat-2',
          numero: '050',
          nome: 'LINGUETA',
          codigoOriginal: null,
          setorCorteOpcaoId: '',
        },
      ],
      resumoSubsetoresCorte: [],
    })
    cleanup = mounted.unmount

    const text = mounted.container.textContent || ''
    expect(text).toContain('2 peças · 2 pendentes')

    const btnLiberar = mounted.container.querySelector(
      '#btn-salvar-vinculos-liberar-producao',
    ) as HTMLButtonElement
    expect(btnLiberar.disabled).toBe(true)

    // Abre o bloco de peças e verifica placeholder
    const toggleBtn = mounted.container.querySelector('button.btn-toggle-section') as HTMLButtonElement
    toggleBtn.click()
    await nextTick()

    const selects = mounted.container.querySelectorAll('select.maquina-select')
    expect(selects).toHaveLength(2)
    expect((selects[0] as HTMLSelectElement).value).toBe('')
    expect((selects[0] as HTMLSelectElement).options[0].textContent).toBe('Selecione a máquina...')
  })

  it('exibe um único campo de tempo para Corte Automático antes e depois de vincular Lectra, Atom, Ponte e CN', async () => {
    const mounted = mountStepPecas({
      rotaAgrupadaModelagem: [
        {
          key: 'conf-ordem-1',
          ordem: 1,
          label: 'Almoxarifado da Modelagem · Navalha',
          sublabel: 'Em paralelo',
          setorIds: ['set-almox', 'set-nav'],
          slaAlvoMin: 120,
          slaHoras: 2,
          isParallel: true,
        },
        {
          key: 'corte-automatico',
          ordem: 2,
          label: 'Corte Automático',
          sublabel: 'Máquinas de corte definidas ao vincular as peças',
          setorIds: ['CORTE_AUTOMATICO'],
          slaAlvoMin: 300,
          slaHoras: 5,
          isParallel: false,
          isCorteAutomatico: true,
        },
        {
          key: 'pos-ordem-3',
          ordem: 3,
          label: 'Pré-Fabricado',
          sublabel: null,
          setorIds: ['set-prefab'],
          slaAlvoMin: 480,
          slaHoras: 8,
          isParallel: false,
        },
      ],
    })
    cleanup = mounted.unmount

    const toggleBtns = Array.from(mounted.container.querySelectorAll('button.btn-toggle-section'))
    ;(toggleBtns[1] as HTMLButtonElement).click()
    await nextTick()

    const corteInputAntes = mounted.container.querySelector(
      'input[aria-label="SLA para Corte Automático"]',
    ) as HTMLInputElement
    expect(corteInputAntes).toBeTruthy()
    expect(corteInputAntes.value).toBe('5')

    // Atualiza para múltiplas máquinas vinculadas -> continua com um único input de tempo
    mounted.state.rotaAgrupadaModelagem[1] = {
      key: 'corte-automatico',
      ordem: 2,
      label: 'Corte Automático · Corte Lectra · Corte Atom · Corte Ponte · Corte CN',
      sublabel: 'Em paralelo',
      setorIds: ['set-lectra', 'set-atom', 'set-ponte', 'set-cn'],
      slaAlvoMin: 300,
      slaHoras: 5,
      isParallel: true,
      isCorteAutomatico: true,
    }
    await nextTick()

    const slaInputs = mounted.container.querySelectorAll('input[type="number"]')
    expect(slaInputs).toHaveLength(3)
    const corteInputDepois = mounted.container.querySelector(
      'input[aria-label="SLA para Corte Automático · Corte Lectra · Corte Atom · Corte Ponte · Corte CN"]',
    ) as HTMLInputElement
    expect(corteInputDepois).toBeTruthy()
    expect(corteInputDepois.value).toBe('5')
  })
})
