import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import CatalogoPecasView from '../CatalogoPecasView.vue'

const { apiGetMock, apiPostMock, apiPutMock, apiDeleteMock, confirmMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiDeleteMock: vi.fn(),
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

vi.mock('../../api/auth.store', () => ({
  authStore: {
    isAdminAutomacao: { value: false },
    hasPermission: () => true,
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

describe('CatalogoPecasView', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    apiGetMock.mockResolvedValue({
      data: {
        data: [
          {
            id: 'peca-1',
            numero: '021',
            nome: 'GÁSPEA',
            codigoOriginal: '021_GAS',
            descricao: 'Peça principal do cabedal',
            ativo: true,
          },
        ],
        total: 1,
        totalPages: 1,
        page: 1,
      },
      headers: {},
    })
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

  it('renderiza número sem badge azul, abre modal ao clicar na linha, atualiza via PUT e inativa via ConfirmModal', async () => {
    apiPutMock.mockResolvedValueOnce({ data: { id: 'peca-1' } })
    confirmMock.mockResolvedValueOnce(true)
    apiDeleteMock.mockResolvedValueOnce({ data: { message: 'Peça inativada com sucesso.' } })

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(CatalogoPecasView)
    app.mount(container)
    await flushPromises()

    // Número renderizado em texto limpo (sem .badge-number)
    expect(container.querySelector('.badge-number')).toBeNull()
    const numEl = container.querySelector('.peca-numero')
    expect(numEl?.textContent?.trim()).toBe('021')
    expect(numEl?.classList.contains('tabular-nums')).toBe(true)

    // Clica na linha para abrir modal de gerenciamento
    const row = container.querySelector('tr.cat-row--clickable') as HTMLElement | null
    expect(row).not.toBeNull()
    row?.click()
    await flushPromises()

    expect(document.body.textContent).toContain('Gerenciar Peça Técnica')
    expect(document.body.textContent).toContain('Inativar Peça')

    // Edita nome e salva (PUT /catalogo-pecas/peca-1)
    const nomeInput = document.body.querySelector('#txt-nome') as HTMLInputElement
    nomeInput.value = 'GÁSPEA REFORÇADA'
    nomeInput.dispatchEvent(new Event('input'))
    await flushPromises()

    const formEl = document.body.querySelector('.modal-panel form') as HTMLFormElement
    formEl.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    expect(apiPutMock).toHaveBeenCalledWith('/catalogo-pecas/peca-1', {
      numero: '021',
      nome: 'GÁSPEA REFORÇADA',
      codigoOriginal: '021_GAS',
      descricao: 'Peça principal do cabedal',
    })

    // Reabre a linha e inativa via ConfirmModal global (sem window.confirm)
    const rowAgain = container.querySelector('tr.cat-row--clickable') as HTMLElement | null
    rowAgain?.click()
    await flushPromises()

    const inativarBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Inativar Peça'),
    )
    expect(inativarBtn).toBeDefined()
    inativarBtn?.click()
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(apiDeleteMock).toHaveBeenCalledWith('/catalogo-pecas/peca-1')
  })
})
