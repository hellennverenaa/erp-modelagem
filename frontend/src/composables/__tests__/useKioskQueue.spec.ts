import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent } from 'vue'

const STORAGE_KEY = 'erp_modelagem_kiosk_queue_v1'

const { apiPostMock, isTransientMock } = vi.hoisted(() => ({
  apiPostMock: vi.fn(),
  isTransientMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    post: apiPostMock,
  },
  isTransientApiFailure: isTransientMock,
}))

import { useKioskQueue } from '../useKioskQueue'

function setNavigatorOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value,
  })
}

function mountComposableConsumer(options?: {
  onSyncedItem?: (item: any, data: any) => void
  onPermanentError?: (item: any, errorMessage: string) => void
}) {
  let exposed!: ReturnType<typeof useKioskQueue>
  const container = document.createElement('div')
  document.body.appendChild(container)

  const Wrapper = defineComponent({
    setup() {
      exposed = useKioskQueue(options)
      return () => null
    },
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    queue: exposed,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('useKioskQueue', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    setNavigatorOnline(true)
    const { queue, unmount } = mountComposableConsumer()
    queue.limparFila()
    unmount()
  })

  afterEach(() => {
    setNavigatorOnline(true)
  })

  it('persiste itens na fila FIFO em localStorage quando offline e preserva Idempotency-Key', async () => {
    setNavigatorOnline(false)
    const { queue, unmount } = mountComposableConsumer()

    const r1 = await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/bipar-entrada',
      payload: { ordemTesteId: 'op-1', setorId: 'setor-1' },
      idempotencyKey: 'uuid-v4-item-1',
    })
    const r2 = await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/transferencias',
      payload: { codigoTicket: 'TKT-2', declaracao: 'PARCIAL' },
      idempotencyKey: 'uuid-v4-item-2',
    })

    expect(r1.status).toBe('queued')
    expect(r2.status).toBe('queued')
    expect(apiPostMock).not.toHaveBeenCalled()
    expect(queue.totalPendentes.value).toBe(2)

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    expect(stored).toHaveLength(2)
    expect(stored[0].idempotencyKey).toBe('uuid-v4-item-1')
    expect(stored[0].payload.chaveIdempotencia).toBe('uuid-v4-item-1')
    expect(stored[1].idempotencyKey).toBe('uuid-v4-item-2')
    expect(stored[1].payload.chaveIdempotencia).toBe('uuid-v4-item-2')

    unmount()
  })

  it('preserva exatamente o mesmo Idempotency-Key entre a falha transitória inicial e a sincronização posterior', async () => {
    const transientError = new Error('Network Error')
    isTransientMock.mockReturnValue(true)
    apiPostMock.mockRejectedValueOnce(transientError)

    const { queue, unmount } = mountComposableConsumer()

    const r1 = await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/bipar-saida',
      payload: { ordemTesteId: 'op-10', setorId: 'setor-2' },
    })

    expect(r1.status).toBe('queued')
    expect(queue.totalPendentes.value).toBe(1)

    const chaveOriginal = apiPostMock.mock.calls[0][2]?.headers?.['Idempotency-Key']
    expect(chaveOriginal).toBe(r1.idempotencyKey)
    expect(apiPostMock.mock.calls[0][1].chaveIdempotencia).toBe(chaveOriginal)

    apiPostMock.mockResolvedValueOnce({ data: { ok: true } })
    const syncRes = await queue.sincronizarFilaPendente()

    expect(syncRes).toEqual({ enviadas: 1, falhasPermanentes: 0, pendentes: 0 })
    expect(apiPostMock).toHaveBeenCalledTimes(2)
    expect(apiPostMock.mock.calls[1][2]?.headers?.['Idempotency-Key']).toBe(chaveOriginal)
    expect(apiPostMock.mock.calls[1][1].chaveIdempotencia).toBe(chaveOriginal)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')).toEqual([])

    unmount()
  })

  it('drena automaticamente a fila em ordem FIFO quando o navegador dispara evento online', async () => {
    setNavigatorOnline(false)
    const ordemChamadas: string[] = []
    apiPostMock.mockImplementation(async (_endpoint, body) => {
      ordemChamadas.push(body.ordemTesteId)
      return { data: { ok: true } }
    })

    const onSyncedItem = vi.fn()
    const { queue, unmount } = mountComposableConsumer({ onSyncedItem })

    await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/bipar-entrada',
      payload: { ordemTesteId: 'op-fifo-1' },
      idempotencyKey: 'key-1',
    })
    await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/bipar-saida',
      payload: { ordemTesteId: 'op-fifo-2' },
      idempotencyKey: 'key-2',
    })

    expect(queue.totalPendentes.value).toBe(2)

    setNavigatorOnline(true)
    window.dispatchEvent(new Event('online'))

    await vi.waitFor(() => {
      expect(queue.totalPendentes.value).toBe(0)
    })

    expect(ordemChamadas).toEqual(['op-fifo-1', 'op-fifo-2'])
    expect(onSyncedItem).toHaveBeenCalledTimes(2)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')).toEqual([])

    unmount()
  })

  it('descarta com segurança resposta 4xx definitiva e continua processando os próximos itens da fila', async () => {
    setNavigatorOnline(false)
    const onSyncedItem = vi.fn()
    const onPermanentError = vi.fn()
    const { queue, unmount } = mountComposableConsumer({
      onSyncedItem,
      onPermanentError,
    })

    await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/transferencias',
      payload: { ordemTesteId: 'op-invalida' },
      idempotencyKey: 'key-4xx',
    })
    await queue.enviarComResiliencia({
      endpoint: '/rastreamentos/bipar-entrada',
      payload: { ordemTesteId: 'op-valida' },
      idempotencyKey: 'key-ok',
    })

    setNavigatorOnline(true)
    isTransientMock.mockReturnValue(false)
    apiPostMock
      .mockRejectedValueOnce({
        response: { status: 409, data: { error: 'Etapa já encerrada' } },
      })
      .mockResolvedValueOnce({ data: { id: 'ok-2' } })

    const result = await queue.sincronizarFilaPendente()

    expect(result).toEqual({
      enviadas: 1,
      falhasPermanentes: 1,
      pendentes: 0,
    })
    expect(onPermanentError).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: 'key-4xx' }),
      'Etapa já encerrada',
    )
    expect(onSyncedItem).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: 'key-ok' }),
      { id: 'ok-2' },
    )
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')).toEqual([])

    unmount()
  })
})
