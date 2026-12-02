<script setup lang="ts">
import { Cpu, Image as ImageIcon, User, X } from '@lucide/vue'
import {
  formatEstacao,
  formatPermanencia,
  formatPrazoSetor,
  formatTimestampFormatado,
  type AuditNodeSelection,
  type NodeTrackItem,
} from '../../composables/useRastreamentoTv'

defineProps<{
  selectedAuditNode: AuditNodeSelection | null
  getElapsedTimeInfo: (node: NodeTrackItem) => { text: string; isOverdue: boolean; totalMins: number }
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()
</script>

<template>
  <div
    v-if="selectedAuditNode"
    class="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-sm flex justify-end transition-opacity"
    role="dialog"
    aria-modal="true"
  >
    <div class="w-full max-w-md bg-white/95 backdrop-blur-xl h-full shadow-2xl p-6 md:p-8 flex flex-col justify-between overflow-y-auto border-l border-zinc-200">
      <div>
        <div class="flex items-center justify-between pb-4 border-b border-zinc-200 mb-6">
          <div>
            <span class="text-xs font-mono font-bold text-emerald-700 uppercase block">
              AUDITORIA DE ETAPA ISO 9001
            </span>
            <h3 class="text-xl font-extrabold tracking-tighter text-zinc-900 uppercase">
              {{ selectedAuditNode.node.nome }}
            </h3>
            <span class="text-xs font-mono text-zinc-500">
              OP: {{ selectedAuditNode.opCodigo }} — {{ selectedAuditNode.modeloNome }}
            </span>
          </div>
          <button
            @click="emit('close')"
            class="p-2 hover:bg-zinc-100 rounded-xl text-zinc-600 hover:text-zinc-900 cursor-pointer transition-colors"
            type="button"
          >
            <X :size="20" />
          </button>
        </div>

        <div class="space-y-4 mb-6">
          <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-wider">Rastreabilidade Operacional</h4>

          <div class="p-3.5 bg-zinc-50 border border-zinc-200 rounded-xl space-y-2.5 text-xs">
            <div class="flex items-center justify-between">
              <span class="text-zinc-500 font-medium flex items-center gap-1.5">
                <User :size="14" class="text-zinc-600" /> Operador Entrada:
              </span>
              <span class="font-bold text-zinc-900 font-mono">
                {{ selectedAuditNode.node.bipagemApenasSaida ? 'Handoff Automático' : (selectedAuditNode.node.operadorEntradaNome || 'Handoff Automático') }}
              </span>
            </div>

            <div class="flex items-center justify-between">
              <span class="text-zinc-500 font-medium flex items-center gap-1.5">
                <User :size="14" class="text-zinc-600" /> Operador Saída:
              </span>
              <span class="font-bold text-zinc-900 font-mono">
                {{ selectedAuditNode.node.status === 'EM_PROCESSO' ? 'Em Processo...' : (selectedAuditNode.node.operadorSaidaNome || '—') }}
              </span>
            </div>

            <div class="flex items-center justify-between pt-2 border-t border-zinc-200/60">
              <span class="text-zinc-500 font-medium flex items-center gap-1.5">
                <Cpu :size="14" class="text-zinc-600" /> Estação / Máquina:
              </span>
              <span class="font-bold text-zinc-900 font-mono">
                {{ formatEstacao(selectedAuditNode.node.estacaoNome) }}
              </span>
            </div>
          </div>
        </div>

        <div class="space-y-4 mb-6">
          <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-wider">Marcos Temporais</h4>
          <div class="p-3.5 bg-zinc-50 border border-zinc-200 rounded-xl space-y-2 text-xs font-mono">
            <div class="text-zinc-700 font-medium">
              {{ formatTimestampFormatado(selectedAuditNode.node.dataEntrada, 'Entrada') }}
            </div>
            <div class="text-zinc-700 font-medium">
              {{ formatTimestampFormatado(selectedAuditNode.node.dataSaida, 'Saída') }}
            </div>
          </div>
        </div>

        <div class="space-y-4 mb-6">
          <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-wider">Métricas de Compliance de Prazo</h4>

          <div class="grid grid-cols-2 gap-3">
            <div class="p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-center">
              <span class="text-[10px] font-mono text-zinc-500 block uppercase">Prazo Limite</span>
              <span class="text-sm font-extrabold text-zinc-900 font-mono">
                {{ selectedAuditNode.node.slaAlvoMin ? formatPrazoSetor(selectedAuditNode.node.slaAlvoMin) : 'Sem Prazo' }}
              </span>
            </div>

            <div class="p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-center">
              <span class="text-[10px] font-mono text-zinc-500 block uppercase">Tempo de Permanência</span>
              <span class="text-sm font-extrabold text-zinc-900 font-mono">
                {{ selectedAuditNode.node.status === 'CONCLUIDO' || Boolean(selectedAuditNode.node.dataSaida) ? formatPermanencia(selectedAuditNode.node.tempoPermanenciaMin) : getElapsedTimeInfo(selectedAuditNode.node).text }}
              </span>
            </div>
          </div>
        </div>

        <div class="space-y-4">
          <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-wider">Feed de Ocorrências e Divergências</h4>

          <div v-if="selectedAuditNode.node.ocorrencias && selectedAuditNode.node.ocorrencias.length > 0" class="space-y-3">
            <div
              v-for="oc in selectedAuditNode.node.ocorrencias"
              :key="oc.id"
              class="p-4 bg-amber-50/60 border border-amber-300/60 rounded-xl space-y-2"
            >
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-amber-900">{{ oc.titulo }}</span>
                <span v-if="oc.interrompeSla" class="px-2 py-0.5 text-[9px] font-mono font-bold bg-red-100 text-red-700 rounded-full">
                  Pausa SLA
                </span>
              </div>
              <p v-if="oc.descricao" class="text-xs text-amber-800 leading-relaxed font-sans">
                {{ oc.descricao }}
              </p>

              <div v-if="oc.anexos && oc.anexos.length > 0" class="pt-2 border-t border-amber-200/60">
                <span class="text-[10px] font-mono text-amber-700 font-bold block mb-1.5 flex items-center gap-1">
                  <ImageIcon :size="12" /> Evidências Técnicas:
                </span>
                <div class="flex flex-wrap gap-2">
                  <img
                    v-for="anx in oc.anexos"
                    :key="anx.id"
                    :src="anx.url"
                    :alt="anx.nomeArquivo"
                    class="w-14 h-14 object-cover rounded-lg border border-amber-300 shadow-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          <div v-else class="p-6 bg-zinc-50 border border-dashed border-zinc-200 rounded-xl text-center">
            <span class="text-xs text-zinc-500 font-mono">
              Nenhuma ocorrência ou divergência registrada nesta etapa.
            </span>
          </div>
        </div>
      </div>

      <div class="pt-6 border-t border-zinc-200 mt-6">
        <button
          @click="emit('close')"
          class="w-full py-2.5 bg-brand-primary hover:bg-brand-primary-hover text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer"
          type="button"
        >
          Fechar Painel de Auditoria
        </button>
      </div>
    </div>
  </div>
</template>
