<script setup lang="ts">
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  FileText,
  Box,
  X,
  MapPin
} from '@lucide/vue'
import InspecaoDivergenciaPanel from './InspecaoDivergenciaPanel.vue'
import type {
  OpAgrupadaUI,
  Setor,
  FotoEvidencia,
  ResultadoDecisao
} from '../../composables/useInspecaoQualidade'

defineProps<{
  opAgrupadaAtiva: OpAgrupadaUI
  resultadoDecisao: ResultadoDecisao | null
  isReprovado: boolean
  setoresList: Setor[]
  setorOrigemFalhaId: string
  observacaoDivergencia: string
  fotosEvidencias: FotoEvidencia[]
  podeSubmeter: boolean
  loadingSubmissao: boolean
}>()

const emit = defineEmits<{
  (e: 'resetar-ordem'): void
  (e: 'resetar-formulario'): void
  (e: 'update:resultadoDecisao', value: ResultadoDecisao): void
  (e: 'update:setorOrigemFalhaId', value: string): void
  (e: 'update:observacaoDivergencia', value: string): void
  (e: 'adicionar-fotos', files: File[]): void
  (e: 'remover-foto', index: number): void
  (e: 'submeter'): void
}>()
</script>

<template>
  <section class="p-6 rounded-2xl bg-white border border-indigo-100 shadow-sm relative overflow-hidden space-y-6">
    <div class="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-indigo-500 via-indigo-600 to-indigo-800"></div>

    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
      <div class="flex items-center gap-3.5">
        <div class="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center flex-shrink-0">
          <Box :size="20" />
        </div>
        <div>
          <span class="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Ordem de Teste Ativa</span>
          <h2 class="text-lg font-bold text-slate-900 tracking-tight font-mono">{{ opAgrupadaAtiva.codigoBarras }}</h2>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <span class="px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
          {{ opAgrupadaAtiva.quantidadePares }} Pares
        </span>
        <span class="px-3 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
          {{ opAgrupadaAtiva.items.length }} etapa(s)
        </span>
        <button
          type="button"
          class="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 border border-transparent hover:border-rose-200 transition ml-2"
          title="Trocar de OP"
          @click="emit('resetar-ordem')"
        >
          <X :size="18" />
        </button>
      </div>
    </div>

    <!-- CONTEXTO DESTACADO DAS MÁQUINAS/SUBSETORES EM AVALIAÇÃO -->
    <div class="p-4 rounded-xl bg-slate-900 border border-slate-800 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 rounded-lg bg-indigo-500/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center flex-shrink-0">
          <MapPin :size="20" />
        </div>
        <div>
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Etapa(s) em Avaliação de Qualidade</span>
          <span class="text-sm font-bold text-white tracking-wide flex items-center gap-1.5">
            <span>Avaliando:</span>
            <span class="text-indigo-400 uppercase font-extrabold">{{ opAgrupadaAtiva.maquinasSetoresNomes.join(', ') }}</span>
          </span>
        </div>
      </div>
      <span class="self-start sm:self-auto px-2.5 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 font-mono text-[11px] font-bold">
        {{ opAgrupadaAtiva.items.length }} Etapa(s) — Pancada Única
      </span>
    </div>

    <!-- FORMULÁRIO DE DECISÃO DE QUALIDADE -->
    <div class="space-y-6">
      <div>
        <h3 class="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">1. Resultado da Inspeção Técnica *</h3>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <!-- APROVADO -->
          <button
            type="button"
            class="p-4 rounded-xl border-2 transition-all flex flex-col items-start gap-2.5 text-left cursor-pointer relative overflow-hidden"
            :class="[
              resultadoDecisao === 'APROVADO'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md ring-2 ring-emerald-500/20'
                : 'bg-emerald-50/50 border-emerald-200 hover:border-emerald-400 text-emerald-950 hover:bg-emerald-50'
            ]"
            @click="emit('update:resultadoDecisao', 'APROVADO')"
          >
            <div class="flex items-center justify-between w-full">
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center"
                :class="resultadoDecisao === 'APROVADO' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'"
              >
                <CheckCircle2 :size="20" />
              </div>
              <span
                v-if="resultadoDecisao === 'APROVADO'"
                class="w-5 h-5 rounded-full bg-white text-emerald-600 flex items-center justify-center font-bold text-xs"
              >✓</span>
            </div>
            <div>
              <span class="text-sm font-bold block">APROVADO</span>
              <span class="text-xs opacity-90 leading-tight block mt-0.5" :class="resultadoDecisao === 'APROVADO' ? 'text-emerald-100' : 'text-emerald-800'">
                Conforme padrões técnicos. Liberado para avanço em lote.
              </span>
            </div>
          </button>

          <!-- APROVADO COM CONCESSÃO -->
          <button
            type="button"
            class="p-4 rounded-xl border-2 transition-all flex flex-col items-start gap-2.5 text-left cursor-pointer relative overflow-hidden"
            :class="[
              resultadoDecisao === 'APROVADO_COM_CONCESSAO'
                ? 'bg-amber-600 text-white border-amber-600 shadow-md ring-2 ring-amber-500/20'
                : 'bg-amber-50/50 border-amber-200 hover:border-amber-400 text-amber-950 hover:bg-amber-50'
            ]"
            @click="emit('update:resultadoDecisao', 'APROVADO_COM_CONCESSAO')"
          >
            <div class="flex items-center justify-between w-full">
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center"
                :class="resultadoDecisao === 'APROVADO_COM_CONCESSAO' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-700'"
              >
                <AlertTriangle :size="20" />
              </div>
              <span
                v-if="resultadoDecisao === 'APROVADO_COM_CONCESSAO'"
                class="w-5 h-5 rounded-full bg-white text-amber-600 flex items-center justify-center font-bold text-xs"
              >✓</span>
            </div>
            <div>
              <span class="text-sm font-bold block">APROVADO C/ CONCESSÃO</span>
              <span class="text-xs opacity-90 leading-tight block mt-0.5" :class="resultadoDecisao === 'APROVADO_COM_CONCESSAO' ? 'text-amber-100' : 'text-amber-800'">
                Divergência mínima aceitável sob ressalva.
              </span>
            </div>
          </button>

          <!-- REPROVADO (RETRABALHO) -->
          <button
            type="button"
            class="p-4 rounded-xl border-2 transition-all flex flex-col items-start gap-2.5 text-left cursor-pointer relative overflow-hidden"
            :class="[
              resultadoDecisao === 'REPROVADO'
                ? 'bg-rose-600 text-white border-rose-600 shadow-md ring-2 ring-rose-500/20'
                : 'bg-rose-50/50 border-rose-200 hover:border-rose-400 text-rose-950 hover:bg-rose-50'
            ]"
            @click="emit('update:resultadoDecisao', 'REPROVADO')"
          >
            <div class="flex items-center justify-between w-full">
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center"
                :class="resultadoDecisao === 'REPROVADO' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'"
              >
                <XCircle :size="20" />
              </div>
              <span
                v-if="resultadoDecisao === 'REPROVADO'"
                class="w-5 h-5 rounded-full bg-white text-rose-600 flex items-center justify-center font-bold text-xs"
              >✓</span>
            </div>
            <div>
              <span class="text-sm font-bold block">REPROVADO (RETRABALHO)</span>
              <span class="text-xs opacity-90 leading-tight block mt-0.5" :class="resultadoDecisao === 'REPROVADO' ? 'text-rose-100' : 'text-rose-800'">
                Não conformidade. Retrabalho cirúrgico exigido.
              </span>
            </div>
          </button>
        </div>
      </div>

      <!-- SUB-FORMULÁRIO DE RETRABALHO CIRÚRGICO (REPROVADO) -->
      <Transition name="fade-expand">
        <InspecaoDivergenciaPanel
          v-if="isReprovado"
          :setores-list="setoresList"
          :setor-origem-falha-id="setorOrigemFalhaId"
          :observacao-divergencia="observacaoDivergencia"
          :fotos-evidencias="fotosEvidencias"
          @update:setor-origem-falha-id="emit('update:setorOrigemFalhaId', $event)"
          @update:observacao-divergencia="emit('update:observacaoDivergencia', $event)"
          @adicionar-fotos="emit('adicionar-fotos', $event)"
          @remover-foto="emit('remover-foto', $event)"
        />
      </Transition>

      <!-- CAMPO DE OBSERVAÇÃO PARA APROVADO OU CONCESSÃO -->
      <div v-if="resultadoDecisao && !isReprovado" class="space-y-1.5">
        <label for="obs-geral-inspecao" class="text-xs font-bold text-slate-700 flex items-center gap-1.5">
          <FileText :size="14" class="text-slate-500" />
          <span>Observações Gerais da Inspeção (Opcional)</span>
        </label>
        <textarea
          id="obs-geral-inspecao"
          :value="observacaoDivergencia"
          rows="2"
          class="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition resize-none"
          placeholder="Digite observações relevantes ou condições de concessão técnica..."
          @input="emit('update:observacaoDivergencia', ($event.target as HTMLTextAreaElement).value)"
        ></textarea>
      </div>

      <!-- SUBMISSÃO E AUTENTICAÇÃO -->
      <div class="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
        <button
          type="button"
          class="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100 transition cursor-pointer"
          @click="emit('resetar-formulario')"
        >
          Limpar Formulário
        </button>

        <button
          type="button"
          class="w-full sm:w-auto px-8 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider text-white shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
          :class="[
            podeSubmeter && !loadingSubmissao
              ? (isReprovado ? 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800' : 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800')
              : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
          ]"
          :disabled="!podeSubmeter || loadingSubmissao"
          @click="emit('submeter')"
        >
          <Loader2 v-if="loadingSubmissao" :size="18" class="animate-spin" />
          <ShieldCheck v-else :size="18" />
          <span>{{ loadingSubmissao ? 'Registrando...' : 'Salvar Avaliação em Lote' }}</span>
        </button>
      </div>
    </div>
  </section>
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
