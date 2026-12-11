import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent } from 'vue'

const {
  apiGetMock,
  routerPushMock,
  socketOnHandlers,
  socketDisconnectMock,
  ioMock,
} = vi.hoisted(() => {
  const handlers: Record<string, Array<(...args: any[]) => void>> = {}
  const disconnect = vi.fn()
  const socketInstance = {
    on: vi.fn((event: string, cb: (...args: any[]) => void) => {
      if (!handlers[event]) handlers[event] = []
      handlers[event].push(cb)
    }),
    disconnect,
    connect: vi.fn(),
    auth: {},
  }
  return {
    apiGetMock: vi.fn(),
    routerPushMock: vi.fn(),
    socketOnHandlers: handlers,
    socketDisconnectMock: disconnect,
    ioMock: vi.fn(() => socketInstance),
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({ push: routerPushMock }),
}))

vi.mock('socket.io-client', () => ({
  io: ioMock,
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
  },
  expireAuthSession: vi.fn(),
  getApiOrigin: () => 'http://localhost:3000',
  getApiSocketPath: () => '/socket.io',
  getSelectedPlantaId: vi.fn(() => null),
  isAuthSessionRejected: vi.fn(() => false),
  refreshAccessToken: vi.fn(),
}))

import {
  getIndustrialOrdemStatusMeta,
  isNodeCompleted,
  partitionTrackNodes,
  sortNodesByRoute,
  TV_ROTATION_INTERVAL_MS,
  useRastreamentoTv,
  type NodeTrackItem,
} from '../useRastreamentoTv'

let documentHiddenDescriptor: PropertyDescriptor | undefined

function mountRastreamentoTv() {
  let exposed!: ReturnType<typeof useRastreamentoTv>
  const container = document.createElement('div')
  document.body.appendChild(container)

  const Wrapper = defineComponent({
    setup() {
      exposed = useRastreamentoTv()
      return () => null
    },
  })

  const app = createApp(Wrapper)
  app.mount(container)

  return {
    tv: exposed,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

function emitSocketEvent(event: string, ...args: any[]) {
  for (const cb of socketOnHandlers[event] || []) {
    cb(...args)
  }
}

describe('useRastreamentoTv', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    Object.keys(socketOnHandlers).forEach((key) => {
      delete socketOnHandlers[key]
    })
    localStorage.clear()
    apiGetMock.mockResolvedValue({ data: [] })
  })

  afterEach(() => {
    if (documentHiddenDescriptor) {
      Object.defineProperty(document, 'hidden', documentHiddenDescriptor)
    } else {
      delete (document as any).hidden
    }
    documentHiddenDescriptor = undefined
    vi.useRealTimers()
  })

  it('pausa o relógio em abas ocultas e o retoma ao voltar para a aba', async () => {
    documentHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden')
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    vi.setSystemTime(new Date('2026-12-11T12:00:00.000Z'))

    const { tv, unmount } = mountRastreamentoTv()
    const valorInicial = tv.now.value.getTime()

    vi.advanceTimersByTime(3000)
    expect(tv.now.value.getTime()).toBe(valorInicial)

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    const valorAoRetomar = Date.now()
    expect(tv.now.value.getTime()).toBe(valorAoRetomar)

    vi.advanceTimersByTime(1000)
    expect(tv.now.value.getTime()).toBe(valorAoRetomar + 1000)

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    const valorAoPausar = tv.now.value.getTime()
    vi.advanceTimersByTime(2000)
    expect(tv.now.value.getTime()).toBe(valorAoPausar)

    unmount()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(1000)
    expect(tv.now.value.getTime()).toBe(valorAoPausar)
  })

  it('aplica debounce de 350ms em eventos WebSocket para evitar rajadas de requisições', async () => {
    const { unmount } = mountRastreamentoTv()
    await Promise.resolve()

    expect(apiGetMock).toHaveBeenCalledTimes(1)

    emitSocketEvent('peca:avanco')
    vi.advanceTimersByTime(150)
    emitSocketEvent('rastreamento:atualizado')
    vi.advanceTimersByTime(150)
    emitSocketEvent('transferencia:realizada')
    emitSocketEvent('transferencia:reaberta')

    expect(apiGetMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(349)
    expect(apiGetMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    await Promise.resolve()

    expect(apiGetMock).toHaveBeenCalledTimes(2)
    expect(apiGetMock).toHaveBeenLastCalledWith('/lotes/rastreamento-tv', {
      params: { limit: 50 },
      signal: expect.any(AbortSignal),
    })

    unmount()
  })

  it('cancela requisição em voo via AbortController ao disparar nova busca e ignora erro de cancelamento', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    let resolveFirst!: (value: any) => void
    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve
    })

    apiGetMock
      .mockImplementationOnce((_url: string, config?: { signal?: AbortSignal }) => {
        return new Promise((resolve, reject) => {
          config?.signal?.addEventListener('abort', () => {
            reject({ code: 'ERR_CANCELED', name: 'CanceledError' })
          })
          void firstPromise.then(resolve)
        })
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: 'op-2',
            codigoBarras: 'OP-002',
            status: 'EM_ANDAMENTO',
            possuiCaixaTeste: false,
            rastreamentos: [],
          },
        ],
      })

    const { tv, unmount } = mountRastreamentoTv()

    const firstSignal = apiGetMock.mock.calls[0][1].signal as AbortSignal
    expect(firstSignal.aborted).toBe(false)

    const secondFetch = tv.fetchOrdensEPosicoes()
    expect(firstSignal.aborted).toBe(true)

    const secondSignal = apiGetMock.mock.calls[1][1].signal as AbortSignal
    expect(secondSignal.aborted).toBe(false)

    await secondFetch
    resolveFirst({ data: [{ id: 'op-1', codigoBarras: 'OP-001', status: 'EM_ANDAMENTO', rastreamentos: [] }] })
    await Promise.resolve()

    expect(tv.ordens.value).toHaveLength(1)
    expect(tv.ordens.value[0].id).toBe('op-2')
    expect(consoleErrorSpy).not.toHaveBeenCalled()

    consoleErrorSpy.mockRestore()
    unmount()
  })

  it('aborta requisição em voo e limpa debounce pendente ao desmontar', async () => {
    apiGetMock.mockImplementationOnce(() => new Promise(() => {}))

    const { unmount } = mountRastreamentoTv()
    const signal = apiGetMock.mock.calls[0][1].signal as AbortSignal

    emitSocketEvent('peca:avanco')
    unmount()

    expect(signal.aborted).toBe(true)
    expect(socketDisconnectMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(500)
    expect(apiGetMock).toHaveBeenCalledTimes(1)
  })

  it('monta e ordena trilhas de setores por rota do modelo, separa caixa teste/lote principal e filtra status finais', async () => {
    apiGetMock.mockResolvedValueOnce({
      data: [
        {
          id: 'op-finalizada',
          codigoBarras: 'OP-FIN',
          status: 'APROVADO',
          rastreamentos: [],
        },
        {
          id: 'op-aguardando',
          codigoBarras: 'OP-AGU',
          status: 'AGUARDANDO_MODELAGEM',
          possuiCaixaTeste: true,
          rastreamentos: [],
        },
        {
          id: 'op-ativa',
          codigoBarras: 'OP-100',
          status: 'EM_ANDAMENTO',
          possuiCaixaTeste: true,
          slasPorSetor: { 'setor-costura': 120 },
          modelo: {
            id: 'mod-1',
            nome: 'Tênis Runner',
            possuiCaixaTeste: true,
            rotas: [
              { setorId: 'setor-corte', ordem: 1, slaAlvoMin: 60 },
              { setorId: 'setor-costura', ordem: 2, slaAlvoMin: 90 },
              { setorId: 'setor-montagem', ordem: 3, slaAlvoMin: 45 },
            ],
          },
          rastreamentos: [
            {
              id: 'rast-2',
              setorId: 'setor-montagem',
              setor: { id: 'setor-montagem', nome: 'Montagem' },
              tipoLote: 'LOTE_PRINCIPAL',
              status: 'EM_PROCESSO',
              dataEntrada: '2026-11-30T10:00:00.000Z',
            },
            {
              id: 'rast-1',
              setorId: 'setor-corte',
              setor: { id: 'setor-corte', nome: 'Corte' },
              tipoLote: 'LOTE_PRINCIPAL',
              status: 'CONCLUIDO',
              dataEntrada: '2026-11-30T08:00:00.000Z',
              dataSaida: '2026-11-30T09:00:00.000Z',
              tempoPermanenciaMin: 60,
            },
            {
              id: 'rast-3',
              setorId: 'setor-costura',
              setor: { id: 'setor-costura', nome: 'Costura' },
              tipoLote: 'LOTE_PRINCIPAL',
              status: 'EM_PROCESSO',
              dataEntrada: '2026-11-30T09:10:00.000Z',
            },
          ],
        },
      ],
    })

    const { tv, unmount } = mountRastreamentoTv()
    await Promise.resolve()
    await Promise.resolve()

    expect(tv.ordens.value.map((o) => o.id)).toEqual(['op-aguardando', 'op-ativa'])

    const opAguardando = tv.ordens.value[0]
    expect(opAguardando.nodesCx).toEqual([])
    expect(opAguardando.nodesLp).toEqual([])

    const opAtiva = tv.ordens.value[1]
    expect(opAtiva.nodesCx).toHaveLength(1)
    expect(opAtiva.nodesCx[0].setorId).toBe('init')
    expect(opAtiva.nodesCx[0].nome).toBe('Conferência Inicial')

    expect(opAtiva.nodesLp.map((n) => n.setorId)).toEqual([
      'setor-corte',
      'setor-costura',
      'setor-montagem',
    ])
    expect(opAtiva.nodesLp.map((n) => n.ordem)).toEqual([1, 2, 3])
    expect(opAtiva.nodesLp[0].slaAlvoMin).toBeNull()
    expect(opAtiva.nodesLp[1].slaAlvoMin).toBe(120)
    expect(opAtiva.nodesLp[2].slaAlvoMin).toBeNull()

    expect(tv.selectedOrdemId.value).toBe('op-aguardando')

    unmount()
  })

  it('usa SLAs da rota do modelo quando a ordem não possui slasPorSetor nem snapshot', async () => {
    apiGetMock.mockResolvedValueOnce({
      data: [
        {
          id: 'op-rota',
          codigoBarras: 'OP-200',
          status: 'EM_ANDAMENTO',
          possuiCaixaTeste: false,
          modelo: {
            id: 'mod-2',
            nome: 'Tênis Trail',
            rotas: [
              { setorId: 'setor-corte', ordem: 1, slaAlvoMin: 60 },
              { setorId: 'setor-costura', ordem: 2, slaAlvoMin: 90 },
            ],
          },
          rastreamentos: [
            {
              id: 'r-2',
              setorId: 'setor-costura',
              setor: { id: 'setor-costura', nome: 'Costura' },
              tipoLote: 'LOTE_PRINCIPAL',
              status: 'EM_PROCESSO',
              dataEntrada: '2026-11-30T09:00:00.000Z',
            },
            {
              id: 'r-1',
              setorId: 'setor-corte',
              setor: { id: 'setor-corte', nome: 'Corte' },
              tipoLote: 'LOTE_PRINCIPAL',
              status: 'CONCLUIDO',
              dataEntrada: '2026-11-30T08:00:00.000Z',
            },
          ],
        },
      ],
    })

    const { tv, unmount } = mountRastreamentoTv()
    await Promise.resolve()
    await Promise.resolve()

    const [ordem] = tv.ordens.value
    expect(ordem.nodesLp.map((n) => n.setorId)).toEqual(['setor-corte', 'setor-costura'])
    expect(ordem.nodesLp.map((n) => n.slaAlvoMin)).toEqual([60, 90])

    unmount()
  })

  it('sortNodesByRoute coloca init primeiro e usa dataEntrada como desempate para setores fora da rota', () => {
    const nodes: NodeTrackItem[] = [
      {
        key: 'extra-2',
        setorId: 'setor-extra-b',
        nome: 'Extra B',
        dataEntrada: '2026-11-30T11:00:00.000Z',
        status: 'EM_PROCESSO',
        ordem: 1,
      },
      {
        key: 'rota-2',
        setorId: 'setor-2',
        nome: 'Setor 2',
        dataEntrada: '2026-11-30T09:00:00.000Z',
        status: 'EM_PROCESSO',
        ordem: 1,
      },
      {
        key: 'init',
        setorId: 'init',
        nome: 'Conferência Inicial',
        dataEntrada: null,
        status: 'EM_PROCESSO',
        ordem: 1,
      },
      {
        key: 'extra-1',
        setorId: 'setor-extra-a',
        nome: 'Extra A',
        dataEntrada: '2026-11-30T10:00:00.000Z',
        status: 'EM_PROCESSO',
        ordem: 1,
      },
      {
        key: 'rota-1',
        setorId: 'setor-1',
        nome: 'Setor 1',
        dataEntrada: '2026-11-30T08:00:00.000Z',
        status: 'CONCLUIDO',
        ordem: 1,
      },
    ]

    const sorted = sortNodesByRoute(nodes, [
      { setorId: 'setor-1', ordem: 1 },
      { setorId: 'setor-2', ordem: 2 },
    ])

    expect(sorted.map((n) => n.key)).toEqual(['init', 'rota-1', 'rota-2', 'extra-1', 'extra-2'])
  })

  it('partitionTrackNodes mantém todas visíveis quando há até 4 etapas e recolhe concluídas antigas quando excede', () => {
    const makeNode = (ordem: number, status: string, dataSaida: string | null = null): NodeTrackItem => ({
      key: `n-${ordem}`,
      setorId: `s-${ordem}`,
      nome: `Setor ${ordem}`,
      dataEntrada: `2026-11-30T0${ordem}:00:00.000Z`,
      dataSaida,
      status,
      ordem,
    })

    const fourNodes = [
      makeNode(1, 'CONCLUIDO', '2026-11-30T01:30:00.000Z'),
      makeNode(2, 'CONCLUIDO', '2026-11-30T02:30:00.000Z'),
      makeNode(3, 'CONCLUIDO', '2026-11-30T03:30:00.000Z'),
      makeNode(4, 'EM_PROCESSO'),
    ]
    expect(partitionTrackNodes(fourNodes)).toEqual({
      hiddenCompletedNodes: [],
      visibleNodes: fourNodes,
    })

    const sixNodes = [
      makeNode(1, 'CONCLUIDO', '2026-11-30T01:30:00.000Z'),
      makeNode(2, 'CONCLUIDO', '2026-11-30T02:30:00.000Z'),
      makeNode(3, 'CONCLUIDO', '2026-11-30T03:30:00.000Z'),
      makeNode(4, 'CONCLUIDO', '2026-11-30T04:30:00.000Z'),
      makeNode(5, 'CONCLUIDO', '2026-11-30T05:30:00.000Z'),
      makeNode(6, 'EM_PROCESSO'),
    ]
    const partitioned = partitionTrackNodes(sixNodes)
    expect(partitioned.hiddenCompletedNodes.map((n) => n.key)).toEqual(['n-1', 'n-2'])
    expect(partitioned.visibleNodes.map((n) => n.key)).toEqual(['n-3', 'n-4', 'n-5', 'n-6'])

    const activeFirst = [
      makeNode(1, 'EM_PROCESSO'),
      makeNode(2, 'CONCLUIDO', '2026-11-30T02:30:00.000Z'),
      makeNode(3, 'CONCLUIDO', '2026-11-30T03:30:00.000Z'),
      makeNode(4, 'CONCLUIDO', '2026-11-30T04:30:00.000Z'),
      makeNode(5, 'EM_PROCESSO'),
    ]
    const activeFirstPartition = partitionTrackNodes(activeFirst)
    expect(activeFirstPartition.hiddenCompletedNodes).toEqual([])
    expect(activeFirstPartition.visibleNodes).toHaveLength(5)
    expect(isNodeCompleted(activeFirst[0])).toBe(false)
    expect(isNodeCompleted(activeFirst[1])).toBe(true)
  })

  it('alterna estado de expansão por trilha com isTrackExpanded e toggleTrackExpanded', () => {
    const { tv, unmount } = mountRastreamentoTv()

    expect(tv.isTrackExpanded('op-1:lp')).toBe(false)
    tv.toggleTrackExpanded('op-1:lp')
    expect(tv.isTrackExpanded('op-1:lp')).toBe(true)
    tv.toggleTrackExpanded('op-1:lp')
    expect(tv.isTrackExpanded('op-1:lp')).toBe(false)

    unmount()
  })

  it('enquadra 1 modelo por vez no Modo TV, navega manualmente e rotaciona automaticamente apenas quando ativo e não pausado', async () => {
    apiGetMock.mockResolvedValueOnce({
      data: [
        { id: 'op-1', codigoBarras: 'OP-001', status: 'EM_ANDAMENTO', possuiCaixaTeste: false, rastreamentos: [] },
        { id: 'op-2', codigoBarras: 'OP-002', status: 'EM_ANDAMENTO', possuiCaixaTeste: false, rastreamentos: [] },
        { id: 'op-3', codigoBarras: 'OP-003', status: 'EM_ANDAMENTO', possuiCaixaTeste: false, rastreamentos: [] },
      ],
    })

    const { tv, unmount } = mountRastreamentoTv()
    await Promise.resolve()
    await Promise.resolve()

    expect(tv.activeTvOrdem.value?.id).toBe('op-1')
    expect(tv.tvCurrentIndex.value).toBe(0)

    vi.advanceTimersByTime(TV_ROTATION_INTERVAL_MS)
    expect(tv.tvCurrentIndex.value).toBe(0)

    tv.isTvMode.value = true
    vi.advanceTimersByTime(TV_ROTATION_INTERVAL_MS)
    expect(tv.tvCurrentIndex.value).toBe(1)
    expect(tv.activeTvOrdem.value?.id).toBe('op-2')

    tv.toggleTvAutoRotate()
    expect(tv.tvAutoRotatePaused.value).toBe(true)
    vi.advanceTimersByTime(TV_ROTATION_INTERVAL_MS)
    expect(tv.tvCurrentIndex.value).toBe(1)

    tv.nextTvOrdem()
    expect(tv.tvCurrentIndex.value).toBe(2)
    expect(tv.activeTvOrdem.value?.id).toBe('op-3')

    tv.nextTvOrdem()
    expect(tv.tvCurrentIndex.value).toBe(0)

    tv.prevTvOrdem()
    expect(tv.tvCurrentIndex.value).toBe(2)

    unmount()
  })

  it('getIndustrialOrdemStatusMeta mapeia status reais para placas industriais neutras sem fundo pastel amarelo/laranja', () => {
    const material = getIndustrialOrdemStatusMeta('AGUARDANDO_MATERIAL')
    expect(material.label).toBe('Aguardando Material')
    expect(material.plateClass).toContain('bg-slate-50')
    expect(material.plateClass).not.toContain('bg-amber-')
    expect(material.indicatorClass).toBe('bg-amber-600')

    const modelagem = getIndustrialOrdemStatusMeta('AGUARDANDO_MODELAGEM')
    expect(modelagem.label).toBe('Aguardando Modelagem')
    expect(modelagem.plateClass).toContain('bg-slate-50')

    const andamento = getIndustrialOrdemStatusMeta('EM_ANDAMENTO')
    expect(andamento.label).toBe('Em Andamento')
    expect(andamento.indicatorClass).toBe('bg-brand-primary')

    const reprovado = getIndustrialOrdemStatusMeta('REPROVADO')
    expect(reprovado.label).toBe('Reprovado')
    expect(reprovado.indicatorClass).toBe('bg-red-600')

    const desconhecido = getIndustrialOrdemStatusMeta('STATUS_CUSTOM')
    expect(desconhecido.label).toBe('STATUS_CUSTOM')
    expect(desconhecido.indicatorClass).toBe('bg-slate-400')
  })

  it('filtra ordens por nome do modelo (sem acento/case-insensitive), codigoBarras, referencia e selecao direta', async () => {
    apiGetMock.mockResolvedValueOnce({
      data: [
        {
          id: 'op-1',
          codigoBarras: 'OT-1001',
          status: 'EM_ANDAMENTO',
          modelo: { id: 'm1', nome: 'Tênis Nike Downshifter', referencia: 'NK-014' },
          rastreamentos: [],
        },
        {
          id: 'op-2',
          codigoBarras: 'OT-2002',
          status: 'EM_ANDAMENTO',
          modelo: { id: 'm2', nome: 'Tênis Fila Speedrocker', referencia: 'FL-900' },
          rastreamentos: [],
        },
        {
          id: 'op-3',
          codigoBarras: 'OT-3003',
          status: 'EM_ANDAMENTO',
          modelo: { id: 'm3', nome: 'Sapatênis Casual', referencia: 'SC-300' },
          rastreamentos: [],
        },
      ],
    })

    const { tv, unmount } = mountRastreamentoTv()
    await Promise.resolve()
    await Promise.resolve()

    expect(tv.filteredOrdens.value).toHaveLength(3)
    expect(tv.hasActiveFilter.value).toBe(false)

    tv.searchQuery.value = 'tenis fila'
    expect(tv.hasActiveFilter.value).toBe(true)
    expect(tv.filteredOrdens.value.map((o) => o.id)).toEqual(['op-2'])
    expect(tv.activeTvOrdem.value?.id).toBe('op-2')

    tv.searchQuery.value = 'NK-014'
    expect(tv.filteredOrdens.value.map((o) => o.id)).toEqual(['op-1'])

    tv.searchQuery.value = 'OT-3003'
    expect(tv.filteredOrdens.value.map((o) => o.id)).toEqual(['op-3'])

    tv.clearFilters()
    expect(tv.hasActiveFilter.value).toBe(false)
    expect(tv.filteredOrdens.value).toHaveLength(3)

    tv.selectedFilterOrdemId.value = 'op-2'
    expect(tv.hasActiveFilter.value).toBe(true)
    expect(tv.filteredOrdens.value.map((o) => o.id)).toEqual(['op-2'])
    expect(tv.activeTvOrdem.value?.id).toBe('op-2')

    apiGetMock.mockResolvedValueOnce({
      data: [
        {
          id: 'op-1',
          codigoBarras: 'OT-1001',
          status: 'EM_ANDAMENTO',
          modelo: { id: 'm1', nome: 'Tênis Nike Downshifter', referencia: 'NK-014' },
          rastreamentos: [],
        },
      ],
    })
    await tv.fetchOrdensEPosicoes()
    expect(tv.selectedFilterOrdemId.value).toBe('')
    expect(tv.filteredOrdens.value.map((o) => o.id)).toEqual(['op-1'])

    unmount()
  })
})
