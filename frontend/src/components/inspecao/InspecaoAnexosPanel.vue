<script setup lang="ts">
import { ref, watch } from 'vue'
import { Camera, Upload, Trash2 } from '@lucide/vue'
import type { FotoEvidencia } from '../../composables/useInspecaoQualidade'

const props = defineProps<{
  fotosEvidencias: FotoEvidencia[]
}>()

const emit = defineEmits<{
  (e: 'adicionar-fotos', files: File[]): void
  (e: 'remover-foto', index: number): void
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)
const isDraggingOver = ref(false)

watch(
  () => props.fotosEvidencias.length,
  (len) => {
    if (len === 0 && fileInputRef.value) {
      fileInputRef.value.value = ''
    }
  }
)

function aoSelecionarFotos(event: Event) {
  const target = event.target as HTMLInputElement
  if (target.files && target.files.length > 0) {
    emit('adicionar-fotos', Array.from(target.files))
  }
}

function aoSoltarArquivos(event: DragEvent) {
  isDraggingOver.value = false
  if (event.dataTransfer && event.dataTransfer.files.length > 0) {
    emit('adicionar-fotos', Array.from(event.dataTransfer.files))
  }
}
</script>

<template>
  <div class="space-y-2 pt-1">
    <label class="text-xs font-bold text-slate-700 flex items-center gap-1.5">
      <Camera :size="14" class="text-rose-600" />
      <span>Evidências Fotográficas dos Defeitos (Opcional)</span>
    </label>

    <!-- DROPZONE VISUAL -->
    <div
      class="p-4 rounded-xl border-2 border-dashed transition-all flex flex-col items-center justify-center text-center gap-2 cursor-pointer"
      :class="[
        isDraggingOver
          ? 'border-rose-500 bg-rose-100/50'
          : 'border-rose-300 bg-white hover:bg-rose-50/50'
      ]"
      @dragover.prevent="isDraggingOver = true"
      @dragleave.prevent="isDraggingOver = false"
      @drop.prevent="aoSoltarArquivos"
      @click="fileInputRef?.click()"
    >
      <input
        ref="fileInputRef"
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        @change="aoSelecionarFotos"
      />
      <div class="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
        <Upload :size="20" />
      </div>
      <div>
        <span class="text-xs font-bold text-slate-800 block">Clique para enviar ou arraste fotos dos defeitos</span>
        <span class="text-[10px] text-slate-500 block">Formatos suportados: PNG, JPG, WebP (Máx. 10MB)</span>
      </div>
    </div>

    <!-- PREVIEW DE FOTOS SELECIONADAS -->
    <div v-if="fotosEvidencias.length > 0" class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
      <div
        v-for="(foto, idx) in fotosEvidencias"
        :key="idx"
        class="relative group rounded-xl overflow-hidden border border-rose-200 bg-white shadow-xs aspect-square flex flex-col"
      >
        <img :src="foto.previewUrl" :alt="foto.name" class="w-full h-full object-cover" />
        <button
          type="button"
          class="absolute top-1.5 right-1.5 p-1 rounded-lg bg-rose-600 text-white opacity-90 hover:opacity-100 transition shadow-sm"
          title="Remover foto"
          @click.stop="emit('remover-foto', idx)"
        >
          <Trash2 :size="14" />
        </button>
        <div class="absolute bottom-0 left-0 right-0 p-1.5 bg-slate-900/80 backdrop-blur-xs text-[9px] font-semibold text-white truncate">
          {{ foto.name }} ({{ foto.size }})
        </div>
      </div>
    </div>
  </div>
</template>
