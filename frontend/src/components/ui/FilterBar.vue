<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { Search, X } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    modelValue?: string
    placeholder?: string
    debounceMs?: number
    minChars?: number
    searchable?: boolean
    loading?: boolean
    showClear?: boolean
    resultsLabel?: string
    inputId?: string
    ariaLabel?: string
    elevated?: boolean
  }>(),
  {
    modelValue: '',
    placeholder: 'Buscar...',
    debounceMs: 400,
    minChars: 0,
    searchable: true,
    loading: false,
    showClear: true,
    resultsLabel: undefined,
    inputId: undefined,
    ariaLabel: 'Buscar registros',
    elevated: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  search: [value: string]
  clear: []
}>()

const localValue = ref(props.modelValue)
let debounceTimer: ReturnType<typeof setTimeout> | undefined

watch(
  () => props.modelValue,
  (val) => {
    if (val !== localValue.value) {
      localValue.value = val ?? ''
    }
  },
)

function clearDebounce() {
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer)
    debounceTimer = undefined
  }
}

function shouldTriggerSearch(query: string): boolean {
  const trimmed = query.trim()
  if (!trimmed) return true
  if (props.minChars <= 0) return true
  return trimmed.length >= props.minChars || /^\d+$/.test(trimmed)
}

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  localValue.value = value
  emit('update:modelValue', value)

  clearDebounce()
  if (!shouldTriggerSearch(value)) return

  debounceTimer = setTimeout(() => {
    emit('search', value)
  }, props.debounceMs)
}

function onEnter() {
  clearDebounce()
  emit('search', localValue.value)
}

function onClear() {
  clearDebounce()
  localValue.value = ''
  emit('update:modelValue', '')
  emit('clear')
}

onBeforeUnmount(() => {
  clearDebounce()
})
</script>

<template>
  <section
    :class="elevated
      ? 'rounded-card border border-border-subtle bg-surface-card p-3.5 shadow-card'
      : 'flex flex-col gap-3'"
    aria-label="Barra de filtros"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div v-if="searchable" class="relative flex-1 min-w-[14rem] max-w-md">
        <Search
          :size="15"
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-content-subtle"
          aria-hidden="true"
        />
        <input
          :id="inputId"
          :value="localValue"
          type="search"
          class="h-10 w-full rounded-control border border-border-default bg-surface-card pl-9 pr-8 text-sm text-content-primary placeholder:text-content-subtle transition focus:border-brand-primary focus:outline-none focus:shadow-focus"
          :placeholder="placeholder"
          :aria-label="ariaLabel"
          @input="onInput"
          @keydown.enter.prevent="onEnter"
        />
        <button
          v-if="showClear && localValue"
          type="button"
          class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-content-subtle transition hover:bg-surface-muted hover:text-content-primary"
          aria-label="Limpar busca"
          @click="onClear"
        >
          <X :size="14" aria-hidden="true" />
        </button>
      </div>

      <div v-if="$slots.filters || $slots.default" class="flex flex-wrap items-center gap-2.5">
        <slot name="filters" />
        <slot />
      </div>

      <div v-if="resultsLabel || $slots.actions" class="ml-auto flex flex-wrap items-center gap-2">
        <span v-if="resultsLabel" class="text-xs font-semibold text-content-muted">
          {{ resultsLabel }}
        </span>
        <slot name="actions" />
      </div>
    </div>

    <div v-if="$slots.footer" class="mt-2.5 border-t border-slate-100 pt-2.5">
      <slot name="footer" />
    </div>
  </section>
</template>
