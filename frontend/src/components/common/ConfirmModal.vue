<script setup lang="ts">
import { onBeforeUnmount, useId, watch } from 'vue'
import { Loader2, X } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    show: boolean
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    variant?: 'primary' | 'danger'
    loading?: boolean
  }>(),
  {
    confirmLabel: 'Confirmar',
    cancelLabel: 'Cancelar',
    variant: 'primary',
    loading: false,
  },
)

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

const titleId = useId()
const descId = useId()

function onBackdropClick() {
  if (!props.loading) {
    emit('cancel')
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.show && !props.loading) {
    event.preventDefault()
    emit('cancel')
  }
}

watch(
  () => props.show,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) {
      window.addEventListener('keydown', onKeydown)
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="confirm-modal-fade">
      <div
        v-if="show"
        class="fixed inset-0 z-[10050] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        role="presentation"
        @click.self="onBackdropClick"
      >
        <section
          class="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          role="alertdialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :aria-describedby="descId"
        >
          <div class="flex items-start justify-between gap-3">
            <h3 :id="titleId" class="text-base font-semibold text-slate-900">
              {{ title }}
            </h3>
            <button
              type="button"
              class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              aria-label="Fechar confirmação"
              :disabled="loading"
              @click="emit('cancel')"
            >
              <X :size="18" />
            </button>
          </div>

          <p :id="descId" class="mt-2 text-sm leading-relaxed text-slate-600">
            {{ message }}
          </p>

          <div class="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="loading"
              @click="emit('cancel')"
            >
              {{ cancelLabel }}
            </button>
            <button
              type="button"
              class="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="loading"
              @click="emit('confirm')"
            >
              <Loader2 v-if="loading" :size="15" class="animate-spin" aria-hidden="true" />
              <span>{{ loading ? 'Processando...' : confirmLabel }}</span>
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.confirm-modal-fade-enter-active,
.confirm-modal-fade-leave-active {
  transition: opacity 0.16s ease;
}

.confirm-modal-fade-enter-from,
.confirm-modal-fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .confirm-modal-fade-enter-active,
  .confirm-modal-fade-leave-active {
    transition: none;
  }
}
</style>
