<script setup lang="ts">
import { Loader2, X } from '@lucide/vue'

withDefaults(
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

function onBackdropClick(loading: boolean) {
  if (!loading) {
    emit('cancel')
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="show"
        class="fixed inset-0 z-[10050] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        role="presentation"
        @click.self="onBackdropClick(loading)"
        @keydown.esc="!loading && emit('cancel')"
      >
        <section
          class="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-modal-title"
          aria-describedby="confirm-modal-desc"
        >
          <div class="flex items-start justify-between gap-3">
            <h3 id="confirm-modal-title" class="text-base font-semibold text-slate-900">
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

          <p id="confirm-modal-desc" class="mt-2 text-sm leading-relaxed text-slate-600">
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
