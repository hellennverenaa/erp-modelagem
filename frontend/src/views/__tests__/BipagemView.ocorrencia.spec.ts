import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import BipagemView from '../BipagemView.vue'
import api from '../../api/axios'

const { mockApiGet, mockApiPost, mockGetSetores } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
  mockGetSetores: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: mockApiGet,
    post: mockApiPost,
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getSetores: mockGetSetores,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'usr-1', setorId: 'set-1', perfilNome: 'Admin' } },
    podeInterromperSla: { value: true },
    hasPermission: vi.fn(() => true),
  },
}))

vi.mock('../../composables/useKioskQueue', () => ({
  useKioskQueue: () => ({
    totalPendentes: { value: 0 },
    isOnline: { value: true },
    isSyncing: { value: false },
    gerarUuidV4: () => '11111111-1111-4111-8111-111111111111',
    enviarComResiliencia: vi.fn(),
    sincronizarFilaPendente: vi.fn(),
  }),
}))

vi.mock('../../composables/useBipagemCamera', () => ({
  useBipagemCamera: () => ({
    readerId: 'camera-reader',
    showCameraModal: { value: false },
    cameraError: { value: '' },
    abrirCameraModal: vi.fn(),
    fecharCameraModal: vi.fn(),
  }),
}))

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 25))

describe('BipagemView - Fluxo completo de Registro de Ocorrência', () => {
  const cleanups: Array<() => void> = []

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetSetores.mockResolvedValue([{ id: 'set-1', nome: 'Corte Balancim' }])
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-preview'),
      revokeObjectURL: vi.fn(),
    })

    mockApiGet.mockImplementation((url: string) => {
      if (url === '/lotes') {
        return Promise.resolve({
          data: [
            {
              id: 'ord-1',
              codigoBarras: 'OP-2026-001',
              status: 'EM_CORTE',
              possuiCaixaTeste: false,
              permitirAvancoParcial: false,
            },
          ],
        })
      }
      if (url === '/lotes/ord-1/tickets-setor') {
        return Promise.resolve({
          data: {
            rotaCongelada: true,
            permitirAvancoParcial: false,
            tickets: [
              {
                id: 'tkt-1',
                codigoBarras: 'TKT-001',
                setorId: 'set-1',
                setorNomeSnapshot: 'Corte Balancim',
                ordemEtapa: 1,
              },
            ],
          },
        })
      }
      if (url === '/ocorrencias/pecas-contexto') {
        return Promise.resolve({
          data: {
            filtradoPorSetorCorte: true,
            pecas: [
              { id: 'peca-1', nome: 'GÁSPEA', numero: '010', setorCorteLabel: 'Balancim' },
              { id: 'peca-2', nome: 'LINGUETA', numero: '020', setorCorteLabel: 'Balancim' },
            ],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })
  })

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.()
    }
    vi.unstubAllGlobals()
  })

  async function montarBipagemComOrdemESetor() {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp(BipagemView)
    app.mount(container)
    cleanups.push(() => {
      app.unmount()
      container.remove()
    })

    await flushPromises()
    await nextTick()

    expect(mockGetSetores).toHaveBeenCalledTimes(1)

    const barcodeInput = container.querySelector('#input-barcode') as HTMLInputElement
    barcodeInput.value = 'OP-2026-001'
    barcodeInput.dispatchEvent(new Event('input'))
    await new Promise((resolve) => setTimeout(resolve, 450))
    await flushPromises()
    await nextTick()

    const btnReportar = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reportar Ocorrência'),
    ) as HTMLButtonElement | undefined
    expect(btnReportar).toBeDefined()
    expect(btnReportar?.disabled).toBe(false)

    btnReportar?.click()
    await flushPromises()
    await nextTick()

    return { container }
  }

  it('envia FormData com foto e peças afetadas ao clicar em Registrar Ocorrência, fecha o modal e exibe toast de sucesso', async () => {
    mockApiPost.mockResolvedValueOnce({ data: { id: 'oc-123', status: 'ABERTA' } })

    const { container } = await montarBipagemComOrdemESetor()

    const tituloInput = container.querySelector('#modal-titulo') as HTMLInputElement
    tituloInput.value = 'Faca quebrada no balancim'
    tituloInput.dispatchEvent(new Event('input'))

    const descInput = container.querySelector('#modal-descricao') as HTMLTextAreaElement
    descInput.value = 'Lâmina trincou durante o corte da gáspea'
    descInput.dispatchEvent(new Event('input'))

    const btnPeca = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('GÁSPEA'),
    ) as HTMLButtonElement
    btnPeca.click()

    const slaCheckbox = container.querySelector('#modal-sla-toggle') as HTMLInputElement
    slaCheckbox.checked = true
    slaCheckbox.dispatchEvent(new Event('change'))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const arquivo = new File(['conteudo-imagem'], 'evidencia.png', { type: 'image/png' })
    Object.defineProperty(fileInput, 'files', { value: [arquivo], configurable: true })
    fileInput.dispatchEvent(new Event('change'))
    await nextTick()

    const formOcorrencia = container.querySelector('[role="dialog"] form') as HTMLFormElement
    formOcorrencia.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((resolve) => setTimeout(resolve, 250))
    await nextTick()

    expect(api.post).toHaveBeenCalledTimes(1)
    const [endpoint, payloadEnviado] = mockApiPost.mock.calls[0]
    expect(endpoint).toBe('/ocorrencias')
    expect(payloadEnviado).toBeInstanceOf(FormData)

    const fd = payloadEnviado as FormData
    expect(fd.get('ordemTesteId')).toBe('ord-1')
    expect(fd.get('setorId')).toBe('set-1')
    expect(fd.get('titulo')).toBe('Faca quebrada no balancim')
    expect(fd.get('descricao')).toBe('Lâmina trincou durante o corte da gáspea')
    expect(fd.get('interrompeSla')).toBe('true')
    expect(fd.get('pecasAfetadasIds')).toBe(JSON.stringify(['peca-1']))
    const uploadedFile = fd.get('file') as File
    expect(uploadedFile).toBeInstanceOf(File)
    expect(uploadedFile.name).toBe('evidencia.png')
    expect(uploadedFile.type).toBe('image/png')

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.textContent).toContain('Ocorrência registrada com sucesso.')
  })

  it('exibe erro inline e toast mantendo o modal aberto quando o backend rejeita o envio', async () => {
    mockApiPost.mockRejectedValueOnce({
      response: {
        status: 403,
        data: { error: 'Sua conta não tem permissão para interromper o SLA.' },
      },
    })

    const { container } = await montarBipagemComOrdemESetor()

    const tituloInput = container.querySelector('#modal-titulo') as HTMLInputElement
    tituloInput.value = 'Parada por falta de insumo'
    tituloInput.dispatchEvent(new Event('input'))

    const descInput = container.querySelector('#modal-descricao') as HTMLTextAreaElement
    descInput.value = 'Falta de material para continuar o lote'
    descInput.dispatchEvent(new Event('input'))

    const formOcorrencia = container.querySelector('[role="dialog"] form') as HTMLFormElement
    formOcorrencia.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((resolve) => setTimeout(resolve, 250))
    await nextTick()

    const modal = container.querySelector('[role="dialog"]')
    expect(modal).not.toBeNull()
    expect(modal?.querySelector('[role="alert"]')?.textContent).toContain(
      'Sua conta não tem permissão para interromper o SLA.',
    )
    expect(container.textContent).toContain('Sua conta não tem permissão para interromper o SLA.')
  })
})
