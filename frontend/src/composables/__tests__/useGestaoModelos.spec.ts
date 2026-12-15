import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'

const {
  apiGetMock,
  apiPostMock,
  apiPutMock,
  apiDeleteMock,
  hasPermissionMock,
  isAdminAutomacaoMock,
  getCatalogoModelosMock,
  getMarcasMock,
  getMaquinasCorteMock,
  getPlantasMock,
  invalidateModelosMock,
  invalidateMarcasMock,
  confirmMock,
} = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiDeleteMock: vi.fn(),
  hasPermissionMock: vi.fn(),
  isAdminAutomacaoMock: { value: false },
  getCatalogoModelosMock: vi.fn(),
  getMarcasMock: vi.fn(),
  getMaquinasCorteMock: vi.fn(),
  getPlantasMock: vi.fn(),
  invalidateModelosMock: vi.fn(),
  invalidateMarcasMock: vi.fn(),
  confirmMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    post: apiPostMock,
    put: apiPutMock,
    delete: apiDeleteMock,
  },
}))

vi.mock('../useConfirmModal', () => ({
  useConfirmModal: () => ({
    confirm: confirmMock,
  }),
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    isAdminAutomacao: isAdminAutomacaoMock,
    hasPermission: hasPermissionMock,
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getCatalogoModelos: getCatalogoModelosMock,
    getMarcas: getMarcasMock,
    getMaquinasCorte: getMaquinasCorteMock,
    getPlantas: getPlantasMock,
    invalidateModelos: invalidateModelosMock,
    invalidateMarcas: invalidateMarcasMock,
  },
}))

import type { ModeloDetalhe } from '../../api/modelos.types'
import { useGestaoModelos, type CatalogoItem, type Marca, type Modelo } from '../useGestaoModelos'

const marcasFixture: Marca[] = [
  { id: 'marca-1', nome: 'Nike', ativo: true },
  { id: 'marca-2', nome: 'Adidas', ativo: true },
]

const modelosFixture: Modelo[] = [
  {
    id: 'mod-1',
    nome: 'Air Zoom Pegasus',
    codigoProduto: '100200',
    dataCorte: '2026-12-01T00:00:00.000Z',
    status: 'EM_TESTE',
    ativo: true,
    marca: marcasFixture[0],
    marcaId: 'marca-1',
    pecasCount: 0,
    createdAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mod-2',
    nome: 'Ultraboost Light',
    codigoProduto: '300400',
    dataCorte: null,
    status: 'LIBERADO',
    ativo: true,
    marca: marcasFixture[1],
    marcaId: 'marca-2',
    pecasCount: 0,
    createdAt: '2026-11-02T10:00:00.000Z',
  },
  {
    id: 'mod-3',
    nome: 'Court Vision',
    codigoProduto: '500600',
    dataCorte: null,
    status: 'CADASTRADO',
    ativo: true,
    marca: marcasFixture[0],
    marcaId: 'marca-1',
    pecasCount: 0,
    createdAt: '2026-11-03T10:00:00.000Z',
  },
]

const catalogoFixture: CatalogoItem[] = [
  { id: 'cat-1', numero: '01', nome: 'Gáspea', codigoOriginal: 'GSP-01' },
  { id: 'cat-2', numero: '02', nome: 'Contraforte', codigoOriginal: 'CTF-02' },
  { id: 'cat-3', numero: '03', nome: 'Palmilha', codigoOriginal: null },
]

function mountGestaoModelos() {
  let exposed!: ReturnType<typeof useGestaoModelos>
  const container = document.createElement('div')
  document.body.appendChild(container)

  const Wrapper = defineComponent({
    setup() {
      exposed = useGestaoModelos()
      return () => null
    },
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    gm: exposed,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
}

describe('useGestaoModelos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isAdminAutomacaoMock.value = false
    hasPermissionMock.mockReturnValue(true)
    getCatalogoModelosMock.mockResolvedValue(modelosFixture)
    getMarcasMock.mockResolvedValue(marcasFixture)
    getMaquinasCorteMock.mockResolvedValue([{ id: 'maq-1', label: 'Balancim 01', valor: 'BAL-01' }])
    getPlantasMock.mockResolvedValue([{ id: 'planta-1', nome: 'Planta 1' }])
    apiGetMock.mockResolvedValue({ data: catalogoFixture })
  })

  it('carrega listagem inicial de modelos e marcas e calcula estatísticas', async () => {
    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    expect(getCatalogoModelosMock).toHaveBeenCalledWith(false)
    expect(getMarcasMock).toHaveBeenCalledWith(false)
    expect(gm.loading.value).toBe(false)
    expect(gm.modelos.value).toHaveLength(3)
    expect(gm.marcas.value).toHaveLength(2)
    expect(gm.stats.value).toEqual({
      total: 3,
      emTeste: 1,
      liberados: 1,
      cadastrados: 1,
    })
    expect(gm.podeEditarCatalogo.value).toBe(true)

    unmount()
  })

  it('filtra modelos por nome, código do produto e marca, e filtra catálogo de peças', async () => {
    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    gm.searchQuery.value = '  ultraboost '
    expect(gm.filteredModelos.value.map((m) => m.id)).toEqual(['mod-2'])

    gm.searchQuery.value = '500600'
    expect(gm.filteredModelos.value.map((m) => m.id)).toEqual(['mod-3'])

    gm.searchQuery.value = 'nike'
    expect(gm.filteredModelos.value.map((m) => m.id)).toEqual(['mod-1', 'mod-3'])

    gm.openModal()
    await flushPromises()

    // Não deve baixar o catálogo completo ao abrir o modal
    expect(apiGetMock).not.toHaveBeenCalledWith('/catalogo-pecas', expect.anything())
    expect(gm.filteredCatalogo.value).toHaveLength(0)

    vi.useFakeTimers()
    try {
      apiGetMock.mockResolvedValueOnce({ data: { data: [catalogoFixture[1]], total: 1 } })
      gm.searchPecaText.value = 'ctf-02'
      await nextTick()
      expect(apiGetMock).not.toHaveBeenCalledWith('/catalogo-pecas', expect.anything())

      await vi.advanceTimersByTimeAsync(400)
      await flushPromises()

      expect(apiGetMock).toHaveBeenCalledWith(
        '/catalogo-pecas',
        expect.objectContaining({
          params: { q: 'ctf-02', page: 1, limit: 25 },
          signal: expect.any(AbortSignal),
        }),
      )
      expect(gm.filteredCatalogo.value.map((c) => c.id)).toEqual(['cat-2'])
    } finally {
      vi.useRealTimers()
    }

    unmount()
  })

  it('valida etapa 1 do modal e gerencia seleção de peças sem duplicidade', async () => {
    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    gm.openModal()
    await flushPromises()

    gm.advanceToStep2()
    expect(gm.modalStep.value).toBe(1)
    expect(gm.formErrors.value).toEqual({
      marcaId: 'Selecione uma marca.',
      codigoProduto: 'Código do produto é obrigatório.',
      nome: 'Nome do modelo é obrigatório.',
    })

    gm.form.value = {
      marcaId: 'marca-1',
      codigoProduto: 'RUN-01_A',
      nome: 'Novo Modelo',
      dataCorte: '2026-12-10',
    }
    gm.advanceToStep2()
    expect(gm.modalStep.value).toBe(2)

    gm.searchPecaText.value = 'gáspea'
    gm.showAutocomplete.value = true
    gm.addPecaFromCatalogo(catalogoFixture[0])

    expect(gm.pecasSelecionadas.value).toEqual([
      {
        catalogoPecaId: 'cat-1',
        numero: '01',
        nome: 'Gáspea',
        codigoOriginal: 'GSP-01',
        setorCorteOpcaoId: 'maq-1',
      },
    ])
    expect(gm.searchPecaText.value).toBe('')
    expect(gm.showAutocomplete.value).toBe(false)

    gm.addPecaFromCatalogo(catalogoFixture[0])
    expect(gm.pecasSelecionadas.value).toHaveLength(1)
    expect(gm.toasts.value[0].type).toBe('error')

    gm.removePeca(0)
    expect(gm.pecasSelecionadas.value).toHaveLength(0)

    unmount()
  })

  it('cria novo modelo, invalida cache e recarrega listagem', async () => {
    apiPostMock.mockResolvedValueOnce({ data: { id: 'mod-4' } })
    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    gm.openModal()
    await flushPromises()

    gm.form.value = {
      marcaId: 'marca-1',
      codigoProduto: '777888',
      nome: 'Modelo Criado',
      dataCorte: '2026-12-15',
    }
    gm.addPecaFromCatalogo(catalogoFixture[0])

    await gm.handleCreateModelo()

    expect(apiPostMock).toHaveBeenCalledWith('/admin/modelos', {
      marcaId: 'marca-1',
      codigoProduto: '777888',
      nome: 'Modelo Criado',
      dataCorte: '2026-12-15',
      pecas: [{ catalogoPecaId: 'cat-1', setorCorteOpcaoId: 'maq-1' }],
    })
    expect(invalidateModelosMock).toHaveBeenCalledTimes(1)
    expect(getCatalogoModelosMock).toHaveBeenLastCalledWith(true)
    expect(gm.showModal.value).toBe(false)
    expect(gm.toasts.value.some((t) => t.type === 'success')).toBe(true)

    unmount()
  })

  it('volta para etapa 1 ao receber erro MODELO_DUPLICATE_CODE', async () => {
    apiPostMock.mockRejectedValueOnce({
      response: { data: { code: 'MODELO_DUPLICATE_CODE' } },
    })

    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    gm.openModal()
    await flushPromises()
    gm.form.value = {
      marcaId: 'marca-1',
      codigoProduto: '100200',
      nome: 'Duplicado',
      dataCorte: '',
    }
    gm.modalStep.value = 2

    await gm.handleCreateModelo()

    expect(gm.modalStep.value).toBe(1)
    expect(gm.formErrors.value.codigoProduto).toBe('Este código de produto já está em uso.')
    expect(gm.showModal.value).toBe(true)

    unmount()
  })

  it('carrega peça sem corte e exige um subsetor antes de salvar a edição', async () => {
    const detalhe: ModeloDetalhe = {
      ...modelosFixture[0],
      rotas: [],
      pecas: [{
        id: 'pm-1',
        nome: 'Gáspea',
        codigoBarras: null,
        descricao: null,
        catalogoPecaId: 'cat-1',
        catalogoPeca: catalogoFixture[0],
        setorCorteOpcaoId: null,
        setorCorteOpcao: null,
      }],
    }
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/catalogo-pecas') return Promise.resolve({ data: catalogoFixture })
      if (url === '/admin/modelos/mod-1') return Promise.resolve({ data: detalhe })
      return Promise.resolve({ data: [] })
    })
    apiPutMock.mockResolvedValueOnce({ data: { ok: true } })

    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    await gm.openEditPecas(modelosFixture[0])

    expect(gm.showModal.value).toBe(true)
    expect(gm.modalStep.value).toBe(2)
    expect(gm.editingModeloId.value).toBe('mod-1')
    expect(gm.pecasSelecionadas.value).toHaveLength(1)
    expect(gm.pecasSelecionadas.value[0].setorCorteOpcaoId).toBe('')

    await gm.handleCreateModelo()
    expect(apiPutMock).not.toHaveBeenCalled()
    expect(gm.toasts.value).toContainEqual(expect.objectContaining({
      type: 'error',
      message: 'Vincule cada peça do catálogo e selecione seu sub-setor de corte.',
    }))

    gm.pecasSelecionadas.value[0].setorCorteOpcaoId = 'maq-1'
    await gm.handleCreateModelo()

    expect(apiPutMock).toHaveBeenCalledWith('/admin/modelos/mod-1/pecas', {
      pecas: [
        {
          id: 'pm-1',
          catalogoPecaId: 'cat-1',
          setorCorteOpcaoId: 'maq-1',
        },
      ],
    })
    expect(invalidateModelosMock).toHaveBeenCalledTimes(1)
    expect(gm.showModal.value).toBe(false)

    unmount()
  })

  it('atualiza marcas e seleção ao criar ou desativar uma marca', async () => {
    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    await gm.handleMarcaCreated({ id: 'marca-3', nome: 'Puma', ativo: true })
    expect(invalidateMarcasMock).toHaveBeenCalledTimes(1)
    expect(getMarcasMock).toHaveBeenLastCalledWith(true)
    expect(gm.form.value.marcaId).toBe('marca-3')

    await gm.handleMarcaUpdated({ id: 'marca-3', nome: 'Puma', ativo: false })
    expect(gm.form.value.marcaId).toBe('')

    unmount()
  })

  it('abre e fecha o hub de ações, edita dados do modelo via PUT e trata código duplicado', async () => {
    apiPutMock.mockResolvedValueOnce({ data: { message: 'ok' } })
    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    gm.openHub(modelosFixture[0])
    expect(gm.showHubModal.value).toBe(true)
    expect(gm.selectedHubModelo.value?.id).toBe('mod-1')

    gm.closeHub()
    expect(gm.showHubModal.value).toBe(false)
    expect(gm.selectedHubModelo.value).toBeNull()

    await gm.openEditDados(modelosFixture[0])
    expect(gm.showEditDataModal.value).toBe(true)
    expect(gm.editDataForm.value).toEqual({
      marcaId: 'marca-1',
      codigoProduto: '100200',
      nome: 'Air Zoom Pegasus',
      dataCorte: '2026-12-01',
    })

    gm.editDataForm.value.nome = 'Air Zoom Pegasus 41'
    await gm.handleUpdateModelo()

    expect(apiPutMock).toHaveBeenCalledWith('/admin/modelos/mod-1', {
      marcaId: 'marca-1',
      codigoProduto: '100200',
      nome: 'Air Zoom Pegasus 41',
      dataCorte: '2026-12-01',
    })
    expect(invalidateModelosMock).toHaveBeenCalledTimes(1)
    expect(gm.showEditDataModal.value).toBe(false)

    // Código duplicado mantém modal aberto e exibe erro no campo
    apiPutMock.mockRejectedValueOnce({
      response: { data: { code: 'MODELO_DUPLICATE_CODE' } },
    })
    await gm.openEditDados(modelosFixture[0])
    await gm.handleUpdateModelo()
    expect(gm.showEditDataModal.value).toBe(true)
    expect(gm.editDataErrors.value.codigoProduto).toBe('Este código de produto já está em uso.')

    unmount()
  })

  it('inativa e reativa modelo via ConfirmModal global (DELETE e PUT /admin/modelos/:id)', async () => {
    confirmMock.mockResolvedValueOnce(true)
    apiDeleteMock.mockResolvedValueOnce({ data: { message: 'Modelo inativado com sucesso.' } })

    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    await gm.handleToggleAtivoModelo(modelosFixture[0])
    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/modelos/mod-1')
    expect(invalidateModelosMock).toHaveBeenCalledTimes(1)

    confirmMock.mockResolvedValueOnce(true)
    apiPutMock.mockResolvedValueOnce({ data: { message: 'Modelo atualizado com sucesso.' } })
    await gm.handleToggleAtivoModelo({ ...modelosFixture[0], ativo: false })
    expect(apiPutMock).toHaveBeenCalledWith('/admin/modelos/mod-1', { ativo: true })

    unmount()
  })

  it('calcula KPIs apenas sobre modelos ativos (exclui ativo === false)', async () => {
    getCatalogoModelosMock.mockResolvedValueOnce([
      ...modelosFixture,
      {
        ...modelosFixture[0],
        id: 'mod-inativo',
        status: 'EM_TESTE',
        ativo: false,
      },
    ])

    const { gm, unmount } = mountGestaoModelos()
    await flushPromises()

    expect(gm.stats.value).toEqual({
      total: 3,
      emTeste: 1,
      liberados: 1,
      cadastrados: 1,
    })

    unmount()
  })
})
