<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Gauge,
  Image as ImageIcon,
  Layers,
  RotateCcw,
  ShieldCheck,
  Timer,
  X,
} from '@lucide/vue'
import type { DashboardDetailModalPayload } from '../types/dashboardGerencial'

const props = defineProps<{
  payload: DashboardDetailModalPayload | null
  formatHour?: (value: number | null | undefined) => string
}>()

const emit = defineEmits<{
  (event: 'fechar'): void
  (event: 'abrir-galeria', fotos: string[]): void
  (event: 'ir-para-ordem', destino: { ordemId?: string | null; ordemCodigo: string }): void
}>()

const dialogRef = ref<HTMLElement | null>(null)

watch(
  () => props.payload,
  async (val) => {
    if (val) {
      await nextTick()
      dialogRef.value?.focus()
    }
  },
)

function formatarHoraCiclo(val: number | null | undefined): string {
  const n = Number(val ?? 0)
  if (!Number.isFinite(n) || n <= 0) return '0min'
  if (typeof props.formatHour === 'function') {
    return props.formatHour(n)
  }
  const h = Math.floor(n)
  const m = Math.round((n - h) * 60)
  return h === 0 ? `${m}min` : `${h}h ${m}min`
}

function formatarDataHora(val: string | null | undefined): string {
  if (!val) return '—'
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatarStatusOrdem(status: string | null | undefined): string {
  if (!status) return 'N/A'
  return status.replace(/_/g, ' ')
}

function formatarTipoLote(tipoLote: string | null | undefined): string {
  if (tipoLote === 'CAIXA_TESTE') return 'Caixa Teste'
  if (tipoLote === 'LOTE_PRINCIPAL') return 'Lote Principal'
  return tipoLote || 'Não informado'
}

function classeGravidade(gravidade: string | null | undefined): string {
  const norm = (gravidade || 'BAIXA')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
  if (norm === 'CRITICA') return 'border-rose-200 bg-rose-50 text-rose-700'
  if (norm === 'ALTA') return 'border-orange-200 bg-orange-50 text-orange-700'
  if (norm === 'MEDIA') return 'border-amber-200 bg-amber-50 text-amber-700'
  return 'border-slate-200 bg-slate-100 text-slate-600'
}

function classeResultadoInspecao(resultado: string | null | undefined): string {
  if (resultado === 'APROVADO' || resultado === 'APROVADO_CONCESSAO') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }
  if (resultado === 'REPROVADO') {
    return 'border-rose-200 bg-rose-50 text-rose-700'
  }
  return 'border-amber-200 bg-amber-50 text-amber-700'
}

const headerMeta = computed(() => {
  const p = props.payload
  if (!p) {
    return { titulo: '', subtitulo: '', contagem: '', icone: Layers }
  }
  switch (p.tipo) {
    case 'wip':
      return {
        titulo: 'WIP Total · Ordens Ativas',
        subtitulo: 'Ordens de teste em acompanhamento no escopo da planta',
        contagem: `${p.ordens.length} ${p.ordens.length === 1 ? 'ordem' : 'ordens'}`,
        icone: Layers,
      }
    case 'lead_time_caixa_teste':
      return {
        titulo: 'Lead Time · Caixa Teste',
        subtitulo: `Média atual: ${formatarHoraCiclo(p.mediaHoras)} (últimos ${p.lotes.length} lotes piloto)`,
        contagem: `${p.lotes.length} ${p.lotes.length === 1 ? 'lote' : 'lotes'}`,
        icone: Timer,
      }
    case 'lead_time_lote_principal':
      return {
        titulo: 'Lead Time · Lote Principal',
        subtitulo: `Média atual: ${formatarHoraCiclo(p.mediaHoras)} (últimos ${p.lotes.length} lotes principais)`,
        contagem: `${p.lotes.length} ${p.lotes.length === 1 ? 'lote' : 'lotes'}`,
        icone: Gauge,
      }
    case 'variacao_lead_time':
      return {
        titulo: 'Variação do Lead Time · Detalhe do Lote',
        subtitulo: `${p.item.modelo || 'Modelo não informado'} · ${p.item.marca || 'Sem marca'}`,
        contagem: formatarHoraCiclo(p.item.leadTimeHoras),
        icone: BarChart3,
      }
    case 'ocorrencia':
      return {
        titulo: 'Saúde Operacional · Ocorrência',
        subtitulo: `${p.ocorrencia.setorNome || p.ocorrencia.setor || 'N/A'} · ${p.ocorrencia.planta || 'N/A'}`,
        contagem: p.ocorrencia.gravidade || 'BAIXA',
        icone: AlertTriangle,
      }
    case 'fpy':
      return {
        titulo: p.setorFiltro ? `First Pass Yield (FPY) · ${p.setorFiltro.setor}` : 'First Pass Yield (FPY) · Inspeções',
        subtitulo: p.setorFiltro
          ? `${p.setorFiltro.fpyPercentual}% (${p.setorFiltro.aprovadasPrimeira}/${p.setorFiltro.totalInspecoes} aprovadas na 1ª inspeção)`
          : `FPY Global: ${p.fpyGlobal === null ? '—' : p.fpyGlobal + '%'} · ${p.totalInspecoes} inspeções de saída`,
        contagem: `${inspecoesFiltradas.value.length} ${inspecoesFiltradas.value.length === 1 ? 'inspeção' : 'inspeções'}`,
        icone: ShieldCheck,
      }
    case 'retrabalho':
      return {
        titulo: p.setorFiltro ? `Retrabalhos · ${p.setorFiltro.setorOrigem}` : 'Distribuição dos Retrabalhos por Setor',
        subtitulo: p.setorFiltro
          ? `${p.setorFiltro.totalRetrabalhos} ${p.setorFiltro.totalRetrabalhos === 1 ? 'caso' : 'casos'} · Tempo médio: ${p.setorFiltro.tempoMedioMin === null ? 'indisponível' : p.setorFiltro.tempoMedioMin + ' min'}`
          : 'Casos de retrabalho registrados no período e escopo selecionados',
        contagem: `${retrabalhosFiltrados.value.length} ${retrabalhosFiltrados.value.length === 1 ? 'caso' : 'casos'}`,
        icone: RotateCcw,
      }
    default:
      return { titulo: '', subtitulo: '', contagem: '', icone: Layers }
  }
})

const inspecoesFiltradas = computed(() => {
  if (props.payload?.tipo !== 'fpy') return []
  const filtroSetorId = props.payload.setorFiltro?.setorId
  if (!filtroSetorId) return props.payload.inspecoes
  return props.payload.inspecoes.filter((item) => item.setorId === filtroSetorId)
})

const retrabalhosFiltrados = computed(() => {
  if (props.payload?.tipo !== 'retrabalho') return []
  const filtroSetorId = props.payload.setorFiltro?.setorId
  if (!filtroSetorId) return props.payload.casos
  return props.payload.casos.filter((item) => item.setorOrigemId === filtroSetorId)
})

const fotosOcorrencia = computed(() => {
  if (props.payload?.tipo !== 'ocorrencia') return []
  const anexos = props.payload.ocorrencia.anexos
  if (Array.isArray(anexos) && anexos.length > 0) return anexos
  return Array.isArray(props.payload.ocorrencia.fotos) ? props.payload.ocorrencia.fotos : []
})

function podeAbrirOrdem(ordemCodigo: string | null | undefined): boolean {
  return Boolean(ordemCodigo && ordemCodigo !== 'N/A')
}
</script>

<template>
  <Transition name="tc-detail-fade">
    <div
      v-if="payload"
      class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm sm:p-6"
      @click.self="emit('fechar')"
    >
      <div
        ref="dialogRef"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-detail-modal-titulo"
        tabindex="-1"
        class="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl focus:outline-none"
      >
        <!-- Cabeçalho -->
        <header class="flex items-start justify-between gap-3 border-b border-slate-200/80 bg-white px-5 py-4">
          <div class="flex min-w-0 items-center gap-3">
            <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-[#2563eb]">
              <component :is="headerMeta.icone" :size="18" aria-hidden="true" />
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 id="dashboard-detail-modal-titulo" class="truncate text-sm font-bold text-slate-950 sm:text-base">
                  {{ headerMeta.titulo }}
                </h3>
                <span class="num-exec shrink-0 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#2563eb]">
                  {{ headerMeta.contagem }}
                </span>
              </div>
              <p class="mt-0.5 truncate text-xs text-slate-500">
                {{ headerMeta.subtitulo }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar detalhes"
            @click="emit('fechar')"
          >
            <X :size="16" class="stroke-[2.5]" />
          </button>
        </header>

        <!-- Corpo com scroll interno -->
        <div class="min-h-0 flex-1 overflow-y-auto bg-slate-50/40 p-5">
          <!-- 1. WIP TOTAL -->
          <template v-if="payload.tipo === 'wip'">
            <div v-if="payload.ordens.length === 0" class="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Nenhuma ordem ativa encontrada no escopo e período selecionados.
            </div>
            <div v-else class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table class="w-full border-collapse text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th class="px-3.5 py-2.5">OP</th>
                    <th class="px-3.5 py-2.5">Modelo / Marca</th>
                    <th class="px-3.5 py-2.5">Tipo de Lote</th>
                    <th class="px-3.5 py-2.5">Setor Atual</th>
                    <th class="px-3.5 py-2.5">Status</th>
                    <th class="px-3.5 py-2.5">Início</th>
                    <th class="px-3.5 py-2.5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="ordem in payload.ordens" :key="ordem.ordemId || ordem.ordemCodigo" class="transition-colors hover:bg-slate-50/80">
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono font-semibold text-slate-900">{{ ordem.ordemCodigo }}</td>
                    <td class="px-3.5 py-2.5">
                      <p class="font-semibold text-slate-900">{{ ordem.modeloNome }}</p>
                      <p class="text-[11px] text-slate-500">{{ ordem.marcaNome }}</p>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-slate-600">{{ formatarTipoLote(ordem.tipoLote) }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-medium text-slate-700">{{ ordem.setorAtual }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5">
                      <span class="inline-flex rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {{ formatarStatusOrdem(ordem.status) }}
                      </span>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-500">{{ formatarDataHora(ordem.dataInicio) }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <button
                        v-if="podeAbrirOrdem(ordem.ordemCodigo)"
                        type="button"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 text-[11px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-100"
                        @click="emit('ir-para-ordem', { ordemId: ordem.ordemId, ordemCodigo: ordem.ordemCodigo })"
                      >
                        <span>Ver OP</span>
                        <ArrowUpRight :size="12" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <!-- 2 & 3. LEAD TIME CAIXA TESTE / LOTE PRINCIPAL -->
          <template v-else-if="payload.tipo === 'lead_time_caixa_teste' || payload.tipo === 'lead_time_lote_principal'">
            <div v-if="payload.lotes.length === 0" class="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Nenhum lote contabilizado na média para o período e escopo selecionados.
            </div>
            <div v-else class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table class="w-full border-collapse text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th class="px-3.5 py-2.5">OP</th>
                    <th class="px-3.5 py-2.5">Modelo / Marca</th>
                    <th class="px-3.5 py-2.5">Tempo de Ciclo</th>
                    <th class="px-3.5 py-2.5">Início</th>
                    <th class="px-3.5 py-2.5">Fim</th>
                    <th class="px-3.5 py-2.5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="lote in payload.lotes" :key="lote.ordemId || lote.ordemCodigo" class="transition-colors hover:bg-slate-50/80">
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono font-semibold text-slate-900">{{ lote.ordemCodigo }}</td>
                    <td class="px-3.5 py-2.5">
                      <p class="font-semibold text-slate-900">{{ lote.modeloNome }}</p>
                      <p class="text-[11px] text-slate-500">{{ lote.marcaNome }}</p>
                    </td>
                    <td class="num-exec whitespace-nowrap px-3.5 py-2.5 font-semibold text-slate-900">{{ formatarHoraCiclo(lote.leadTimeHoras) }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-500">{{ formatarDataHora(lote.dataInicio) }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-500">{{ lote.dataFim ? formatarDataHora(lote.dataFim) : 'Em andamento' }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <button
                        v-if="podeAbrirOrdem(lote.ordemCodigo)"
                        type="button"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 text-[11px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-100"
                        @click="emit('ir-para-ordem', { ordemId: lote.ordemId, ordemCodigo: lote.ordemCodigo })"
                      >
                        <span>Ver OP</span>
                        <ArrowUpRight :size="12" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <!-- 4. VARIAÇÃO DO LEAD TIME -->
          <template v-else-if="payload.tipo === 'variacao_lead_time'">
            <div class="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Ordem de Produção (OP)</p>
                  <p class="mt-1 font-mono text-sm font-bold text-slate-950">{{ payload.item.codigoBarras || 'Não informado' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Modelo</p>
                  <p class="mt-1 text-sm font-semibold text-slate-900">{{ payload.item.modelo || 'Modelo não informado' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Marca</p>
                  <p class="mt-1 text-sm font-semibold text-slate-900">{{ payload.item.marca || 'Marca não informada' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Tempo de Ciclo</p>
                  <p class="num-exec mt-1 text-sm font-bold text-[#2563eb]">{{ formatarHoraCiclo(payload.item.leadTimeHoras) }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Data de Início</p>
                  <p class="mt-1 font-mono text-xs font-semibold text-slate-800">{{ formatarDataHora(payload.item.dataInicio) }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Tipo de Lote</p>
                  <p class="mt-1 text-xs font-semibold text-slate-800">{{ formatarTipoLote(payload.item.tipoLote) }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Status Atual</p>
                  <p class="mt-1 text-xs font-semibold text-slate-800">{{ formatarStatusOrdem(payload.item.status) }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 sm:col-span-2">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Etapa Atual</p>
                  <p class="mt-1 text-xs font-semibold text-slate-800">{{ payload.item.etapaAtual || 'Em acompanhamento' }}</p>
                </div>
              </div>

              <div v-if="podeAbrirOrdem(payload.item.codigoBarras)" class="flex justify-end border-t border-slate-100 pt-3">
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#2563eb] transition-colors hover:bg-blue-100"
                  @click="emit('ir-para-ordem', { ordemId: payload.item.ordemId, ordemCodigo: payload.item.codigoBarras })"
                >
                  <span>Abrir em Gestão de Ordens</span>
                  <ArrowUpRight :size="14" aria-hidden="true" />
                </button>
              </div>
            </div>
          </template>

          <!-- 5. SAÚDE OPERACIONAL (OCORRÊNCIA) -->
          <template v-else-if="payload.tipo === 'ocorrencia'">
            <div class="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="rounded border px-2 py-0.5 text-[10px] font-semibold uppercase" :class="classeGravidade(payload.ocorrencia.gravidade)">
                    {{ payload.ocorrencia.gravidade }}
                  </span>
                  <span class="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                    {{ payload.ocorrencia.tipoOcorrencia || 'OCORRÊNCIA' }}
                  </span>
                  <span
                    class="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase"
                    :class="payload.ocorrencia.interrompeSla ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-slate-200 bg-slate-50 text-slate-600'"
                  >
                    <Timer :size="10" aria-hidden="true" />
                    {{ payload.ocorrencia.interrompeSla ? 'SLA Pausado' : 'SLA Normal' }}
                  </span>
                  <span class="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                    {{ formatarStatusOrdem(payload.ocorrencia.status) }}
                  </span>
                </div>

                <button
                  v-if="podeAbrirOrdem(payload.ocorrencia.ordemCodigo)"
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-100"
                  @click="emit('ir-para-ordem', { ordemId: payload.ocorrencia.ordemId, ordemCodigo: payload.ocorrencia.ordemCodigo || '' })"
                >
                  <span>Ver OP {{ payload.ocorrencia.ordemCodigo }}</span>
                  <ArrowUpRight :size="12" aria-hidden="true" />
                </button>
              </div>

              <div>
                <h4 class="text-sm font-bold text-slate-950">{{ payload.ocorrencia.titulo || 'Ocorrência sem título' }}</h4>
                <p class="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
                  {{ payload.ocorrencia.descricao || 'Sem descrição detalhada.' }}
                </p>
              </div>

              <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">OP</p>
                  <p class="mt-0.5 font-mono text-xs font-semibold text-slate-900">{{ payload.ocorrencia.ordemCodigo || 'N/A' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Modelo</p>
                  <p class="mt-0.5 text-xs font-semibold text-slate-900">{{ payload.ocorrencia.modeloNome || 'N/A' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Marca</p>
                  <p class="mt-0.5 text-xs font-semibold text-slate-900">{{ payload.ocorrencia.marcaNome || 'N/A' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Setor</p>
                  <p class="mt-0.5 text-xs font-semibold text-slate-900">{{ payload.ocorrencia.setorNome || payload.ocorrencia.setor || 'N/A' }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Data e Hora</p>
                  <p class="mt-0.5 font-mono text-xs font-semibold text-slate-900">{{ formatarDataHora(payload.ocorrencia.criadoEm || payload.ocorrencia.dataOcorrencia) }}</p>
                </div>
                <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Responsável</p>
                  <p class="mt-0.5 text-xs font-semibold text-slate-900">{{ payload.ocorrencia.responsavelNome || payload.ocorrencia.reportadoPor || 'N/A' }}</p>
                </div>
              </div>

              <div v-if="(payload.ocorrencia.pecasAfetadas?.length ?? 0) > 0" class="space-y-1.5">
                <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Peças Afetadas</p>
                <div class="flex flex-wrap gap-1.5">
                  <span
                    v-for="peca in payload.ocorrencia.pecasAfetadas"
                    :key="peca.id || peca.nome"
                    class="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    {{ peca.numero ? `${peca.numero} - ${peca.nome}` : peca.nome }}
                  </span>
                </div>
              </div>

              <div v-if="fotosOcorrencia.length > 0" class="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 px-3.5 py-2.5">
                <span class="text-xs font-medium text-slate-700">
                  {{ fotosOcorrencia.length }} {{ fotosOcorrencia.length === 1 ? 'foto anexada à ocorrência' : 'fotos anexadas à ocorrência' }}
                </span>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#2563eb] transition-colors hover:bg-blue-50"
                  @click="emit('abrir-galeria', fotosOcorrencia)"
                >
                  <ImageIcon :size="14" aria-hidden="true" />
                  <span>Visualizar Fotos</span>
                </button>
              </div>
            </div>
          </template>

          <!-- 6. FIRST PASS YIELD (FPY) -->
          <template v-else-if="payload.tipo === 'fpy'">
            <div v-if="inspecoesFiltradas.length === 0" class="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Nenhuma inspeção de saída registrada no período e escopo selecionados.
            </div>
            <div v-else class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table class="w-full border-collapse text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th class="px-3.5 py-2.5">OP</th>
                    <th class="px-3.5 py-2.5">Modelo</th>
                    <th class="px-3.5 py-2.5">Setor</th>
                    <th class="px-3.5 py-2.5">Resultado</th>
                    <th class="px-3.5 py-2.5">Inspetora</th>
                    <th class="px-3.5 py-2.5">Data/Hora</th>
                    <th class="px-3.5 py-2.5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="insp in inspecoesFiltradas" :key="insp.id" class="transition-colors hover:bg-slate-50/80">
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono font-semibold text-slate-900">{{ insp.ordemCodigo }}</td>
                    <td class="px-3.5 py-2.5">
                      <p class="font-semibold text-slate-900">{{ insp.modeloNome }}</p>
                      <p class="text-[11px] text-slate-500">{{ insp.marcaNome }}</p>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-slate-700">{{ insp.setorNome }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5">
                      <span class="inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold uppercase" :class="classeResultadoInspecao(insp.resultado)">
                        {{ formatarStatusOrdem(insp.resultado) }}
                      </span>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-slate-700">{{ insp.inspetoraNome }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-500">{{ formatarDataHora(insp.dataInspecao) }}</td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <button
                        v-if="podeAbrirOrdem(insp.ordemCodigo)"
                        type="button"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 text-[11px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-100"
                        @click="emit('ir-para-ordem', { ordemId: insp.ordemId, ordemCodigo: insp.ordemCodigo })"
                      >
                        <span>Ver OP</span>
                        <ArrowUpRight :size="12" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <!-- 7. RETRABALHOS POR SETOR -->
          <template v-else-if="payload.tipo === 'retrabalho'">
            <div v-if="retrabalhosFiltrados.length === 0" class="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Nenhum caso de retrabalho registrado para este filtro.
            </div>
            <div v-else class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table class="w-full border-collapse text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th class="px-3.5 py-2.5">OP</th>
                    <th class="px-3.5 py-2.5">Modelo</th>
                    <th class="px-3.5 py-2.5">Setor Origem</th>
                    <th class="px-3.5 py-2.5">Motivo / Peça</th>
                    <th class="px-3.5 py-2.5">Data/Hora</th>
                    <th class="px-3.5 py-2.5">Tempo</th>
                    <th class="px-3.5 py-2.5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="caso in retrabalhosFiltrados" :key="caso.id" class="transition-colors hover:bg-slate-50/80">
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono font-semibold text-slate-900">{{ caso.ordemCodigo }}</td>
                    <td class="px-3.5 py-2.5">
                      <p class="font-semibold text-slate-900">{{ caso.modeloNome }}</p>
                      <p class="text-[11px] text-slate-500">{{ caso.marcaNome }}</p>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-slate-700">{{ caso.setorOrigemNome }}</td>
                    <td class="px-3.5 py-2.5">
                      <p class="font-medium text-slate-800">{{ caso.motivo }}</p>
                      <p class="text-[11px] text-slate-500">{{ caso.pecaNome }}</p>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-500">{{ formatarDataHora(caso.dataHora) }}</td>
                    <td class="num-exec whitespace-nowrap px-3.5 py-2.5 font-medium text-slate-700">
                      <template v-if="caso.tempoMin !== null">{{ caso.tempoMin }} min</template>
                      <template v-else-if="payload.setorFiltro?.tempoMedioMin != null">~{{ payload.setorFiltro.tempoMedioMin }} min</template>
                      <template v-else>—</template>
                    </td>
                    <td class="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <button
                        v-if="podeAbrirOrdem(caso.ordemCodigo)"
                        type="button"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 text-[11px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-100"
                        @click="emit('ir-para-ordem', { ordemId: caso.ordemId, ordemCodigo: caso.ordemCodigo })"
                      >
                        <span>Ver OP</span>
                        <ArrowUpRight :size="12" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>

        <!-- Rodapé -->
        <footer class="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-3">
          <span class="text-[11px] text-slate-500">
            Dados isolados pela unidade fabril selecionada
          </span>
          <button
            type="button"
            class="cursor-pointer rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 active:scale-[0.98]"
            @click="emit('fechar')"
          >
            Fechar
          </button>
        </footer>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.tc-detail-fade-enter-active,
.tc-detail-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.tc-detail-fade-enter-from,
.tc-detail-fade-leave-to {
  opacity: 0;
}
</style>
