<script setup lang="ts">
import { AlertCircle, ArrowRight, FileSpreadsheet, Layers, Loader2 } from '@lucide/vue'
import type { ModeloIdentificacao } from '../../api/modelos.types'

defineProps<{
  errorModelo: string
  modelosDisponiveis: ModeloIdentificacao[]
  loadingModelo: boolean
  podeAdministrarModelos: boolean
  selectedExistingModelId: string
}>()

defineEmits<{
  'update:selectedExistingModelId': [value: string]
  'selecionar-modelo': []
  'open-import-modal': []
  cancelar: []
}>()
</script>

<template>
  <section class="wiz-step-panel">
    <div class="wiz-panel-header">
      <p class="eyebrow">PASSO 1 · PCP</p>
      <h1 class="wiz-panel-title">Importar ou selecionar modelo</h1>
      <p class="wiz-panel-subtitle">
        Importe a Ficha Técnica do ERP (CTORE002) ou selecione um modelo já importado sem ordem para informar a Previsão de Corte no próximo passo.
      </p>
    </div>

    <div v-if="errorModelo" class="wiz-error-banner" role="alert">
      <AlertCircle :size="16" aria-hidden="true" />
      <span>{{ errorModelo }}</span>
    </div>

    <div v-if="podeAdministrarModelos" class="import-hero-card">
      <div class="import-hero-copy">
        <div class="import-hero-icon" aria-hidden="true">
          <FileSpreadsheet :size="24" />
        </div>
        <div>
          <h2 class="import-hero-title">Importar Ficha Técnica (ERP)</h2>
          <p class="import-hero-desc">
            Carregue o arquivo CSV (RPT-CTORE002) para importar automaticamente modelo, peças e rota. Ao concluir, você avançará direto para a Previsão de Corte.
          </p>
        </div>
      </div>
      <button
        id="btn-wizard-importar-ficha-tecnica"
        type="button"
        class="btn-import-erp"
        :disabled="loadingModelo"
        @click="$emit('open-import-modal')"
      >
        <FileSpreadsheet :size="18" aria-hidden="true" />
        <span>Importar Ficha Técnica (ERP)</span>
      </button>
    </div>

    <div v-else class="wiz-info-banner" role="note">
      <AlertCircle :size="16" aria-hidden="true" />
      <span>Selecione abaixo um modelo já importado para abrir a ordem. A importação de novas fichas técnicas exige a permissão <strong>ADMINISTRAR_MODELOS</strong>.</span>
    </div>

    <div class="existing-models">
      <div class="existing-models-head">
        <Layers :size="15" aria-hidden="true" />
        <span>Ou selecione um modelo já importado sem ordem</span>
      </div>
      <div v-if="modelosDisponiveis.length === 0" class="existing-empty">
        Nenhum modelo importado aguardando abertura de ordem no momento.
      </div>
      <div v-else class="existing-model-row">
        <select
          :value="selectedExistingModelId"
          class="form-select"
          aria-label="Modelo já importado sem ordem"
          :disabled="loadingModelo"
          @change="$emit('update:selectedExistingModelId', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">Selecione um modelo importado...</option>
          <option v-for="modelo in modelosDisponiveis" :key="modelo.id" :value="modelo.id">
            {{ modelo.codigoProduto }} · {{ modelo.nome }}
          </option>
        </select>
        <button
          type="button"
          class="btn-primary"
          :disabled="!selectedExistingModelId || loadingModelo"
          @click="$emit('selecionar-modelo')"
        >
          <Loader2 v-if="loadingModelo" :size="16" class="wiz-spinner" aria-hidden="true" />
          <span>Carregar e avançar</span>
          <ArrowRight v-if="!loadingModelo" :size="16" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div class="wiz-footer-actions">
      <button type="button" class="btn-secondary" :disabled="loadingModelo" @click="$emit('cancelar')">
        Cancelar
      </button>
    </div>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.3rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .88rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.import-hero-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
  padding: 1.35rem 1.5rem;
  margin-bottom: 1.25rem;
  border: 1px solid #bfdbfe;
  border-radius: .9rem;
  background: #f8fbff;
}
.import-hero-copy { display: flex; align-items: flex-start; gap: 1rem; flex: 1 1 22rem; min-width: 0; }
.import-hero-icon {
  width: 2.75rem;
  height: 2.75rem;
  border-radius: .75rem;
  background: #2563eb;
  color: #fff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.import-hero-title { margin: 0 0 .25rem; font-size: 1rem; font-weight: 800; color: #0f172a; }
.import-hero-desc { margin: 0; font-size: .82rem; color: #475569; line-height: 1.5; }
.btn-import-erp {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .55rem;
  min-height: 2.8rem;
  border: 1px solid #2563eb;
  border-radius: .7rem;
  padding: .7rem 1.2rem;
  background: #2563eb;
  color: #fff;
  font: inherit;
  font-size: .84rem;
  font-weight: 750;
  cursor: pointer;
  flex-shrink: 0;
  transition: background .15s, border-color .15s, transform .15s;
  box-shadow: 0 4px 12px rgba(37, 99, 235, .2);
}
.btn-import-erp:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; transform: translateY(-1px); }
.btn-import-erp:disabled { opacity: .55; cursor: not-allowed; }
.existing-models {
  padding: 1rem 1.15rem;
  border: 1px solid #e2e8f0;
  border-radius: .8rem;
  background: #f8fafc;
}
.existing-models-head {
  display: flex;
  align-items: center;
  gap: .45rem;
  color: #334155;
  font-size: .8rem;
  font-weight: 750;
  margin-bottom: .75rem;
}
.existing-empty { font-size: .8rem; color: #64748b; }
.existing-model-row { display: flex; gap: .65rem; align-items: center; }
.form-select {
  flex: 1;
  min-width: 0;
  min-height: 2.65rem;
  border: 1px solid #cbd5e1;
  border-radius: .65rem;
  padding: .6rem .8rem;
  background: #fff;
  color: #0f172a;
  font: inherit;
  font-size: .84rem;
  outline: none;
}
.form-select:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; gap: .65rem; margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.65rem; border-radius: .5rem; padding: .6rem 1rem; font: inherit; font-size: .8rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; white-space: nowrap; }
.btn-primary { border: 1px solid #2563eb; background: #2563eb; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #e2e8f0; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .8rem; }
.wiz-info-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .8rem .95rem; border: 1px solid #cbd5e1; border-radius: .65rem; background: #f8fafc; color: #334155; font-size: .8rem; line-height: 1.45; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .existing-model-row { flex-direction: column; align-items: stretch; }
  .btn-import-erp { width: 100%; }
}
</style>
