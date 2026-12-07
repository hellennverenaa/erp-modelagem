<script setup lang="ts">
import { RotateCcw, FileText } from '@lucide/vue'
import InspecaoAnexosPanel from './InspecaoAnexosPanel.vue'
import type { FotoEvidencia } from '../../composables/useInspecaoQualidade'

defineProps<{
  setorNome: string
  observacaoDivergencia: string
  fotosEvidencias: FotoEvidencia[]
}>()

const emit = defineEmits<{
  (e: 'update:observacaoDivergencia', value: string): void
  (e: 'adicionar-fotos', files: File[]): void
  (e: 'remover-foto', index: number): void
}>()
</script>

<template>
  <div class="p-5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-4">
    <div class="flex items-center justify-between gap-2 text-rose-900 pb-2 border-b border-rose-200/60">
      <div class="flex items-center gap-2">
        <RotateCcw :size="18" class="text-rose-600" />
        <h4 class="text-xs font-bold uppercase tracking-wider">Retrabalho — {{ setorNome }}</h4>
      </div>
      <span class="text-[11px] font-medium text-rose-700">O setor será reativado automaticamente</span>
    </div>

    <div class="space-y-1.5">
      <label for="observacao-divergencia" class="text-xs font-bold text-slate-700 flex items-center gap-1.5">
        <FileText :size="14" class="text-rose-600" />
        <span>Motivo da Reprovação / Correção Necessária *</span>
      </label>
      <textarea
        id="observacao-divergencia"
        :value="observacaoDivergencia"
        rows="3"
        class="w-full bg-white border border-rose-300 rounded-xl p-3 text-xs font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-600 transition resize-none"
        placeholder="Descreva o defeito identificado e o que precisa ser refeito..."
        required
        @input="emit('update:observacaoDivergencia', ($event.target as HTMLTextAreaElement).value)"
      ></textarea>
    </div>

    <InspecaoAnexosPanel
      :fotos-evidencias="fotosEvidencias"
      @adicionar-fotos="emit('adicionar-fotos', $event)"
      @remover-foto="emit('remover-foto', $event)"
    />
  </div>
</template>
