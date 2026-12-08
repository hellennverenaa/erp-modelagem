<script setup lang="ts">
import { ref } from 'vue'
import { Search, Camera, X, MapPin, Filter } from '@lucide/vue'
import type { OpFilaInspecaoUI, Setor } from '../../composables/useInspecaoQualidade'

defineProps<{
  codigoLeitura: string
  opAtiva: OpFilaInspecaoUI | null
  opsNaFila: OpFilaInspecaoUI[]
  setoresList: Setor[]
  setorFiltroId: string
  podeFiltrarPorSetor: boolean
  setorUsuarioNome: string | null
}>()

const emit = defineEmits<{
  (e: 'update:codigoLeitura', value: string): void
  (e: 'update:setorFiltroId', value: string): void
  (e: 'buscar'): void
  (e: 'resetar'): void
  (e: 'iniciar-camera'): void
  (e: 'selecionar-op', op: OpFilaInspecaoUI): void
}>()

const inputRef = ref<HTMLInputElement | null>(null)

function focusInput() {
  inputRef.value?.focus()
}

function resumirEtapas(op: OpFilaInspecaoUI): string {
  const nomes = op.etapas.map((e) => e.setorNome)
  if (nomes.length <= 3) return nomes.join(' → ')
  return `${nomes.slice(0, 2).join(' → ')} +${nomes.length - 2}`
}

defineExpose({ focusInput })
</script>

<template>
  <section class="p-6 rounded-xl bg-white border border-slate-200 shadow-sm space-y-4">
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
        class="px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 font-semibold text-white text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
        @click="emit('buscar')"
      >
        <Search :size="16" />
        <span>Buscar OP</span>
      </button>

      <button
        type="button"
        class="px-4 py-3 rounded-lg bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer border border-slate-200 hover:border-slate-300"
        @click="emit('iniciar-camera')"
      >
        <Camera :size="16" class="text-brand-primary" />
        <span>Câmera</span>
      </button>
    </div>

    <!-- FILA DE ORDENS PENDENTES (1 CARD POR OP) -->
    <div v-if="!opAtiva" class="pt-2 space-y-3">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <p class="text-[11px] font-semibold text-slate-500">
          Fila de Inspeção ({{ opsNaFila.length }} OP(s) aguardando avaliação):
        </p>

        <div class="flex items-center gap-2">
          <div v-if="podeFiltrarPorSetor" class="flex items-center gap-1.5">
            <Filter :size="13" class="text-slate-400" />
            <select
              aria-label="Filtrar fila por setor"
              :value="setorFiltroId"
              class="h-8 bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-primary/20"
              @change="emit('update:setorFiltroId', ($event.target as HTMLSelectElement).value)"
            >
              <option value="">Todos os setores</option>
              <option v-for="s in setoresList" :key="s.id" :value="s.id">{{ s.nome }}</option>
            </select>
          </div>
          <span
            v-else-if="setorUsuarioNome"
            class="text-[10px] font-bold text-brand-primary bg-blue-50 px-2.5 py-1 rounded-md border border-blue-100 uppercase tracking-wider"
          >
            Setor: {{ setorUsuarioNome }}
          </span>
        </div>
      </div>

      <div v-if="opsNaFila.length > 0" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
        <button
          v-for="op in opsNaFila"
          :key="op.chave"
          type="button"
          class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-blue-50/60 hover:border-blue-300 text-left transition flex items-center justify-between gap-3 group cursor-pointer"
          @click="emit('selecionar-op', op)"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-bold text-slate-800 group-hover:text-blue-900 font-mono truncate">
                {{ op.codigoBarras }}
              </span>
              <span
                v-if="op.permitirAvancoParcial"
                class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 uppercase"
              >
                Parcial
              </span>
            </div>
            <span class="text-[11px] text-slate-500 font-medium block truncate mt-0.5">
              {{ op.modeloNome }}
            </span>
            <span class="text-[10px] text-brand-primary font-semibold flex items-center gap-1 mt-1">
              <MapPin :size="11" class="text-blue-500 flex-shrink-0" />
              <span class="truncate">{{ resumirEtapas(op) }}</span>
            </span>
          </div>

          <div class="text-right flex-shrink-0">
            <span class="text-[10px] font-bold px-2 py-1 rounded-md bg-blue-100 border border-blue-200 text-blue-800 block">
              {{ op.etapas.length }} {{ op.etapas.length === 1 ? 'etapa' : 'etapas' }}
            </span>
          </div>
        </button>
      </div>

      <div v-else class="pt-2 text-center py-4 bg-slate-50 rounded-xl border border-dashed border-slate-200">
        <p class="text-xs font-medium text-slate-500">Nenhuma Ordem de Teste pendente de inspeção na fila no momento.</p>
      </div>
    </div>
  </section>
</template>
