<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  BarChart3,
  Check,
  Gauge,
  Image as ImageIcon,
  Layers,
  RotateCcw,
  ShieldCheck,
  Timer
} from '@lucide/vue'
import type {
  DashboardDetailModalPayload,
  FpyInspecaoDetalhe,
  FpySetor,
  GargaloItem,
  KpiBResumoItem,
  KpiAData,
  KpiCData,
  KpiDData,
  LeadTimeItem,
  LeadTimeLoteDetalhe,
  RetrabalhoCasoDetalhe,
  RetrabalhoSetor,
  WipOrdemItem
} from '../types/dashboardGerencial'

const props = defineProps<{
  kpiA?: KpiAData | null
  kpiB?: GargaloItem[] | null
  kpiBTotal?: number | null
  kpiBResumo?: KpiBResumoItem[] | null
  kpiC?: KpiCData | null
  kpiD?: KpiDData | null
  formatHour?: (value: number | null | undefined) => string
  formatDate?: (value: string) => string
}>()

const pinnedPointIndex = ref<number | null>(null)
const hoveredPointIndex = ref<number | null>(null)
const leadTimeNumberFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const FPY_META_PERCENTUAL = 95

const emit = defineEmits<{
  (event: 'abrir-galeria', fotos: string[]): void
  (event: 'abrir-detalhe', payload: DashboardDetailModalPayload): void
}>()

function toSafeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

function toSafeNonNegative(value: unknown): number {
  return Math.max(0, toSafeNumber(value, 0))
}

function safeFormatHour(value: number | null | undefined): string {
  const safeVal = toSafeNonNegative(value)
  if (typeof props.formatHour === 'function') {
    return props.formatHour(safeVal)
  }
  if (safeVal === 0) return '0min'
  const h = Math.floor(safeVal)
  const m = Math.round((safeVal - h) * 60)
  return h === 0 ? `${m}min` : `${h}h ${m}min`
}

function safeFormatDate(value: string | null | undefined): string {
  if (!value) return '—'
  if (typeof props.formatDate === 'function') {
    return props.formatDate(value) || '—'
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

const safeTotalOrdensAtivas = computed(() => toSafeNonNegative(props.kpiA?.totalOrdensAtivas))
const safeMediaCaixaTeste = computed(() => toSafeNonNegative(props.kpiA?.mediaCaixaTeste))
const safeMediaLotePrincipal = computed(() => toSafeNonNegative(props.kpiA?.mediaLotePrincipal))

const safeGrafico = computed<LeadTimeItem[]>(() => {
  const rawList = Array.isArray(props.kpiA?.grafico) ? props.kpiA.grafico : []
  return rawList
    .filter((item): item is LeadTimeItem => Boolean(item && typeof item === 'object'))
    .map(item => ({
      ordemId: item?.ordemId ?? null,
      codigoBarras: String(item?.codigoBarras ?? ''),
      tipoLote: String(item?.tipoLote ?? ''),
      leadTimeHoras: toSafeNonNegative(item?.leadTimeHoras),
      modelo: String(item?.modelo ?? ''),
      marca: String(item?.marca ?? ''),
      marcaCorHex: typeof item?.marcaCorHex === 'string' ? item.marcaCorHex : null,
      dataInicio: String(item?.dataInicio ?? ''),
      status: item?.status ? String(item.status) : undefined,
      etapaAtual: item?.etapaAtual ? String(item.etapaAtual) : undefined
    }))
})

const safeOrdensAtivas = computed<WipOrdemItem[]>(() => {
  const rawList = Array.isArray(props.kpiA?.ordensAtivas) ? props.kpiA.ordensAtivas : []
  return rawList
    .filter((item): item is WipOrdemItem => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      ordemId: String(item?.ordemId ?? `wip-${idx}`),
      ordemCodigo: String(item?.ordemCodigo ?? 'N/A'),
      modeloNome: String(item?.modeloNome ?? 'N/A'),
      marcaNome: String(item?.marcaNome ?? 'N/A'),
      marcaCorHex: typeof item?.marcaCorHex === 'string' ? item.marcaCorHex : null,
      tipoLote: String(item?.tipoLote ?? 'LOTE_PRINCIPAL'),
      setorAtual: String(item?.setorAtual ?? 'Aguardando entrada'),
      status: String(item?.status ?? 'EM_ANDAMENTO'),
      dataInicio: String(item?.dataInicio ?? '')
    }))
})

function sanitizeLotesDetalhe(rawList: unknown): LeadTimeLoteDetalhe[] {
  if (!Array.isArray(rawList)) return []
  return rawList
    .filter((item): item is LeadTimeLoteDetalhe => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      ordemId: String(item?.ordemId ?? `lote-${idx}`),
      ordemCodigo: String(item?.ordemCodigo ?? 'N/A'),
      modeloNome: String(item?.modeloNome ?? 'N/A'),
      marcaNome: String(item?.marcaNome ?? 'N/A'),
      marcaCorHex: typeof item?.marcaCorHex === 'string' ? item.marcaCorHex : null,
      leadTimeHoras: toSafeNonNegative(item?.leadTimeHoras),
      dataInicio: String(item?.dataInicio ?? ''),
      dataFim: item?.dataFim ? String(item.dataFim) : null
    }))
}

const safeLotesCaixaTeste = computed<LeadTimeLoteDetalhe[]>(() => sanitizeLotesDetalhe(props.kpiA?.lotesCaixaTeste))
const safeLotesLotePrincipal = computed<LeadTimeLoteDetalhe[]>(() => sanitizeLotesDetalhe(props.kpiA?.lotesLotePrincipal))

const safeKpiB = computed<GargaloItem[]>(() => {
  const rawList = Array.isArray(props.kpiB) ? props.kpiB : []
  return rawList
    .filter((item): item is GargaloItem => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const fotos = Array.isArray(item?.fotos)
        ? item.fotos.filter((f): f is string => typeof f === 'string' && f.length > 0)
        : []
      const anexos = Array.isArray(item?.anexos)
        ? item.anexos.filter((f): f is string => typeof f === 'string' && f.length > 0)
        : fotos
      const setorNome = String(item?.setorNome ?? item?.setor ?? 'N/A')
      const responsavelNome = String(item?.responsavelNome ?? item?.reportadoPor ?? 'N/A')
      return {
        id: String(item?.id ?? `oc-${idx}`),
        ordemId: item?.ordemId ?? null,
        ordemCodigo: String(item?.ordemCodigo ?? 'N/A'),
        modeloNome: String(item?.modeloNome ?? 'N/A'),
        marcaNome: String(item?.marcaNome ?? 'N/A'),
        titulo: String(item?.titulo ?? 'Ocorrência sem título'),
        descricao: String(item?.descricao ?? ''),
        tipoOcorrencia: String(item?.tipoOcorrencia ?? ''),
        gravidade: String(item?.gravidade ?? 'BAIXA'),
        status: String(item?.status ?? ''),
        dataOcorrencia: String(item?.dataOcorrencia ?? ''),
        criadoEm: String(item?.criadoEm ?? item?.dataOcorrencia ?? ''),
        setorId: String(item?.setorId ?? ''),
        setor: setorNome,
        setorNome,
        plantaId: item?.plantaId ?? null,
        planta: String(item?.planta ?? 'N/A'),
        reportadoPor: responsavelNome,
        responsavelNome,
        interrompeSla: Boolean(item?.interrompeSla),
        pecasAfetadas: Array.isArray(item?.pecasAfetadas)
          ? item.pecasAfetadas.filter((p): p is NonNullable<GargaloItem['pecasAfetadas']>[number] => Boolean(p && typeof p === 'object'))
          : [],
        totalFotos: toSafeNonNegative(item?.totalFotos),
        fotos,
        anexos
      }
    })
})
const safeKpiBTotal = computed(() => Math.max(
  safeKpiB.value.length,
  toSafeNonNegative(props.kpiBTotal),
))

const safeKpiC = computed<KpiCData>(() => {
  const rawFpy = props.kpiC?.fpyGlobal
  const fpyGlobal = rawFpy === null || rawFpy === undefined ? null : toSafeNumber(rawFpy, 0)
  const totalInspecoes = toSafeNonNegative(props.kpiC?.totalInspecoes)
  const rawSetores = Array.isArray(props.kpiC?.setores) ? props.kpiC.setores : []
  const setores: FpySetor[] = rawSetores
    .filter((s): s is FpySetor => Boolean(s && typeof s === 'object'))
    .map(s => ({
      setorId: String(s?.setorId ?? ''),
      setor: String(s?.setor ?? 'N/A'),
      plantaId: String(s?.plantaId ?? ''),
      planta: String(s?.planta ?? 'N/A'),
      totalInspecoes: toSafeNonNegative(s?.totalInspecoes),
      aprovadasPrimeira: toSafeNonNegative(s?.aprovadasPrimeira),
      fpyPercentual: Math.min(100, toSafeNonNegative(s?.fpyPercentual))
    }))

  const rawInspecoes = Array.isArray(props.kpiC?.inspecoes) ? props.kpiC.inspecoes : []
  const inspecoes: FpyInspecaoDetalhe[] = rawInspecoes
    .filter((item): item is FpyInspecaoDetalhe => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: String(item?.id ?? `insp-${idx}`),
      ordemId: item?.ordemId ?? null,
      ordemCodigo: String(item?.ordemCodigo ?? 'N/A'),
      modeloNome: String(item?.modeloNome ?? 'N/A'),
      marcaNome: String(item?.marcaNome ?? 'N/A'),
      setorId: String(item?.setorId ?? ''),
      setorNome: String(item?.setorNome ?? 'N/A'),
      resultado: String(item?.resultado ?? ''),
      inspetoraNome: String(item?.inspetoraNome ?? 'N/A'),
      dataInspecao: String(item?.dataInspecao ?? '')
    }))

  return { fpyGlobal, totalInspecoes, setores, inspecoes }
})

const safeKpiD = computed<KpiDData>(() => {
  const totalRetrabalhos = toSafeNonNegative(props.kpiD?.totalRetrabalhos)
  const rawSetores = Array.isArray(props.kpiD?.setores) ? props.kpiD.setores : []
  const setores: RetrabalhoSetor[] = rawSetores
    .filter((d): d is RetrabalhoSetor => Boolean(d && typeof d === 'object'))
    .map(d => ({
      setorId: String(d?.setorId ?? ''),
      setorOrigem: String(d?.setorOrigem ?? 'N/A'),
      plantaId: String(d?.plantaId ?? ''),
      planta: String(d?.planta ?? 'N/A'),
      totalRetrabalhos: toSafeNonNegative(d?.totalRetrabalhos),
      tempoMedioMin: d?.tempoMedioMin === null || d?.tempoMedioMin === undefined ? null : toSafeNonNegative(d.tempoMedioMin),
      tiposDivergencia: String(d?.tiposDivergencia ?? ''),
      percentualDoTotal: Math.min(100, toSafeNonNegative(d?.percentualDoTotal))
    }))

  const rawCasos = Array.isArray(props.kpiD?.casos) ? props.kpiD.casos : []
  const casos: RetrabalhoCasoDetalhe[] = rawCasos
    .filter((item): item is RetrabalhoCasoDetalhe => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: String(item?.id ?? `rt-${idx}`),
      ordemId: item?.ordemId ?? null,
      ordemCodigo: String(item?.ordemCodigo ?? 'N/A'),
      modeloNome: String(item?.modeloNome ?? 'N/A'),
      marcaNome: String(item?.marcaNome ?? 'N/A'),
      setorOrigemId: String(item?.setorOrigemId ?? ''),
      setorOrigemNome: String(item?.setorOrigemNome ?? 'N/A'),
      motivo: String(item?.motivo ?? 'Não especificado'),
      pecaNome: String(item?.pecaNome ?? 'Lote geral'),
      dataHora: String(item?.dataHora ?? ''),
      tempoMin: item?.tempoMin === null || item?.tempoMin === undefined ? null : toSafeNonNegative(item.tempoMin),
      status: String(item?.status ?? 'PENDENTE')
    }))

  return { totalRetrabalhos, setores, casos }
})

const leadTimeMaxValue = computed(() => {
  if (safeGrafico.value.length === 0) return 0
  return Math.max(...safeGrafico.value.map(item => item.leadTimeHoras), 0)
})

const leadTimeChartItems = computed(() => {
  const maxVal = leadTimeMaxValue.value
  const scaledMax = maxVal > 0 ? Math.sqrt(maxVal) : 0
  return safeGrafico.value.map((item, index) => {
    const horas = item.leadTimeHoras
    const altura = horas > 0 && scaledMax > 0
      ? Math.min(100, Math.max(18, (Math.sqrt(horas) / scaledMax) * 100))
      : 0
    return {
      item,
      index,
      altura,
      cor: resolverCorMarca(item.marcaCorHex),
      gradiente: gradienteMarcaCor(item.marcaCorHex)
    }
  })
})

const wipBreakdownText = computed(() => {
  if (safeGrafico.value.length === 0) return ''
  let principal = 0
  let piloto = 0
  for (const item of safeGrafico.value) {
    if (item.tipoLote === 'CAIXA_TESTE') piloto += 1
    else principal += 1
  }
  return `${principal} Lote Principal · ${piloto} Piloto`
})

const caixaVsPrincipalPct = computed(() => {
  if (safeMediaLotePrincipal.value <= 0) return 0
  return Math.min(100, Math.round((safeMediaCaixaTeste.value / safeMediaLotePrincipal.value) * 100))
})

const temOutlierLeadTime = computed(() => leadTimeMaxValue.value >= 1000 || safeMediaLotePrincipal.value >= 1000)

watch(() => safeGrafico.value.length, () => {
  pinnedPointIndex.value = null
  hoveredPointIndex.value = null
})

const activePointIndex = computed(() => {
  const list = safeGrafico.value
  if (list.length === 0) return null
  if (pinnedPointIndex.value !== null && pinnedPointIndex.value >= 0 && pinnedPointIndex.value < list.length) {
    return pinnedPointIndex.value
  }
  if (hoveredPointIndex.value !== null && hoveredPointIndex.value >= 0 && hoveredPointIndex.value < list.length) {
    return hoveredPointIndex.value
  }
  return leadTimeChartItems.value[0]?.index ?? 0
})

const pinnedLeadTime = computed(() => {
  const index = pinnedPointIndex.value
  if (index === null || index < 0 || index >= safeGrafico.value.length) return null
  return safeGrafico.value[index] ?? null
})

const activeLeadTime = computed(() => {
  const index = activePointIndex.value
  if (index === null || index < 0 || index >= safeGrafico.value.length) return null
  return safeGrafico.value[index] ?? null
})

function togglePinPoint(index: number) {
  pinnedPointIndex.value = pinnedPointIndex.value === index ? null : index
}

function abrirDetalheWip() {
  emit('abrir-detalhe', {
    tipo: 'wip',
    totalOrdensAtivas: safeTotalOrdensAtivas.value,
    ordens: safeOrdensAtivas.value
  })
}

function abrirDetalheCaixaTeste() {
  emit('abrir-detalhe', {
    tipo: 'lead_time_caixa_teste',
    mediaHoras: safeMediaCaixaTeste.value,
    lotes: safeLotesCaixaTeste.value
  })
}

function abrirDetalheLotePrincipal() {
  emit('abrir-detalhe', {
    tipo: 'lead_time_lote_principal',
    mediaHoras: safeMediaLotePrincipal.value,
    lotes: safeLotesLotePrincipal.value
  })
}

function abrirDetalheVariacao(index: number) {
  togglePinPoint(index)
  const item = safeGrafico.value[index]
  if (!item) return
  emit('abrir-detalhe', {
    tipo: 'variacao_lead_time',
    item
  })
}

function abrirDetalheOcorrencia(oc: GargaloItem) {
  emit('abrir-detalhe', {
    tipo: 'ocorrencia',
    ocorrencia: oc
  })
}

function abrirDetalheFpy(setorFiltro: FpySetor | null = null) {
  emit('abrir-detalhe', {
    tipo: 'fpy',
    fpyGlobal: safeKpiC.value.fpyGlobal,
    totalInspecoes: safeKpiC.value.totalInspecoes,
    setorFiltro,
    inspecoes: safeKpiC.value.inspecoes ?? []
  })
}

function abrirDetalheRetrabalho(setorFiltro: RetrabalhoSetor | null = null) {
  emit('abrir-detalhe', {
    tipo: 'retrabalho',
    totalRetrabalhos: safeKpiD.value.totalRetrabalhos,
    setorFiltro,
    casos: safeKpiD.value.casos ?? []
  })
}

function clearHoveredPoint(index: number) {
  if (hoveredPointIndex.value === index) {
    hoveredPointIndex.value = null
  }
}

const FALLBACK_MARCA_COR = '#64748b'
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/

function resolverCorMarca(corHex: string | null | undefined): string {
  const normalized = (corHex ?? '').trim()
  return HEX_COLOR_REGEX.test(normalized) ? normalized.toLowerCase() : FALLBACK_MARCA_COR
}

function escurecerHex(hex: string, fator = 0.22): string {
  const clean = hex.replace('#', '')
  const r = Math.max(0, Math.round(Number.parseInt(clean.slice(0, 2), 16) * (1 - fator)))
  const g = Math.max(0, Math.round(Number.parseInt(clean.slice(2, 4), 16) * (1 - fator)))
  const b = Math.max(0, Math.round(Number.parseInt(clean.slice(4, 6), 16) * (1 - fator)))
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
}

function gradienteMarcaCor(corHex: string | null | undefined): string {
  const base = resolverCorMarca(corHex)
  const escura = escurecerHex(base)
  return `linear-gradient(180deg, ${base} 0%, ${escura} 100%)`
}

const legendasMarcas = computed(() => {
  const seen = new Map<string, { label: string; cor: string }>()
  for (const item of safeGrafico.value) {
    const label = item.marca?.trim() || 'Sem marca'
    const key = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('pt-BR')
    if (!seen.has(key)) {
      seen.set(key, { label, cor: resolverCorMarca(item.marcaCorHex) })
    }
  }
  return Array.from(seen.values())
})

const fpySemDados = computed(() => safeKpiC.value.fpyGlobal === null && safeKpiC.value.totalInspecoes === 0)

function larguraLeadTime(value: number | null | undefined) {
  const safeVal = toSafeNonNegative(value)
  const maxValue = Math.max(safeMediaCaixaTeste.value, safeMediaLotePrincipal.value, 0)
  if (maxValue <= 0) return 0
  return Math.min(100, Math.max(0, (safeVal / maxValue) * 100))
}

function rotuloLeadTime(value: number | null | undefined) {
  return leadTimeNumberFormatter.format(toSafeNonNegative(value)) + 'h'
}

function rotuloTipoLote(tipoLote: string | null | undefined) {
  if (tipoLote === 'LOTE_PRINCIPAL') return 'Lote Principal'
  if (tipoLote === 'CAIXA_TESTE') return 'Caixa Teste'
  return tipoLote || 'Tipo de lote não informado'
}

function normalizarGravidade(gravidade: string | null | undefined): string {
  return (gravidade || 'BAIXA')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
}

function pesoGravidade(gravidade: string | null | undefined): number {
  switch (normalizarGravidade(gravidade)) {
    case 'CRITICA':
      return 4
    case 'ALTA':
      return 3
    case 'MEDIA':
      return 2
    default:
      return 1
  }
}

function classeBarraGravidade(gravidade: string | null | undefined): string {
  switch (normalizarGravidade(gravidade)) {
    case 'CRITICA':
      return 'bg-rose-500'
    case 'ALTA':
      return 'bg-orange-500'
    case 'MEDIA':
      return 'bg-amber-500'
    default:
      return 'bg-slate-400'
  }
}

const resumoGargalosPorSetorEGravidade = computed(() => {
  const itens = Array.isArray(props.kpiBResumo)
    ? props.kpiBResumo
      .filter((item): item is KpiBResumoItem => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        setorId: item.setorId ?? '',
        setor: item.setor || 'N/A',
        plantaId: item.plantaId ?? '',
        planta: item.planta || 'N/A',
        gravidade: item.gravidade || 'BAIXA',
        quantidade: toSafeNonNegative(item.quantidade),
      }))
    : safeKpiB.value.map((item) => ({ ...item, quantidade: 1 }))
  if (itens.length === 0) return []

  const maiorGravidadePorSetor = new Map<string, string>()

  itens.forEach(item => {
    const setor = item.setor || 'N/A'
    const chaveSetor = `${item.setorId || setor}|${item.plantaId || ''}`
    const gravidade = (item.gravidade || 'BAIXA').toUpperCase()
    const atual = maiorGravidadePorSetor.get(chaveSetor)

    if (!atual || pesoGravidade(gravidade) > pesoGravidade(atual)) {
      maiorGravidadePorSetor.set(chaveSetor, gravidade)
    }
  })

  const agrupados = new Map<string, { setorId: string; setor: string; planta: string; gravidade: string; maiorGravidadeSetor: string; quantidade: number }>()

  itens.forEach(item => {
    const setor = item.setor || 'N/A'
    const planta = item.planta || 'N/A'
    const gravidade = (item.gravidade || 'BAIXA').toUpperCase()
    const chaveSetor = `${item.setorId || setor}|${item.plantaId || ''}`
    const chave = `${chaveSetor}|${gravidade}`
    const atual = agrupados.get(chave)

    if (atual) atual.quantidade += item.quantidade
    else {
      agrupados.set(chave, {
        setorId: item.setorId,
        setor,
        planta,
        gravidade,
        maiorGravidadeSetor: maiorGravidadePorSetor.get(chaveSetor) || gravidade,
        quantidade: item.quantidade
      })
    }
  })

  return [...agrupados.values()].sort(
    (a, b) => b.quantidade - a.quantidade || pesoGravidade(b.maiorGravidadeSetor) - pesoGravidade(a.maiorGravidadeSetor)
  )
})

function classeGravidade(gravidade: string | null | undefined) {
  switch (normalizarGravidade(gravidade)) {
    case 'CRITICA':
      return 'bg-rose-50 text-rose-700 border-rose-200'
    case 'ALTA':
      return 'bg-orange-50 text-orange-700 border-orange-200'
    case 'MEDIA':
      return 'bg-amber-50 text-amber-700 border-amber-200'
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200'
  }
}
</script>

<template>
  <div class="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-12">
    <!-- ROW 1 · 3 KPI Cards Superiores -->
    <div class="grid grid-cols-1 gap-3.5 md:col-span-2 md:grid-cols-3 lg:col-span-12">
      <!-- KPI 1: WIP Total -->
      <section
        class="flex cursor-pointer flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
        aria-label="WIP Total"
        role="button"
        tabindex="0"
        @click="abrirDetalheWip"
        @keydown.enter.prevent="abrirDetalheWip"
        @keydown.space.prevent="abrirDetalheWip"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
              <Layers :size="14" aria-hidden="true" />
            </span>
            <span class="text-xs font-medium text-slate-600">WIP Total</span>
          </div>
          <span class="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Em acompanhamento
          </span>
        </div>

        <div class="mt-3 flex items-baseline justify-between gap-3">
          <span class="num-exec text-[32px] font-bold leading-none tracking-[-0.03em] text-slate-950">
            {{ safeTotalOrdensAtivas }}
          </span>
          <span v-if="wipBreakdownText" class="num-exec text-xs font-medium text-slate-500">
            {{ wipBreakdownText }}
          </span>
        </div>

        <div class="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5 text-[11px] font-medium text-slate-500">
          <span class="relative flex h-2 w-2 shrink-0">
            <span
              v-if="safeTotalOrdensAtivas > 0"
              class="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-65"
            ></span>
            <span
              class="relative inline-flex h-2 w-2 rounded-full"
              :class="safeTotalOrdensAtivas > 0 ? 'bg-blue-600' : 'bg-slate-400'"
            ></span>
          </span>
          <span>{{ safeTotalOrdensAtivas > 0 ? 'Ordens ativas no escopo atual' : 'Sem ordens ativas no escopo atual' }}</span>
        </div>
      </section>

      <!-- KPI 2: Lead Time Caixa Teste -->
      <section
        class="flex cursor-pointer flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
        aria-label="Lead Time Caixa Teste"
        role="button"
        tabindex="0"
        @click="abrirDetalheCaixaTeste"
        @keydown.enter.prevent="abrirDetalheCaixaTeste"
        @keydown.space.prevent="abrirDetalheCaixaTeste"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
              <Timer :size="14" aria-hidden="true" />
            </span>
            <span class="text-xs font-medium text-slate-600">Lead Time · Caixa Teste</span>
          </div>
          <span class="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Lote Piloto
          </span>
        </div>

        <div class="mt-3 flex items-baseline justify-between gap-3">
          <div class="num-exec text-[32px] font-bold leading-none tracking-[-0.03em] text-slate-950">
            {{ safeFormatHour(safeMediaCaixaTeste) }}
          </div>
          <span class="num-exec text-xs font-medium text-slate-500">
            {{ caixaVsPrincipalPct }}% do ciclo principal
          </span>
        </div>

        <div class="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
          <div class="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-label="Comparação visual entre os tempos médios dos dois tipos de lote">
            <div
              class="h-full rounded-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all duration-300"
              :style="{ width: larguraLeadTime(safeMediaCaixaTeste) + '%' }"
            ></div>
          </div>
          <p class="text-[11px] font-medium text-slate-500">Média dos últimos 5 lotes piloto</p>
        </div>
      </section>

      <!-- KPI 3: Lead Time Lote Principal -->
      <section
        class="flex cursor-pointer flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
        aria-label="Lead Time Lote Principal"
        role="button"
        tabindex="0"
        @click="abrirDetalheLotePrincipal"
        @keydown.enter.prevent="abrirDetalheLotePrincipal"
        @keydown.space.prevent="abrirDetalheLotePrincipal"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
              <Gauge :size="14" aria-hidden="true" />
            </span>
            <span class="text-xs font-medium text-slate-600">Lead Time · Lote Principal</span>
          </div>
          <span class="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Produção em Escala
          </span>
        </div>

        <div class="mt-3 flex items-baseline justify-between gap-3">
          <div class="num-exec text-[32px] font-bold leading-none tracking-[-0.03em] text-slate-950">
            {{ safeFormatHour(safeMediaLotePrincipal) }}
          </div>
          <span
            v-if="safeMediaLotePrincipal > 0"
            class="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
          >
            {{ temOutlierLeadTime ? 'Outlier ativo' : 'Dentro da faixa' }}
          </span>
        </div>

        <div class="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
          <div class="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-label="Comparação visual entre os tempos médios dos dois tipos de lote">
            <div
              class="h-full rounded-full bg-gradient-to-r from-blue-500 to-blue-700 transition-all duration-300"
              :style="{ width: larguraLeadTime(safeMediaLotePrincipal) + '%' }"
            ></div>
          </div>
          <p class="text-[11px] font-medium text-slate-500">Média dos últimos 5 lotes principais</p>
        </div>
      </section>
    </div>

    <!-- ROW 2 LEFT (8 cols): Variação do Lead Time -->
    <section
      class="flex flex-col rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:border-blue-600/25 sm:p-5 md:col-span-2 lg:col-span-8"
      aria-label="Variação do Lead Time"
    >
      <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <div class="flex items-center gap-2">
            <span class="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
              <BarChart3 :size="16" aria-hidden="true" />
            </span>
            <h2 class="text-base font-bold tracking-[-0.015em] text-slate-950">Variação do Lead Time</h2>
          </div>
          <p class="mt-1 text-xs text-slate-500">
            Compare o ciclo do Lote Principal mais recente de cada modelo em acompanhamento
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div
            v-if="legendasMarcas.length > 0"
            class="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/80 bg-[#f6f8fc] px-3 py-1.5"
            aria-label="Legenda por marca"
          >
            <span
              v-for="legenda in legendasMarcas"
              :key="legenda.label"
              class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
            >
              <span class="h-2.5 w-2.5 rounded-sm" :style="{ backgroundColor: legenda.cor }" aria-hidden="true"></span>
              {{ legenda.label }}
            </span>
          </div>
          <span class="num-exec rounded-lg border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
            Escala √
          </span>
          <span class="num-exec rounded-lg border border-slate-200/80 bg-[#f6f8fc] px-2.5 py-1 text-[11px] font-semibold text-slate-700">
            {{ safeGrafico.length }} {{ safeGrafico.length === 1 ? 'modelo' : 'modelos' }}
          </span>
        </div>
      </div>

      <div v-if="leadTimeChartItems.length > 0" class="relative mt-3 flex-1">
        <div class="overflow-x-auto pb-1">
          <div class="relative min-w-[540px]">
            <!-- Subtle horizontal reference grid behind bars -->
            <div class="pointer-events-none absolute inset-x-2 top-[60px] flex h-[152px] flex-col justify-between" aria-hidden="true">
              <div class="border-t border-dashed border-slate-200"></div>
              <div class="border-t border-dashed border-slate-200/75"></div>
              <div class="border-t border-dashed border-slate-200/75"></div>
              <div class="border-t border-slate-300"></div>
            </div>

            <ul
              class="relative z-10 grid w-full gap-2"
              :style="{ gridTemplateColumns: 'repeat(' + leadTimeChartItems.length + ', minmax(104px, 1fr))' }"
              aria-label="Lead time por modelo"
              @mouseleave="hoveredPointIndex = null"
            >
              <li
                v-for="point in leadTimeChartItems"
                :key="(point.item.codigoBarras || 'item') + '-' + point.index"
                class="min-w-0"
              >
                <button
                  type="button"
                  class="leadtime-col-btn flex w-full min-w-0 flex-col items-center rounded-xl border px-1.5 pb-2.5 pt-1.5 text-center transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
                  :class="pinnedPointIndex === point.index || activePointIndex === point.index
                    ? 'border-blue-400 bg-gradient-to-b from-blue-50/90 to-blue-100/45 shadow-[0_4px_14px_-4px_rgba(37,99,235,0.22)]'
                    : hoveredPointIndex === point.index
                      ? 'border-slate-200 bg-slate-50/90'
                      : 'border-transparent bg-transparent hover:border-slate-200 hover:bg-slate-50/90'"
                  :aria-pressed="pinnedPointIndex === point.index || activePointIndex === point.index"
                  :aria-label="(pinnedPointIndex === point.index ? 'Desafixar modelo ' : 'Fixar modelo ') + (point.item.modelo || 'não informado') + ', marca ' + (point.item.marca || 'não informada') + ', Lead Time ' + rotuloLeadTime(point.item.leadTimeHoras)"
                  @mouseenter="hoveredPointIndex = point.index"
                  @mouseleave="clearHoveredPoint(point.index)"
                  @focus="hoveredPointIndex = point.index"
                  @blur="clearHoveredPoint(point.index)"
                  @click="abrirDetalheVariacao(point.index)"
                >
                  <!-- Bar plot area (212px total: 60px top room + 152px plot height) -->
                  <div class="relative h-[212px] w-full shrink-0" aria-hidden="true">
                    <div class="absolute inset-x-0 bottom-0 top-[60px] flex items-end justify-center">
                      <span
                        class="num-exec absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md border border-slate-200/90 bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-800 shadow-sm"
                        :style="{ bottom: 'calc(' + point.altura + '% + 32px)' }"
                      >{{ rotuloLeadTime(point.item.leadTimeHoras) }}</span>
                      <div
                        class="leadtime-sneaker-wrap absolute left-1/2 -translate-x-1/2"
                        :style="{ bottom: 'calc(' + point.altura + '% + 4px)' }"
                      >
                        <svg
                          viewBox="0 0 48 36"
                          class="leadtime-shoe-icon h-6 w-8 shrink-0 drop-shadow-sm"
                          :style="{ color: point.cor }"
                          aria-hidden="true"
                          focusable="false"
                        >
                          <path d="m10.2 20.7 3.2-7.1a2.2 2.2 0 0 1 3.1-.9l5.1 3.2 5 4.1c1.3 1.1 3 1.7 4.7 1.7h7.1a4.2 4.2 0 0 1 4.2 4.2v1.4c0 1.4-1.1 2.5-2.5 2.5H9.3a5.2 5.2 0 0 1-3.7-8.9l4.6-4.6Z" fill="currentColor" />
                          <path d="m17.4 14.3 4.6 2.9m-6.2.2 4.6 2.8m-6.2.2 4.6 2.8M8.4 27.8h32.7" fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" />
                        </svg>
                      </div>
                      <div
                        class="leadtime-bar leadtime-bar-fill w-9 rounded-t-lg transition-all duration-300"
                        :style="{ height: point.altura + '%', background: point.gradiente }"
                      ></div>
                    </div>
                  </div>
                  <p
                    class="mt-2.5 min-h-[2rem] w-full line-clamp-2 break-words px-0.5 text-center text-[11px] font-semibold leading-[1.3] text-slate-900"
                    :title="point.item.modelo || 'Modelo não informado'"
                  >{{ point.item.modelo || 'Modelo não informado' }}</p>
                  <p
                    class="mt-0.5 w-full truncate text-center text-[11px] font-semibold"
                    :style="{ color: point.cor }"
                    :title="point.item.marca || 'Marca não informada'"
                  >{{ point.item.marca || 'Marca não informada' }}</p>
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
      <div v-else class="flex min-h-52 flex-1 flex-col items-center justify-center gap-2 text-center">
        <BarChart3 :size="20" class="text-slate-400" aria-hidden="true" />
        <p class="text-sm font-medium text-slate-600">Ainda não há modelos com Lote Principal em acompanhamento.</p>
      </div>

      <p class="sr-only" aria-live="polite">
        {{ pinnedLeadTime ? `Modelo fixado: ${pinnedLeadTime.modelo || 'não informado'}, Lead Time ${rotuloLeadTime(pinnedLeadTime.leadTimeHoras)}` : '' }}
      </p>

      <!-- Rodapé claro e limpo de detalhes -->
      <footer
        v-if="activeLeadTime"
        class="mt-3 flex cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
        aria-label="Detalhes do modelo selecionado"
        role="button"
        tabindex="0"
        @click="emit('abrir-detalhe', { tipo: 'variacao_lead_time', item: activeLeadTime })"
        @keydown.enter.prevent="emit('abrir-detalhe', { tipo: 'variacao_lead_time', item: activeLeadTime })"
        @keydown.space.prevent="emit('abrir-detalhe', { tipo: 'variacao_lead_time', item: activeLeadTime })"
      >
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <span class="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700">Selecionado</span>
          <span class="font-semibold text-slate-900">{{ activeLeadTime.modelo || 'Modelo não informado' }}</span>
          <span
            v-if="activeLeadTime.marca"
            class="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600"
          >
            <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: resolverCorMarca(activeLeadTime.marcaCorHex) }" aria-hidden="true"></span>
            {{ activeLeadTime.marca }}
          </span>
          <span class="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
            {{ rotuloTipoLote(activeLeadTime.tipoLote) }}
          </span>
          <span
            v-if="activeLeadTime.leadTimeHoras >= 1000"
            class="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
          >
            Outlier · Escala √
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
          <span>OP: <strong class="font-mono font-semibold text-slate-900">{{ activeLeadTime.codigoBarras || 'Não informado' }}</strong></span>
          <span>Ciclo: <strong class="num-exec font-semibold text-slate-900">{{ rotuloLeadTime(activeLeadTime.leadTimeHoras) }}</strong></span>
          <span>Início: <strong class="font-mono font-medium text-slate-900">{{ safeFormatDate(activeLeadTime.dataInicio) }}</strong></span>
        </div>
      </footer>
    </section>

    <!-- ROW 2 RIGHT (4 cols): Saúde Operacional -->
    <section
      class="flex flex-col rounded-xl border border-slate-200/90 bg-white shadow-sm transition-all duration-200 hover:border-blue-600/25 md:col-span-2 lg:col-span-4"
      aria-label="Saúde Operacional"
    >
      <header class="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <div class="flex items-center gap-2">
          <span class="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
            <AlertTriangle :size="16" aria-hidden="true" />
          </span>
          <h2 class="text-base font-bold tracking-[-0.015em] text-slate-950">Saúde Operacional</h2>
        </div>
        <span class="num-exec rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          {{ safeKpiBTotal }} {{ safeKpiBTotal === 1 ? 'ativa' : 'ativas' }}
        </span>
      </header>

      <div class="flex min-h-0 flex-1 flex-col gap-3 p-4 sm:p-5 sm:pt-3.5">
        <p v-if="safeKpiBTotal === 0" class="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
          <Check :size="14" class="shrink-0" aria-hidden="true" />
          Nenhuma ocorrência aberta no período e escopo selecionados.
        </p>

        <template v-else>
          <p v-if="safeKpiB.length < safeKpiBTotal" class="text-[11px] text-slate-500">
            Exibindo as {{ safeKpiB.length }} ocorrências mais recentes.
          </p>
          <!-- Barras compactas de gravidade por setor -->
          <div class="shrink-0 space-y-2 border-b border-slate-100 pb-3">
            <div
              v-for="grupo in resumoGargalosPorSetorEGravidade"
              :key="grupo.setorId + grupo.planta + grupo.gravidade"
              class="space-y-1"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-1.5">
                  <span class="truncate text-[11px] font-medium text-slate-700">{{ grupo.setor }} · {{ grupo.planta }}</span>
                  <span class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none" :class="classeGravidade(grupo.gravidade)">
                    {{ grupo.gravidade }}
                  </span>
                </div>
                <span class="num-exec text-[11px] font-bold text-slate-800">{{ grupo.quantidade }}</span>
              </div>
              <div class="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  class="h-full rounded-full transition-all duration-300"
                  :class="classeBarraGravidade(grupo.maiorGravidadeSetor)"
                  :style="{ width: (grupo.quantidade / Math.max(1, safeKpiBTotal) * 100) + '%' }"
                ></div>
              </div>
            </div>
          </div>

          <!-- Lista de ocorrências -->
          <div class="max-h-64 flex-1 space-y-2 overflow-y-auto pr-1">
            <article
              v-for="oc in safeKpiB"
              :key="oc.id"
              class="cursor-pointer rounded-xl border border-slate-200/80 bg-[#f6f8fc] p-2.5 transition-all hover:border-blue-300 hover:bg-white hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
              role="button"
              tabindex="0"
              @click="abrirDetalheOcorrencia(oc)"
              @keydown.enter.prevent="abrirDetalheOcorrencia(oc)"
              @keydown.space.prevent="abrirDetalheOcorrencia(oc)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-1.5">
                  <span class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none" :class="classeGravidade(oc?.gravidade)">
                    {{ oc?.gravidade || 'BAIXA' }}
                  </span>
                  <span
                    v-if="oc?.interrompeSla"
                    class="inline-flex shrink-0 items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-amber-700"
                  >
                    <Timer :size="10" aria-hidden="true" />
                    SLA Pausado
                  </span>
                  <span class="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {{ oc?.setor || 'N/A' }} · {{ oc?.planta || 'N/A' }}
                  </span>
                </div>
                <span class="font-mono shrink-0 text-[10px] font-medium text-slate-400">{{ safeFormatDate(oc?.dataOcorrencia) }}</span>
              </div>
              <h3 class="mt-1.5 truncate text-xs font-semibold text-slate-900" :title="oc?.titulo">
                {{ oc?.titulo || 'Ocorrência sem título' }}
              </h3>
              <p v-if="oc?.descricao" class="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500" :title="oc.descricao">
                {{ oc.descricao }}
              </p>
              <div v-if="(oc?.pecasAfetadas?.length ?? 0) > 0" class="mt-1.5 flex flex-wrap gap-1">
                <span
                  v-for="peca in oc.pecasAfetadas"
                  :key="peca.id || peca.nome"
                  class="inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                >
                  {{ peca.numero ? `${peca.numero} - ${peca.nome}` : peca.nome }}
                </span>
              </div>
              <div class="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Reportado por <strong class="font-semibold text-slate-700">{{ oc?.reportadoPor || 'N/A' }}</strong></span>
                <button
                  v-if="(oc?.fotos?.length ?? 0) > 0"
                  type="button"
                  class="num-exec inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  @click.stop="emit('abrir-galeria', oc.fotos)"
                  :aria-label="'Abrir ' + (oc.totalFotos || oc.fotos.length) + ' fotos da ocorrência'"
                  :title="'Abrir galeria · ' + (oc.totalFotos || oc.fotos.length) + ' fotos'"
                >
                  <ImageIcon :size="12" aria-hidden="true" />
                  {{ oc.totalFotos || oc.fotos.length }}
                </button>
              </div>
            </article>
          </div>
        </template>
      </div>
    </section>

    <!-- ROW 3 LEFT (5 cols): First Pass Yield (FPY) -->
    <section
      class="flex min-h-[315px] cursor-pointer flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] sm:p-5 md:col-span-1 lg:col-span-5"
      aria-label="First Pass Yield"
      role="button"
      tabindex="0"
      @click="abrirDetalheFpy()"
      @keydown.enter.prevent="abrirDetalheFpy()"
      @keydown.space.prevent="abrirDetalheFpy()"
    >
      <header class="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div class="flex items-center gap-2.5">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
            <ShieldCheck :size="16" aria-hidden="true" />
          </div>
          <div>
            <h2 class="text-base font-bold tracking-[-0.015em] text-slate-950">First Pass Yield (FPY)</h2>
            <p class="text-[11px] text-slate-500">Aprovação de saída na primeira inspeção</p>
          </div>
        </div>
        <span
          class="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
        >
          {{ fpySemDados
            ? 'Sem dados'
            : safeKpiC.fpyGlobal === 0 && safeKpiC.totalInspecoes > 0
              ? '0% de aprovação'
              : safeKpiC.fpyGlobal !== null && safeKpiC.fpyGlobal < FPY_META_PERCENTUAL
                ? 'Abaixo da meta'
                : 'Na meta' }}
        </span>
      </header>

      <div class="grid flex-1 grid-cols-1 items-center gap-3 py-3 sm:grid-cols-[195px_1fr]">
        <div class="flex min-w-0 flex-col items-center justify-center">
          <svg
            viewBox="0 0 200 116"
            class="w-full max-w-[195px]"
            role="img"
            :aria-label="fpySemDados ? 'FPY sem dados no ciclo' : `Medidor semicircular de FPY com meta de ${FPY_META_PERCENTUAL}%`"
          >
            <defs>
              <linearGradient id="fpyArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#10B981" />
                <stop offset="100%" stop-color="#059669" />
              </linearGradient>
            </defs>
            <path
              d="M 18 98 A 82 82 0 0 1 182 98"
              fill="none"
              stroke="#E2E8F0"
              stroke-width="13"
              stroke-linecap="round"
              :stroke-dasharray="fpySemDados ? '3 6' : 'none'"
            />
            <path
              v-if="safeKpiC.fpyGlobal !== null && safeKpiC.totalInspecoes > 0"
              d="M 18 98 A 82 82 0 0 1 182 98"
              fill="none"
              stroke="url(#fpyArcGrad)"
              stroke-width="13"
              stroke-linecap="round"
              pathLength="100"
              stroke-dasharray="100"
              :stroke-dashoffset="100 - Math.min(100, Math.max(0, safeKpiC.fpyGlobal))"
            />
            <circle v-if="safeKpiC.fpyGlobal === 0 && safeKpiC.totalInspecoes > 0" cx="18" cy="98" r="5" fill="#E11D48" />
            <line
              x1="172.1"
              y1="86.6"
              x2="189.9"
              y2="83.8"
              stroke="#0F172A"
              stroke-width="2.5"
              stroke-linecap="round"
            >
              <title>Meta de referência: {{ FPY_META_PERCENTUAL }}%</title>
            </line>
            <text
              x="100"
              y="80"
              text-anchor="middle"
              fill="#0F172A"
              font-size="28"
              font-weight="700"
              letter-spacing="-0.03em"
              class="num-exec"
            >
              {{ safeKpiC.fpyGlobal === null ? '—' : safeKpiC.fpyGlobal + '%' }}
            </text>
            <text x="100" y="100" text-anchor="middle" fill="#64748B" font-size="10" font-weight="600" letter-spacing="0.06em">
              FPY GLOBAL
            </text>
          </svg>
          <span class="num-exec mt-0.5 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-[#f6f8fc] px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
            <span class="h-2.5 w-0.5 rounded-full bg-slate-900" aria-hidden="true"></span>
            Meta: {{ FPY_META_PERCENTUAL }}%
          </span>
        </div>

        <div class="min-w-0 space-y-2.5">
          <div class="rounded-xl border border-slate-200/80 bg-[#f6f8fc] px-3.5 py-2.5">
            <p class="text-[11px] font-medium text-slate-500">
              {{ safeKpiC.totalInspecoes === 1 ? 'Inspeção de saída registrada' : 'Inspeções de saída consideradas' }}
            </p>
            <div class="mt-1 flex items-baseline gap-2">
              <span class="num-exec text-2xl font-bold tracking-tight text-slate-950">{{ safeKpiC.totalInspecoes }}</span>
            </div>
          </div>
          <p class="text-[11px] leading-relaxed text-slate-500">
            {{ fpySemDados ? 'Ainda não há inspeções de saída de setor registradas.' : 'Unidade: inspeção. A regra atual também contabiliza Aprovado com Concessão como aprovado.' }}
          </p>
        </div>
      </div>

      <div class="border-t border-slate-100 pt-3">
        <div v-if="safeKpiC.setores.length > 0" class="max-h-28 space-y-2 overflow-y-auto pr-1">
          <div
            v-for="item in safeKpiC.setores"
            :key="item.setorId || item.setor"
            class="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-slate-50"
            role="button"
            tabindex="0"
            @click.stop="abrirDetalheFpy(item)"
            @keydown.enter.stop.prevent="abrirDetalheFpy(item)"
            @keydown.space.stop.prevent="abrirDetalheFpy(item)"
          >
            <div class="flex items-center justify-between gap-2 text-[11px]">
              <span class="truncate font-medium text-slate-700">{{ item.setor }} · {{ item.planta }}</span>
              <span class="num-exec shrink-0 font-semibold text-slate-900">
                {{ item.fpyPercentual }}%
                <span class="font-normal text-slate-400">({{ item.aprovadasPrimeira }}/{{ item.totalInspecoes }})</span>
              </span>
            </div>
            <div class="relative mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full"
                :class="item.fpyPercentual >= FPY_META_PERCENTUAL ? 'bg-emerald-500' : 'bg-amber-500'"
                :style="{ width: Math.min(100, Math.max(0, item.fpyPercentual)) + '%' }"
              ></div>
              <span
                class="absolute inset-y-0 w-0.5 bg-slate-900/75"
                :style="{ left: FPY_META_PERCENTUAL + '%' }"
                aria-hidden="true"
                :title="`Meta: ${FPY_META_PERCENTUAL}%`"
              ></span>
            </div>
          </div>
        </div>
        <p v-else class="text-[11px] text-slate-500">Aguardando registros de inspeção por setor</p>
      </div>
    </section>

    <!-- ROW 3 RIGHT (7 cols): Distribuição dos retrabalhos por setor de origem -->
    <section
      class="flex min-h-[315px] cursor-pointer flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] sm:p-5 md:col-span-1 lg:col-span-7"
      aria-label="Distribuição dos retrabalhos por setor de origem"
      role="button"
      tabindex="0"
      @click="abrirDetalheRetrabalho()"
      @keydown.enter.prevent="abrirDetalheRetrabalho()"
      @keydown.space.prevent="abrirDetalheRetrabalho()"
    >
      <header class="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div class="flex items-center gap-2.5">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
            <RotateCcw :size="16" aria-hidden="true" />
          </div>
          <div>
            <h2 class="text-base font-bold tracking-[-0.015em] text-slate-950">Distribuição dos retrabalhos por setor de origem</h2>
            <p class="text-[11px] text-slate-500">Setores que originaram defeitos ou necessidade de refazer a peça</p>
          </div>
        </div>
        <span class="num-exec shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          {{ safeKpiD.totalRetrabalhos }} {{ safeKpiD.totalRetrabalhos === 1 ? 'caso' : 'casos' }}
        </span>
      </header>

      <div v-if="safeKpiD.totalRetrabalhos === 0" class="my-3 flex flex-1 flex-col justify-center gap-3.5">
        <div class="flex items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-emerald-700 ring-1 ring-emerald-100">
            <Check :size="17" aria-hidden="true" />
          </span>
          <div>
            <p class="text-xs font-semibold text-emerald-800">Monitoramento estável</p>
            <p class="mt-0.5 text-[11px] text-emerald-700">Nenhuma peça precisou voltar para conserto nos setores.</p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-xl border border-slate-200/80 bg-[#f6f8fc] px-4 py-3">
            <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Ocorrências</p>
            <p class="num-exec mt-1 text-2xl font-bold tracking-tight text-slate-900">0</p>
            <p class="text-[11px] text-slate-500">registradas</p>
          </div>
          <div class="rounded-xl border border-slate-200/80 bg-[#f6f8fc] px-4 py-3">
            <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Reprocessamento</p>
            <p class="num-exec mt-1 text-2xl font-bold tracking-tight text-slate-900">0 <span class="text-sm font-semibold text-slate-500">min</span></p>
            <p class="text-[11px] text-slate-500">sem casos registrados</p>
          </div>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-emerald-100" aria-label="Nenhum retrabalho registrado">
          <div class="h-full w-full rounded-full bg-emerald-500/70"></div>
        </div>
      </div>

      <div v-else-if="safeKpiD.setores.length > 0" class="my-3 max-h-[340px] flex-1 space-y-2.5 overflow-y-auto pr-1">
        <div
          v-for="item in safeKpiD.setores"
          :key="item.setorId || item.setorOrigem"
          class="cursor-pointer rounded-xl border border-slate-200/80 bg-[#f6f8fc] px-3.5 py-2.5 transition-all hover:border-blue-300 hover:bg-white hover:shadow-sm"
          role="button"
          tabindex="0"
          @click.stop="abrirDetalheRetrabalho(item)"
          @keydown.enter.stop.prevent="abrirDetalheRetrabalho(item)"
          @keydown.space.stop.prevent="abrirDetalheRetrabalho(item)"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-semibold text-slate-900">
              {{ item.setorOrigem }} <span class="font-normal text-slate-500">· {{ item.planta }}</span>
            </span>
            <span class="num-exec text-[11px] font-semibold text-orange-700">
              {{ item.totalRetrabalhos }} {{ item.totalRetrabalhos === 1 ? 'caso' : 'casos' }} · {{ item.percentualDoTotal }}% do total
            </span>
          </div>
          <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200/80">
            <div
              class="h-full rounded-full bg-gradient-to-r from-orange-400 to-orange-500 transition-all duration-300"
              :style="{ width: Math.min(100, Math.max(0, item.percentualDoTotal)) + '%' }"
            ></div>
          </div>
          <div class="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span class="num-exec">
              Tempo médio:
              <strong class="font-semibold text-slate-800">
                <template v-if="item.tempoMedioMin === null">indisponível</template>
                <template v-else>{{ item.tempoMedioMin }} min</template>
              </strong>
            </span>
            <span v-if="item.tiposDivergencia" class="max-w-[70%] truncate text-right" :title="item.tiposDivergencia">{{ item.tiposDivergencia }}</span>
          </div>
        </div>
      </div>

      <p v-else class="mt-4 rounded-xl border border-slate-200/80 bg-[#f6f8fc] px-4 py-3 text-[11px] text-slate-600">
        Há casos registrados sem detalhamento por setor na resposta atual.
      </p>
    </section>
  </div>
</template>

<style scoped>
.leadtime-bar-fill {
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 4px 10px -2px rgba(15, 23, 42, 0.14);
}

.leadtime-sneaker-wrap {
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.leadtime-col-btn:hover .leadtime-bar-fill {
  filter: brightness(1.06);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 8px 18px -4px rgba(15, 23, 42, 0.22);
}

.leadtime-col-btn:hover .leadtime-sneaker-wrap {
  transform: translate(-50%, -2px);
}
</style>
