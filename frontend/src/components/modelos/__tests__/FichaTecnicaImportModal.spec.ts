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

const plantasMock = [
  { id: 'planta-1', nome: 'Planta Matriz', cidade: 'Ivoti', ativo: true },
]

function makeEtapa(
  setorId: string,
  setorNome: string,
  setorTipo: string | null,
  ordem: number,
  origemProcesso: string,
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO' = 'SEQUENCIAL',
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
      makeEtapa('set-almox', 'Almoxarifado da Modelagem', 'ALMOXARIFADO_MODELAGEM', 1, 'CORTE', 'PARALELO'),
      makeEtapa('set-navalha', 'Navalha', 'NAVALHA', 1, 'CORTE', 'PARALELO'),
      makeEtapa('set-telas', 'Telas', 'TELAS', 1, 'SERIGRAFIA', 'PARALELO'),
      makeEtapa('set-dub', 'Corte Dublagem', 'CORTE_DUBLAGEM', 2, 'CORTE'),
      makeEtapa('set-ponte', 'Corte Ponte', 'CORTE_PONTE', 3, 'CORTE', 'PARALELO'),
      makeEtapa('set-lectra', 'Corte Lectra', 'CORTE_LECTRA', 3, 'CORTE', 'PARALELO'),
      makeEtapa('set-serig', 'Serigrafia', 'SERIGRAFIA', 4, 'SERIGRAFIA'),
      makeEtapa('set-apoio', 'Apoio', 'APOIO', 5, 'PRENSA'),
      makeEtapa('set-cost-prog', 'Costura Programada', 'COSTURA_PROGRAMADA', 6, 'COSTURA PROGRAMADA'),
      makeEtapa('set-costura', 'Costura', 'COSTURA', 7, 'COSTURA'),
      makeEtapa('set-prefab', 'Pré-Fabricado', 'PRE_FABRICADO', 8, 'PRE-FABRICADO'),
      makeEtapa('set-montagem', 'Montagem', 'MONTAGEM', 9, 'MONTAGEM'),
      makeEtapa('set-vulc', 'Vulcanizado', 'VULCANIZADO', 9, 'VULCANIZADO', 'PARALELO'),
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
    document.body.innerHTML = ''
  })

  it('transita do Passo 1 para o Passo 2 após preview, exibe rota agrupada e mantém seções recolhidas por padrão', async () => {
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

    const text = document.body.textContent || ''
    expect(text).toContain('Passo 2 de 2')
    expect(text).toContain('Conferência rápida')
    expect(text).toContain('502698')
    expect(text).toContain('AIR MAX TEST')
    expect(text).toContain('2 peças identificadas e vinculadas ao catálogo oficial')
    expect(text).toContain('A definição da máquina de corte por peça será feita pela Modelagem na aba Modelagem · Pendências.')

    // Rota agrupada dinamicamente por ordem (9 ordens a partir de 13 setores)
    expect(text).toContain('Rota de Produção (9 etapas)')
    expect(text).toContain('Almoxarifado da Modelagem · Navalha · Telas')
    expect(text).toContain('Corte Dublagem')
    expect(text).toContain('Corte Ponte · Corte Lectra')
    expect(text).toContain('Serigrafia')
    expect(text).toContain('Apoio')
    expect(text).toContain('Costura Programada')
    expect(text).toContain('Costura')
    expect(text).toContain('Pré-Fabricado')
    expect(text).toContain('Montagem · Vulcanizado')
    expect(text).toContain(
      'Os sub-setores definitivos de corte serão definidos pela Modelagem ao vincular as peças.',
    )

    // Marca identificada: não renderiza select de marca
    expect(document.body.querySelector('select[aria-label="Marca do modelo"]')).toBeNull()
    expect(text).toContain('Nike')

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

    // Busca local por nome/número
    const searchInput = document.body.querySelector('input[type="search"]') as HTMLInputElement
    expect(searchInput).toBeTruthy()
    searchInput.value = 'LINGUETA'
    searchInput.dispatchEvent(new Event('input'))
    await nextTick()

    expect(document.body.textContent).not.toContain('GÁSPEA')
    expect(document.body.textContent).toContain('LINGUETA')
  })

  it('preserva SLA real vindo da API sem hardcode e confirma importação com Idempotency-Key', async () => {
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
      totalEtapasRota: 13,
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

    const corteHorasInput = document.body.querySelector(
      'input[aria-label="Horas de SLA para Corte Ponte · Corte Lectra"]',
    ) as HTMLInputElement
    expect(corteHorasInput).toBeTruthy()
    expect(corteHorasInput.value).toBe('2')
    expect(corteHorasInput.getAttribute('step')).toBe('1')
    expect(corteHorasInput.getAttribute('min')).toBe('1')

    // Sem inputs de minutos e sem botões de presets hardcoded
    expect(document.body.querySelector('input[max="59"]')).toBeNull()
    const corteRow = corteHorasInput.closest('div.py-2\\.5') as HTMLElement
    expect(corteRow.querySelectorAll('button')).toHaveLength(0)

    corteHorasInput.value = '48'
    corteHorasInput.dispatchEvent(new Event('input'))
    await nextTick()
    expect(corteHorasInput.value).toBe('48')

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
        rota: expect.arrayContaining([
          expect.objectContaining({ setorId: 'set-dub', slaAlvoMin: 120 }),
          expect.objectContaining({ setorId: 'set-ponte', slaAlvoMin: 2880 }),
          expect.objectContaining({ setorId: 'set-lectra', slaAlvoMin: 2880 }),
          expect.objectContaining({ setorId: 'set-costura', slaAlvoMin: 120 }),
        ]),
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

  it('exibe selo de cadastro automático quando marcaSeraCriadaAutomaticamente é true e envia marcaInferidaNome', async () => {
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
      totalEtapasRota: 13,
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
