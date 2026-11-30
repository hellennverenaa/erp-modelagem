<script setup lang="ts">
import { computed, ref, toRefs, watch } from 'vue'
import {
  Activity,
  Check,
  Image as ImageIcon,
  RotateCcw,
  ShieldCheck
} from '@lucide/vue'
import type { GargaloItem, KpiAData, KpiCData, KpiDData } from '../types/dashboardGerencial'

const props = defineProps<{
  kpiA: KpiAData
  kpiB: GargaloItem[]
  kpiC: KpiCData
  kpiD: KpiDData
  formatHour: (value: number | null | undefined) => string
  formatDate: (value: string) => string
}>()
const { kpiA, kpiB, kpiC, kpiD, formatHour, formatDate } = toRefs(props)
const pinnedPointIndex = ref<number | null>(null)
const hoveredPointIndex = ref<number | null>(null)
const leadTimeNumberFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

const emit = defineEmits<{
  (event: 'abrir-galeria', fotos: string[]): void
}>()

watch(() => props.kpiA.grafico.length, () => {
  pinnedPointIndex.value = null
  hoveredPointIndex.value = null
})

const activePointIndex = computed(() => {
  if (props.kpiA.grafico.length === 0) return null
  if (pinnedPointIndex.value !== null && pinnedPointIndex.value < props.kpiA.grafico.length) {
    return pinnedPointIndex.value
  }
  if (hoveredPointIndex.value !== null && hoveredPointIndex.value < props.kpiA.grafico.length) {
    return hoveredPointIndex.value
  }
  return 0
})

const pinnedLeadTime = computed(() => {
  const index = pinnedPointIndex.value
  return index === null ? null : props.kpiA.grafico[index] ?? null
})

const activeLeadTime = computed(() => {
  const index = activePointIndex.value
  return index === null ? null : props.kpiA.grafico[index] ?? null
})

function togglePinPoint(index: number) {
  pinnedPointIndex.value = pinnedPointIndex.value === index ? null : index
}

function clearHoveredPoint(index: number) {
  if (hoveredPointIndex.value === index) {
    hoveredPointIndex.value = null
  }
}

const leadTimeMaxValue = computed(() => Math.max(...props.kpiA.grafico.map(item => item.leadTimeHoras), 0))
const leadTimeChartItems = computed(() => props.kpiA.grafico.map((item, index) => ({
  item,
  index,
  altura: leadTimeMaxValue.value > 0
    ? Math.max(0, (item.leadTimeHoras / leadTimeMaxValue.value) * 100)
    : 0,
  cor: corMarca(item.marca)
})))
const FPY_META_PERCENTUAL = 95
const legendasMarcas = [
  { label: 'Nike', cor: '#DC2626' },
  { label: 'Fila', cor: '#2563EB' },
  { label: 'Outras marcas', cor: '#64748B' }
] as const

const fpySemDados = computed(() => props.kpiC.fpyGlobal === null && props.kpiC.totalInspecoes === 0)

function larguraLeadTime(value: number) {
  const maxValue = Math.max(props.kpiA.mediaCaixaTeste, props.kpiA.mediaLotePrincipal, 0)
  if (maxValue <= 0) return 0
  return Math.min(100, Math.max(0, (value / maxValue) * 100))
}

function rotuloLeadTime(value: number) {
  return leadTimeNumberFormatter.format(value) + 'h'
}

function corMarca(marca: string) {
  const nome = (marca || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('pt-BR')
  if (nome.includes('NIKE')) return '#DC2626'
  if (nome.includes('FILA')) return '#2563EB'
  return '#64748B'
}

function rotuloTipoLote(tipoLote: string) {
  if (tipoLote === 'LOTE_PRINCIPAL') return 'Lote Principal'
  if (tipoLote === 'CAIXA_TESTE') return 'Caixa Teste'
  return tipoLote || 'Tipo de lote não informado'
}

function normalizarGravidade(gravidade: string): string {
  return (gravidade || 'BAIXA')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
}

function pesoGravidade(gravidade: string): number {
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

function classeBarraGravidade(gravidade: string): string {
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

function resumoGargalosPorSetorEGravidade() {
  const maiorGravidadePorSetor = new Map<string, string>()

  props.kpiB.forEach(item => {
    const setor = item.setor || 'N/A'
    const chaveSetor = (item.setorId || setor) + '|' + (item.plantaId || '')
    const gravidade = (item.gravidade || 'BAIXA').toUpperCase()
    const atual = maiorGravidadePorSetor.get(chaveSetor)

    if (!atual || pesoGravidade(gravidade) > pesoGravidade(atual)) {
      maiorGravidadePorSetor.set(chaveSetor, gravidade)
    }
  })

  const agrupados = new Map<string, { setorId: string; setor: string; planta: string; gravidade: string; maiorGravidadeSetor: string; quantidade: number }>()

  props.kpiB.forEach(item => {
    const setor = item.setor || 'N/A'
    const planta = item.planta || 'N/A'
    const gravidade = (item.gravidade || 'BAIXA').toUpperCase()
    const chaveSetor = (item.setorId || setor) + '|' + (item.plantaId || '')
    const chave = chaveSetor + '|' + gravidade
    const atual = agrupados.get(chave)

    if (atual) atual.quantidade += 1
    else {
      agrupados.set(chave, {
        setorId: item.setorId,
        setor,
        planta,
        gravidade,
        maiorGravidadeSetor: maiorGravidadePorSetor.get(chaveSetor) || gravidade,
        quantidade: 1
      })
    }
  })

  return [...agrupados.values()].sort(
    (a, b) => b.quantidade - a.quantidade || pesoGravidade(b.maiorGravidadeSetor) - pesoGravidade(a.maiorGravidadeSetor)
  )
}

function classeGravidade(gravidade: string) {
  switch (gravidade.toUpperCase()) {
    case 'CRITICA':
    case 'CRÍTICA':
      return 'bg-rose-50 text-rose-700 border-rose-200'
    case 'ALTA':
      return 'bg-orange-50 text-orange-700 border-orange-200'
    case 'MEDIA':
    case 'MÉDIA':
      return 'bg-amber-50 text-amber-700 border-amber-200'
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200'
  }
}

</script>

<template>
  <div class="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
    <!-- 3 KPIs principais · sem espaço vazio em tablets -->
    <div class="grid grid-cols-1 gap-5 md:col-span-2 md:grid-cols-3 lg:col-span-12">
      <!-- KPI A · WIP -->
      <section class="flex min-h-[210px] flex-col rounded-card border border-border-subtle bg-surface-card p-5 shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated" aria-label="WIP total">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold text-slate-700">WIP Total</p>
            <p class="mt-1 text-[11px] text-slate-600">Ordens ativas no filtro selecionado</p>
          </div>
          <span class="rounded-full border border-border-subtle bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">Em acompanhamento</span>
        </div>
        <div class="mt-5 text-2xl font-bold tracking-tight text-content-primary tabular-nums">{{ kpiA.totalOrdensAtivas }}</div>
        <div class="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <p class="text-[11px] leading-snug text-slate-600">Ordens ativas nas plantas, setores e datas selecionados</p>
          <span class="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-indigo-700">
            <span class="relative flex h-2 w-2">
              <span v-if="kpiA.totalOrdensAtivas > 0" class="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-60"></span>
              <span class="relative inline-flex h-2 w-2 rounded-full" :class="kpiA.totalOrdensAtivas > 0 ? 'bg-indigo-600' : 'bg-slate-400'"></span>
            </span>
            {{ kpiA.totalOrdensAtivas > 0 ? 'Fluxo ativo' : 'Sem ordens ativas' }}
          </span>
        </div>
      </section>

      <!-- KPI A · Lead Time Caixa Teste -->
      <section class="flex min-h-[210px] flex-col rounded-card border border-border-subtle bg-surface-card p-5 shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated" aria-label="Lead time da Caixa Teste">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold text-slate-700">Lead Time · Caixa Teste</p>
            <p class="mt-1 text-[11px] leading-snug text-slate-600">Tempo médio de validação do modelo piloto</p>
          </div>
          <span class="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">Lote Piloto</span>
        </div>
        <div class="mt-5 text-2xl font-bold tracking-tight text-content-primary tabular-nums">{{ formatHour(kpiA.mediaCaixaTeste) }}</div>
        <div class="mt-auto pt-5">
          <div class="h-2 overflow-hidden rounded-full bg-slate-100" aria-label="Comparação visual entre os tempos médios dos dois tipos de lote">
            <div class="h-full rounded-full bg-indigo-600 transition-all duration-500" :style="{ width: larguraLeadTime(kpiA.mediaCaixaTeste) + '%' }"></div>
          </div>
          <p class="mt-2 text-[11px] leading-snug text-slate-600">Média de até 5 caixas piloto mais recentes em acompanhamento</p>
        </div>
      </section>

      <!-- KPI A · Lead Time Lote Principal -->
      <section class="flex min-h-[210px] flex-col rounded-card border border-border-subtle bg-surface-card p-5 shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated" aria-label="Lead time do Lote Principal">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold text-slate-700">Lead Time · Lote Principal</p>
            <p class="mt-1 text-[11px] leading-snug text-slate-600">Tempo médio do lote principal no fluxo de produção</p>
          </div>
          <span class="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">Produção em Escala</span>
        </div>
        <div class="mt-5 text-2xl font-bold tracking-tight text-content-primary tabular-nums">{{ formatHour(kpiA.mediaLotePrincipal) }}</div>
        <div class="mt-auto pt-5">
          <div class="h-2 overflow-hidden rounded-full bg-slate-100" aria-label="Comparação visual entre os tempos médios dos dois tipos de lote">
            <div class="h-full rounded-full bg-indigo-600 transition-all duration-500" :style="{ width: larguraLeadTime(kpiA.mediaLotePrincipal) + '%' }"></div>
          </div>
          <p class="mt-2 text-[11px] leading-snug text-slate-600">Média de até 5 lotes principais mais recentes em acompanhamento</p>
        </div>
      </section>
    </div>

    <!-- Lead Time · 8 colunas -->
    <section class="md:col-span-2 lg:col-span-8 rounded-card border border-border-subtle bg-surface-card p-5 shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated">
      <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div class="flex items-center gap-2 text-indigo-700">
            <Activity :size="16" />
            <span class="text-[11px] font-semibold uppercase tracking-[0.12em]">Acompanhamento da produção</span>
          </div>
          <h2 class="mt-1 text-lg font-semibold tracking-tight text-content-primary">Variação do Lead Time</h2>
          <p class="mt-1 max-w-2xl text-xs leading-snug text-slate-600">Compare o tempo do Lote Principal mais recente de cada modelo em acompanhamento</p>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <div class="flex flex-wrap items-center gap-3 rounded-full border border-border-subtle bg-slate-50 px-3 py-1" aria-label="Legenda de cores por marca">
            <span
              v-for="legenda in legendasMarcas"
              :key="legenda.label"
              class="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700"
            >
              <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: legenda.cor }" aria-hidden="true"></span>
              {{ legenda.label }}
            </span>
          </div>
          <span class="rounded-full border border-border-subtle bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">{{ kpiA.grafico.length }} {{ kpiA.grafico.length === 1 ? 'modelo' : 'modelos' }}</span>
        </div>
      </div>

      <div v-if="kpiA.grafico.length > 0" class="pt-4">
        <div class="overflow-x-auto pb-2">
          <ul
            class="grid w-full gap-2 sm:gap-3"
            :style="{ gridTemplateColumns: 'repeat(' + leadTimeChartItems.length + ', minmax(64px, 1fr))' }"
            aria-label="Lead time por modelo"
            @mouseleave="hoveredPointIndex = null"
          >
            <li
              v-for="point in leadTimeChartItems"
              :key="point.item.codigoBarras + '-' + point.index"
              class="min-w-0"
            >
              <button
                type="button"
                class="flex min-h-[270px] w-full min-w-0 flex-col items-center rounded-lg border px-1.5 pb-2 pt-1 text-center transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 sm:px-2"
                :class="pinnedPointIndex === point.index
                  ? 'border-indigo-300 bg-indigo-50/70'
                  : activePointIndex === point.index
                    ? 'border-indigo-200 bg-indigo-50/40'
                    : hoveredPointIndex === point.index
                      ? 'border-border-subtle bg-slate-50'
                      : 'border-transparent bg-surface-card hover:border-border-subtle hover:bg-slate-50'"
                :aria-pressed="pinnedPointIndex === point.index"
                :aria-label="(pinnedPointIndex === point.index ? 'Desafixar modelo ' : 'Fixar modelo ') + (point.item.modelo || 'não informado') + ', marca ' + (point.item.marca || 'não informada') + ', Lead Time ' + rotuloLeadTime(point.item.leadTimeHoras)"
                @mouseenter="hoveredPointIndex = point.index"
                @mouseleave="clearHoveredPoint(point.index)"
                @focus="hoveredPointIndex = point.index"
                @blur="clearHoveredPoint(point.index)"
                @click="togglePinPoint(point.index)"
              >
                <div class="relative h-48 w-full shrink-0" aria-hidden="true">
                  <div class="absolute inset-x-0 bottom-0 top-[60px] flex items-end justify-center border-b border-slate-200">
                    <span
                      class="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-slate-700 tabular-nums"
                      :style="{ bottom: 'calc(' + point.altura + '% + 31px)' }"
                    >{{ rotuloLeadTime(point.item.leadTimeHoras) }}</span>
                    <svg
                      viewBox="0 0 48 36"
                      class="absolute left-1/2 h-6 w-8 -translate-x-1/2"
                      :style="{ bottom: 'calc(' + point.altura + '% + 3px)', color: point.cor }"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="m10.2 20.7 3.2-7.1a2.2 2.2 0 0 1 3.1-.9l5.1 3.2 5 4.1c1.3 1.1 3 1.7 4.7 1.7h7.1a4.2 4.2 0 0 1 4.2 4.2v1.4c0 1.4-1.1 2.5-2.5 2.5H9.3a5.2 5.2 0 0 1-3.7-8.9l4.6-4.6Z" fill="currentColor" />
                      <path d="m17.4 14.3 4.6 2.9m-6.2.2 4.6 2.8m-6.2.2 4.6 2.8M8.4 27.8h32.7" fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" />
                    </svg>
                    <div
                      class="w-7 rounded-t-md transition-all duration-500 sm:w-9"
                      :style="{ height: Math.max(point.item.leadTimeHoras > 0 ? 2 : 0, point.altura) + '%', backgroundColor: point.cor }"
                    ></div>
                  </div>
                </div>
                <p class="mt-2 w-full truncate text-[11px] font-semibold text-slate-800" :title="point.item.modelo || 'Modelo não informado'">{{ point.item.modelo || 'Modelo não informado' }}</p>
                <p class="w-full truncate text-[11px] font-medium" :style="{ color: point.cor }" :title="point.item.marca || 'Marca não informada'">{{ point.item.marca || 'Marca não informada' }}</p>
              </button>
            </li>
          </ul>
        </div>
      </div>
      <div v-else class="flex min-h-52 flex-col items-center justify-center gap-2 text-center">
        <Activity :size="20" class="text-slate-400" />
        <p class="text-sm font-medium text-slate-600">Ainda não há modelos com Lote Principal em acompanhamento.</p>
      </div>

      <p class="sr-only" aria-live="polite">
        {{ pinnedLeadTime ? `Modelo fixado: ${pinnedLeadTime.modelo || 'não informado'}, Lead Time ${rotuloLeadTime(pinnedLeadTime.leadTimeHoras)}` : '' }}
      </p>
      <article v-if="activeLeadTime" class="mt-4 rounded-card border border-indigo-100 bg-indigo-50/50 p-4" aria-label="Detalhes do modelo selecionado">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-indigo-700">Modelo selecionado</p>
            <h3 class="mt-1 truncate text-sm font-semibold text-content-primary">
              {{ activeLeadTime.modelo || 'Modelo não informado' }}
              <span v-if="activeLeadTime.marca" class="font-medium text-slate-600">· {{ activeLeadTime.marca }}</span>
            </h3>
          </div>
          <span class="shrink-0 rounded-full border border-indigo-100 bg-surface-card px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
            {{ rotuloTipoLote(activeLeadTime.tipoLote) }}
          </span>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <div class="min-w-0">
            <p class="text-[11px] font-medium text-slate-600">Código / OP</p>
            <p class="mt-0.5 truncate text-xs font-semibold text-slate-800 tabular-nums" :title="activeLeadTime.codigoBarras">{{ activeLeadTime.codigoBarras || 'Não informado' }}</p>
          </div>
          <div>
            <p class="text-[11px] font-medium text-slate-600">Tempo de ciclo</p>
            <p class="mt-0.5 text-xs font-semibold text-slate-800 tabular-nums">{{ rotuloLeadTime(activeLeadTime.leadTimeHoras) }}</p>
          </div>
          <div>
            <p class="text-[11px] font-medium text-slate-600">Início do ciclo</p>
            <p class="mt-0.5 text-xs font-semibold text-slate-800 tabular-nums">{{ formatDate(activeLeadTime.dataInicio) }}</p>
          </div>
        </div>
      </article>
    </section>

    <!-- Saúde Operacional · 4 colunas -->
    <section class="md:col-span-2 lg:col-span-4 rounded-card border border-border-subtle bg-surface-card shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated">
      <header class="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-indigo-700">Visão de fábrica</p>
          <h2 class="mt-1 text-base font-semibold tracking-tight text-content-primary">Saúde Operacional</h2>
        </div>
        <span class="rounded-full border border-border-subtle bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 tabular-nums">{{ kpiB.length }} ativos</span>
      </header>

      <div class="divide-y divide-slate-200/80">
        <section class="p-5">
          <div class="mb-3 flex items-center justify-between gap-2">
            <h3 class="text-xs font-semibold text-slate-800">Gargalos Operacionais</h3>
            <span class="text-[11px] font-medium text-slate-600 tabular-nums">{{ kpiB.length }} ocorr.</span>
          </div>

          <p v-if="kpiB.length === 0" class="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
            <Check :size="14" class="shrink-0" />
            Nenhuma ocorrência aberta no período e escopo selecionados.
          </p>
          <div v-else>
            <div class="mb-3 space-y-2">
              <div v-for="grupo in resumoGargalosPorSetorEGravidade()" :key="grupo.setorId + grupo.planta + grupo.gravidade" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                <div class="flex min-w-0 items-center gap-2">
                  <span class="truncate text-[11px] font-medium text-slate-700">{{ grupo.setor }} · {{ grupo.planta }}</span>
                  <span class="shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold uppercase leading-none" :class="classeGravidade(grupo.gravidade)">{{ grupo.gravidade }}</span>
                </div>
                <span class="text-[11px] font-semibold text-slate-700 tabular-nums">{{ grupo.quantidade }}</span>
                <div class="col-span-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div class="h-full rounded-full transition-all duration-300" :class="classeBarraGravidade(grupo.maiorGravidadeSetor)" :style="{ width: (grupo.quantidade / Math.max(1, kpiB.length) * 100) + '%' }"></div>
                </div>
              </div>
            </div>

            <div class="max-h-56 space-y-2 overflow-y-auto pr-1">
              <article v-for="oc in kpiB" :key="oc.id" class="rounded-lg border border-border-subtle p-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="rounded border px-1.5 py-0.5 text-[11px] font-semibold uppercase leading-none" :class="classeGravidade(oc.gravidade)">{{ oc.gravidade }}</span>
                      <span class="truncate text-[11px] font-semibold uppercase text-slate-600">{{ oc.setor }} · {{ oc.planta }}</span>
                      <span class="text-[11px] text-slate-600">{{ formatDate(oc.dataOcorrencia) }}</span>
                    </div>
                    <h4 class="mt-1 truncate text-xs font-semibold text-slate-800" :title="oc.titulo">{{ oc.titulo }}</h4>
                    <p class="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600" :title="oc.descricao">{{ oc.descricao }}</p>
                    <p class="mt-1 text-[11px] text-slate-600">Reportado por {{ oc.reportadoPor }}</p>
                  </div>
                  <button
                    v-if="oc.fotos && oc.fotos.length > 0"
                    type="button"
                    class="inline-flex shrink-0 items-center gap-1 rounded-control border border-border-subtle bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                    @click="emit('abrir-galeria', oc.fotos)"
                    :aria-label="'Abrir ' + (oc.totalFotos || oc.fotos.length) + ' fotos da ocorrência'"
                    :title="'Abrir galeria · ' + (oc.totalFotos || oc.fotos.length) + ' fotos'"
                  >
                    <ImageIcon :size="12" />
                    {{ oc.totalFotos || oc.fotos.length }}
                  </button>
                </div>
              </article>
            </div>
          </div>
        </section>

      </div>
    </section>

    <!-- FPY · 5 colunas -->
    <section class="md:col-span-1 lg:col-span-5 flex min-h-[315px] flex-col rounded-card border border-border-subtle bg-surface-card p-5 shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated">
      <header class="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <ShieldCheck :size="18" />
          </div>
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700">Qualidade fabril</p>
            <h2 class="mt-1 text-base font-semibold tracking-tight text-content-primary">First Pass Yield (FPY)</h2>
            <p class="mt-1 max-w-xs text-[11px] leading-snug text-slate-600">Percentual de inspeções de saída com resultado aprovado</p>
          </div>
        </div>
        <span class="rounded-full border border-border-subtle bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">Ciclo monitorado</span>
      </header>

      <div class="grid flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 py-3 sm:gap-4">
        <div class="flex min-w-0 flex-col items-center justify-center">
          <svg viewBox="0 0 200 120" class="w-full max-w-[210px]" role="img" :aria-label="fpySemDados ? 'FPY sem dados no ciclo' : `Medidor semicircular de FPY com meta de ${FPY_META_PERCENTUAL}%`">
            <path
              d="M 18 98 A 82 82 0 0 1 182 98"
              fill="none"
              stroke="#E2E8F0"
              stroke-width="12"
              stroke-linecap="round"
              :stroke-dasharray="fpySemDados ? '3 6' : 'none'"
            />
            <path
              v-if="kpiC.fpyGlobal !== null && kpiC.totalInspecoes > 0"
              d="M 18 98 A 82 82 0 0 1 182 98"
              fill="none"
              stroke="#10B981"
              stroke-width="12"
              stroke-linecap="round"
              pathLength="100"
              stroke-dasharray="100"
              :stroke-dashoffset="100 - Math.min(100, Math.max(0, kpiC.fpyGlobal))"
            />
            <circle v-if="kpiC.fpyGlobal === 0 && kpiC.totalInspecoes > 0" cx="18" cy="98" r="5" fill="#E11D48" />
            <!-- Marcador visual da meta de 95% -->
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
            <text x="100" y="82" text-anchor="middle" fill="#0F172A" font-size="27" font-weight="700" class="tabular-nums">
              {{ kpiC.fpyGlobal === null ? '—' : kpiC.fpyGlobal + '%' }}
            </text>
            <text x="100" y="102" text-anchor="middle" fill="#475569" font-size="11" font-weight="600">FPY GLOBAL</text>
          </svg>
          <span class="mt-1 inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums">
            <span class="h-2.5 w-0.5 rounded-full bg-slate-900" aria-hidden="true"></span>
            Meta: {{ FPY_META_PERCENTUAL }}%
          </span>
        </div>

        <div class="min-w-0 space-y-2">
          <span
            class="inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-tight"
            :class="fpySemDados
              ? 'border-border-subtle bg-slate-50 text-slate-600'
              : kpiC.fpyGlobal === 0 && kpiC.totalInspecoes > 0
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : kpiC.fpyGlobal === null
                  ? 'border-border-subtle bg-slate-50 text-slate-600'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'"
          >
            {{ fpySemDados
              ? 'Sem dados no ciclo'
              : kpiC.fpyGlobal === 0 && kpiC.totalInspecoes > 0
                ? '0% de aprovação'
                : kpiC.fpyGlobal === null
                  ? 'Percentual indisponível'
                  : 'Indicador calculado' }}
          </span>
          <div>
            <p class="text-2xl font-bold tracking-tight text-content-primary tabular-nums">{{ kpiC.totalInspecoes }}</p>
            <p class="text-[11px] leading-snug text-slate-600">{{ kpiC.totalInspecoes === 1 ? 'inspeção de saída registrada' : 'inspeções de saída registradas' }}</p>
          </div>
          <p class="text-[11px] leading-snug text-slate-600">
            {{ fpySemDados ? 'Ainda não há inspeções de saída de setor registradas.' : 'Unidade: inspeção. A regra atual também contabiliza Aprovado com Concessão como aprovado.' }}
          </p>
        </div>
      </div>

      <div class="border-t border-slate-100 pt-4">
        <div v-if="kpiC.setores.length > 0" class="max-h-24 space-y-2.5 overflow-y-auto pr-1">
          <div v-for="item in kpiC.setores" :key="item.setorId || item.setor">
            <div class="flex items-center justify-between gap-3">
              <span class="truncate text-[11px] font-semibold text-slate-700">{{ item.setor }} · {{ item.planta }}</span>
              <span class="shrink-0 text-[11px] font-semibold text-slate-700 tabular-nums">{{ item.fpyPercentual }}%</span>
            </div>
            <div class="relative mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div class="h-full rounded-full bg-emerald-500" :style="{ width: Math.min(100, Math.max(0, item.fpyPercentual)) + '%' }"></div>
              <span
                class="absolute inset-y-0 w-0.5 bg-slate-800/70"
                :style="{ left: FPY_META_PERCENTUAL + '%' }"
                aria-hidden="true"
                :title="`Meta: ${FPY_META_PERCENTUAL}%`"
              ></span>
            </div>
            <p class="mt-1 text-[11px] text-slate-600 tabular-nums">
              {{ item.aprovadasPrimeira }} aprovadas · {{ item.totalInspecoes }} inspeções consideradas
            </p>
          </div>
        </div>
        <p v-else class="text-[11px] text-slate-600">Sem detalhamento por setor na resposta atual.</p>
      </div>
    </section>

    <!-- Retrabalho · 7 colunas -->
    <section class="md:col-span-1 lg:col-span-7 flex min-h-[315px] flex-col rounded-card border border-border-subtle bg-surface-card p-5 shadow-card transition-all duration-200 hover:border-border-default hover:shadow-elevated">
      <header class="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-700">
            <RotateCcw :size="17" />
          </div>
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-orange-700">Histórico acumulado</p>
            <h2 class="mt-1 text-base font-semibold tracking-tight text-content-primary">Distribuição dos retrabalhos por setor de origem</h2>
            <p class="mt-1 max-w-xl text-[11px] leading-snug text-slate-600">Setores que originaram defeitos ou necessidade de refazer a peça</p>
          </div>
        </div>
        <span class="shrink-0 rounded-full border border-border-subtle bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 tabular-nums">
          {{ kpiD.totalRetrabalhos }} {{ kpiD.totalRetrabalhos === 1 ? 'caso' : 'casos' }}
        </span>
      </header>

      <div v-if="kpiD.totalRetrabalhos === 0" class="mt-4 flex flex-1 flex-col justify-center gap-4">
        <div class="flex items-center gap-3 rounded-lg border border-emerald-100 bg-emerald-50/70 px-4 py-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-card text-emerald-700 ring-1 ring-emerald-100">
            <Check :size="17" />
          </span>
          <div>
            <p class="text-xs font-semibold text-emerald-800">Monitoramento estável</p>
            <p class="mt-0.5 text-[11px] text-emerald-700">Nenhuma peça precisou voltar para conserto nos setores.</p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-lg border border-border-subtle bg-slate-50/70 px-4 py-3">
            <p class="text-[11px] font-medium text-slate-600">Ocorrências</p>
            <p class="mt-1 text-2xl font-bold tracking-tight text-content-primary tabular-nums">0</p>
            <p class="text-[11px] text-slate-600">registradas</p>
          </div>
          <div class="rounded-lg border border-border-subtle bg-slate-50/70 px-4 py-3">
            <p class="text-[11px] font-medium text-slate-600">Reprocessamento</p>
            <p class="mt-1 text-2xl font-bold tracking-tight text-content-primary tabular-nums">0 <span class="text-sm font-semibold text-slate-600">min</span></p>
            <p class="text-[11px] text-slate-600">sem casos registrados</p>
          </div>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-emerald-100" aria-label="Nenhum retrabalho registrado">
          <div class="h-full w-full rounded-full bg-emerald-500/70"></div>
        </div>
      </div>
      <div v-else-if="kpiD.setores.length > 0" class="mt-4 max-h-[340px] flex-1 space-y-4 overflow-y-auto pr-1">
        <div v-for="item in kpiD.setores" :key="item.setorId || item.setorOrigem">
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span class="text-xs font-semibold text-slate-800">{{ item.setorOrigem }} · {{ item.planta }}</span>
            <span class="text-[11px] font-semibold text-orange-700 tabular-nums">
              {{ item.totalRetrabalhos }} {{ item.totalRetrabalhos === 1 ? 'caso' : 'casos' }} · {{ item.percentualDoTotal }}% do total
            </span>
          </div>
          <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full bg-orange-400 transition-all" :style="{ width: Math.min(100, Math.max(0, item.percentualDoTotal)) + '%' }"></div>
          </div>
          <div class="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span class="tabular-nums">
              Tempo médio:
              <template v-if="item.tempoMedioMin === null">indisponível</template>
              <template v-else>{{ item.tempoMedioMin }} min</template>
            </span>
            <span v-if="item.tiposDivergencia" class="max-w-[70%] truncate text-right" :title="item.tiposDivergencia">{{ item.tiposDivergencia }}</span>
          </div>
        </div>
      </div>
      <p v-else class="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-[11px] text-slate-600">
        Há casos registrados sem detalhamento por setor na resposta atual.
      </p>
    </section>
  </div>
</template>
