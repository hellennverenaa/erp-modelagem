import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, reactive } from 'vue'
import WizardStepOrdem from '../WizardStepOrdem.vue'
import type {
  FormModeloState,
  FormOrdemState,
  ModeloPecaResumo,
  ModeloRotaEtapaResumo,
  Planta,
} from '../../../composables/useWizardCriacaoTeste'

function mountStepOrdem(overrides: {
  podeTrocarPlanta?: boolean
  modeloPecasResumo?: ModeloPecaResumo[]
  modeloRotaResumo?: ModeloRotaEtapaResumo[]
} = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const state = reactive({
    errorOrdem: '',
    formModelo: {
      nome: 'TENIS RUNNER PRO',
      codigoProduto: '502698',
      marcaId: 'marca-1',
      dataCorte: '2026-12-10',
    } as FormModeloState,
    formOrdem: {
      plantaId: 'planta-1',
      permitirAvancoParcial: false,
      observacoes: '',
    } as FormOrdemState,
    plantasPermitidas: [
      { id: 'planta-1', nome: 'Santo Estêvão', cidade: 'Santo Estêvão' },
      { id: 'planta-2', nome: 'Itaberaba', cidade: 'Itaberaba' },
    ] as Planta[],
    podeTrocarPlanta: overrides.podeTrocarPlanta ?? false,
    modeloPecasResumo:
      overrides.modeloPecasResumo ??
      Array.from({ length: 32 }, (_, idx) => ({
        id: `peca-${idx + 1}`,
        numero: String(idx + 1).padStart(3, '0'),
        nome: `Peça ${idx + 1}`,
        setorCorteLabel: 'Lectra',
      })),
    modeloRotaResumo:
      overrides.modeloRotaResumo ??
      Array.from({ length: 10 }, (_, idx) => ({
        setorId: `setor-${idx + 1}`,
        setorNome: `Setor ${idx + 1}`,
        ordem: idx + 1,
        slaAlvoMin: 1440,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL' as const,
        bipagemApenasSaida: false,
      })),
    loadingResumoModelo: false,
    loadingOrdem: false,
  })

  const onSubmit = vi.fn()
  const onVoltar = vi.fn()

  const Wrapper = defineComponent({
    components: { WizardStepOrdem },
    setup() {
      return { state, onSubmit, onVoltar }
    },
    template: `
      <WizardStepOrdem
        v-model:formModelo="state.formModelo"
        v-model:formOrdem="state.formOrdem"
        :errorOrdem="state.errorOrdem"
        :plantasPermitidas="state.plantasPermitidas"
        :podeTrocarPlanta="state.podeTrocarPlanta"
        :modeloPecasResumo="state.modeloPecasResumo"
        :modeloRotaResumo="state.modeloRotaResumo"
        :loadingResumoModelo="state.loadingResumoModelo"
        :loadingOrdem="state.loadingOrdem"
        @submit="onSubmit"
        @voltar="onVoltar"
      />
    `,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    container,
    state,
    onSubmit,
    onVoltar,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('WizardStepOrdem (Passo 2 PCP ultra-limpo)', () => {
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
  })

  it('exibe instrução direta, card de resumo compacto e previsão de corte sem listas de peças, setores ou inputs de SLA', () => {
    const mounted = mountStepOrdem({ podeTrocarPlanta: false })
    cleanup = mounted.unmount

    const text = mounted.container.textContent || ''
    expect(text).toContain(
      'Informe a data prevista de corte para enviar o modelo à fila da Modelagem.',
    )
    expect(text).not.toContain('A rota não é necessária para cadastrar o teste futuro.')
    expect(text).toContain('TENIS RUNNER PRO')
    expect(text).toContain('502698')
    expect(text).toContain('32 peças · 10 etapas prontas')

    expect(mounted.container.querySelector('#dataCorte')).toBeTruthy()
    expect(mounted.container.querySelector('#plantaId')).toBeNull()
    expect(mounted.container.querySelector('#observacoes')).toBeNull()
    expect(mounted.container.querySelector('#chk-avanco-parcial')).toBeNull()
    expect(mounted.container.querySelector('input[type="number"]')).toBeNull()
    expect(text).not.toContain('Peça 1')
    expect(text).not.toContain('Setor 1')
  })

  it('exibe o campo Planta apenas quando podeTrocarPlanta for true (ADMIN_AUTOMACAO)', () => {
    const mounted = mountStepOrdem({ podeTrocarPlanta: true })
    cleanup = mounted.unmount

    const plantaSelect = mounted.container.querySelector('#plantaId') as HTMLSelectElement
    expect(plantaSelect).toBeTruthy()
    expect(plantaSelect.options.length).toBe(3)
  })
})
