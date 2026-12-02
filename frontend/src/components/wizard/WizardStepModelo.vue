<script setup lang="ts">
import { AlertCircle, ArrowRight, FileSpreadsheet, Loader2 } from '@lucide/vue'
import type { FormModeloState, Marca, Modelo } from '../../composables/useWizardCriacaoTeste'

const props = defineProps<{
  errorModelo: string
  modelosDisponiveis: Modelo[]
  activeModelId: string
  selectedExistingModelId: string
  loadingModelo: boolean
  podeCriarPcp: boolean
  podeAdministrarModelos: boolean
  formModelo: FormModeloState
  marcas: Marca[]
  selectedInactiveBrandName: string
}>()

const emit = defineEmits<{
  'update:selectedExistingModelId': [value: string]
  'update:formModelo': [value: FormModeloState]
  'clear-inactive-brand': []
  'selecionar-modelo': []
  'open-brand-manager': []
  'open-import-modal': []
  submit: []
  cancelar: []
}>()

function updateField<K extends keyof FormModeloState>(field: K, value: FormModeloState[K]) {
  emit('update:formModelo', { ...props.formModelo, [field]: value })
}

function handleMarcaChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  updateField('marcaId', value)
  emit('clear-inactive-brand')
}

function handleCodigoInput(event: Event) {
  const input = event.target as HTMLInputElement
  const sanitized = input.value.replace(/\D/g, '').slice(0, 50)
  input.value = sanitized
  updateField('codigoProduto', sanitized)
}
</script>

<template>
  <section class="wiz-step-panel">
    <div class="wiz-panel-header">
      <div class="wiz-panel-header-top">
        <div>
          <p class="eyebrow">PASSO 1 · PCP</p>
          <h1 class="wiz-panel-title">Cadastro do modelo</h1>
          <p class="wiz-panel-subtitle">Registre a identificação do modelo. A previsão de corte será informada no próximo passo, junto com a criação da ordem.</p>
        </div>
        <button
          v-if="podeAdministrarModelos"
          id="btn-wizard-importar-ficha-tecnica"
          type="button"
          class="btn-import-erp"
          :disabled="loadingModelo"
          @click="$emit('open-import-modal')"
        >
          <FileSpreadsheet :size="16" aria-hidden="true" />
          <span>Importar Ficha Técnica (ERP)</span>
        </button>
      </div>
    </div>
    <div v-if="errorModelo" class="wiz-error-banner" role="alert"><AlertCircle :size="16" /><span>{{ errorModelo }}</span></div>

    <details v-if="modelosDisponiveis.length && !activeModelId" open class="existing-models">
      <summary>Selecionar modelo importado / cadastrado sem ordem</summary>
      <div class="existing-model-row">
        <select
          :value="selectedExistingModelId"
          class="form-select"
          aria-label="Modelo sem ordem"
          @change="$emit('update:selectedExistingModelId', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">Selecione um modelo</option>
          <option v-for="modelo in modelosDisponiveis" :key="modelo.id" :value="modelo.id">{{ modelo.codigoProduto }} · {{ modelo.nome }}</option>
        </select>
        <button type="button" class="btn-secondary" :disabled="!selectedExistingModelId || loadingModelo" @click="$emit('selecionar-modelo')">Carregar</button>
      </div>
    </details>

    <div v-if="!podeAdministrarModelos && !activeModelId" class="wiz-info-banner" role="note">
      <AlertCircle :size="16" aria-hidden="true" />
      <span>Selecione um modelo importado acima para abrir a ordem. O cadastro manual de novos modelos exige a permissão <strong>ADMINISTRAR_MODELOS</strong>.</span>
    </div>

    <form v-if="podeAdministrarModelos || activeModelId" class="wiz-form" @submit.prevent="$emit('submit')">
      <div class="form-grid">
        <div class="form-group">
          <div class="brand-label-row">
            <label for="marcaId" class="form-label">Marca <span class="required">*</span></label>
            <button v-if="podeCriarPcp" type="button" class="brand-manage-button" @click="$emit('open-brand-manager')">Gerenciar marcas</button>
          </div>
          <select id="marcaId" :value="formModelo.marcaId" class="form-select" required :disabled="!!activeModelId" @change="handleMarcaChange">
            <option value="">Selecione a marca</option>
            <option v-if="activeModelId && formModelo.marcaId && selectedInactiveBrandName" :value="formModelo.marcaId" disabled>{{ selectedInactiveBrandName }} (inativa)</option>
            <option v-for="marca in marcas" :key="marca.id" :value="marca.id">{{ marca.nome }}</option>
          </select>
          <span v-if="!activeModelId && !formModelo.marcaId && selectedInactiveBrandName" class="field-hint">A marca {{ selectedInactiveBrandName }} foi desativada. Selecione uma marca ativa.</span>
        </div>
        <div class="form-group">
          <label for="codigoProduto" class="form-label">Código do produto <span class="required">*</span></label>
          <input
            id="codigoProduto"
            :value="formModelo.codigoProduto"
            class="form-input"
            inputmode="numeric"
            maxlength="50"
            placeholder="Ex.: 001234"
            required
            :disabled="!!activeModelId"
            @input="handleCodigoInput"
          />
        </div>
        <div class="form-group col-span-2">
          <label for="nomeModelo" class="form-label">Nome do modelo <span class="required">*</span></label>
          <input
            id="nomeModelo"
            :value="formModelo.nome"
            class="form-input"
            maxlength="150"
            placeholder="Ex.: AIR MAX TESTE"
            required
            :disabled="!!activeModelId"
            @input="updateField('nome', ($event.target as HTMLInputElement).value)"
          />
        </div>
      </div>
      <div class="wiz-footer-actions">
        <button type="button" class="btn-secondary" @click="$emit('cancelar')">Cancelar</button>
        <button type="submit" class="btn-primary" :disabled="loadingModelo">
          <Loader2 v-if="loadingModelo" :size="16" class="wiz-spinner" />
          {{ activeModelId ? 'Avançar para a ordem' : 'Salvar modelo e avançar' }}
          <ArrowRight v-if="!loadingModelo" :size="16" />
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.3rem; }
.wiz-panel-header-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.btn-import-erp { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.55rem; border: 1px solid #2563eb; border-radius: .65rem; padding: .6rem 1rem; background: #2563eb; color: #fff; font: inherit; font-size: .78rem; font-weight: 750; cursor: pointer; flex-shrink: 0; transition: background .15s, border-color .15s, transform .15s; box-shadow: 0 2px 8px rgba(37, 99, 235, .2); }
.btn-import-erp:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; transform: translateY(-1px); }
.btn-import-erp:disabled { opacity: .55; cursor: not-allowed; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .88rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.wiz-form { display: flex; flex-direction: column; gap: 1.25rem; }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.form-group { display: flex; flex-direction: column; gap: .45rem; min-width: 0; }
.col-span-2 { grid-column: span 2; }
.form-label { display: flex; align-items: center; gap: .35rem; color: #334155; font-size: .75rem; font-weight: 750; }
.required { color: #dc2626; }
.form-input, .form-select { width: 100%; min-height: 2.7rem; border: 1px solid #cbd5e1; border-radius: .65rem; padding: .65rem .8rem; background: #fff; color: #0f172a; font: inherit; font-size: .84rem; outline: none; transition: border-color .15s, box-shadow .15s; }
.form-input:focus, .form-select:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.form-input:disabled, .form-select:disabled { background: #f8fafc; color: #64748b; }
.field-hint { color: #94a3b8; font-size: .7rem; line-height: 1.4; }
.brand-label-row { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
.brand-manage-button { border: 0; padding: 0; background: transparent; color: #1d4ed8; font: inherit; font-size: .7rem; font-weight: 700; cursor: pointer; }
.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .65rem; margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.55rem; border-radius: .65rem; padding: .6rem .9rem; font: inherit; font-size: .78rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .8rem; }
.wiz-info-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .8rem .95rem; border: 1px solid #cbd5e1; border-radius: .65rem; background: #f8fafc; color: #334155; font-size: .8rem; line-height: 1.45; }
.existing-models { margin: 0 0 1.3rem; padding: .8rem .9rem; border: 1px solid #e2e8f0; border-radius: .7rem; background: #f8fafc; }
.existing-models summary { color: #334155; font-size: .78rem; font-weight: 750; cursor: pointer; }
.existing-model-row { display: flex; gap: .6rem; margin-top: .8rem; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .form-grid { grid-template-columns: 1fr; }
  .col-span-2 { grid-column: auto; }
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
  .existing-model-row { flex-direction: column; }
}
</style>
