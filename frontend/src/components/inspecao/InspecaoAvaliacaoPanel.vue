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
  OpFilaInspecaoUI,
  EtapaPendenteUI,
  FotoEvidencia,
  ResultadoDecisao
} from '../../composables/useInspecaoQualidade'

defineProps<{
  opAtiva: OpFilaInspecaoUI
  etapaSelecionada: EtapaPendenteUI
  etapaSelecionadaId: string
  aplicarEmTodasEtapas: boolean
  resultadoDecisao: ResultadoDecisao | null
  isReprovado: boolean
  observacaoDivergencia: string
  fotosEvidencias: FotoEvidencia[]
  podeSubmeter: boolean
  loadingSubmissao: boolean
}>()

const emit = defineEmits<{
  (e: 'resetar-ordem'): void
  (e: 'resetar-formulario'): void
  (e: 'selecionar-etapa', setorId: string): void
  (e: 'update:aplicarEmTodasEtapas', value: boolean): void
  (e: 'update:resultadoDecisao', value: ResultadoDecisao): void
  (e: 'update:observacaoDivergencia', value: string): void
  (e: 'adicionar-fotos', files: File[]): void
  (e: 'remover-foto', index: number): void
  (e: 'submeter'): void
}>()
</script>

<template>
  <section class="p-6 rounded-xl bg-white border border-slate-200 shadow-sm relative overflow-hidden space-y-6">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
      <div class="flex items-center gap-3.5">
        <div class="w-10 h-10 rounded-xl bg-blue-50 text-brand-primary border border-blue-100 flex items-center justify-center flex-shrink-0">
          <Box :size="20" />
        </div>
        <div>
          <div class="flex items-center gap-2">
            <span class="text-[10px] font-bold uppercase tracking-wider text-brand-primary">Ordem de Teste Ativa</span>
            <span
              v-if="opAtiva.permitirAvancoParcial"
              class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 uppercase"
            >
              Fluxo Parcial
            </span>
          </div>
          <h2 class="text-lg font-bold text-slate-900 tracking-tight font-mono">{{ opAtiva.codigoBarras }}</h2>
          <p class="text-xs text-slate-500 font-medium">{{ opAtiva.modeloNome }}</p>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <span class="px-3 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
          {{ opAtiva.etapas.length }} {{ opAtiva.etapas.length === 1 ? 'etapa pendente' : 'etapas pendentes' }}
        </span>
        <button
          type="button"
          class="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 border border-transparent hover:border-rose-200 transition ml-2"
          title="Voltar para a fila"
          @click="emit('resetar-ordem')"
        >
          <X :size="18" />
        </button>
      </div>
    </div>

    <!-- SELETOR ORDENADO DAS ETAPAS DA OP -->
    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <MapPin :size="13" class="text-brand-primary" />
          <span>Etapas na ordem da esteira</span>
        </span>
        <span class="text-[11px] font-semibold text-brand-primary">
          Avaliando: {{ etapaSelecionada.setorNome }}
        </span>
      </div>

      <div class="flex flex-wrap gap-2">
        <button
          v-for="(etapa, idx) in opAtiva.etapas"
          :key="etapa.setorId"
          type="button"
          class="px-3 py-2 rounded-xl border text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          :class="
            etapa.setorId === etapaSelecionada.setorId
              ? 'bg-brand-primary text-white border-brand-primary shadow-sm'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
          "
          @click="emit('selecionar-etapa', etapa.setorId)"
        >
          <span class="opacity-75 font-mono">{{ idx + 1 }}.</span>
          <span>{{ etapa.setorNome }}</span>
          <span
            v-if="etapa.isParcialEmAndamento"
            class="text-[9px] px-1.5 py-0.5 rounded font-bold uppercase"
            :class="
              etapa.setorId === etapaSelecionada.setorId
                ? 'bg-white/20 text-white'
                : 'bg-amber-100 text-amber-800'
            "
          >
            Parcial
          </span>
        </button>
      </div>
    </div>

    <!-- FORMULÁRIO DE DECISÃO DE QUALIDADE -->
    <div class="space-y-6">
      <div>
        <h3 class="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">1. Resultado da Inspeção Técnica *</h3>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <!-- APROVADO -->
          <button
            type="button"
            class="p-4 rounded-xl border transition-all flex flex-col items-start gap-2.5 text-left cursor-pointer relative overflow-hidden"
            :class="[
              resultadoDecisao === 'APROVADO'
                ? 'bg-blue-50/70 text-slate-900 border-blue-600 ring-1 ring-blue-600/20 shadow-sm'
                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900 hover:bg-slate-50'
            ]"
            @click="emit('update:resultadoDecisao', 'APROVADO')"
          >
            <div class="flex items-center justify-between w-full">
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center"
                :class="resultadoDecisao === 'APROVADO' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'"
              >
                <CheckCircle2 :size="20" />
              </div>
              <span
                v-if="resultadoDecisao === 'APROVADO'"
                class="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs"
              >✓</span>
            </div>
            <div>
              <span class="text-sm font-bold block">APROVADO</span>
              <span class="text-xs leading-tight block mt-0.5 text-slate-600">
                Conforme padrões técnicos. Liberado para avanço em lote.
              </span>
            </div>
          </button>

          <!-- APROVADO COM CONCESSÃO -->
          <button
            type="button"
            class="p-4 rounded-xl border transition-all flex flex-col items-start gap-2.5 text-left cursor-pointer relative overflow-hidden"
            :class="[
              resultadoDecisao === 'APROVADO_COM_CONCESSAO'
                ? 'bg-blue-50/70 text-slate-900 border-blue-600 ring-1 ring-blue-600/20 shadow-sm'
                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900 hover:bg-slate-50'
            ]"
            @click="emit('update:resultadoDecisao', 'APROVADO_COM_CONCESSAO')"
          >
            <div class="flex items-center justify-between w-full">
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center"
                :class="resultadoDecisao === 'APROVADO_COM_CONCESSAO' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'"
              >
                <AlertTriangle :size="20" />
              </div>
              <span
                v-if="resultadoDecisao === 'APROVADO_COM_CONCESSAO'"
                class="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs"
              >✓</span>
            </div>
            <div>
              <span class="text-sm font-bold block">APROVADO C/ CONCESSÃO</span>
              <span class="text-xs leading-tight block mt-0.5 text-slate-600">
                Divergência mínima aceitável sob ressalva.
              </span>
            </div>
          </button>

          <!-- REPROVADO (RETRABALHO) -->
          <button
            type="button"
            class="p-4 rounded-xl border transition-all flex flex-col items-start gap-2.5 text-left cursor-pointer relative overflow-hidden"
            :class="[
              resultadoDecisao === 'REPROVADO'
                ? 'bg-blue-50/70 text-slate-900 border-blue-600 ring-1 ring-blue-600/20 shadow-sm'
                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900 hover:bg-slate-50'
            ]"
            @click="emit('update:resultadoDecisao', 'REPROVADO')"
          >
            <div class="flex items-center justify-between w-full">
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center"
                :class="resultadoDecisao === 'REPROVADO' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'"
              >
                <XCircle :size="20" />
              </div>
              <span
                v-if="resultadoDecisao === 'REPROVADO'"
                class="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs"
              >✓</span>
            </div>
            <div>
              <span class="text-sm font-bold block">REPROVADO (RETRABALHO)</span>
              <span class="text-xs leading-tight block mt-0.5 text-slate-600">
                Não conformidade. Retrabalho cirúrgico exigido.
              </span>
            </div>
          </button>
        </div>
      </div>

      <!-- SUB-FORMULÁRIO DE RETRABALHO (REPROVADO) -->
      <Transition name="fade-expand">
        <InspecaoDivergenciaPanel
          v-if="isReprovado"
          :setor-nome="etapaSelecionada.setorNome"
          :observacao-divergencia="observacaoDivergencia"
          :fotos-evidencias="fotosEvidencias"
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
          class="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary transition resize-none"
          placeholder="Digite observações relevantes ou condições de concessão técnica..."
          @input="emit('update:observacaoDivergencia', ($event.target as HTMLTextAreaElement).value)"
        ></textarea>
      </div>

      <!-- OPÇÃO DISCRETA PARA APROVAR TODAS AS ETAPAS PENDENTES DA OP -->
      <label
        v-if="opAtiva.etapas.length > 1 && resultadoDecisao && !isReprovado"
        class="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-blue-50/50 transition"
      >
        <input
          type="checkbox"
          :checked="aplicarEmTodasEtapas"
          class="w-4 h-4 rounded border-slate-300 text-brand-primary focus:ring-brand-primary"
          @change="emit('update:aplicarEmTodasEtapas', ($event.target as HTMLInputElement).checked)"
        />
        <span>Aplicar esta decisão também às outras {{ opAtiva.etapas.length - 1 }} etapa(s) pendente(s) desta OP</span>
      </label>

      <!-- SUBMISSÃO E AUTENTICAÇÃO -->
      <div class="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
        <button
          type="button"
          class="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold text-xs hover:bg-slate-50 hover:border-slate-300 transition cursor-pointer"
          @click="emit('resetar-formulario')"
        >
          Limpar Formulário
        </button>

        <button
          type="button"
          class="w-full sm:w-auto px-8 py-3 rounded-lg font-bold text-xs uppercase tracking-wider text-white shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
          :class="[
            podeSubmeter && !loadingSubmissao
              ? 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800'
              : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
          ]"
          :disabled="!podeSubmeter || loadingSubmissao"
          @click="emit('submeter')"
        >
          <Loader2 v-if="loadingSubmissao" :size="18" class="animate-spin" />
          <ShieldCheck v-else :size="18" />
          <span>
            {{
              loadingSubmissao
                ? 'Registrando...'
                : (aplicarEmTodasEtapas && !isReprovado && opAtiva.etapas.length > 1
                  ? `Aprovar ${opAtiva.etapas.length} Etapas`
                  : 'Salvar Avaliação')
            }}
          </span>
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
