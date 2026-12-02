import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, reactive } from 'vue'
import FichaTecnicaImportModal, {
  type FichaTecnicaImportResult,
  type FichaTecnicaPreviewResult,
} from '../FichaTecnicaImportModal.vue'

const mockPost = vi.fn()

vi.mock('../../../api/axios', () => ({
  default: {
    post: (...args: unknown[]) => mockPost(...args),
  },
  isTransientApiFailure: (err: any) => !err?.response || err?.response?.status >= 500,
}))

vi.mock('../../../api/auth.store', () => ({
  authStore: {
    isAdminAutomacao: { value: false },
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

const maquinasCorteMock = [
  { id: 'op-lectra', valor: 'LECTRA', label: 'Lectra', ordem: 1, ativo: true },
  { id: 'op-dublagem', valor: 'DUBLAGEM', label: 'Dublagem', ordem: 2, ativo: true },
]

const plantasMock = [
  { id: 'planta-1', nome: 'Planta Matriz', cidade: 'Ivoti', ativo: true },
]

function buildPreview(overrides: Partial<FichaTecnicaPreviewResult> = {}): FichaTecnicaPreviewResult {
  return {
    modelo: {
      codigoProduto: '502698',
      referencia: 'REF-001',
      nome: 'AIR MAX TEST',
      cor: 'PRETO',
      existenteId: null,
    },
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
        setorCorteOpcaoId: 'op-lectra',
        setorCorteOpcaoValor: 'LECTRA',
        setorCorteOpcaoLabel: 'Lectra',
      },
      {
        catalogoPecaId: 'cat-2',
        numero: '002',
        codigoPecaErp: 'ERP-002',
        nome: 'LINGUETA',
        descricao: null,
        camadas: null,
        componenteOrigem: null,
        setorCorteOpcaoId: 'op-dublagem',
        setorCorteOpcaoValor: 'DUBLAGEM',
        setorCorteOpcaoLabel: 'Dublagem',
      },
    ],
    rotaSugerida: [
      {
        setorId: 'set-corte',
        setorNome: 'Corte',
        setorTipo: 'CORTE',
        ordem: 1,
        slaAlvoMin: 120,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
        origemProcesso: 'CORTE',
      },
      {
        setorId: 'set-costura',
        setorNome: 'Costura',
        setorTipo: 'COSTURA',
        ordem: 2,
        slaAlvoMin: 240,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
        origemProcesso: 'COSTURA',
      },
    ],
    incluirPreFabricado: false,
    incluirVulcanizado: false,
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
    maquinasCorte: maquinasCorteMock,
    plantas: plantasMock,
    ...extraProps,
  })

  const onImported = vi.fn()
  const onError = vi.fn()
  const onUpdate = vi.fn((val: boolean) => {
    state.modelValue = val
  })

  const Wrapper = defineComponent({
    components: { FichaTecnicaImportModal },
    setup() {
      return { state, onImported, onError, onUpdate }
    },
    template: `
      <FichaTecnicaImportModal
        :model-value="state.modelValue"
        :marcas="state.marcas"
        :maquinas-corte="state.maquinasCorte"
        :plantas="state.plantas"
        @update:model-value="onUpdate"
        @imported="onImported"
        @error="onError"
      />
    `,
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    state,
    onImported,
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
  })

  afterEach(() => {
    cleanup?.()
    cleanup = null
  })

  it('transita do Passo 1 para o Passo 2 após preview e mantém seções de peças e rota recolhidas por padrão', async () => {
    mockPost.mockResolvedValueOnce({ data: buildPreview() })
    const mounted = mountModal()
    cleanup = mounted.unmount

    expect(document.body.textContent).toContain('Passo 1 de 2')
    expect(document.body.textContent).toContain('Arquivo do ERP')

    await uploadCsvFile()

    expect(mockPost).toHaveBeenCalledWith(
      '/admin/modelos/importar-ficha-tecnica/preview',
      expect.any(FormData),
      expect.objectContaining({
        headers: { 'Content-Type': 'multipart/form-data' },
      }),
    )

    expect(document.body.textContent).toContain('Passo 2 de 2')
    expect(document.body.textContent).toContain('Conferência rápida')
    expect(document.body.textContent).toContain('502698')
    expect(document.body.textContent).toContain('AIR MAX TEST')
    expect(document.body.textContent).toContain('2 peças encontradas automaticamente')
    expect(document.body.textContent).toContain('Lectra: 1')
    expect(document.body.textContent).toContain('Dublagem: 1')

    // Marca identificada: não renderiza select de marca
    expect(document.body.querySelector('select[aria-label="Marca do modelo"]')).toBeNull()
    expect(document.body.textContent).toContain('Nike')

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

  it('expande peças, aplica setor em massa, filtra por busca e usa 1 select por peça', async () => {
    mockPost.mockResolvedValueOnce({ data: buildPreview() })
    const mounted = mountModal()
    cleanup = mounted.unmount

    await uploadCsvFile()

    const togglePecasBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Revisar ou alterar corte das peças'),
    )
    expect(togglePecasBtn).toBeTruthy()
    togglePecasBtn!.click()
    await nextTick()

    // Apenas 1 select por peça (sem parede de botões)
    const gaspeaSelect = document.body.querySelector(
      'select[aria-label="Setor de corte para GÁSPEA"]',
    ) as HTMLSelectElement
    const linguetaSelect = document.body.querySelector(
      'select[aria-label="Setor de corte para LINGUETA"]',
    ) as HTMLSelectElement
    expect(gaspeaSelect).toBeTruthy()
    expect(linguetaSelect).toBeTruthy()
    expect(gaspeaSelect.value).toBe('op-lectra')
    expect(linguetaSelect.value).toBe('op-dublagem')

    // Aplicar setor em massa para todas as peças
    const bulkSelect = document.body.querySelector(
      'select[aria-label="Setor de corte para aplicar a todas as peças"]',
    ) as HTMLSelectElement
    bulkSelect.value = 'op-lectra'
    bulkSelect.dispatchEvent(new Event('change'))
    await nextTick()

    const applyAllBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Aplicar a todas'),
    )
    applyAllBtn!.click()
    await nextTick()

    expect(linguetaSelect.value).toBe('op-lectra')
    expect(document.body.textContent).toContain('Lectra: 2')

    // Busca local por nome/número
    const searchInput = document.body.querySelector('input[type="search"]') as HTMLInputElement
    searchInput.value = 'LINGUETA'
    searchInput.dispatchEvent(new Event('input'))
    await nextTick()

    expect(document.body.querySelector('select[aria-label="Setor de corte para GÁSPEA"]')).toBeNull()
    expect(
      document.body.querySelector('select[aria-label="Setor de corte para LINGUETA"]'),
    ).toBeTruthy()
  })

  it('expande tempos da rota opcionalmente e confirma importação com Idempotency-Key emitindo imported', async () => {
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
      totalEtapasRota: 2,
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

    expect(document.body.querySelector('input[aria-label="Horas de SLA para Corte"]')).toBeTruthy()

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
      }),
      expect.objectContaining({
        headers: {
          'Idempotency-Key': '11111111-1111-4111-8111-111111111111',
        },
      }),
    )

    expect(mounted.onImported).toHaveBeenCalledWith(importResult)
    expect(mounted.onUpdate).toHaveBeenCalledWith(false)
  })
})
