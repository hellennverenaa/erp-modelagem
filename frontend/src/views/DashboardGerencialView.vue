<script setup lang="ts">
import { devError } from '../utils/devLog'
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import api from '../api/axios'
import { criarCarregadorAnexosDashboard } from '../api/dashboard-anexos'
import AuthenticatedImage from '../components/common/AuthenticatedImage.vue'
import { getProductionSocket, subscribeSocketEvents } from '../api/socket'
import { authStore } from '../api/auth.store'
import PageHeader from '../components/ui/PageHeader.vue'
import DashboardGerencialMetrics from '../components/DashboardGerencialMetrics.vue'
import DashboardDetailModal from '../components/DashboardDetailModal.vue'
import type { DashboardDetailModalPayload, DashboardFilterOptions, FpyInspecaoDetalhe, FpySetor, GargaloItem, KpiAData, KpiBResumoItem, KpiCData, KpiDData, LeadTimeLoteDetalhe, RetrabalhoCasoDetalhe, RetrabalhoSetor, WipOrdemItem } from '../types/dashboardGerencial'
import {
  Image as ImageIcon,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  SlidersHorizontal
} from '@lucide/vue'

// ==========================================
// ESTADO REATIVO (PRESERVADO 100%)
// ==========================================
const loading = ref(true)
const fetchError = ref(false)
const hasSuccessfulFetch = ref(false)
const liveStatus = ref<'CONNECTED' | 'DISCONNECTED'>('DISCONNECTED')
let socket: ReturnType<typeof getProductionSocket> = null
let unsubscribeSocketEvents: (() => void) | null = null
let removeSocketStatusListeners: (() => void) | null = null

const plantaAtivaId = computed(() => authStore.plantaAtivaId.value || '')
const filtros = ref({
  setorId: '',
  dataInicio: '',
  dataFim: ''
})
const filtrosExpandidos = ref(false)
const opcoesFiltroCarregando = ref(false)
const erroOpcoesFiltro = ref(false)
const opcoesFiltro = ref<DashboardFilterOptions>({
  acessoTodasPlantas: false,
  plantaId: null,
  plantas: [],
  setores: []
})
const setoresDisponiveis = computed(() => opcoesFiltro.value.setores.filter(
  setor => !plantaAtivaId.value || setor.plantaId === plantaAtivaId.value
))
const periodoInvalido = computed(() => Boolean(
  filtros.value.dataInicio && filtros.value.dataFim && filtros.value.dataInicio > filtros.value.dataFim
))
const quantidadeFiltrosAtivos = computed(() => [
  filtros.value.setorId,
  filtros.value.dataInicio,
  filtros.value.dataFim
].filter(Boolean).length)

const kpiA = ref<KpiAData>({
  totalOrdensAtivas: 0,
  mediaCaixaTeste: 0,
  mediaLotePrincipal: 0,
  grafico: []
})

const kpiB = ref<GargaloItem[]>([])
const kpiBTotal = ref(0)
const kpiBResumo = ref<KpiBResumoItem[] | null>(null)

const kpiC = ref<KpiCData>({
  fpyGlobal: null,
  totalInspecoes: 0,
  setores: []
})

const kpiD = ref<KpiDData>({
  totalRetrabalhos: 0,
  setores: []
})

// Modal Galeria de Fotos & Modal Detalhes
const router = useRouter()
const modalGaleriaFotos = ref<string[] | null>(null)
const fotoIndexAtiva = ref(0)
const modalGaleriaDialogRef = ref<HTMLElement | null>(null)
const detailModalPayload = ref<DashboardDetailModalPayload | null>(null)
let lastFocusedElement: HTMLElement | null = null
const anexosDashboard = criarCarregadorAnexosDashboard()
const erroGaleria = ref('')
let aberturaGaleria = 0

watch(plantaAtivaId, () => {
  aberturaGaleria += 1
  anexosDashboard.cancelar()
  erroGaleria.value = ''
  fecharGaleria()
  fecharDetalhe()
}, { flush: 'sync' })

// Controle de rede e debounce para WebSocket
let kpiAbortController: AbortController | null = null
let wsRefreshTimer: ReturnType<typeof setTimeout> | undefined

type PeriodPreset = 'hoje' | '7dias' | '30dias'
const presetsPeriodo: { id: PeriodPreset; label: string }[] = [
  { id: 'hoje', label: 'Hoje' },
  { id: '7dias', label: '7 dias' },
  { id: '30dias', label: '30 dias' }
]

function formatDateInput(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const presetPeriodoAtivo = computed<PeriodPreset | null>(() => {
  const hoje = new Date()
  const fimEsperado = formatDateInput(hoje)
  if (filtros.value.dataFim !== fimEsperado) return null

  if (filtros.value.dataInicio === fimEsperado) return 'hoje'

  const seteDias = new Date(hoje)
  seteDias.setDate(hoje.getDate() - 6)
  if (filtros.value.dataInicio === formatDateInput(seteDias)) return '7dias'

  const trintaDias = new Date(hoje)
  trintaDias.setDate(hoje.getDate() - 29)
  if (filtros.value.dataInicio === formatDateInput(trintaDias)) return '30dias'

  return null
})

function aplicarPresetPeriodo(preset: PeriodPreset) {
  const jaAtivo = presetPeriodoAtivo.value === preset
  const hoje = new Date()
  const inicio = new Date(hoje)
  if (preset === '7dias') {
    inicio.setDate(hoje.getDate() - 6)
  } else if (preset === '30dias') {
    inicio.setDate(hoje.getDate() - 29)
  }
  filtros.value.dataInicio = formatDateInput(inicio)
  filtros.value.dataFim = formatDateInput(hoje)
  if (!jaAtivo) {
    fetchKpis()
  }
}

// ==========================================
// BUSCA DE DADOS (PRESERVADA 100%)
// ==========================================
async function fetchFilterOptions() {
  opcoesFiltroCarregando.value = true
  erroOpcoesFiltro.value = false

  try {
    const res = await api.get('/dashboard/filters')
    const raw = res.data ?? {}
    opcoesFiltro.value = {
      acessoTodasPlantas: raw?.acessoTodasPlantas === true,
      plantaId: raw?.plantaId ?? null,
      plantas: (raw?.plantas ?? []).map((planta: any) => ({
        id: planta?.id ?? '',
        nome: planta?.nome ?? 'Planta sem nome',
        ativo: planta?.ativo !== false
      })),
      setores: (raw?.setores ?? []).map((setor: any) => ({
        id: setor?.id ?? '',
        nome: setor?.nome ?? 'Setor sem nome',
        plantaId: setor?.plantaId ?? '',
        planta: setor?.planta ?? 'Planta não informada',
        ativo: setor?.ativo !== false
      }))
    }
  } catch (error) {
    erroOpcoesFiltro.value = true
    devError('[Dashboard] Erro ao carregar opções de filtro:', error)
  } finally {
    opcoesFiltroCarregando.value = false
  }
}

async function fetchKpis() {
  if (periodoInvalido.value) return
  kpiAbortController?.abort()
  const controller = new AbortController()
  kpiAbortController = controller

  fetchError.value = false
  if (!hasSuccessfulFetch.value) loading.value = true

  try {
    const params: Record<string, string> = {}
    if (plantaAtivaId.value) params.plantaId = plantaAtivaId.value
    if (filtros.value.setorId) params.setorId = filtros.value.setorId
    if (filtros.value.dataInicio) params.dataInicio = filtros.value.dataInicio
    if (filtros.value.dataFim) params.dataFim = filtros.value.dataFim

    const res = await api.get('/dashboard/kpis', { params, signal: controller.signal })
    const raw = res.data ?? {}

    kpiA.value = {
      totalOrdensAtivas: raw.kpiA?.totalOrdensAtivas ?? 0,
      mediaCaixaTeste: raw.kpiA?.mediaCaixaTeste ?? 0,
      mediaLotePrincipal: raw.kpiA?.mediaLotePrincipal ?? 0,
      grafico: (raw.kpiA?.grafico ?? []).map((g: any) => ({
        ordemId: g.ordemId ?? null,
        codigoBarras: g.codigoBarras ?? '',
        tipoLote: g.tipoLote ?? '',
        leadTimeHoras: g.leadTimeHoras ?? 0,
        modelo: g.modelo ?? '',
        marca: g.marca ?? '',
        marcaCorHex: g.marcaCorHex ?? null,
        dataInicio: g.dataInicio ?? '',
        status: g.status ?? undefined,
        etapaAtual: g.etapaAtual ?? undefined
      })),
      ordensAtivas: (raw.kpiA?.ordensAtivas ?? []).map((o: any): WipOrdemItem => ({
        ordemId: o.ordemId ?? '',
        ordemCodigo: o.ordemCodigo ?? 'N/A',
        modeloNome: o.modeloNome ?? 'N/A',
        marcaNome: o.marcaNome ?? 'N/A',
        marcaCorHex: o.marcaCorHex ?? null,
        tipoLote: o.tipoLote ?? 'LOTE_PRINCIPAL',
        setorAtual: o.setorAtual ?? 'Aguardando entrada',
        status: o.status ?? 'EM_ANDAMENTO',
        dataInicio: o.dataInicio ?? ''
      })),
      lotesCaixaTeste: (raw.kpiA?.lotesCaixaTeste ?? []).map((l: any): LeadTimeLoteDetalhe => ({
        ordemId: l.ordemId ?? '',
        ordemCodigo: l.ordemCodigo ?? 'N/A',
        modeloNome: l.modeloNome ?? 'N/A',
        marcaNome: l.marcaNome ?? 'N/A',
        marcaCorHex: l.marcaCorHex ?? null,
        leadTimeHoras: l.leadTimeHoras ?? 0,
        dataInicio: l.dataInicio ?? '',
        dataFim: l.dataFim ?? null
      })),
      lotesLotePrincipal: (raw.kpiA?.lotesLotePrincipal ?? []).map((l: any): LeadTimeLoteDetalhe => ({
        ordemId: l.ordemId ?? '',
        ordemCodigo: l.ordemCodigo ?? 'N/A',
        modeloNome: l.modeloNome ?? 'N/A',
        marcaNome: l.marcaNome ?? 'N/A',
        marcaCorHex: l.marcaCorHex ?? null,
        leadTimeHoras: l.leadTimeHoras ?? 0,
        dataInicio: l.dataInicio ?? '',
        dataFim: l.dataFim ?? null
      }))
    }

    kpiB.value = (raw.kpiB ?? []).map((b: any) => ({
      id: b.id ?? '',
      ordemId: b.ordemId ?? null,
      ordemCodigo: b.ordemCodigo ?? 'N/A',
      modeloNome: b.modeloNome ?? 'N/A',
      marcaNome: b.marcaNome ?? 'N/A',
      titulo: b.titulo ?? '',
      descricao: b.descricao ?? '',
      tipoOcorrencia: b.tipoOcorrencia ?? '',
      gravidade: b.gravidade ?? 'BAIXA',
      status: b.status ?? '',
      dataOcorrencia: b.dataOcorrencia ?? '',
      criadoEm: b.criadoEm ?? b.dataOcorrencia ?? '',
      setorId: b.setorId ?? '',
      setor: b.setor ?? 'N/A',
      setorNome: b.setorNome ?? b.setor ?? 'N/A',
      plantaId: b.plantaId ?? null,
      planta: b.planta ?? 'N/A',
      reportadoPor: b.reportadoPor ?? 'N/A',
      responsavelNome: b.responsavelNome ?? b.reportadoPor ?? 'N/A',
      interrompeSla: Boolean(b.interrompeSla),
      pecasAfetadas: Array.isArray(b.pecasAfetadas) ? b.pecasAfetadas : [],
      totalFotos: b.totalFotos ?? 0
    }))
    kpiBTotal.value = Math.max(kpiB.value.length, Number(raw.kpiBTotal ?? kpiB.value.length) || 0)
    kpiBResumo.value = Array.isArray(raw.kpiBResumo)
      ? raw.kpiBResumo.map((item: any): KpiBResumoItem => ({
          setorId: item.setorId ?? null,
          setor: item.setor ?? 'N/A',
          plantaId: item.plantaId ?? null,
          planta: item.planta ?? 'N/A',
          gravidade: item.gravidade ?? 'BAIXA',
          quantidade: Number(item.quantidade) || 0
        }))
      : null

    kpiC.value = {
      fpyGlobal: raw.kpiC?.fpyGlobal ?? null,
      totalInspecoes: raw.kpiC?.totalInspecoes ?? 0,
      setores: (raw.kpiC?.setores ?? []).map((s: any): FpySetor => ({
        setorId: s.setorId ?? '',
        setor: s.setor ?? 'N/A',
        plantaId: s.plantaId ?? '',
        planta: s.planta ?? 'N/A',
        totalInspecoes: s.totalInspecoes ?? 0,
        aprovadasPrimeira: s.aprovadasPrimeira ?? 0,
        fpyPercentual: s.fpyPercentual ?? 0
      })),
      inspecoes: (raw.kpiC?.inspecoes ?? []).map((i: any): FpyInspecaoDetalhe => ({
        id: i.id ?? '',
        ordemId: i.ordemId ?? null,
        ordemCodigo: i.ordemCodigo ?? 'N/A',
        modeloNome: i.modeloNome ?? 'N/A',
        marcaNome: i.marcaNome ?? 'N/A',
        setorId: i.setorId ?? '',
        setorNome: i.setorNome ?? 'N/A',
        resultado: i.resultado ?? '',
        inspetoraNome: i.inspetoraNome ?? 'N/A',
        dataInspecao: i.dataInspecao ?? ''
      }))
    }

    kpiD.value = {
      totalRetrabalhos: raw.kpiD?.totalRetrabalhos ?? 0,
      setores: (raw.kpiD?.setores ?? []).map((d: any): RetrabalhoSetor => ({
        setorId: d.setorId ?? '',
        setorOrigem: d.setorOrigem ?? 'N/A',
        plantaId: d.plantaId ?? '',
        planta: d.planta ?? 'N/A',
        totalRetrabalhos: d.totalRetrabalhos ?? 0,
        tempoMedioMin: d.tempoMedioMin == null ? null : Number(d.tempoMedioMin),
        tiposDivergencia: d.tiposDivergencia ?? '',
        percentualDoTotal: d.percentualDoTotal ?? 0
      })),
      casos: (raw.kpiD?.casos ?? []).map((c: any): RetrabalhoCasoDetalhe => ({
        id: c.id ?? '',
        ordemId: c.ordemId ?? null,
        ordemCodigo: c.ordemCodigo ?? 'N/A',
        modeloNome: c.modeloNome ?? 'N/A',
        marcaNome: c.marcaNome ?? 'N/A',
        setorOrigemId: c.setorOrigemId ?? '',
        setorOrigemNome: c.setorOrigemNome ?? 'N/A',
        motivo: c.motivo ?? 'Não especificado',
        pecaNome: c.pecaNome ?? 'Lote geral',
        dataHora: c.dataHora ?? '',
        tempoMin: c.tempoMin == null ? null : Number(c.tempoMin),
        status: c.status ?? 'PENDENTE'
      }))
    }
    hasSuccessfulFetch.value = true
  } catch (error) {
    if (
      axios.isCancel(error) ||
      (error as { code?: string; name?: string })?.code === 'ERR_CANCELED' ||
      (error as { name?: string })?.name === 'AbortError' ||
      (error as { name?: string })?.name === 'CanceledError'
    ) {
      return
    }
    fetchError.value = true
    devError('[Dashboard] Erro ao buscar KPIs:', error)
  } finally {
    if (kpiAbortController === controller) {
      kpiAbortController = null
      loading.value = false
    }
  }
}

function limparFiltros() {
  filtros.value = { setorId: '', dataInicio: '', dataFim: '' }
  fetchKpis()
}

// ==========================================
// WEBSOCKET (PRESERVADO 100%)
// ==========================================
function initWebSocket() {
  unsubscribeSocketEvents?.()
  removeSocketStatusListeners?.()

  socket = getProductionSocket()
  if (!socket) {
    liveStatus.value = 'DISCONNECTED'
    return
  }

  liveStatus.value = socket.connected ? 'CONNECTED' : 'DISCONNECTED'

  const onConnect = () => { liveStatus.value = 'CONNECTED' }
  const onDisconnect = () => { liveStatus.value = 'DISCONNECTED' }
  const onConnectError = (err: any) => {
    if (err?.message?.includes('token') || err?.message === 'TOKEN_EXPIRED') {
      liveStatus.value = 'DISCONNECTED'
    }
  }

  socket.on('connect', onConnect)
  socket.on('disconnect', onDisconnect)
  socket.on('connect_error', onConnectError)

  const currentSocket = socket
  removeSocketStatusListeners = () => {
    currentSocket.off('connect', onConnect)
    currentSocket.off('disconnect', onDisconnect)
    currentSocket.off('connect_error', onConnectError)
  }

  const refreshEvents = [
    'peca:avanco',
    'rastreamento:atualizado',
    'gargalo:update',
    'ocorrencia:criada',
    'ocorrencia:atualizada',
    'ocorrencia:resolvida',
    'dashboard:update',
    'ordem:status',
    'ordem:atualizada',
    'transferencia:realizada',
    'transferencia:reaberta',
  ]
  unsubscribeSocketEvents = subscribeSocketEvents(refreshEvents, scheduleWsRefresh)
}

function scheduleWsRefresh() {
  if (wsRefreshTimer !== undefined) {
    clearTimeout(wsRefreshTimer)
  }
  wsRefreshTimer = setTimeout(() => {
    wsRefreshTimer = undefined
    fetchKpis()
  }, 500)
}

// ==========================================
// GALERIA DE FOTOS (PRESERVADA 100%)
// ==========================================
async function abrirGaleria(ocorrenciaId: string) {
  const abertura = ++aberturaGaleria
  const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null
  erroGaleria.value = ''
  try {
    const anexos = await anexosDashboard.carregar(plantaAtivaId.value, ocorrenciaId)
    if (abertura !== aberturaGaleria) return
    if (anexos.length === 0) {
      erroGaleria.value = 'A ocorrência não possui fotos disponíveis.'
      return
    }
    lastFocusedElement = origem
    modalGaleriaFotos.value = anexos
    fotoIndexAtiva.value = 0
    await nextTick()
    if (abertura === aberturaGaleria) modalGaleriaDialogRef.value?.focus()
  } catch (error) {
    if (abertura !== aberturaGaleria) return
    erroGaleria.value = 'Não foi possível carregar as fotos. Tente novamente.'
    devError('[Dashboard] Erro ao carregar anexos:', error)
  }
}

function fecharGaleria() {
  modalGaleriaFotos.value = null
  fotoIndexAtiva.value = 0
  lastFocusedElement?.focus()
  lastFocusedElement = null
}

function abrirDetalhe(payload: DashboardDetailModalPayload) {
  aberturaGaleria += 1
  erroGaleria.value = ''
  detailModalPayload.value = payload
}

function fecharDetalhe() {
  aberturaGaleria += 1
  erroGaleria.value = ''
  detailModalPayload.value = null
}

function irParaOrdem(destino: { ordemId?: string | null; ordemCodigo: string }) {
  fecharDetalhe()
  const query = destino.ordemCodigo && destino.ordemCodigo !== 'N/A' ? { busca: destino.ordemCodigo } : {}
  void router.push({ name: 'ordens', query })
}

function handleModalKeydown(event: KeyboardEvent) {
  if (modalGaleriaFotos.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      fecharGaleria()
    } else if (event.key === 'ArrowLeft' && modalGaleriaFotos.value.length > 1) {
      event.preventDefault()
      fotoAnterior()
    } else if (event.key === 'ArrowRight' && modalGaleriaFotos.value.length > 1) {
      event.preventDefault()
      fotoProxima()
    }
    return
  }

  if (detailModalPayload.value && event.key === 'Escape') {
    event.preventDefault()
    fecharDetalhe()
  }
}

function fotoAnterior() {
  if (!modalGaleriaFotos.value) return
  fotoIndexAtiva.value = (fotoIndexAtiva.value - 1 + modalGaleriaFotos.value.length) % modalGaleriaFotos.value.length
}

function fotoProxima() {
  if (!modalGaleriaFotos.value) return
  fotoIndexAtiva.value = (fotoIndexAtiva.value + 1) % modalGaleriaFotos.value.length
}

// ==========================================
// FORMATAÇÃO (PRESERVADA 100%)
// ==========================================
function formatHour(val: number | null | undefined) {
  const n = val ?? 0
  if (n === 0 || isNaN(n)) return '0min'
  const h = Math.floor(n)
  const m = Math.round((n - h) * 60)
  if (h === 0) return `${m}min`
  return `${h}h ${m}min`
}

function formatDate(d: string) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

// ==========================================
// LIFECYCLE (PRESERVADO 100%)
// ==========================================
onMounted(async () => {
  window.addEventListener('keydown', handleModalKeydown)
  await Promise.all([fetchFilterOptions(), fetchKpis()])
  initWebSocket()
})

onUnmounted(() => {
  aberturaGaleria += 1
  anexosDashboard.cancelar()
  window.removeEventListener('keydown', handleModalKeydown)
  if (wsRefreshTimer !== undefined) {
    clearTimeout(wsRefreshTimer)
    wsRefreshTimer = undefined
  }
  kpiAbortController?.abort()
  kpiAbortController = null
  unsubscribeSocketEvents?.()
  unsubscribeSocketEvents = null
  removeSocketStatusListeners?.()
  removeSocketStatusListeners = null
})
</script>

<template>
  <div class="page-container">
    <!-- Cabeçalho padrão claro da aplicação -->
    <PageHeader
      title="Torre de Controle de Produção"
      subtitle="Lead Time de calçados, Saúde Operacional, First Pass Yield (FPY) e retrabalho por setor"
      :breadcrumbs="[{ label: 'Acesso Rápido' }, { label: 'Torre de Controle' }]"
    >
      <template #actions>
        <div
          class="inline-flex items-center gap-1"
          role="group"
          aria-label="Presets de período"
        >
          <button
            v-for="preset in presetsPeriodo"
            :key="preset.id"
            type="button"
            class="rounded-lg border px-3 py-1.5 text-xs transition-colors"
            :class="presetPeriodoAtivo === preset.id
              ? 'border-blue-200 bg-blue-50 font-semibold text-blue-700'
              : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'"
            :aria-pressed="presetPeriodoAtivo === preset.id"
            @click="aplicarPresetPeriodo(preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>

        <button
          type="button"
          :aria-expanded="filtrosExpandidos"
          aria-controls="dashboard-filtros-opcoes"
          class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
          :class="filtrosExpandidos || quantidadeFiltrosAtivos > 0
            ? 'border-blue-200 bg-blue-50 text-blue-700'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'"
          @click="filtrosExpandidos = !filtrosExpandidos"
        >
          <SlidersHorizontal :size="14" class="text-slate-500" aria-hidden="true" />
          <span>Filtros</span>
          <span
            v-if="quantidadeFiltrosAtivos > 0"
            class="num-exec rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
          >
            {{ quantidadeFiltrosAtivos }}
          </span>
          <ChevronDown
            :size="14"
            class="text-slate-400 transition-transform duration-150"
            :class="{ 'rotate-180': filtrosExpandidos }"
            aria-hidden="true"
          />
        </button>

        <span
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600"
        >
          <span class="relative flex h-2 w-2 shrink-0">
            <span
              v-if="liveStatus === 'CONNECTED'"
              class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"
            ></span>
            <span
              class="relative inline-flex h-2 w-2 rounded-full"
              :class="liveStatus === 'CONNECTED' ? 'bg-emerald-500' : 'bg-slate-400'"
            ></span>
          </span>
          <span>{{ liveStatus === 'CONNECTED' ? 'Live Sync Ativo' : 'Offline' }}</span>
        </span>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
          @click="fetchKpis"
          :disabled="loading"
          aria-label="Atualizar indicadores"
        >
          <RefreshCw :size="14" class="text-slate-500" :class="{ 'animate-spin': loading }" aria-hidden="true" />
          <span>Atualizar</span>
        </button>
      </template>
    </PageHeader>

    <!-- Painel expansível de filtros -->
    <div
      v-show="filtrosExpandidos"
      id="dashboard-filtros-opcoes"
      class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
        <label class="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Setor
          <select
            v-model="filtros.setorId"
            class="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="">
              {{ opcoesFiltroCarregando ? 'Carregando setores...' : erroOpcoesFiltro ? 'Falha ao carregar setores' : 'Todos os setores' }}
            </option>
            <option v-if="!opcoesFiltroCarregando && !erroOpcoesFiltro && setoresDisponiveis.length === 0" disabled value="__sem_setores">
              Nenhum setor disponível
            </option>
            <option v-for="setor in setoresDisponiveis" :key="setor.id" :value="setor.id">
              {{ setor.nome }}{{ setor.ativo ? '' : ' (inativo)' }}
            </option>
          </select>
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Data inicial
          <input
            v-model="filtros.dataInicio"
            type="date"
            class="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Data final
          <input
            v-model="filtros.dataFim"
            type="date"
            class="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </label>

        <div class="flex items-end gap-2">
          <button
            type="button"
            class="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="periodoInvalido || loading"
            @click="fetchKpis"
          >
            Aplicar
          </button>
          <button
            type="button"
            class="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            :disabled="loading"
            @click="limparFiltros"
          >
            Limpar
          </button>
        </div>
      </div>

      <div v-if="erroOpcoesFiltro" role="alert" class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-rose-600">
        <span>Não foi possível carregar os setores. Confira a conexão com o servidor.</span>
        <button type="button" class="font-semibold underline underline-offset-2" :disabled="opcoesFiltroCarregando" @click="fetchFilterOptions">
          Tentar novamente
        </button>
      </div>
      <p v-else-if="!opcoesFiltroCarregando && setoresDisponiveis.length === 0" class="mt-2 text-xs text-slate-500">
        Nenhum setor disponível para este escopo.
      </p>
      <p v-if="periodoInvalido" class="mt-2 text-xs font-medium text-rose-600">A data inicial deve ser anterior ou igual à data final.</p>
      <p v-else class="mt-2 text-xs text-slate-500">Período inclusivo; o setor filtra os registros conforme a regra de cada indicador.</p>
    </div>

      <!-- Erro de comunicação -->
      <div
        v-if="fetchError"
        role="alert"
        class="flex flex-col gap-3 rounded-card border border-rose-200 bg-rose-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p class="text-xs font-semibold text-rose-800">
            {{ hasSuccessfulFetch ? 'Falha ao atualizar os indicadores.' : 'Não foi possível carregar os indicadores.' }}
          </p>
          <p class="mt-0.5 text-[11px] text-rose-700">
            {{ hasSuccessfulFetch ? 'Os últimos dados carregados continuam visíveis.' : 'Verifique a conexão e tente novamente.' }}
          </p>
        </div>
        <button
          type="button"
          class="inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-rose-200 bg-surface-card px-3 py-2 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-wait disabled:opacity-60"
          @click="fetchKpis"
          :disabled="loading"
        >
          <RefreshCw :size="13" :class="{ 'animate-spin': loading }" />
          Tentar novamente
        </button>
      </div>

      <!-- Skeleton alinhado à arquitetura 3 / 8-4 / 5-7 -->
      <div v-if="loading" class="grid grid-cols-1 gap-4 animate-pulse md:grid-cols-2 lg:grid-cols-12" aria-label="Carregando indicadores">
        <div class="grid grid-cols-1 gap-4 md:col-span-2 md:grid-cols-3 lg:col-span-12">
          <div v-for="item in 3" :key="'kpi-' + item" class="h-[124px] rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div class="h-3 w-24 rounded bg-slate-200"></div>
            <div class="mt-4 h-7 w-28 rounded bg-slate-200"></div>
            <div class="mt-4 h-2 w-full rounded bg-slate-100"></div>
          </div>
        </div>
        <div class="h-96 rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm md:col-span-2 lg:col-span-8">
          <div class="h-4 w-48 rounded bg-slate-200"></div>
          <div class="mt-7 h-48 rounded-xl bg-slate-100"></div>
        </div>
        <div class="h-96 rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm md:col-span-2 lg:col-span-4">
          <div class="h-4 w-40 rounded bg-slate-200"></div>
          <div class="mt-5 h-20 rounded-lg bg-slate-100"></div>
          <div class="mt-4 h-20 rounded-lg bg-slate-100"></div>
        </div>
        <div class="h-80 rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm md:col-span-1 lg:col-span-5">
          <div class="h-4 w-40 rounded bg-slate-200"></div>
          <div class="mx-auto mt-7 h-28 w-44 rounded-t-full bg-slate-100"></div>
          <div class="mt-5 h-2 rounded bg-slate-100"></div>
        </div>
        <div class="h-80 rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm md:col-span-1 lg:col-span-7">
          <div class="h-4 w-56 rounded bg-slate-200"></div>
          <div class="mt-6 space-y-5">
            <div class="h-7 rounded bg-slate-100"></div>
            <div class="h-7 rounded bg-slate-100"></div>
            <div class="h-7 rounded bg-slate-100"></div>
          </div>
        </div>
      </div>

      <DashboardGerencialMetrics
        v-else-if="hasSuccessfulFetch"
        :kpi-a="kpiA"
        :kpi-b="kpiB"
        :kpi-b-total="kpiBTotal"
        :kpi-b-resumo="kpiBResumo"
        :kpi-c="kpiC"
        :kpi-d="kpiD"
        :format-hour="formatHour"
        :format-date="formatDate"
        @abrir-galeria="abrirGaleria"
        @abrir-detalhe="abrirDetalhe"
      />

      <p v-if="erroGaleria && !detailModalPayload" role="alert" class="mt-2 text-sm text-rose-600">{{ erroGaleria }}</p>

      <DashboardDetailModal
        :payload="detailModalPayload"
        :erro-galeria="erroGaleria"
        :format-hour="formatHour"
        @fechar="fecharDetalhe"
        @abrir-galeria="abrirGaleria"
        @ir-para-ordem="irParaOrdem"
      />

      <!-- ══════════════════════════════════════════════════════════════ -->
      <!-- MODAL · GALERIA DE FOTOS DO DESVIO (PALETA CLARA/AZUL-NEUTRO)  -->
      <!-- ══════════════════════════════════════════════════════════════ -->
      <Transition name="tc-modal-fade">
        <div
          v-if="modalGaleriaFotos"
          class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          @click.self="fecharGaleria"
        >
          <div
            ref="modalGaleriaDialogRef"
            role="dialog"
            aria-modal="true"
            aria-labelledby="galeria-modal-titulo"
            tabindex="-1"
            class="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-xl max-w-4xl w-full overflow-hidden flex flex-col animate-scale-in focus:outline-none"
          >
            <!-- Header do Modal -->
            <div class="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-white">
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 rounded-lg border border-blue-200 bg-blue-50 text-blue-600 flex items-center justify-center">
                  <ImageIcon :size="16" />
                </div>
                <div>
                  <h3 id="galeria-modal-titulo" class="text-sm font-bold text-slate-900">
                    Registro de Não Conformidade
                  </h3>
                  <span class="text-xs tabular-nums text-slate-500">
                    Foto {{ fotoIndexAtiva + 1 }} de {{ modalGaleriaFotos.length }}
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                @click="fecharGaleria"
                aria-label="Fechar galeria"
              >
                <X :size="16" class="stroke-[2.5]" />
              </button>
            </div>

            <!-- Área Central da Foto -->
            <div class="relative bg-slate-100/80 flex items-center justify-center min-h-[340px] max-h-[62vh] select-none overflow-hidden p-4">
              <AuthenticatedImage
                :src="modalGaleriaFotos[fotoIndexAtiva] || ''"
                alt="Foto do desvio de qualidade"
                class="max-w-full max-h-[58vh] object-contain block rounded-xl border border-slate-200/80 bg-white transition-opacity duration-200 shadow-sm"
              />

              <!-- Botões de Navegação Anterior/Próxima -->
              <button
                v-if="modalGaleriaFotos.length > 1"
                type="button"
                class="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white text-slate-700 border border-slate-200 shadow-md flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                @click="fotoAnterior"
                aria-label="Foto anterior"
              >
                <ChevronLeft :size="20" class="stroke-[2.5]" />
              </button>
              <button
                v-if="modalGaleriaFotos.length > 1"
                type="button"
                class="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white text-slate-700 border border-slate-200 shadow-md flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                @click="fotoProxima"
                aria-label="Próxima foto"
              >
                <ChevronRight :size="20" class="stroke-[2.5]" />
              </button>
            </div>

            <!-- Barra de Miniaturas (Thumbnails) -->
            <div v-if="modalGaleriaFotos.length > 1" class="flex gap-2 p-3.5 bg-white border-t border-slate-100 overflow-x-auto justify-center">
              <button
                v-for="(foto, i) in modalGaleriaFotos"
                :key="i"
                type="button"
                class="w-12 h-12 rounded-xl overflow-hidden cursor-pointer transition-all border-2 flex-shrink-0"
                :class="fotoIndexAtiva === i ? 'border-blue-600 ring-2 ring-blue-600/20 scale-105 opacity-100' : 'border-slate-200 opacity-70 hover:opacity-100'"
                :aria-label="`Selecionar foto ${i + 1} de ${modalGaleriaFotos.length}`"
                :aria-current="fotoIndexAtiva === i ? 'true' : undefined"
                @click="fotoIndexAtiva = i"
              >
                <AuthenticatedImage :src="foto" :alt="`Miniatura da foto ${i + 1}`" class="w-full h-full object-cover" />
              </button>
            </div>

            <!-- Footer do Modal -->
            <div class="flex items-center justify-between px-5 py-3 border-t border-slate-100 bg-slate-50/70">
              <span class="text-xs text-slate-500">
                Evidência vinculada à Ordem de Produção
              </span>
              <button
                type="button"
                class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors active:scale-95 cursor-pointer"
                @click="fecharGaleria"
              >
                Fechar Visualização
              </button>
            </div>
          </div>
        </div>
      </Transition>
  </div>
</template>

<style scoped>
/* ═══════════════════════════════════════════════════════════
   MICRO-ANIMAÇÕES & TRANSIÇÕES DO MODAL
═══════════════════════════════════════════════════════════ */
.tc-modal-fade-enter-active,
.tc-modal-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.tc-modal-fade-enter-from,
.tc-modal-fade-leave-to {
  opacity: 0;
}

.animate-scale-in {
  animation: scaleIn 0.2s cubic-bezier(0.23, 1, 0.32, 1);
}

@keyframes scaleIn {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .animate-scale-in {
    animation: none;
  }
}

/* Custom Scrollbar Industrial Fino */
::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}

::-webkit-scrollbar-track {
  background: #f1f5f9;
  border-radius: 9999px;
}

::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 9999px;
}

::-webkit-scrollbar-thumb:hover {
  background: #94a3b8;
}
</style>
