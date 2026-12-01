<script setup lang="ts">
import { ArrowRight, Barcode, CheckCircle, Loader2, Printer } from '@lucide/vue'
import type { FormModeloState, OrdemTeste } from '../../composables/useWizardCriacaoTeste'

defineProps<{
  completedOrder: OrdemTeste
  formModelo: FormModeloState
  podeCriarPcp: boolean
  podeConfigurarModelagem: boolean
  loadingPdf: boolean
}>()

defineEmits<{
  configurar: [ordem: OrdemTeste]
  'imprimir-etiqueta': []
  'nova-ordem': []
  'voltar-fila': []
}>()
</script>

<template>
  <div class="wiz-card wiz-success-card">
    <div class="wiz-done-icon-wrap" aria-hidden="true"><CheckCircle :size="34" /></div>
    <h1 class="wiz-done-title">
      {{ completedOrder.status === 'AGUARDANDO_MODELAGEM' ? 'Ordem criada — Aguardando Modelagem' : 'Modelagem concluída — Teste pronto para iniciar' }}
    </h1>
    <p class="wiz-done-desc">
      {{ completedOrder.status === 'AGUARDANDO_MODELAGEM'
        ? 'A unidade já pode acompanhar o teste. A produção será liberada após a Modelagem configurar peças, Caixa Teste e rota.'
        : 'Peças, Caixa Teste e a rota válida para a planta foram salvas e vinculadas a esta ordem.' }}
    </p>
    <div class="order-barcode-card">
      <Barcode :size="22" aria-hidden="true" />
      <span>{{ completedOrder.codigoBarras }}</span>
    </div>
    <div class="success-meta">
      <span><strong>Modelo:</strong> {{ completedOrder.modelo?.nome || formModelo.nome }}</span>
      <span><strong>Código:</strong> {{ completedOrder.modelo?.codigoProduto || formModelo.codigoProduto }}</span>
      <span class="pending-badge" :class="{ released: completedOrder.status !== 'AGUARDANDO_MODELAGEM' }">
        {{ completedOrder.status === 'AGUARDANDO_MODELAGEM' ? 'Aguardando Modelagem' : 'Pronto para iniciar teste de produção' }}
      </span>
    </div>
    <div class="wiz-footer-actions">
      <button
        v-if="completedOrder.status === 'AGUARDANDO_MODELAGEM' && podeConfigurarModelagem"
        type="button"
        class="btn-secondary"
        @click="$emit('configurar', completedOrder)"
      >
        Configurar agora <ArrowRight :size="16" />
      </button>
      <button
        v-if="podeCriarPcp"
        type="button"
        class="btn-secondary"
        :disabled="loadingPdf"
        @click="$emit('imprimir-etiqueta')"
      >
        <Loader2 v-if="loadingPdf" :size="16" class="wiz-spinner" />
        <Printer v-else :size="16" /> Imprimir etiqueta
      </button>
      <button v-if="podeCriarPcp" type="button" class="btn-primary" @click="$emit('nova-ordem')">
        Criar outra ordem
      </button>
      <button v-else-if="podeConfigurarModelagem" type="button" class="btn-primary" @click="$emit('voltar-fila')">
        Voltar à fila
      </button>
    </div>
  </div>
</template>

<style scoped>
.wiz-card { position: relative; overflow: visible; background: #fff; border: 1px solid #e2e8f0; border-radius: 1rem; padding: clamp(1.25rem, 3vw, 2rem); box-shadow: 0 8px 24px rgba(15, 23, 42, .05); }
.wiz-success-card { text-align: center; padding: 3rem 1.5rem; }
.wiz-done-icon-wrap { width: 4.25rem; height: 4.25rem; margin: 0 auto 1rem; border-radius: 1.25rem; display: grid; place-items: center; color: #1d4ed8; background: #eff6ff; }
.wiz-done-title { margin: 0; font-size: clamp(1.35rem, 3vw, 1.8rem); font-weight: 800; letter-spacing: -.04em; }
.wiz-done-desc { max-width: 42rem; margin: .75rem auto 1.4rem; color: #64748b; line-height: 1.6; }
.order-barcode-card { display: inline-flex; align-items: center; gap: .8rem; padding: .85rem 1.15rem; border: 1px solid #dbeafe; border-radius: .9rem; background: #f8fbff; color: #1e3a8a; font: 700 1.2rem ui-monospace, SFMono-Regular, monospace; }
.success-meta { display: flex; justify-content: center; align-items: center; flex-wrap: wrap; gap: .6rem 1.2rem; margin: 1.1rem 0 1.5rem; color: #475569; font-size: .85rem; }
.pending-badge { padding: .35rem .65rem; border-radius: 999px; background: #fff7ed; color: #c2410c; font-size: .72rem; font-weight: 800; }
.pending-badge.released { background: #ecfdf5; color: #047857; }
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
  .success-meta { flex-direction: column; }
}
</style>
