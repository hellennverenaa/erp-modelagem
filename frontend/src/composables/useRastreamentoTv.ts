import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { io, Socket } from 'socket.io-client'
import { gsap } from 'gsap'
import api, {
  expireAuthSession,
  getApiOrigin,
  getApiSocketPath,
  isAuthSessionRejected,
  refreshAccessToken,
} from '../api/axios'
import { formatDateTime } from '../utils/date'

export interface RastreamentoItem {
  id: string
  setorId: string
  setor?: { id: string; nome: string; tipoSetor?: string; bipagemApenasSaida?: boolean }
  estacao?: { id: string; nome?: string; descricao?: string | null; codigo?: string }
  operadorEntrada?: { id: string; nomeCompleto?: string; usuario?: string; email?: string }
  operadorSaida?: { id: string; nomeCompleto?: string; usuario?: string; email?: string }
  tipoLote: 'CAIXA_TESTE' | 'LOTE_PRINCIPAL'
  status: string
  dataEntrada: string | null
  dataSaida?: string | null
  tempoPermanenciaMin?: number | null
  ocorrencias?: Array<{
    id: string
    titulo: string
    descricao?: string | null
    dataOcorrencia: string
    interrompeSla: boolean
    resolvido?: boolean
    anexos?: Array<{ id: string; url: string; nomeArquivo: string }>
  }>
}

export interface NodeTrackItem {
  key: string
  setorId: string
  nome: string
  dataEntrada: string | null
  dataSaida?: string | null
  status: string
  ordem: number
  tempoPermanenciaMin?: number | null
  slaAlvoMin?: number | null
  bipagemApenasSaida?: boolean
  operadorEntradaNome?: string | null
  operadorSaidaNome?: string | null
  estacaoNome?: string | null
  ocorrencias?: Array<{
    id: string
    titulo: string
    descricao?: string | null
    dataOcorrencia: string
    interrompeSla: boolean
    resolvido?: boolean
    anexos?: Array<{ id: string; url: string; nomeArquivo: string }>
  }>
}

export interface OrdemOP {
  id: string
  codigoBarras: string
  status: string
  possuiCaixaTeste: boolean
  slasPorSetor?: Record<string, number> | null
  rotaSnapshot?: { slasPorSetor?: Record<string, number> | null } | null
  modelo?: {
    id: string
    nome: string
    referencia?: string
    codigoProduto?: string
    dataCorte?: string | null
    rotas?: Array<{ setorId?: string; setor?: { id: string; nome?: string }; ordem: number; slaAlvoMin?: number | null }>
  }
  planta?: { id: string; nome: string }
  historico: RastreamentoItem[]
  nodesCx: NodeTrackItem[]
  nodesLp: NodeTrackItem[]
  svgPathCx: string
  svgPathLp: string
}

export interface AuditNodeSelection {
  node: NodeTrackItem
  opCodigo: string
  modeloNome: string
}

export function sortNodesByRoute(
  nodes: NodeTrackItem[],
  rotasModelo: Array<{ setorId?: string; ordem: number }>
): NodeTrackItem[] {
  const rotasOrderMap: Record<string, number> = {}
  if (Array.isArray(rotasModelo)) {
    rotasModelo.forEach((r) => {
      const sId = r.setorId || (r as any).setor?.id
      if (sId) {
        rotasOrderMap[sId] = r.ordem || 1
      }
    })
  }

  return [...nodes].sort((a, b) => {
    const orderA = a.setorId === 'init' ? 0 : (rotasOrderMap[a.setorId] ?? 999)
    const orderB = b.setorId === 'init' ? 0 : (rotasOrderMap[b.setorId] ?? 999)

    if (orderA !== orderB) {
      return orderA - orderB
    }

    const dateA = a.dataEntrada ? new Date(a.dataEntrada).getTime() : 0
    const dateB = b.dataEntrada ? new Date(b.dataEntrada).getTime() : 0
    return dateA - dateB
  })
}

export function formatTimestampFormatado(isoDate: string | null | undefined, label: string): string {
  if (!isoDate) return `${label}: —`
  const formatted = formatDateTime(isoDate)
  return formatted === '—' ? `${label}: —` : `${label}: ${formatted}`
}

export function formatPermanencia(minutos: number | null | undefined): string {
  if (minutos === null || minutos === undefined) return 'Duração: —'
  if (minutos < 60) return `Duração: ${minutos} min`
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return `Duração: ${h}h ${m}min`
}

export function formatPrazoSetor(minutos: number | null | undefined): string {
  if (!minutos || minutos <= 0) return 'Sem Prazo'
  if (minutos % 1440 === 0) {
    const dias = minutos / 1440
    return `${dias} ${dias === 1 ? 'dia' : 'dias'}`
  }
  if (minutos >= 60) {
    const horas = Math.floor(minutos / 60)
    const restMin = minutos % 60
    if (restMin === 0) {
      return `${horas} ${horas === 1 ? 'hora' : 'horas'}`
    }
    return `${horas}h ${restMin}min`
  }
  return `${minutos} min`
}

export function formatEstacao(nome: string | null | undefined): string {
  if (!nome || !nome.trim() || nome === '—' || nome === 'null' || nome === 'undefined') {
    return 'Posto Manual'
  }
  return nome
}

export function useRastreamentoTv() {
  const route = useRoute()
  const router = useRouter()

  const loading = ref(true)
  const liveStatus = ref<'CONNECTED' | 'DISCONNECTED'>('DISCONNECTED')
  const ordens = ref<OrdemOP[]>([])
  const selectedOrdemId = ref<string>((route.params.ordemTesteId as string) || '')
  const isTvMode = ref(false)
  const now = ref(new Date())

  const selectedAuditNode = ref<AuditNodeSelection | null>(null)

  let socket: Socket | null = null
  let timerInterval: ReturnType<typeof setInterval> | null = null
  let socketRefreshTimer: ReturnType<typeof setTimeout> | null = null
  let wsDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let fetchAbortController: AbortController | null = null
  let socketRefreshInProgress = false

  const nodeRefs = ref<Record<string, HTMLElement>>({})
  const svgLineRefs = ref<Record<string, SVGPathElement>>({})

  function setNodeRef(el: any, key: string) {
    if (el) {
      nodeRefs.value[key] = el as HTMLElement
    }
  }

  function setSvgLineRef(el: any, key: string) {
    if (el) {
      svgLineRefs.value[key] = el as SVGPathElement
    }
  }

  function openAuditDrawer(node: NodeTrackItem, opCodigo: string, modeloNome: string) {
    selectedAuditNode.value = { node, opCodigo, modeloNome }
  }

  function closeAuditDrawer() {
    selectedAuditNode.value = null
  }

  const sortedOrdens = computed(() => {
    return ordens.value.map((ordem) => {
      const rotasModelo = (ordem.modelo as any)?.rotas || (ordem.modelo as any)?.rota_modelo || []
      return {
        ...ordem,
        nodesCx: sortNodesByRoute(ordem.nodesCx, rotasModelo).map((n, i) => ({ ...n, ordem: i + 1 })),
        nodesLp: sortNodesByRoute(ordem.nodesLp, rotasModelo).map((n, i) => ({ ...n, ordem: i + 1 })),
      }
    })
  })

  function getElapsedTimeInfo(node: NodeTrackItem) {
    if (!node.dataEntrada) return { text: 'Aguardando entrada', isOverdue: false, totalMins: 0 }

    const entryDate = new Date(node.dataEntrada).getTime()
    if (!Number.isFinite(entryDate)) return { text: 'Aguardando entrada', isOverdue: false, totalMins: 0 }
    const diffMs = now.value.getTime() - entryDate
    if (diffMs <= 0) return { text: '0m 0s', isOverdue: false, totalMins: 0 }

    const totalSecs = Math.floor(diffMs / 1000)
    const totalMins = Math.floor(totalSecs / 60)
    const hours = Math.floor(totalMins / 60)
    const mins = totalMins % 60
    const secs = totalSecs % 60

    const text = hours > 0 ? `${hours}h ${mins}min ${secs}s` : `${mins}min ${secs}s`
    const isOverdue = Boolean(node.slaAlvoMin && totalMins > node.slaAlvoMin)
    return { text, isOverdue, totalMins }
  }

  function scheduleOrdensRefresh() {
    if (wsDebounceTimer) {
      clearTimeout(wsDebounceTimer)
    }
    wsDebounceTimer = setTimeout(() => {
      wsDebounceTimer = null
      void fetchOrdensEPosicoes()
    }, 350)
  }

  function calculateTrackPath(nodes: NodeTrackItem[]): string {
    if (nodes.length < 2) return ''
    const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = []

    for (let i = 0; i < nodes.length - 1; i++) {
      const nodeA = nodes[i]
      const nodeB = nodes[i + 1]
      const elA = nodeRefs.value[nodeA.key]
      const elB = nodeRefs.value[nodeB.key]

      if (elA && elB && elA.offsetParent) {
        const containerRect = (elA.offsetParent as HTMLElement).getBoundingClientRect()
        const rectA = elA.getBoundingClientRect()
        const rectB = elB.getBoundingClientRect()

        const x1 = rectA.right - containerRect.left
        const y1 = rectA.top - containerRect.top + rectA.height / 2
        const x2 = rectB.left - containerRect.left
        const y2 = rectB.top - containerRect.top + rectB.height / 2

        segments.push({ x1, y1, x2, y2 })
      }
    }

    if (segments.length === 0) return ''

    let path = `M ${segments[0].x1} ${segments[0].y1}`
    for (const seg of segments) {
      const dx = Math.abs(seg.x2 - seg.x1)
      const cx1 = seg.x1 + Math.max(dx * 0.4, 20)
      const cy1 = seg.y1
      const cx2 = seg.x2 - Math.max(dx * 0.4, 20)
      const cy2 = seg.y2

      path += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${seg.x2} ${seg.y2}`
    }
    return path
  }

  function animateSvgPathsAndCards() {
    Object.values(svgLineRefs.value).forEach((lineEl) => {
      if (!lineEl) return
      try {
        const length = lineEl.getTotalLength()
        if (length <= 0) return
        gsap.killTweensOf(lineEl)
        gsap.set(lineEl, { strokeDasharray: length, strokeDashoffset: length })
        gsap.to(lineEl, {
          strokeDashoffset: 0,
          duration: 1.4,
          ease: 'cubic-bezier(0.175, 0.885, 0.32, 1.275)',
        })
      } catch {
        // Fallback silencioso
      }
    })

    gsap.fromTo(
      '.dynamic-node-card',
      { scale: 0.85, opacity: 0 },
      {
        scale: 1,
        opacity: 1,
        duration: 0.6,
        stagger: 0.06,
        ease: 'cubic-bezier(0.175, 0.885, 0.32, 1.275)',
      }
    )
  }

  const updateConnectorLines = () => {
    nextTick(() => {
      requestAnimationFrame(() => {
        for (const o of ordens.value) {
          o.svgPathCx = calculateTrackPath(o.nodesCx)
          o.svgPathLp = calculateTrackPath(o.nodesLp)
        }

        nextTick(() => {
          animateSvgPathsAndCards()
        })
      })
    })
  }

  async function fetchOrdensEPosicoes() {
    fetchAbortController?.abort()
    const controller = new AbortController()
    fetchAbortController = controller

    try {
      const res = await api.get('/lotes/rastreamento-tv', {
        params: { limit: 50 },
        signal: controller.signal,
      })
      const lotesBrutos: any[] = Array.isArray(res.data) ? res.data : (res.data?.data || [])

      const statusFinais = ['APROVADO', 'REPROVADO', 'LIBERADO_PRODUCAO', 'CANCELADO']
      const ordensAtivas = lotesBrutos.filter((o) => !statusFinais.includes(o.status))

      const ordensProcessadas: OrdemOP[] = ordensAtivas.map((ordem) => {
        const hist: RastreamentoItem[] = ordem.rastreamentos || []
        const rotasModelo = (ordem.modelo as any)?.rotas || (ordem.modelo as any)?.rota_modelo || []
        const slasDaRota: Record<string, number> = {}
        for (const etapa of rotasModelo) {
          const slaAlvoMin = etapa.slaAlvoMin ?? etapa.sla_alvo_min
          if (slaAlvoMin == null || !Number.isFinite(Number(slaAlvoMin))) continue
          const setorId = etapa.setorId || etapa.setor?.id
          const setorNome = etapa.setor?.nome || etapa.setorNome
          if (setorId) slasDaRota[setorId] = Number(slaAlvoMin)
          if (setorNome) slasDaRota[setorNome] = Number(slaAlvoMin)
        }
        const ordemQualquer: any = ordem
        const snapshot = ordem.rotaSnapshot || ordemQualquer.rota_snapshot
        const slasSnapshot = snapshot?.slasPorSetor || snapshot?.slas_por_setor || {}
        const slasOrdem = ordem.slasPorSetor || ordemQualquer.slas_por_setor || {}
        const mapaSlaDaOrdem = ordem.slasPorSetor ?? ordemQualquer.slas_por_setor
        const mapaSlaDoSnapshot = snapshot?.slasPorSetor ?? snapshot?.slas_por_setor
        const slasMap: Record<string, number> =
          mapaSlaDaOrdem != null ? slasOrdem : mapaSlaDoSnapshot != null ? slasSnapshot : slasDaRota
        const getSlaAlvoMin = (setorId: string, setorNome?: string | null): number | null => {
          const raw = slasMap[setorId] ?? (setorNome ? slasMap[setorNome] : undefined)
          const value = Number(raw)
          return raw != null && Number.isFinite(value) && value > 0 ? value : null
        }

        if (ordem.status === 'AGUARDANDO_MODELAGEM') {
          return {
            id: ordem.id,
            codigoBarras: ordem.codigoBarras,
            status: ordem.status,
            possuiCaixaTeste: false,
            slasPorSetor: ordem.slasPorSetor,
            modelo: ordem.modelo,
            planta: ordem.planta,
            historico: hist,
            nodesCx: [],
            nodesLp: [],
            svgPathCx: '',
            svgPathLp: '',
          }
        }

        const temCaixaTeste =
          (ordem.modelo as any)?.possuiCaixaTeste ||
          hist.some((h) => h.tipoLote === 'CAIXA_TESTE') ||
          ordem.possuiCaixaTeste

        const histCx = hist.filter((h) => h.tipoLote === 'CAIXA_TESTE')
        const histLp = hist.filter((h) => h.tipoLote === 'LOTE_PRINCIPAL')

        const mapHistoricoToNode = (h: RastreamentoItem, prefix: 'cx' | 'lp'): NodeTrackItem => ({
          key: `${prefix}-${ordem.id}-${h.setorId}-${h.id}`,
          setorId: h.setorId,
          nome: h.setor?.nome || 'Setor',
          dataEntrada: h.dataEntrada,
          dataSaida: h.dataSaida,
          status: h.status,
          ordem: 1,
          tempoPermanenciaMin: h.tempoPermanenciaMin ?? null,
          slaAlvoMin: getSlaAlvoMin(h.setorId, h.setor?.nome),
          bipagemApenasSaida: h.setor?.bipagemApenasSaida || false,
          operadorEntradaNome: h.operadorEntrada?.nomeCompleto || h.operadorEntrada?.usuario || null,
          operadorSaidaNome: h.operadorSaida?.nomeCompleto || h.operadorSaida?.usuario || null,
          estacaoNome: h.estacao?.descricao || h.estacao?.nome || (h.estacao as any)?.codigo || null,
          ocorrencias: h.ocorrencias || [],
        })

        const rawNodesCx: NodeTrackItem[] = histCx.map((h) => mapHistoricoToNode(h, 'cx'))
        const rawNodesLp: NodeTrackItem[] = histLp.map((h) => mapHistoricoToNode(h, 'lp'))

        const criarNodeInicial = (prefix: 'cx' | 'lp'): NodeTrackItem => ({
          key: `${prefix}-${ordem.id}-init`,
          setorId: 'init',
          nome: 'Conferência Inicial',
          dataEntrada: null,
          status: 'EM_PROCESSO',
          ordem: 1,
          tempoPermanenciaMin: null,
          slaAlvoMin: getSlaAlvoMin('init', 'Conferência Inicial'),
          bipagemApenasSaida: false,
          operadorEntradaNome: null,
          operadorSaidaNome: null,
          estacaoNome: 'Bancada Inicial',
          ocorrencias: [],
        })

        if (rawNodesCx.length === 0 && temCaixaTeste) {
          rawNodesCx.push(criarNodeInicial('cx'))
        }
        if (rawNodesLp.length === 0) {
          rawNodesLp.push(criarNodeInicial('lp'))
        }

        const nodesCx = sortNodesByRoute(rawNodesCx, rotasModelo).map((n, i) => ({
          ...n,
          ordem: i + 1,
        }))
        const nodesLp = sortNodesByRoute(rawNodesLp, rotasModelo).map((n, i) => ({
          ...n,
          ordem: i + 1,
        }))

        return {
          id: ordem.id,
          codigoBarras: ordem.codigoBarras,
          status: ordem.status,
          possuiCaixaTeste: Boolean(temCaixaTeste),
          slasPorSetor: ordem.slasPorSetor,
          modelo: ordem.modelo,
          historico: hist,
          nodesCx,
          nodesLp,
          svgPathCx: '',
          svgPathLp: '',
        }
      })

      ordens.value = ordensProcessadas

      if (!selectedOrdemId.value && ordens.value.length > 0) {
        selectedOrdemId.value = ordens.value[0].id
      }
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return
      console.error('[RastreamentoOrdemView] Erro ao carregar ordens:', err)
    } finally {
      loading.value = false
      updateConnectorLines()
    }
  }

  function scheduleSocketRefreshRetry() {
    if (socketRefreshTimer) return

    socketRefreshTimer = setTimeout(() => {
      socketRefreshTimer = null
      void refreshSocketSession()
    }, 15000)
  }

  async function refreshSocketSession() {
    if (socketRefreshInProgress || !socket) return

    socketRefreshInProgress = true
    socket.disconnect()

    try {
      const token = await refreshAccessToken()
      if (!socket) return
      socket.auth = { token }
      socket.connect()
    } catch (error: any) {
      if (isAuthSessionRejected(error)) {
        expireAuthSession()
        return
      }
      scheduleSocketRefreshRetry()
    } finally {
      socketRefreshInProgress = false
    }
  }

  function initWebSocket() {
    const socketUrl = getApiOrigin()
    const token = localStorage.getItem('erp_token') || localStorage.getItem('token') || ''

    socket = io(socketUrl, {
      path: getApiSocketPath(),
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
      withCredentials: true,
      auth: { token },
    })

    socket.on('connect', () => {
      liveStatus.value = 'CONNECTED'
    })

    socket.on('connect_error', (err: any) => {
      if (err?.message === 'TOKEN_EXPIRED') {
        liveStatus.value = 'DISCONNECTED'
        void refreshSocketSession()
        return
      }

      if (err?.message?.includes('Authentication error') || err?.message?.includes('token')) {
        console.warn('[WebSocket] Conexão rejeitada por autenticação. Interrompendo reconexões automáticas.')
        liveStatus.value = 'DISCONNECTED'
        socket?.disconnect()
      }
    })

    socket.on('disconnect', () => {
      liveStatus.value = 'DISCONNECTED'
    })

    socket.on('peca:avanco', () => {
      scheduleOrdensRefresh()
    })
    socket.on('rastreamento:atualizado', () => {
      scheduleOrdensRefresh()
    })
    socket.on('transferencia:realizada', () => {
      scheduleOrdensRefresh()
    })
    socket.on('transferencia:reaberta', () => {
      scheduleOrdensRefresh()
    })
  }

  function handleResize() {
    updateConnectorLines()
  }

  watch(selectedOrdemId, (newId) => {
    if (newId && newId !== route.params.ordemTesteId) {
      router.push({ name: 'rastreamento-ordem', params: { ordemTesteId: newId } })
    }
  })

  onMounted(() => {
    void fetchOrdensEPosicoes()
    initWebSocket()
    timerInterval = setInterval(() => {
      now.value = new Date()
    }, 1000)
    window.addEventListener('resize', handleResize)
  })

  onUnmounted(() => {
    if (wsDebounceTimer) {
      clearTimeout(wsDebounceTimer)
      wsDebounceTimer = null
    }
    fetchAbortController?.abort()
    fetchAbortController = null
    if (socketRefreshTimer) {
      clearTimeout(socketRefreshTimer)
      socketRefreshTimer = null
    }
    if (socket) {
      socket.disconnect()
      socket = null
    }
    if (timerInterval) {
      clearInterval(timerInterval)
    }
    window.removeEventListener('resize', handleResize)
    gsap.killTweensOf('*')
  })

  return {
    loading,
    liveStatus,
    ordens,
    selectedOrdemId,
    isTvMode,
    now,
    selectedAuditNode,
    sortedOrdens,
    setNodeRef,
    setSvgLineRef,
    openAuditDrawer,
    closeAuditDrawer,
    fetchOrdensEPosicoes,
    formatTimestampFormatado,
    formatPermanencia,
    formatPrazoSetor,
    formatEstacao,
    getElapsedTimeInfo,
    updateConnectorLines,
  }
}
