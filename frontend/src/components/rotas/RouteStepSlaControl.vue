<script setup lang="ts">
import { Clock } from '@lucide/vue'
import type { SlaConfig, SlaUnit } from '../../composables/useRouteBuilder'

defineProps<{
  slaConfig: SlaConfig
}>()

const emit = defineEmits<{
  'update-valor': [value: number]
  'update-unidade': [unit: SlaUnit]
}>()

function onValorInput(event: Event) {
  const input = event.target as HTMLInputElement
  const parsed = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : Number(input.value)
  if (Number.isFinite(parsed) && parsed > 0) {
    emit('update-valor', parsed)
  }
}

function onUnidadeChange(event: Event) {
  const select = event.target as HTMLSelectElement
  const val = select.value
  if (val === 'min' || val === 'h' || val === 'd') {
    emit('update-unidade', val)
  }
}
</script>

<template>
  <div
    class="flex items-center gap-1 shrink-0 bg-slate-100/90 px-2 py-1 rounded border border-slate-200"
    title="SLA individual deste setor"
  >
    <Clock :size="11" class="text-slate-500 shrink-0" aria-hidden="true" />
    <input
      type="number"
      min="1"
      :value="slaConfig.valor"
      class="w-12 text-xs font-mono font-bold text-slate-800 bg-white px-1 py-0.5 rounded border border-slate-300 focus:outline-none"
      aria-label="Valor do SLA"
      @input="onValorInput"
    />
    <select
      :value="slaConfig.unidade"
      class="text-[10px] font-semibold text-slate-700 bg-white border border-slate-300 rounded px-1 py-0.5 focus:outline-none cursor-pointer"
      aria-label="Unidade do SLA"
      @change="onUnidadeChange"
    >
      <option value="min">min</option>
      <option value="h">h</option>
      <option value="d">d</option>
    </select>
  </div>
</template>
