<script setup lang="ts">
import { computed } from 'vue'
import {
  AlertTriangle,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  History,
  PackageCheck,
} from '@lucide/vue'
import {
  formatPermanencia,
  formatPrazoSetor,
  formatTimestampFormatado,
  isNodeCompleted,
  MAX_VISIBLE_TRACK_STEPS,
  partitionTrackNodes,
  type NodeTrackItem,
} from '../../composables/useRastreamentoTv'

const props = withDefaults(
  defineProps<{
    title: string
    variant: 'amber' | 'emerald'
    nodes: NodeTrackItem[]
    expanded: boolean
    isTvMode?: boolean
    getElapsedTimeInfo: (node: NodeTrackItem) => { text: string; isOverdue: boolean; totalMins: number }
    maxVisible?: number
  }>(),
  {
    isTvMode: false,
    maxVisible: MAX_VISIBLE_TRACK_STEPS,
  }
)

const emit = defineEmits<{
  (e: 'toggle-expand'): void
  (e: 'open-audit', node: NodeTrackItem): void
}>()

const partition = computed(() => partitionTrackNodes(props.nodes, props.maxVisible))
const hiddenCount = computed(() => partition.value.hiddenCompletedNodes.length)
const displayedNodes = computed(() => (props.expanded ? props.nodes : partition.value.visibleNodes))

const containerClasses = computed(() =>
  props.variant === 'amber'
    ? 'bg-amber-50/50 border-amber-200/80'
    : 'bg-emerald-50/50 border-emerald-200/80'
)

const headerTextClasses = computed(() =>
  props.variant === 'amber' ? 'text-amber-800' : 'text-emerald-800'
)

const activeCardRingClasses = computed(() =>
  props.variant === 'amber'
    ? 'border-amber-300 ring-1 ring-amber-400/25'
    : 'border-emerald-300 ring-1 ring-emerald-400/25'
)

const activeBadgeClasses = computed(() =>
  props.variant === 'amber'
    ? 'bg-amber-100 text-amber-800'
    : 'bg-emerald-100 text-emerald-800'
)

const activeTimerClasses = computed(() =>
  props.variant === 'amber' ? 'text-amber-700' : 'text-emerald-700'
)

const activeIconClasses = computed(() =>
  props.variant === 'amber' ? 'text-amber-600' : 'text-emerald-600'
)

const pingDotOuterClasses = computed(() =>
  props.variant === 'amber' ? 'bg-amber-400' : 'bg-emerald-400'
)

const pingDotInnerClasses = computed(() =>
  props.variant === 'amber' ? 'bg-amber-500' : 'bg-emerald-500'
)

const connectorLineClasses = computed(() =>
  props.variant === 'amber' ? 'border-amber-400/90' : 'border-emerald-400/90'
)

const connectorDotClasses = computed(() =>
  props.variant === 'amber' ? 'bg-amber-500' : 'bg-emerald-500'
)

const expandToggleLabel = computed(() => {
  const count = hiddenCount.value
  const etapaLabel = count === 1 ? 'etapa concluída' : 'etapas concluídas'
  return props.expanded ? `Ocultar ${count} ${etapaLabel}` : `+ ${count} ${etapaLabel}`
})
</script>

<template>
  <section
    :class="[
      'rounded-2xl border p-4 md:p-5 font-sans',
      containerClasses,
    ]"
  >
    <div
      :class="[
        'mb-3.5 flex items-center gap-2 font-sans text-xs font-semibold uppercase tracking-wide',
        headerTextClasses,
      ]"
    >
      <Box v-if="variant === 'amber'" :size="15" class="shrink-0" aria-hidden="true" />
      <PackageCheck v-else :size="15" class="shrink-0" aria-hidden="true" />
      <span>{{ title }}</span>
    </div>

    <div
      :class="[
        'flex items-stretch',
        isTvMode && !expanded
          ? 'flex-col gap-y-3 sm:flex-row sm:flex-nowrap sm:gap-y-0'
          : 'flex-wrap gap-y-3',
      ]"
    >
      <button
        v-if="hiddenCount > 0"
        type="button"
        :aria-expanded="expanded"
        data-testid="track-history-toggle"
        @click="emit('toggle-expand')"
        :class="[
          'flex flex-col items-start justify-between rounded-xl border border-dashed border-slate-300 bg-white/80 p-3.5 text-left transition-colors hover:border-slate-400 hover:bg-white cursor-pointer',
          isTvMode ? 'w-full sm:w-[172px] sm:shrink-0' : 'w-full sm:w-[184px]',
        ]"
      >
        <div class="flex w-full items-center justify-between gap-2">
          <span class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <History :size="15" aria-hidden="true" />
          </span>
          <ChevronLeft v-if="expanded" :size="16" class="text-slate-500 shrink-0" aria-hidden="true" />
          <ChevronRight v-else :size="16" class="text-slate-500 shrink-0" aria-hidden="true" />
        </div>

        <div class="mt-3">
          <p class="font-sans text-xs font-semibold text-slate-800 tabular-nums leading-snug">
            {{ expandToggleLabel }}
          </p>
          <p class="mt-0.5 font-sans text-[11px] font-medium text-slate-500">
            {{ expanded ? 'Recolher anteriores' : 'Ver histórico' }}
          </p>
        </div>
      </button>

      <template v-for="(node, index) in displayedNodes" :key="node.key">
        <div
          v-if="index > 0 || hiddenCount > 0"
          data-testid="track-step-connector"
          aria-hidden="true"
          class="hidden sm:flex items-center shrink-0 self-center px-0.5"
        >
          <span :class="['h-0 w-5 lg:w-6 border-t-2 border-dashed', connectorLineClasses]"></span>
          <span :class="['h-2 w-2 -ml-1 rounded-full', connectorDotClasses]"></span>
        </div>

        <article
          :class="[
            'relative flex flex-col justify-between rounded-xl border p-4 transition-colors',
            isTvMode && !expanded
              ? 'w-full sm:flex-1 sm:min-w-0 sm:max-w-[340px]'
              : 'w-full sm:w-[216px]',
            isNodeCompleted(node)
              ? 'border-slate-200 bg-slate-50/90 text-slate-600'
              : getElapsedTimeInfo(node).isOverdue
                ? 'border-red-300 bg-white text-slate-900 shadow-card ring-1 ring-red-500/20'
                : ['bg-white text-slate-900 shadow-card', activeCardRingClasses],
          ]"
        >
        <div>
          <button
            type="button"
            title="Ver Detalhes de Auditoria"
            aria-label="Ver Detalhes de Auditoria"
            class="absolute top-2.5 right-2.5 rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            @click="emit('open-audit', node)"
          >
            <Eye :size="14" aria-hidden="true" />
          </button>

          <div class="mb-2 flex items-center justify-between gap-2 pr-6">
            <span
              :class="[
                'rounded-full px-2.5 py-0.5 font-sans text-[11px] font-semibold tabular-nums',
                isNodeCompleted(node)
                  ? 'bg-slate-200/80 text-slate-700'
                  : activeBadgeClasses,
              ]"
            >
              Etapa {{ node.ordem }}
            </span>

            <span
              v-if="!isNodeCompleted(node) && getElapsedTimeInfo(node).isOverdue"
              class="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-0.5 font-sans text-[11px] font-bold uppercase tracking-wide text-white shadow-xs"
            >
              <AlertTriangle :size="11" class="shrink-0 text-white" aria-hidden="true" />
              <span>Atrasado</span>
            </span>

            <span v-else-if="!isNodeCompleted(node)" class="relative flex h-2 w-2" aria-hidden="true">
              <span
                :class="[
                  'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                  pingDotOuterClasses,
                ]"
              ></span>
              <span
                :class="[
                  'relative inline-flex h-2 w-2 rounded-full',
                  pingDotInnerClasses,
                ]"
              ></span>
            </span>
          </div>

          <h4
            :class="[
              'flex items-center justify-between gap-1.5 text-left font-sans font-semibold text-slate-900 leading-snug',
              isTvMode ? 'text-[15px]' : 'text-sm',
            ]"
          >
            <span class="min-w-0 break-words">{{ node.nome }}</span>
            <Check
              v-if="isNodeCompleted(node)"
              :size="15"
              class="shrink-0 text-emerald-600"
              aria-hidden="true"
            />
          </h4>
        </div>

        <div class="mt-3 border-t border-slate-200/70 pt-2.5 font-sans text-xs tabular-nums">
          <div v-if="isNodeCompleted(node)" class="space-y-1 text-slate-500">
            <div>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</div>
            <div>{{ formatTimestampFormatado(node.dataSaida, 'Saída') }}</div>
            <div class="border-t border-slate-200/60 pt-1 font-semibold text-slate-700">
              {{ formatPermanencia(node.tempoPermanenciaMin) }}
            </div>
          </div>

          <div v-else class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-slate-500">Tempo Ativo:</span>
              <div
                :class="[
                  'flex items-center gap-1 font-semibold',
                  getElapsedTimeInfo(node).isOverdue ? 'text-red-600 font-bold' : activeTimerClasses,
                ]"
              >
                <AlertTriangle
                  v-if="getElapsedTimeInfo(node).isOverdue"
                  :size="13"
                  class="shrink-0 text-red-600"
                  aria-hidden="true"
                />
                <Clock
                  v-else
                  :size="13"
                  :class="['shrink-0', activeIconClasses]"
                  aria-hidden="true"
                />
                <span>{{ getElapsedTimeInfo(node).text }}</span>
              </div>
            </div>

            <div v-if="node.slaAlvoMin" class="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Prazo Limite:</span>
              <span class="font-semibold text-slate-700">{{ formatPrazoSetor(node.slaAlvoMin) }}</span>
            </div>

            <div class="mt-0.5 border-t border-slate-100 pt-1 text-[11px] text-slate-500">
              {{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}
            </div>
          </div>
        </div>
      </article>
      </template>
    </div>
  </section>
</template>
