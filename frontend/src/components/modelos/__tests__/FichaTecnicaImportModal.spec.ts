import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, reactive } from 'vue'
import FichaTecnicaImportModal, {
  type FichaTecnicaImportResult,
  type FichaTecnicaPreviewResult,
} from '../FichaTecnicaImportModal.vue'

const { mockPost, isAdminAutomacaoMock } = vi.hoisted(() => ({
  mockPost: vi.fn(),
  isAdminAutomacaoMock: { value: false },
}))

vi.mock('../../../api/axios', () => ({
  default: {
    post: (...args: unknown[]) => mockPost(...args),
  },
  isTransientApiFailure: (err: any) => !err?.response || err?.response?.status >= 500,
}))

vi.mock('../../../api/auth.store', () => ({
  authStore: {
    isAdminAutomacao: isAdminAutomacaoMock,
    plantaAtivaId: { value: 'planta-1' },
    user: { value: { plantaId: 'planta-1' } },
  },
}))

vi.mock('../../../composables/useKioskQueue', () => ({
  gerarUuidV4: () => '11111111-1111-4111-8111-111111111111',
}))

const marcasMock = [
  { id: 'marca-1', nome: 'Nike', ativo: true },
  { id: 'marca-2', nome: 'Adidas', ativo: true },
]

function makeEtapa(
  setorId: string | null,
  setorNome: string,
  setorTipo: string | null,
  ordem: number,
  origemProcesso: string,
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO' = 'SEQUENCIAL',
  extra: Record<string, unknown> = {},
) {
  return {
    setorId,
    setorNome,
    setorTipo,
    ordem,
    slaAlvoMin: 120,
    obrigatorio: true,
    tipoExecucao,
    bipagemApenasSaida: false,
    origemProcesso,
    ...extra,
  }
}

function buildPreview(overrides: Partial<FichaTecnicaPreviewResult> = {}): FichaTecnicaPreviewResult {
  return {
    modelo: {
      codigoProduto: '502698',
      referencia: 'REF-001',
      nome: 'AIR MAX TEST',
      cor: 'PRETO',
      existenteId: null,
    },
    modeloJaExiste: false,
    modeloExistente: null,
    marca: { id: 'marca-1', nome: 'Nike' },
    pecas: [
      {
        catalogoPecaId: 'cat-1',
        numero: '001',
        codigoPecaErp: 'ERP-001',
        nome: 'GÁSPEA',
        descricao: null,
        camadas: '2 camadas',
        componenteOrigem: null,
        setorCorteOpcaoId: null,
        setorCorteOpcaoValor: null,
        setorCorteOpcaoLabel: null,
      },
      {
        catalogoPecaId: 'cat-2',
        numero: '002',
        codigoPecaErp: 'ERP-002',
        nome: 'LINGUETA',
        descricao: null,
        camadas: null,
        componenteOrigem: null,
        setorCorteOpcaoId: null,
        setorCorteOpcaoValor: null,
        setorCorteOpcaoLabel: null,
      },
    ],
    rotaSugerida: [
      makeEtapa('set-almox', 'Almoxarifado da Modelagem', 'ALMOXARIFADO_MODELAGEM', 1, 'CORTE', 'PARALELO'),
      makeEtapa('set-navalha', 'Navalha', 'NAVALHA', 1, 'CORTE', 'PARALELO'),
      makeEtapa('set-telas', 'Telas', 'TELAS', 1, 'SERIGRAFIA', 'PARALELO'),
      makeEtapa(null, 'Corte Automático — a definir na Modelagem', 'CORTE_AUTOMATICO_PENDENTE', 2, 'CORTE', 'SEQUENCIAL', {
        pendenteModelagem: true,
        slaAlvoMin: 1440,
      }),
      makeEtapa('set-serig', 'Serigrafia', 'SERIGRAFIA', 3, 'SERIGRAFIA'),
      makeEtapa('set-apoio', 'Apoio', 'APOIO', 4, 'PRENSA'),
      makeEtapa('set-cost-prog', 'Costura Programada', 'COSTURA_PROGRAMADA', 5, 'COSTURA PROGRAMADA'),
      makeEtapa('set-costura', 'Costura', 'COSTURA', 6, 'COSTURA'),
      makeEtapa('set-prefab', 'Pré-Fabricado', 'PRE_FABRICADO', 7, 'PRE-FABRICADO'),
      makeEtapa('set-montagem', 'Montagem', 'MONTAGEM', 8, 'MONTAGEM'),
      makeEtapa('set-vulc', 'Vulcanizado', 'VULCANIZADO', 8, 'VULCANIZADO', 'PARALELO'),
    ],
    incluirPreFabricado: true,
    incluirVulcanizado: true,
    alertas: [],
    ...overrides,
  }
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
}

function mountModal(extraProps: Record<string, unknown> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)

  const state = reactive({
    modelValue: true,
    marcas: marcasMock,
    ...extraProps,
  })

  const onImported = vi.fn()
  const onUseExistingModel = vi.fn()
  const onError = vi.fn()
  const onUpdate = vi.fn((val: boolean) => {
    state.modelValue = val
  })

  const Wrapper = defineComponent({
    components: { FichaTecnicaImportModal },
    setup() {
      return { state, onImported, onUseExistingModel, onError, onUpdate }
    },
    template: `
      <FichaTecnicaImportModal
        :model-value="state.modelValue"
        :marcas="state.marcas"
        @update:model-value="onUpdate"
        @imported="onImported"
        @use-existing-model="onUseExistingModel"
        @error="onError"
      />
    `,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    state,
    onImported,
    onUseExistingModel,
    onError,
    onUpdate,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

async function uploadCsvFile() {
  const input = document.body.querySelector('input[type="file"]') as HTMLInputElement
  expect(input).toBeTruthy()
  const file = new File(['COL1;COL2'], 'RPT-CTORE002.csv', { type: 'text/csv' })
  Object.defineProperty(input, 'files', {
    value: [file],
    configurable: true,
  })
  input.dispatchEvent(new Event('change'))
  await flushPromises()
}

describe('FichaTecnicaImportModal', () => {
  let cleanup: (() => void) | null = null

  beforeEach(() => {
    mockPost.mockReset()
    isAdminAutomacaoMock.value = false
  })

  afterEach(() => {
    cleanup?.()
    cleanup = null
    document.body.innerHTML = ''
  })

  it('exibe Corte Automático sem listar Corte Lectra e mantém seções recolhidas por padrão', async () => {
    isAdminAutomacaoMock.value = true
    mockPost.mockResolvedValueOnce({ data: buildPreview() })
    const mounted = mountModal()
    cleanup = mounted.unmount

    expect(document.body.textContent).toContain('Passo 1 de 2')
    expect(document.body.querySelector('#ft-planta-select')).toBeNull()
    await uploadCsvFile()

    const text = document.body.textContent || ''
    expect(text).toContain('Passo 2 de 2')
    expect(text).toContain('502698')
    expect(text).toContain('AIR MAX TEST')
    expect(text).toContain('2 peças identificadas e vinculadas ao catálogo oficial')

    // Rota agrupada exibe Corte Automático sem Corte Lectra
    expect(text).toContain('Rota de Produção (8 etapas)')
    expect(text).toContain('Corte Automático')
    expect(text).toContain('Máquinas de corte definidas pela Modelagem')
    expect(text).not.toContain('Corte Lectra')
    expect(text).not.toContain('Corte Dublagem')

    // Peças e rota recolhidas por padrão
    expect(document.body.querySelector('input[type="search"]')).toBeNull()
    expect(document.body.querySelector('input[type="number"]')).toBeNull()
  })

  it('exibe seletor de marca editável apenas quando a marca não vem identificada no preview', async () => {
    mockPost.mockResolvedValueOnce({ data: buildPreview({ marca: null }) })
    const mounted = mountModal()
    cleanup = mounted.unmount

    await uploadCsvFile()

    const marcaSelect = document.body.querySelector(
      'select[aria-label="Marca do modelo"]',
    ) as HTMLSelectElement
    expect(marcaSelect).toBeTruthy()
    expect(marcaSelect.value).toBe('')
  })

  it('expande lista de peças somente leitura com busca local e sem seletores de máquina de corte', async () => {
    mockPost.mockResolvedValueOnce({ data: buildPreview() })
    const mounted = mountModal()
    cleanup = mounted.unmount

    await uploadCsvFile()

    const togglePecasBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Ver peças encontradas (opcional)'),
    )
    expect(togglePecasBtn).toBeTruthy()
    togglePecasBtn!.click()
    await nextTick()

    expect(document.body.textContent).toContain('GÁSPEA')
    expect(document.body.textContent).toContain('LINGUETA')
    expect(document.body.querySelectorAll('select').length).toBe(0)

    const searchInput = document.body.querySelector('input[type="search"]') as HTMLInputElement
    searchInput.value = 'LINGUETA'
    searchInput.dispatchEvent(new Event('input'))
    await nextTick()

    expect(document.body.textContent).not.toContain('GÁSPEA')
    expect(document.body.textContent).toContain('LINGUETA')
  })

  it('suporta SLA em horas ou minutos (h/min) e confirma importação com Idempotency-Key filtrando etapa pendente', async () => {
    const importResult: FichaTecnicaImportResult = {
      operacao: 'CRIADO',
      modelo: {
        id: 'mod-1',
        codigoProduto: '502698',
        nome: 'AIR MAX TEST',
        marcaId: 'marca-1',
        marcaNome: 'Nike',
      },
      plantaId: 'planta-1',
      totalPecas: 2,
      totalEtapasRota: 10,
      rotaVersao: 1,
      alertas: [],
    }

    mockPost
      .mockResolvedValueOnce({ data: buildPreview() })
      .mockResolvedValueOnce({ data: importResult })

    const mounted = mountModal()
    cleanup = mounted.unmount

    await uploadCsvFile()

    const toggleRotaBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Ajustar tempos por setor'),
    )
    toggleRotaBtn!.click()
    await nextTick()

    const corteInput = document.body.querySelector(
      'input[aria-label="SLA para Corte Automático"]',
    ) as HTMLInputElement
    const corteUnit = document.body.querySelector(
      'select[aria-label="Unidade de SLA para Corte Automático"]',
    ) as HTMLSelectElement
    expect(corteInput).toBeTruthy()
    expect(corteInput.value).toBe('24')
    expect(corteUnit.value).toBe('h')
    corteInput.value = '5'
    corteInput.dispatchEvent(new Event('input'))
    await nextTick()

    const costuraInput = document.body.querySelector(
      'input[aria-label="SLA para Costura"]',
    ) as HTMLInputElement
    const costuraUnit = document.body.querySelector(
      'select[aria-label="Unidade de SLA para Costura"]',
    ) as HTMLSelectElement
    expect(costuraInput).toBeTruthy()
    expect(costuraInput.value).toBe('2')
    expect(costuraUnit.value).toBe('h')

    // Alterna Costura para minutos (ex: 5 min)
    costuraUnit.value = 'min'
    costuraUnit.dispatchEvent(new Event('change'))
    await nextTick()
    costuraInput.value = '5'
    costuraInput.dispatchEvent(new Event('input'))
    await nextTick()

    // Ajusta Apoio em horas (48 h -> 2880 min)
    const apoioInput = document.body.querySelector(
      'input[aria-label="SLA para Apoio"]',
    ) as HTMLInputElement
    apoioInput.value = '48'
    apoioInput.dispatchEvent(new Event('input'))
    await nextTick()

    const confirmBtn = document.body.querySelector(
      '#btn-confirmar-importacao-ctore002',
    ) as HTMLButtonElement
    expect(confirmBtn.disabled).toBe(false)
    confirmBtn.click()
    await flushPromises()

    expect(mockPost).toHaveBeenNthCalledWith(
      2,
      '/admin/modelos/importar-ficha-tecnica',
      expect.objectContaining({
        marcaId: 'marca-1',
        modelo: expect.objectContaining({ codigoProduto: '502698', nome: 'AIR MAX TEST' }),
        pecas: expect.arrayContaining([
          expect.objectContaining({ catalogoPecaId: 'cat-1', setorCorteOpcaoId: null }),
        ]),
        rota: expect.arrayContaining([
          expect.objectContaining({ setorId: 'set-apoio', slaAlvoMin: 2880 }),
          expect.objectContaining({ setorId: 'set-costura', slaAlvoMin: 5 }),
        ]),
      }),
      expect.objectContaining({
        headers: {
          'Idempotency-Key': '11111111-1111-4111-8111-111111111111',
        },
      }),
    )

    // Garante que a etapa pendente (setorId: null) não foi enviada na rota, mas CORTE_AUTOMATICO foi enviado em slasPorSetor
    const sentPayload = mockPost.mock.calls[1][1] as any
    expect(sentPayload.rota.every((r: any) => Boolean(r.setorId))).toBe(true)
    expect(sentPayload.slasPorSetor.CORTE_AUTOMATICO).toBe(300)

    expect(mounted.onImported).toHaveBeenCalledWith(importResult)
    expect(mounted.onUpdate).toHaveBeenCalledWith(false)
  })

  it('bloqueia importação como novo modelo quando modeloJaExiste=true e oferece usar existente ou atualizar permitidos', async () => {
    const existingPreview = buildPreview({
      modelo: {
        codigoProduto: '502698',
        referencia: 'REF-001',
        nome: 'AIR MAX TEST',
        cor: 'PRETO',
        existenteId: 'mod-exist-1',
      },
      modeloJaExiste: true,
      modeloExistente: {
        id: 'mod-exist-1',
        codigoProduto: '502698',
        nome: 'AIR MAX TEST',
        marcaId: 'marca-1',
        marcaNome: 'Nike',
        status: 'EM_TESTE',
        ativo: true,
      },
      alertas: [
        {
          tipo: 'MODELO_JA_CADASTRADO',
          mensagem: 'Modelo já cadastrado.',
        },
      ],
    })

    mockPost
      .mockResolvedValueOnce({ data: existingPreview })
      .mockResolvedValueOnce({ data: existingPreview })
      .mockResolvedValueOnce({
        data: {
          operacao: 'ATUALIZADO',
          modelo: {
            id: 'mod-exist-1',
            codigoProduto: '502698',
            nome: 'AIR MAX TEST',
            marcaId: 'marca-1',
            marcaNome: 'Nike',
          },
          plantaId: 'planta-1',
          totalPecas: 2,
          totalEtapasRota: 10,
          rotaVersao: 2,
          alertas: [],
        },
      })

    const mounted = mountModal()
    cleanup = mounted.unmount

    await uploadCsvFile()

    const text = document.body.textContent || ''
    expect(text).toContain(
      'Este modelo já está cadastrado no sistema. Não é possível importar a mesma ficha novamente.',
    )
    expect(document.body.querySelector('#btn-confirmar-importacao-ctore002')).toBeNull()

    // Opção 1: Usar modelo já cadastrado
    const btnUsarExistente = document.body.querySelector(
      '#btn-usar-modelo-existente',
    ) as HTMLButtonElement
    expect(btnUsarExistente).toBeTruthy()
    btnUsarExistente.click()
    await nextTick()

    expect(mounted.onUseExistingModel).toHaveBeenCalledWith('mod-exist-1')
    expect(mounted.onUpdate).toHaveBeenCalledWith(false)

    // Reabre e testa Opção 2: Atualizar apenas Pré-Fabricado / Vulcanizado / Tempos
    mounted.state.modelValue = true
    await nextTick()
    await uploadCsvFile()

    const btnAtualizar = document.body.querySelector(
      '#btn-atualizar-permitidos-modelo',
    ) as HTMLButtonElement
    expect(btnAtualizar).toBeTruthy()
    btnAtualizar.click()
    await flushPromises()

    expect(mockPost).toHaveBeenLastCalledWith(
      '/admin/modelos/importar-ficha-tecnica',
      expect.objectContaining({
        modoAtualizacao: 'ATUALIZAR_PERMITIDOS',
      }),
      expect.any(Object),
    )
    expect(mounted.onImported).toHaveBeenCalled()
  })

  it('exibe aviso discreto quando marcaSeraCriadaAutomaticamente é true e envia marcaInferidaNome', async () => {
    const importResult: FichaTecnicaImportResult = {
      operacao: 'CRIADO',
      modelo: {
        id: 'mod-2',
        codigoProduto: '600100',
        nome: 'TENIS ASICS GEL',
        marcaId: 'marca-asics',
        marcaNome: 'ASICS',
      },
      marcaCriadaAutomaticamente: true,
      slasConfiguradosNaImportacao: true,
      plantaId: 'planta-1',
      totalPecas: 2,
      totalEtapasRota: 10,
      rotaVersao: 1,
      alertas: [],
    }

    mockPost
      .mockResolvedValueOnce({
        data: buildPreview({
          marca: null,
          marcaInferidaNome: 'ASICS',
          marcaSeraCriadaAutomaticamente: true,
        }),
      })
      .mockResolvedValueOnce({ data: importResult })

    const mounted = mountModal()
    cleanup = mounted.unmount

    await uploadCsvFile()
    await flushPromises()

    const text = document.body.textContent || ''
    expect(text).toContain('ASICS')
    expect(text).toContain('Nova marca — será cadastrada automaticamente')
    expect(document.body.querySelector('select[aria-label="Marca do modelo"]')).toBeNull()

    const confirmBtn = document.body.querySelector(
      '#btn-confirmar-importacao-ctore002',
    ) as HTMLButtonElement
    expect(confirmBtn.disabled).toBe(false)
    confirmBtn.click()
    await flushPromises()

    expect(mockPost).toHaveBeenNthCalledWith(
      2,
      '/admin/modelos/importar-ficha-tecnica',
      expect.objectContaining({
        marcaInferidaNome: 'ASICS',
      }),
      expect.any(Object),
    )
    expect(mounted.onImported).toHaveBeenCalledWith(importResult)
  })
})
