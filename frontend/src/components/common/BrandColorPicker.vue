<script setup lang="ts">
import { computed } from 'vue'
import { RotateCcw } from '@lucide/vue'

const PRESET_COLORS = [
  { hex: '#ef4444', label: 'Vermelho' },
  { hex: '#2563eb', label: 'Azul' },
  { hex: '#0f766e', label: 'Verde-petróleo' },
  { hex: '#d97706', label: 'Âmbar' },
  { hex: '#7c3aed', label: 'Violeta' },
  { hex: '#0284c7', label: 'Ciano' },
  { hex: '#be185d', label: 'Bordô' },
  { hex: '#475569', label: 'Ardósia' },
] as const

const props = withDefaults(
  defineProps<{
    modelValue: string | null
    disabled?: boolean
    idPrefix?: string
  }>(),
  {
    disabled: false,
    idPrefix: 'brand-color',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string | null]
}>()

const normalizedValue = computed(() => {
  const raw = props.modelValue?.trim().toLowerCase() ?? ''
  return /^#[0-9a-f]{6}$/.test(raw) ? raw : null
})

const customPickerValue = computed(() => normalizedValue.value ?? '#64748b')

function selectColor(hex: string) {
  if (props.disabled) return
  emit('update:modelValue', hex.toLowerCase())
}

function handleNativeInput(event: Event) {
  if (props.disabled) return
  const target = event.target as HTMLInputElement | null
  if (target?.value) {
    emit('update:modelValue', target.value.toLowerCase())
  }
}

function clearColor() {
  if (props.disabled) return
  emit('update:modelValue', null)
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Paleta de cores sugeridas">
        <button
          v-for="preset in PRESET_COLORS"
          :key="preset.hex"
          type="button"
          class="h-6 w-6 rounded-full border border-slate-900/15 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
          :class="normalizedValue === preset.hex ? 'scale-110 ring-2 ring-slate-900 ring-offset-2' : 'hover:scale-105'"
          :style="{ backgroundColor: preset.hex }"
          :title="`${preset.label} (${preset.hex})`"
          :aria-label="`Selecionar cor ${preset.label}`"
          :aria-pressed="normalizedValue === preset.hex"
          :disabled="disabled"
          @click="selectColor(preset.hex)"
        />
      </div>

      <span class="h-4 w-px bg-slate-200" aria-hidden="true" />

      <label
        :for="`${idPrefix}-custom`"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400"
        :class="{ 'cursor-not-allowed opacity-50': disabled }"
      >
        <input
          :id="`${idPrefix}-custom`"
          type="color"
          :value="customPickerValue"
          :disabled="disabled"
          aria-label="Escolher cor personalizada"
          class="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
          @input="handleNativeInput"
        />
        <span class="font-mono text-[11px] text-slate-700">
          {{ normalizedValue ?? 'Padrão' }}
        </span>
      </label>

      <button
        v-if="normalizedValue"
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="disabled"
        title="Usar cor padrão neutra"
        @click="clearColor"
      >
        <RotateCcw :size="12" aria-hidden="true" />
        <span>Limpar</span>
      </button>
    </div>
  </div>
</template>
