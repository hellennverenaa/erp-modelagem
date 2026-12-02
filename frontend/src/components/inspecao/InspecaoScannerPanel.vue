<script setup lang="ts">
import { ref } from 'vue'
import { Search, Camera, X, MapPin } from '@lucide/vue'
import type { OpAgrupadaUI } from '../../composables/useInspecaoQualidade'

defineProps<{
  codigoLeitura: string
  opAgrupadaAtiva: OpAgrupadaUI | null
  opsPendentesAgrupadas: OpAgrupadaUI[]
}>()

const emit = defineEmits<{
  (e: 'update:codigoLeitura', value: string): void
  (e: 'buscar'): void
  (e: 'resetar'): void
  (e: 'iniciar-camera'): void
  (e: 'selecionar-op', grupo: OpAgrupadaUI): void
}>()

const inputRef = ref<HTMLInputElement | null>(null)

function focusInput() {
  inputRef.value?.focus()
}

defineExpose({ focusInput })
</script>

<template>
  <section class="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
    <div class="flex items-center justify-between">
      <label for="op-scanner-input" class="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
        <Search :size="16" class="text-brand-primary" />
        <span>Identificação do Lote / Ordem de Teste</span>
      </label>
      <span class="text-[11px] font-medium text-slate-500">Bipe o código de barras, pesquise a OP ou use a Câmera</span>
    </div>

    <div class="flex flex-col sm:flex-row items-stretch gap-3">
      <div class="relative flex-1 flex items-center">
        <input
          id="op-scanner-input"
          ref="inputRef"
          :value="codigoLeitura"
          type="text"
          class="w-full h-12 bg-slate-50 border border-slate-300 rounded-xl pl-4 pr-10 text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary transition"
          placeholder="Bipe ou digite a OP (ex: OP-2026-001)..."
          @input="emit('update:codigoLeitura', ($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="emit('buscar')"
        />
        <button
          v-if="codigoLeitura"
          type="button"
          class="absolute right-3 p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/60 transition"
          @click="emit('resetar')"
        >
          <X :size="16" />
        </button>
      </div>

      <button
        type="button"
        class="px-5 py-3 rounded-xl bg-brand-primary hover:bg-brand-primary-hover font-semibold text-white text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
        @click="emit('buscar')"
      >
        <Search :size="16" />
        <span>Buscar OP</span>
      </button>

      <button
        type="button"
        class="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer border border-slate-200"
        @click="emit('iniciar-camera')"
      >
        <Camera :size="16" class="text-brand-primary" />
        <span>Câmera</span>
      </button>
    </div>

    <!-- FILA DE LOTES PENDENTES AGRUPADOS POR OP -->
    <div v-if="!opAgrupadaAtiva && opsPendentesAgrupadas.length > 0" class="pt-2">
      <div class="flex items-center justify-between mb-2.5">
        <p class="text-[11px] font-semibold text-slate-500">
          Fila de Inspeção de Qualidade ({{ opsPendentesAgrupadas.length }} OP(s) aguardando liberação):
        </p>
        <span class="text-[10px] font-bold text-brand-primary bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100 uppercase tracking-wider">
          Gate Agrupado por OP
        </span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
        <button
          v-for="grupo in opsPendentesAgrupadas"
          :key="grupo.codigoBarras"
          type="button"
          class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-blue-50/60 hover:border-blue-300 text-left transition flex items-center justify-between group cursor-pointer"
          @click="emit('selecionar-op', grupo)"
        >
          <div>
            <span class="text-xs font-bold text-slate-800 group-hover:text-blue-900 block font-mono">
              {{ grupo.codigoBarras }}
            </span>
            <span class="text-[11px] text-slate-500 font-medium block">
              {{ grupo.modeloNome }}
            </span>
            <span class="text-[10px] text-brand-primary font-semibold flex items-center gap-1 mt-1">
              <MapPin :size="11" class="text-blue-500 flex-shrink-0" />
              <span>{{ grupo.maquinasSetoresNomes.join(', ') }}</span>
            </span>
          </div>
          <div class="text-right">
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-100 border border-blue-200 text-blue-800 block mb-1">
              {{ grupo.items.length }} etapa(s)
            </span>
            <span class="text-[10px] text-slate-500 font-medium">
              {{ grupo.quantidadePares }} pares
            </span>
          </div>
        </button>
      </div>
    </div>

    <div v-else-if="!opAgrupadaAtiva && opsPendentesAgrupadas.length === 0" class="pt-2 text-center py-4 bg-slate-50 rounded-xl border border-dashed border-slate-200">
      <p class="text-xs font-medium text-slate-500">Nenhuma Ordem de Teste pendente de inspeção na fila no momento.</p>
    </div>
  </section>
</template>
