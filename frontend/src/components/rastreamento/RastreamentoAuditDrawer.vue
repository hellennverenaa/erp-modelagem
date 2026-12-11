<script setup lang="ts">
import AuthenticatedImage from '../common/AuthenticatedImage.vue'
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
  <Transition name="audit-drawer">
    <div
      v-if="selectedAuditNode"
      class="fixed inset-0 z-50 flex justify-end bg-slate-950/40 font-rastreamento backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div class="audit-drawer-panel flex h-full w-full max-w-md flex-col justify-between overflow-y-auto border-l border-slate-200 bg-white p-6 shadow-modal md:p-8">
        <div>
          <div class="mb-6 flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <span class="block font-rastreamento text-xs font-semibold uppercase tracking-wider text-brand-primary">
                AUDITORIA DE ETAPA ISO 9001
              </span>
              <h3 class="font-rastreamento text-xl font-bold tracking-tight text-slate-900">
                {{ selectedAuditNode.node.nome }}
              </h3>
              <span class="font-rastreamento text-xs font-medium text-slate-500 tabular-nums">
                OP: {{ selectedAuditNode.opCodigo }} — {{ selectedAuditNode.modeloNome }}
              </span>
            </div>
            <button
              @click="emit('close')"
              class="cursor-pointer rounded-xl p-2 text-slate-600 transition-all duration-150 hover:bg-slate-100 hover:text-slate-900 active:scale-[0.97]"
              type="button"
              aria-label="Fechar Painel de Auditoria"
            >
              <X :size="20" />
            </button>
          </div>

        <div class="mb-6 space-y-4">
          <h4 class="font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-500">Rastreabilidade Operacional</h4>

          <div class="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 font-medium text-slate-500">
                <User :size="14" class="text-slate-600" /> Operador Entrada:
              </span>
              <span class="font-rastreamento font-semibold text-slate-900">
                {{ selectedAuditNode.node.bipagemApenasSaida ? 'Handoff Automático' : (selectedAuditNode.node.operadorEntradaNome || 'Handoff Automático') }}
              </span>
            </div>

            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 font-medium text-slate-500">
                <User :size="14" class="text-slate-600" /> Operador Saída:
              </span>
              <span class="font-rastreamento font-semibold text-slate-900">
                {{ selectedAuditNode.node.status === 'EM_PROCESSO' ? 'Em Processo...' : (selectedAuditNode.node.operadorSaidaNome || '—') }}
              </span>
            </div>

            <div class="flex items-center justify-between gap-2 border-t border-slate-200/60 pt-2">
              <span class="flex items-center gap-1.5 font-medium text-slate-500">
                <Cpu :size="14" class="text-slate-600" /> Estação / Máquina:
              </span>
              <span class="font-rastreamento font-semibold text-slate-900">
                {{ formatEstacao(selectedAuditNode.node.estacaoNome) }}
              </span>
            </div>
          </div>
        </div>

        <div class="mb-6 space-y-4">
          <h4 class="font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-500">Marcos Temporais</h4>
          <div class="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-rastreamento text-xs tabular-nums">
            <div class="font-medium text-slate-700">
              {{ formatTimestampFormatado(selectedAuditNode.node.dataEntrada, 'Entrada') }}
            </div>
            <div class="font-medium text-slate-700">
              {{ formatTimestampFormatado(selectedAuditNode.node.dataSaida, 'Saída') }}
            </div>
          </div>
        </div>

        <div class="mb-6 space-y-4">
          <h4 class="font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-500">Métricas de Compliance de Prazo</h4>

          <div class="grid grid-cols-2 gap-3">
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <span class="block font-rastreamento text-[11px] font-medium uppercase text-slate-500">Prazo Limite</span>
              <span class="mt-0.5 block font-rastreamento text-sm font-bold text-slate-900 tabular-nums">
                {{ selectedAuditNode.node.slaAlvoMin ? formatPrazoSetor(selectedAuditNode.node.slaAlvoMin) : 'Sem Prazo' }}
              </span>
            </div>

            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <span class="block font-rastreamento text-[11px] font-medium uppercase text-slate-500">Tempo de Permanência</span>
              <span class="mt-0.5 block font-rastreamento text-sm font-bold text-slate-900 tabular-nums">
                {{ selectedAuditNode.node.status === 'CONCLUIDO' || Boolean(selectedAuditNode.node.dataSaida) ? formatPermanencia(selectedAuditNode.node.tempoPermanenciaMin) : getElapsedTimeInfo(selectedAuditNode.node).text }}
              </span>
            </div>
          </div>
        </div>

        <div class="space-y-4">
          <h4 class="font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-500">Feed de Ocorrências e Divergências</h4>

          <div v-if="selectedAuditNode.node.ocorrencias && selectedAuditNode.node.ocorrencias.length > 0" class="space-y-3">
            <div
              v-for="oc in selectedAuditNode.node.ocorrencias"
              :key="oc.id"
              class="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-slate-900">{{ oc.titulo }}</span>
                <span v-if="oc.interrompeSla" class="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-rastreamento text-[10px] font-bold text-red-700">
                  Pausa SLA
                </span>
              </div>
              <p v-if="oc.descricao" class="font-rastreamento text-xs leading-relaxed text-slate-600">
                {{ oc.descricao }}
              </p>

              <div v-if="oc.anexos && oc.anexos.length > 0" class="border-t border-slate-200 pt-2">
                <span class="mb-1.5 flex items-center gap-1 font-rastreamento text-[11px] font-semibold text-slate-600">
                  <ImageIcon :size="12" /> Evidências Técnicas:
                </span>
                <div class="flex flex-wrap gap-2">
                  <AuthenticatedImage
                    v-for="anx in oc.anexos"
                    :key="anx.id"
                    :src="anx.url"
                    :alt="anx.nomeArquivo"
                    class="h-14 w-14 rounded-lg border border-slate-200 object-cover shadow-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          <div v-else class="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
            <span class="font-rastreamento text-xs text-slate-500">
              Nenhuma ocorrência ou divergência registrada nesta etapa.
            </span>
          </div>
        </div>
      </div>

      <div class="mt-6 border-t border-slate-200 pt-6">
        <button
          @click="emit('close')"
          class="w-full cursor-pointer rounded-xl bg-brand-primary py-2.5 font-rastreamento text-xs font-bold uppercase tracking-wider text-white transition-all duration-150 hover:bg-brand-primary-hover active:scale-[0.98]"
          type="button"
        >
          Fechar Painel de Auditoria
        </button>
      </div>
    </div>
    </div>
  </Transition>
</template>

<style scoped>
.audit-drawer-enter-active,
.audit-drawer-leave-active {
  transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.audit-drawer-enter-active .audit-drawer-panel,
.audit-drawer-leave-active .audit-drawer-panel {
  transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1);
}

.audit-drawer-enter-from,
.audit-drawer-leave-to {
  opacity: 0;
}

.audit-drawer-enter-from .audit-drawer-panel,
.audit-drawer-leave-to .audit-drawer-panel {
  transform: translateX(100%);
}
</style>
