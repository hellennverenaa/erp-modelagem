<script setup lang="ts">
import { RotateCcw, Building2, FileText } from '@lucide/vue'
import InspecaoAnexosPanel from './InspecaoAnexosPanel.vue'
import type { Setor, FotoEvidencia } from '../../composables/useInspecaoQualidade'

defineProps<{
  setoresList: Setor[]
  setorOrigemFalhaId: string
  observacaoDivergencia: string
  fotosEvidencias: FotoEvidencia[]
}>()

const emit = defineEmits<{
  (e: 'update:setorOrigemFalhaId', value: string): void
  (e: 'update:observacaoDivergencia', value: string): void
  (e: 'adicionar-fotos', files: File[]): void
  (e: 'remover-foto', index: number): void
}>()
</script>

<template>
  <div class="p-5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-4">
    <div class="flex items-center gap-2.5 text-rose-900 pb-2 border-b border-rose-200/60">
      <RotateCcw :size="18" class="text-rose-600" />
      <h4 class="text-xs font-bold uppercase tracking-wider">Detalhamento do Retrabalho Cirúrgico</h4>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <!-- SETOR DE ORIGEM DA FALHA (DESTINO DO RETRABALHO) -->
      <div class="space-y-1.5">
        <label for="setor-falha-select" class="text-xs font-bold text-slate-700 flex items-center gap-1.5">
          <Building2 :size="14" class="text-rose-600" />
          <span>Setor de Origem da Falha (Destino do Retrabalho) *</span>
        </label>
        <select
          id="setor-falha-select"
          :value="setorOrigemFalhaId"
          class="w-full h-11 bg-white border border-rose-300 rounded-xl px-3.5 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-600 transition"
          required
          @change="emit('update:setorOrigemFalhaId', ($event.target as HTMLSelectElement).value)"
        >
          <option value="" disabled>Selecione o setor onde ocorreu o defeito...</option>
          <option v-for="setor in setoresList" :key="setor.id" :value="setor.id">
            {{ setor.nome }}
          </option>
        </select>
      </div>

      <!-- DESCRIÇÃO DA DIVERGÊNCIA -->
      <div class="space-y-1.5 md:col-span-2">
        <label for="observacao-divergencia" class="text-xs font-bold text-slate-700 flex items-center gap-1.5">
          <FileText :size="14" class="text-rose-600" />
          <span>Descrição Detalhada do Defeito / Divergência *</span>
        </label>
        <textarea
          id="observacao-divergencia"
          :value="observacaoDivergencia"
          rows="3"
          class="w-full bg-white border border-rose-300 rounded-xl p-3 text-xs font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-600 transition resize-none"
          placeholder="Descreva minuciosamente o motivo da reprovação, a peça/componente afetado e a correção necessária..."
          required
          @input="emit('update:observacaoDivergencia', ($event.target as HTMLTextAreaElement).value)"
        ></textarea>
      </div>
    </div>

    <InspecaoAnexosPanel
      :fotos-evidencias="fotosEvidencias"
      @adicionar-fotos="emit('adicionar-fotos', $event)"
      @remover-foto="emit('remover-foto', $event)"
    />
  </div>
</template>
