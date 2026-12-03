<script setup lang="ts">
import { ref } from 'vue'
import { AlertCircle, ArrowLeft, CheckCircle, Loader2 } from '@lucide/vue'
import RouteBuilder from '../RouteBuilder.vue'
import type { OrdemTeste } from '../../composables/useWizardCriacaoTeste'

interface MaquinasUsadasState {
  lectra: boolean
  ponte: boolean
  atom: boolean
  cn: boolean
  couro: boolean
  laser: boolean
}

interface RotaSalvaPayload {
  rota: Array<{
    setorId: string
    ordem: number
    obrigatorio: boolean
    tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
    bipagemApenasSaida: boolean
  }>
  slasPorSetor: Record<string, number>
}

defineProps<{
  selectedOrder: OrdemTeste
  errorRota: string
  routeBuilderKey: string
  maquinasUsadas: MaquinasUsadasState
  loadingRota: boolean
}>()

defineEmits<{
  voltar: []
  'rota-salva': [payload: RotaSalvaPayload]
}>()

const routeBuilderRef = ref<InstanceType<typeof RouteBuilder> | null>(null)
</script>

<template>
  <section class="wiz-step-panel route-panel">
    <div class="wiz-panel-header">
      <p class="eyebrow">PASSO 4 · MODELAGEM · {{ selectedOrder.codigoBarras }}</p>
      <h1 class="wiz-panel-title">Construtor de rota</h1>
      <p class="wiz-panel-subtitle">A rota será gravada como uma nova versão para {{ selectedOrder.planta?.nome || 'a planta da ordem' }} e vinculada a este teste ao finalizar.</p>
    </div>
    <div v-if="errorRota" class="wiz-error-banner" role="alert"><AlertCircle :size="16" /><span>{{ errorRota }}</span></div>
    <div class="route-builder-host">
      <RouteBuilder
        ref="routeBuilderRef"
        :key="routeBuilderKey"
        :modeloId="selectedOrder.modeloId"
        :isWizardMode="true"
        :plantaId="selectedOrder.plantaId"
        :autoEnableMaquinas="maquinasUsadas"
        @rota-salva="$emit('rota-salva', $event)"
      />
    </div>
    <div class="wiz-footer-actions">
      <button type="button" class="btn-secondary" :disabled="loadingRota" @click="$emit('voltar')">
        <ArrowLeft :size="16" /> Voltar às peças
      </button>
      <button type="button" class="btn-primary" :disabled="loadingRota" @click="routeBuilderRef?.salvarRota()">
        <Loader2 v-if="loadingRota" :size="16" class="wiz-spinner" />
        Salvar rota e liberar produção
        <CheckCircle v-if="!loadingRota" :size="16" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.3rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .88rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .8rem; }
.route-builder-host { margin: 1rem 0; width: 100%; min-width: 0; }
.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .65rem; margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.55rem; border-radius: .65rem; padding: .6rem .9rem; font: inherit; font-size: .78rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
}
</style>
