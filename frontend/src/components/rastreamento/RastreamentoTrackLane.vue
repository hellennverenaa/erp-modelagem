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
    variant: 'fast-track' | 'primary'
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

const headerIconWrapperClasses = computed(() =>
  props.variant === 'fast-track'
    ? 'border-blue-200/80 bg-brand-primary-light text-brand-primary'
    : 'border-slate-300/80 bg-white text-slate-700'
)

const activeCardClasses = computed(() =>
  props.variant === 'fast-track'
    ? 'border-brand-primary/45 bg-white text-slate-900 shadow-elevated'
    : 'border-slate-400/90 bg-white text-slate-900 shadow-elevated'
)

const activeBadgeClasses = computed(() =>
  props.variant === 'fast-track'
    ? 'bg-brand-primary text-white'
    : 'bg-slate-900 text-white'
)

const activeDotClasses = computed(() =>
  props.variant === 'fast-track' ? 'bg-brand-primary' : 'bg-slate-800'
)

const activeTimerClasses = computed(() =>
  props.variant === 'fast-track' ? 'text-brand-primary' : 'text-slate-900'
)

const activeIconClasses = computed(() =>
  props.variant === 'fast-track' ? 'text-brand-primary' : 'text-slate-600'
)

function getConnectorLineClasses(targetNode: NodeTrackItem): string {
  if (isNodeCompleted(targetNode)) return 'border-slate-300'
  if (props.getElapsedTimeInfo(targetNode).isOverdue) return 'border-red-300'
  return props.variant === 'fast-track' ? 'border-brand-primary/45' : 'border-slate-400'
}

function getConnectorDotClasses(targetNode: NodeTrackItem): string {
  if (isNodeCompleted(targetNode)) return 'bg-slate-400'
  if (props.getElapsedTimeInfo(targetNode).isOverdue) return 'bg-red-500'
  return props.variant === 'fast-track' ? 'bg-brand-primary' : 'bg-slate-700'
}

const expandToggleLabel = computed(() => {
  const count = hiddenCount.value
  const etapaLabel = count === 1 ? 'etapa concluída' : 'etapas concluídas'
  return props.expanded ? `Ocultar ${count} ${etapaLabel}` : `+ ${count} ${etapaLabel}`
})
</script>

<template>
  <section class="rounded-2xl border border-slate-300/80 bg-slate-100/70 p-4 font-rastreamento md:p-5">
    <div class="mb-3.5 flex flex-wrap items-center gap-2 font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-700">
      <span
        :class="[
          'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border',
          headerIconWrapperClasses,
        ]"
      >
        <Box v-if="variant === 'fast-track'" :size="14" aria-hidden="true" />
        <PackageCheck v-else :size="14" aria-hidden="true" />
      </span>
      <span>{{ title }}</span>
      <span
        v-if="variant === 'fast-track'"
        class="rounded-md border border-blue-200/80 bg-blue-50/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-primary"
      >
        Fast Track
      </span>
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
          'flex cursor-pointer flex-col items-start justify-between rounded-xl border border-dashed border-slate-300 bg-white/90 p-3.5 text-left transition-all duration-150 hover:border-slate-400 hover:bg-white active:scale-[0.97]',
          isTvMode ? 'w-full sm:w-[172px] sm:shrink-0' : 'w-full sm:w-[184px]',
        ]"
      >
        <div class="flex w-full items-center justify-between gap-2">
          <span class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <History :size="15" aria-hidden="true" />
          </span>
          <ChevronLeft v-if="expanded" :size="16" class="shrink-0 text-slate-500" aria-hidden="true" />
          <ChevronRight v-else :size="16" class="shrink-0 text-slate-500" aria-hidden="true" />
        </div>

        <div class="mt-3">
          <p class="font-rastreamento text-xs font-semibold leading-snug text-slate-800 tabular-nums">
            {{ expandToggleLabel }}
          </p>
          <p class="mt-0.5 font-rastreamento text-[11px] font-medium text-slate-500">
            {{ expanded ? 'Recolher anteriores' : 'Ver histórico' }}
          </p>
        </div>
      </button>

      <template v-for="(node, index) in displayedNodes" :key="node.key">
        <div
          v-if="index > 0 || hiddenCount > 0"
          data-testid="track-step-connector"
          aria-hidden="true"
          class="hidden shrink-0 items-center self-center px-0.5 sm:flex"
        >
          <span :class="['h-0 w-5 border-t-2 border-dashed lg:w-6', getConnectorLineClasses(node)]"></span>
          <span :class="['-ml-1 h-1.5 w-1.5 rounded-[2px]', getConnectorDotClasses(node)]"></span>
        </div>

        <article
          :class="[
            'relative flex flex-col justify-between rounded-xl border p-4 transition-colors',
            isTvMode && !expanded
              ? 'w-full sm:min-w-0 sm:max-w-[340px] sm:flex-1'
              : 'w-full sm:w-[232px]',
            isNodeCompleted(node)
              ? 'border-slate-300/80 bg-slate-50/90 text-slate-600'
              : getElapsedTimeInfo(node).isOverdue
                ? 'border-red-300 bg-white text-slate-900 shadow-elevated ring-1 ring-red-500/15'
                : activeCardClasses,
          ]"
        >
          <div>
            <button
              type="button"
              title="Ver Detalhes de Auditoria"
              aria-label="Ver Detalhes de Auditoria"
              class="absolute top-2.5 right-2.5 cursor-pointer rounded-lg p-1 text-slate-400 transition-all duration-150 hover:bg-slate-100 hover:text-slate-900 active:scale-[0.97]"
              @click="emit('open-audit', node)"
            >
              <Eye :size="14" aria-hidden="true" />
            </button>

            <div class="mb-2.5 flex items-center justify-between gap-2 pr-6">
              <span
                :class="[
                  'rounded-md px-2 py-0.5 font-rastreamento text-[11px] font-bold uppercase tracking-wider tabular-nums',
                  isNodeCompleted(node)
                    ? 'border border-slate-200 bg-white text-slate-600'
                    : activeBadgeClasses,
                ]"
              >
                Etapa {{ String(node.ordem).padStart(2, '0') }}
              </span>

              <span
                v-if="!isNodeCompleted(node) && getElapsedTimeInfo(node).isOverdue"
                class="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 font-rastreamento text-[10px] font-bold uppercase tracking-wider text-white shadow-xs"
              >
                <AlertTriangle :size="11" class="shrink-0 text-white" aria-hidden="true" />
                <span>Atrasado</span>
              </span>

              <span
                v-else-if="!isNodeCompleted(node)"
                :class="['h-2 w-2 rounded-[3px]', activeDotClasses]"
                aria-hidden="true"
              ></span>
            </div>

            <h4
              :class="[
                'flex items-center justify-between gap-1.5 text-left font-rastreamento font-semibold leading-snug text-slate-900',
                isTvMode ? 'text-[15px]' : 'text-sm',
              ]"
            >
              <span class="min-w-0 break-words">{{ node.nome }}</span>
              <Check
                v-if="isNodeCompleted(node)"
                :size="15"
                class="shrink-0 text-slate-500"
                aria-hidden="true"
              />
            </h4>
          </div>

          <div class="mt-3 border-t border-slate-200/70 pt-2.5 font-rastreamento text-xs tabular-nums">
            <div v-if="isNodeCompleted(node)" class="space-y-1 text-slate-500">
              <div>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</div>
              <div>{{ formatTimestampFormatado(node.dataSaida, 'Saída') }}</div>
              <div class="border-t border-slate-200/60 pt-1 font-semibold text-slate-700">
                {{ formatPermanencia(node.tempoPermanenciaMin) }}
              </div>
            </div>

            <div v-else class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="whitespace-nowrap text-slate-500">Tempo Ativo:</span>
                <div
                  :class="[
                    'flex items-center gap-1 font-semibold',
                    getElapsedTimeInfo(node).isOverdue ? 'font-bold text-red-600' : activeTimerClasses,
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
