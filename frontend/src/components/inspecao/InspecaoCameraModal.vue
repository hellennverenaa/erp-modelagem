<script setup lang="ts">
import { Camera, X } from '@lucide/vue'

defineProps<{
  show: boolean
  cameraError: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()
</script>

<template>
  <Transition name="fade-expand">
    <div v-if="show" class="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-md w-full text-white shadow-2xl relative">
        <div class="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
          <div class="flex items-center gap-2.5">
            <Camera :size="20" class="text-indigo-400" />
            <h3 class="text-sm font-bold">Scanner de Código de Barras</h3>
          </div>
          <button
            type="button"
            class="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            @click="emit('close')"
          >
            <X :size="20" />
          </button>
        </div>

        <div v-if="cameraError" class="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-semibold text-center mb-4">
          {{ cameraError }}
        </div>

        <div class="relative rounded-xl overflow-hidden bg-black border border-slate-800 aspect-square flex items-center justify-center">
          <div id="camera-reader-inspecao" class="w-full h-full"></div>
        </div>

        <p class="text-[11px] text-slate-400 text-center mt-4">
          Aproxime o código de barras da OP da câmera do dispositivo para leitura automática.
        </p>

        <div class="mt-4 flex justify-end">
          <button
            type="button"
            class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer"
            @click="emit('close')"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.fade-expand-enter-active,
.fade-expand-leave-active {
  transition: all 0.3s ease-in-out;
  max-height: 800px;
  opacity: 1;
}

.fade-expand-enter-from,
.fade-expand-leave-to {
  max-height: 0;
  opacity: 0;
  overflow: hidden;
}
</style>
