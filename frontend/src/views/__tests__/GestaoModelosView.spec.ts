import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import GestaoModelosView from '../GestaoModelosView.vue'

const {
  routerPushMock,
  apiGetMock,
  apiPutMock,
  apiDeleteMock,
  getCatalogoModelosMock,
  getMarcasMock,
  getMaquinasCorteMock,
  getPlantasMock,
  invalidateModelosMock,
  confirmMock,
} = vi.hoisted(() => ({
  routerPushMock: vi.fn(),
  apiGetMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiDeleteMock: vi.fn(),
  getCatalogoModelosMock: vi.fn(),
  getMarcasMock: vi.fn(),
  getMaquinasCorteMock: vi.fn(),
  getPlantasMock: vi.fn(),
  invalidateModelosMock: vi.fn(),
  confirmMock: vi.fn(),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: routerPushMock,
  }),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    post: vi.fn(),
    put: apiPutMock,
    delete: apiDeleteMock,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    isAdminAutomacao: { value: false },
    hasPermission: () => true,
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getCatalogoModelos: getCatalogoModelosMock,
    getMarcas: getMarcasMock,
    getMaquinasCorte: getMaquinasCorteMock,
    getPlantas: getPlantasMock,
    invalidateModelos: invalidateModelosMock,
    invalidateMarcas: vi.fn(),
  },
}))

vi.mock('../../composables/useConfirmModal', () => ({
  useConfirmModal: () => ({
    confirm: confirmMock,
  }),
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('GestaoModelosView', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    getCatalogoModelosMock.mockResolvedValue([
      {
        id: 'mod-1',
        nome: 'Air Zoom Pegasus',
        codigoProduto: '100200',
        dataCorte: '2026-12-01T00:00:00.000Z',
        status: 'CADASTRADO',
        ativo: true,
        marca: { id: 'marca-1', nome: 'Nike', ativo: true },
        marcaId: 'marca-1',
        pecas: [{ id: 'p-1', nome: 'GÁSPEA' }],
        createdAt: '2026-11-01T10:00:00.000Z',
      },
    ])
    getMarcasMock.mockResolvedValue([{ id: 'marca-1', nome: 'Nike', ativo: true }])
    getMaquinasCorteMock.mockResolvedValue([])
    getPlantasMock.mockResolvedValue([])
    apiGetMock.mockResolvedValue({ data: [] })
  })

  afterEach(() => {
    if (app) {
      app.unmount()
      app = null
    }
    if (container) {
      container.remove()
      container = null
    }
    document.body.innerHTML = ''
  })

  it('remove botão repetido na tabela, usa badges neutros e abre ModeloHubModal ao clicar na linha', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(GestaoModelosView)
    app.mount(container)
    await flushPromises()

    // Não existe botão repetido "Editar peças" dentro da tabela
    const tableText = container.querySelector('.gm-table')?.textContent || ''
    expect(tableText).not.toContain('Editar peças')
    expect(tableText).toContain('1 peça')
    expect(tableText).toContain('Cadastrado')

    // Clica na linha do modelo
    const row = container.querySelector('tr.gm-row--clickable') as HTMLElement | null
    expect(row).not.toBeNull()
    row?.click()
    await flushPromises()

    // ModeloHubModal renderizado no body via Teleport com as 4 ações
    const modalText = document.body.textContent || ''
    expect(modalText).toContain('Editar Peças')
    expect(modalText).toContain('Abrir Construtor de Rota')
    expect(modalText).toContain('Editar Dados do Modelo')
    expect(modalText).toContain('Inativar Modelo')

    // Clica em Abrir Construtor de Rota
    const buttons = Array.from(document.body.querySelectorAll('button'))
    const rotaBtn = buttons.find((b) => b.textContent?.includes('Abrir Construtor de Rota'))
    expect(rotaBtn).toBeDefined()
    rotaBtn?.click()
    await flushPromises()

    expect(routerPushMock).toHaveBeenCalledWith({
      name: 'rotas',
      query: { modeloId: 'mod-1' },
    })
  })
})
