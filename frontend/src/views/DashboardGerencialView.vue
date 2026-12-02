<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import axios from 'axios'
import { io } from 'socket.io-client'
import api, { getApiOrigin, getApiSocketPath } from '../api/axios'
import { authStore } from '../api/auth.store'
import DashboardGerencialMetrics from '../components/DashboardGerencialMetrics.vue'
import type { DashboardFilterOptions, FpySetor, GargaloItem, KpiAData, KpiCData, KpiDData, RetrabalhoSetor } from '../types/dashboardGerencial'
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
let socket: any = null

const filtros = ref({
  plantaId: '',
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
  setor => !filtros.value.plantaId || setor.plantaId === filtros.value.plantaId
))
const periodoInvalido = computed(() => Boolean(
  filtros.value.dataInicio && filtros.value.dataFim && filtros.value.dataInicio > filtros.value.dataFim
))
const quantidadeFiltrosAtivos = computed(() => [
  opcoesFiltro.value.acessoTodasPlantas && filtros.value.plantaId,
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

const kpiC = ref<KpiCData>({
  fpyGlobal: null,
  totalInspecoes: 0,
  setores: []
})

const kpiD = ref<KpiDData>({
  totalRetrabalhos: 0,
  setores: []
})

// Modal Galeria de Fotos
const modalGaleriaFotos = ref<string[] | null>(null)
const fotoIndexAtiva = ref(0)
const modalGaleriaDialogRef = ref<HTMLElement | null>(null)
let lastFocusedElement: HTMLElement | null = null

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
    console.error('[Dashboard] Erro ao carregar opções de filtro:', error)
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
    if (opcoesFiltro.value.acessoTodasPlantas && filtros.value.plantaId) params.plantaId = filtros.value.plantaId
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
        codigoBarras: g.codigoBarras ?? '',
        tipoLote: g.tipoLote ?? '',
        leadTimeHoras: g.leadTimeHoras ?? 0,
        modelo: g.modelo ?? '',
        marca: g.marca ?? '',
        dataInicio: g.dataInicio ?? ''
      }))
    }

    kpiB.value = (raw.kpiB ?? []).map((b: any) => ({
      id: b.id ?? '',
      titulo: b.titulo ?? '',
      descricao: b.descricao ?? '',
      tipoOcorrencia: b.tipoOcorrencia ?? '',
      gravidade: b.gravidade ?? 'BAIXA',
      status: b.status ?? '',
      dataOcorrencia: b.dataOcorrencia ?? '',
      setorId: b.setorId ?? '',
      setor: b.setor ?? 'N/A',
      plantaId: b.plantaId ?? null,
      planta: b.planta ?? 'N/A',
      reportadoPor: b.reportadoPor ?? 'N/A',
      totalFotos: b.totalFotos ?? 0,
      fotos: b.fotos ?? []
    }))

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
    console.error('[Dashboard] Erro ao buscar KPIs:', error)
  } finally {
    if (kpiAbortController === controller) {
      kpiAbortController = null
      loading.value = false
    }
  }
}

function atualizarSetorSelecionado() {
  if (filtros.value.setorId && !setoresDisponiveis.value.some(setor => setor.id === filtros.value.setorId)) {
    filtros.value.setorId = ''
  }
}

function limparFiltros() {
  filtros.value = { plantaId: '', setorId: '', dataInicio: '', dataFim: '' }
  fetchKpis()
}

// ==========================================
// WEBSOCKET (PRESERVADO 100%)
// ==========================================
function initWebSocket() {
  const socketUrl = getApiOrigin()
  const token = localStorage.getItem('erp_token') || localStorage.getItem('token') || ''

  socket = io(socketUrl, {
    path: getApiSocketPath(),
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1500,
    withCredentials: true,
    auth: { token }
  })

  socket.on('connect', () => { liveStatus.value = 'CONNECTED' })
  socket.on('disconnect', () => { liveStatus.value = 'DISCONNECTED' })
  socket.on('connect_error', (err: any) => {
    if (err?.message?.includes('token') || err?.message === 'TOKEN_EXPIRED') {
      liveStatus.value = 'DISCONNECTED'
      socket?.disconnect()
    }
  })

  const refreshEvents = [
    'peca:avanco', 'rastreamento:atualizado',
    'gargalo:update', 'ocorrencia:criada',
    'ocorrencia:atualizada', 'ocorrencia:resolvida',
    'dashboard:update'
  ]
  refreshEvents.forEach(evt => socket.on(evt, scheduleWsRefresh))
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
function getFotoUrl(path: string) {
  if (!path) return ''
  if (path.startsWith('http')) return path
  const base = getApiOrigin()
  return `${base}/${path.replace(/^\//, '')}`
}

async function abrirGaleria(fotos: string[]) {
  if (!fotos?.length) return
  lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null
  modalGaleriaFotos.value = fotos
  fotoIndexAtiva.value = 0
  await nextTick()
  modalGaleriaDialogRef.value?.focus()
}

function fecharGaleria() {
  modalGaleriaFotos.value = null
  fotoIndexAtiva.value = 0
  lastFocusedElement?.focus()
  lastFocusedElement = null
}

function handleModalKeydown(event: KeyboardEvent) {
  if (!modalGaleriaFotos.value) return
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
  window.removeEventListener('keydown', handleModalKeydown)
  if (wsRefreshTimer !== undefined) {
    clearTimeout(wsRefreshTimer)
    wsRefreshTimer = undefined
  }
  kpiAbortController?.abort()
  kpiAbortController = null
  socket?.disconnect()
})
</script>

<template>
  <div class="tc-root min-h-full w-full bg-[#edf1f7] pb-6 text-slate-900 antialiased selection:bg-blue-700 selection:text-white">
    <div class="w-full space-y-4 px-6 py-4">

      <!-- Cabeçalho executivo escuro integrado -->
      <header class="command-bar rounded-2xl px-4 py-3.5 text-slate-100 sm:px-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <!-- Esquerda: Título & Subtítulo -->
          <div class="min-w-0">
            <h1 class="text-lg font-bold tracking-[-0.025em] text-white sm:text-[21px]">
              Torre de Controle de Produção
            </h1>
            <p class="mt-0.5 truncate text-xs font-normal text-slate-300/90">
              Lead Time de calçados, Saúde Operacional, First Pass Yield (FPY) e retrabalho por setor
            </p>
          </div>

          <!-- Direita: Presets + Botão Filtros + Live Sync + Atualizar -->
          <div class="flex flex-wrap items-center gap-2">
            <div
              class="inline-flex items-center rounded-xl border border-slate-600/50 bg-slate-900/75 p-0.5"
              role="group"
              aria-label="Presets de período"
            >
              <button
                v-for="preset in presetsPeriodo"
                :key="preset.id"
                type="button"
                class="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.97]"
                :class="presetPeriodoAtivo === preset.id
                  ? 'border-blue-300/35 bg-brand-primary text-white shadow-[0_2px_8px_rgba(29,78,216,0.4)]'
                  : 'border-transparent text-slate-300 hover:text-white'"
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
              class="inline-flex items-center gap-1.5 rounded-xl border border-slate-600/60 bg-slate-800/70 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700/80"
              @click="filtrosExpandidos = !filtrosExpandidos"
            >
              <SlidersHorizontal :size="14" class="text-sky-400" aria-hidden="true" />
              <span>Filtros</span>
              <span
                v-if="quantidadeFiltrosAtivos > 0"
                class="num-exec rounded bg-blue-500/30 px-1.5 py-0.5 text-[10px] font-bold text-sky-200"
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
              class="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold"
              :class="liveStatus === 'CONNECTED'
                ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-600/60 bg-slate-800/80 text-slate-300'"
            >
              <span class="relative flex h-2 w-2 shrink-0">
                <span
                  v-if="liveStatus === 'CONNECTED'"
                  class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"
                ></span>
                <span
                  class="relative inline-flex h-2 w-2 rounded-full"
                  :class="liveStatus === 'CONNECTED' ? 'bg-emerald-400' : 'bg-slate-400'"
                ></span>
              </span>
              <span>{{ liveStatus === 'CONNECTED' ? 'Live Sync Ativo' : 'Offline' }}</span>
            </span>

            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-sm transition-colors hover:bg-slate-100 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
              @click="fetchKpis"
              :disabled="loading"
              aria-label="Atualizar indicadores"
            >
              <RefreshCw :size="14" class="text-blue-600" :class="{ 'animate-spin': loading }" aria-hidden="true" />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        <!-- Painel expansível de filtros -->
        <div
          v-show="filtrosExpandidos"
          id="dashboard-filtros-opcoes"
          class="mt-3 border-t border-slate-700/70 pt-3"
        >
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <label v-if="authStore.isAdminAutomacao.value && opcoesFiltro.acessoTodasPlantas" class="flex flex-col gap-1 text-[11px] font-medium text-slate-300">
              Planta
              <select
                v-model="filtros.plantaId"
                class="h-8 rounded-lg border border-slate-600/70 bg-slate-900/90 px-2.5 text-xs text-slate-100"
                @change="atualizarSetorSelecionado"
              >
                <option value="">Todas as plantas</option>
                <option v-for="planta in opcoesFiltro.plantas" :key="planta.id" :value="planta.id">
                  {{ planta.nome }}{{ planta.ativo ? '' : ' (inativa)' }}
                </option>
              </select>
            </label>

            <label class="flex flex-col gap-1 text-[11px] font-medium text-slate-300">
              Setor
              <select
                v-model="filtros.setorId"
                class="h-8 rounded-lg border border-slate-600/70 bg-slate-900/90 px-2.5 text-xs text-slate-100"
              >
                <option value="">
                  {{ opcoesFiltroCarregando ? 'Carregando setores...' : erroOpcoesFiltro ? 'Falha ao carregar setores' : 'Todos os setores' }}
                </option>
                <option v-if="!opcoesFiltroCarregando && !erroOpcoesFiltro && setoresDisponiveis.length === 0" disabled value="__sem_setores">
                  Nenhum setor disponível
                </option>
                <option v-for="setor in setoresDisponiveis" :key="setor.id" :value="setor.id">
                  {{ setor.nome }}{{ opcoesFiltro.acessoTodasPlantas && !filtros.plantaId ? ` — ${setor.planta}` : '' }}{{ setor.ativo ? '' : ' (inativo)' }}
                </option>
              </select>
            </label>

            <label class="flex flex-col gap-1 text-[11px] font-medium text-slate-300">
              Data inicial
              <input
                v-model="filtros.dataInicio"
                type="date"
                class="h-8 rounded-lg border border-slate-600/70 bg-slate-900/90 px-2.5 font-mono text-xs text-slate-100"
              />
            </label>

            <label class="flex flex-col gap-1 text-[11px] font-medium text-slate-300">
              Data final
              <input
                v-model="filtros.dataFim"
                type="date"
                class="h-8 rounded-lg border border-slate-600/70 bg-slate-900/90 px-2.5 font-mono text-xs text-slate-100"
              />
            </label>

            <div class="flex items-end gap-2">
              <button
                type="button"
                class="h-8 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="periodoInvalido || loading"
                @click="fetchKpis"
              >
                Aplicar
              </button>
              <button
                type="button"
                class="h-8 rounded-lg border border-slate-600 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50"
                :disabled="loading"
                @click="limparFiltros"
              >
                Limpar
              </button>
            </div>
          </div>

          <div v-if="erroOpcoesFiltro" role="alert" class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-rose-300">
            <span>Não foi possível carregar os setores. Confira a conexão com a API.</span>
            <button type="button" class="font-semibold underline underline-offset-2" :disabled="opcoesFiltroCarregando" @click="fetchFilterOptions">
              Tentar novamente
            </button>
          </div>
          <p v-else-if="!opcoesFiltroCarregando && setoresDisponiveis.length === 0" class="mt-2 text-[11px] text-slate-400">
            Nenhum setor disponível para este escopo.
          </p>
          <p v-if="periodoInvalido" class="mt-2 text-[11px] font-medium text-rose-300">A data inicial deve ser anterior ou igual à data final.</p>
          <p v-else class="mt-2 text-[11px] text-slate-400">Período inclusivo; o setor filtra os registros conforme a regra de cada indicador.</p>
        </div>
      </header>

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
        :kpi-c="kpiC"
        :kpi-d="kpiD"
        :format-hour="formatHour"
        :format-date="formatDate"
        @abrir-galeria="abrirGaleria"
      />

      <!-- ══════════════════════════════════════════════════════════════ -->
      <!-- MODAL · GALERIA DE FOTOS DO DESVIO (PADRÃO DARKROOM/STUDIO)    -->
      <!-- ══════════════════════════════════════════════════════════════ -->
      <Transition name="tc-modal-fade">
        <div
          v-if="modalGaleriaFotos"
          class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          @click.self="fecharGaleria"
        >
          <div
            ref="modalGaleriaDialogRef"
            role="dialog"
            aria-modal="true"
            aria-labelledby="galeria-modal-titulo"
            tabindex="-1"
            class="bg-slate-900 text-white rounded-3xl border border-slate-800 shadow-2xl max-w-5xl w-full overflow-hidden flex flex-col animate-scale-in focus:outline-none"
          >
            <!-- Header do Modal -->
            <div class="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/90">
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 rounded-xl bg-slate-800 text-slate-200 flex items-center justify-center">
                  <ImageIcon :size="16" />
                </div>
                <div>
                  <h3 id="galeria-modal-titulo" class="text-sm font-bold text-white">
                    Registro de Não Conformidade
                  </h3>
                  <span class="text-[11px] tabular-nums text-slate-400">
                    Foto {{ fotoIndexAtiva + 1 }} de {{ modalGaleriaFotos.length }}
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="w-9 h-9 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-400 text-slate-400 flex items-center justify-center transition-all cursor-pointer"
                @click="fecharGaleria"
                aria-label="Fechar galeria"
              >
                <X :size="16" class="stroke-[2.5]" />
              </button>
            </div>

            <!-- Área Central da Foto (Darkroom Matte Black) -->
            <div class="relative bg-black flex items-center justify-center min-h-[340px] max-h-[62vh] select-none overflow-hidden p-2">
              <img
                :src="getFotoUrl(modalGaleriaFotos[fotoIndexAtiva])"
                alt="Foto do desvio de qualidade"
                class="max-w-full max-h-[60vh] object-contain block rounded-lg transition-opacity duration-200 shadow-xl"
              />

              <!-- Botões de Navegação Anterior/Próxima -->
              <button
                v-if="modalGaleriaFotos.length > 1"
                type="button"
                class="absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white border border-slate-700/80 shadow-lg backdrop-blur-sm flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                @click="fotoAnterior"
                aria-label="Foto anterior"
              >
                <ChevronLeft :size="22" class="stroke-[2.5]" />
              </button>
              <button
                v-if="modalGaleriaFotos.length > 1"
                type="button"
                class="absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white border border-slate-700/80 shadow-lg backdrop-blur-sm flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                @click="fotoProxima"
                aria-label="Próxima foto"
              >
                <ChevronRight :size="22" class="stroke-[2.5]" />
              </button>
            </div>

            <!-- Barra de Miniaturas (Thumbnails) -->
            <div v-if="modalGaleriaFotos.length > 1" class="flex gap-2 p-3.5 bg-slate-900 border-t border-slate-800 overflow-x-auto justify-center">
              <button
                v-for="(foto, i) in modalGaleriaFotos"
                :key="i"
                type="button"
                class="w-12 h-12 rounded-xl overflow-hidden cursor-pointer transition-all border-2 flex-shrink-0"
                :class="fotoIndexAtiva === i ? 'border-white ring-2 ring-white/20 scale-105 opacity-100' : 'border-transparent opacity-50 hover:opacity-100'"
                :aria-label="`Selecionar foto ${i + 1} de ${modalGaleriaFotos.length}`"
                :aria-current="fotoIndexAtiva === i ? 'true' : undefined"
                @click="fotoIndexAtiva = i"
              >
                <img :src="getFotoUrl(foto)" :alt="`Miniatura da foto ${i + 1}`" class="w-full h-full object-cover" />
              </button>
            </div>

            <!-- Footer do Modal -->
            <div class="flex items-center justify-between px-6 py-3.5 border-t border-slate-800 bg-slate-900/90">
              <span class="text-[11px] text-slate-400">
                Evidência vinculada à Ordem de Produção
              </span>
              <button
                type="button"
                class="px-4 py-2 bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold rounded-xl transition-all active:scale-95 cursor-pointer shadow-xs"
                @click="fecharGaleria"
              >
                Fechar Visualização
              </button>
            </div>
          </div>
        </div>
      </Transition>

    </div>
  </div>
</template>

<style scoped>
/* Dark industrial command header */
.command-bar {
  background: linear-gradient(125deg, #0b1320 0%, #132238 55%, #0f1b2e 100%);
  border: 1px solid rgba(148, 163, 184, 0.18);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.06),
    0 10px 26px -10px rgba(11, 19, 32, 0.45);
}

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
