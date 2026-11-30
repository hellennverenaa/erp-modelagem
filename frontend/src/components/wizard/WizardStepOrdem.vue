<script setup lang="ts">
import { AlertCircle, ArrowLeft, ArrowRight, Calendar, Loader2 } from '@lucide/vue'
import type { FormModeloState, FormOrdemState, Planta } from '../../composables/useWizardCriacaoTeste'

const props = defineProps<{
  errorOrdem: string
  formModelo: FormModeloState
  formOrdem: FormOrdemState
  plantasPermitidas: Planta[]
  loadingOrdem: boolean
}>()

const emit = defineEmits<{
  'update:formModelo': [value: FormModeloState]
  'update:formOrdem': [value: FormOrdemState]
  voltar: []
  submit: []
}>()

function updateDataCorte(value: string) {
  emit('update:formModelo', { ...props.formModelo, dataCorte: value })
}

function updateOrdemField<K extends keyof FormOrdemState>(field: K, value: FormOrdemState[K]) {
  emit('update:formOrdem', { ...props.formOrdem, [field]: value })
}
</script>

<template>
  <section class="wiz-step-panel">
    <div class="wiz-panel-header">
      <p class="eyebrow">PASSO 2 · PCP</p>
      <h1 class="wiz-panel-title">Criação da ordem de teste</h1>
      <p class="wiz-panel-subtitle">A ordem ficará visível para a unidade como “Aguardando Modelagem”. A rota não é necessária para cadastrar o teste futuro.</p>
    </div>
    <div v-if="errorOrdem" class="wiz-error-banner" role="alert"><AlertCircle :size="16" /><span>{{ errorOrdem }}</span></div>
    <div class="wiz-summary-section">
      <div><span class="wiz-sum-label">Modelo</span><strong>{{ formModelo.nome }} · {{ formModelo.codigoProduto }}</strong></div>
    </div>
    <form class="wiz-form" @submit.prevent="$emit('submit')">
      <div class="form-grid">
        <div class="form-group col-span-2">
          <label for="dataCorte" class="form-label"><Calendar :size="13" /> Previsão de corte <span class="required">*</span></label>
          <input
            id="dataCorte"
            :value="formModelo.dataCorte"
            class="form-input"
            type="date"
            required
            @input="updateDataCorte(($event.target as HTMLInputElement).value)"
          />
          <span class="field-hint">Data prevista para o modelo estar pronto para corte.</span>
        </div>
        <div class="form-group col-span-2">
          <label for="plantaId" class="form-label">Planta <span class="required">*</span></label>
          <select
            id="plantaId"
            :value="formOrdem.plantaId"
            class="form-select"
            required
            @change="updateOrdemField('plantaId', ($event.target as HTMLSelectElement).value)"
          >
            <option value="">Selecione a planta</option>
            <option v-for="planta in plantasPermitidas" :key="planta.id" :value="planta.id">
              {{ planta.nome }} {{ planta.cidade ? `(${planta.cidade})` : '' }}
            </option>
          </select>
        </div>
        <div class="form-group">
          <label for="prioridadePcp" class="form-label">Prioridade PCP <span class="required">*</span></label>
          <select
            id="prioridadePcp"
            :value="formOrdem.prioridadePcp"
            class="form-select"
            required
            @change="updateOrdemField('prioridadePcp', ($event.target as HTMLSelectElement).value)"
          >
            <option value="BAIXA">Baixa</option>
            <option value="MEDIA">Média</option>
            <option value="ALTA">Alta</option>
            <option value="URGENTE">Urgente</option>
          </select>
        </div>
        <div class="form-group col-span-2">
          <label for="observacoes" class="form-label">Observações da ordem</label>
          <textarea
            id="observacoes"
            :value="formOrdem.observacoes"
            class="form-textarea"
            rows="3"
            placeholder="Informações para a unidade e para a Modelagem..."
            @input="updateOrdemField('observacoes', ($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </div>
        <div class="form-group col-span-2">
          <div class="flow-option-card">
            <label class="flow-option-label" for="chk-avanco-parcial">
              <input
                id="chk-avanco-parcial"
                type="checkbox"
                :checked="formOrdem.permitirAvancoParcial"
                class="flow-option-checkbox"
                @change="updateOrdemField('permitirAvancoParcial', ($event.target as HTMLInputElement).checked)"
              />
              <div class="flow-option-text">
                <span class="flow-option-title">Permitir Avanço Parcial entre Setores (TASK-048)</span>
                <span class="flow-option-desc">
                  Habilita transferências declaratórias parciais sem exigir que 100% do setor anterior esteja concluído. Se desmarcado, opera em Fluxo Total em Bloco.
                </span>
              </div>
            </label>
          </div>
        </div>
      </div>
      <div class="wiz-footer-actions">
        <button type="button" class="btn-secondary" :disabled="loadingOrdem" @click="$emit('voltar')">
          <ArrowLeft :size="16" /> Voltar ao modelo
        </button>
        <button type="submit" class="btn-primary" :disabled="loadingOrdem">
          <Loader2 v-if="loadingOrdem" :size="16" class="wiz-spinner" />
          Criar ordem e avisar a unidade
          <ArrowRight v-if="!loadingOrdem" :size="16" />
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.3rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .88rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.wiz-form { display: flex; flex-direction: column; gap: 1.25rem; }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.form-group { display: flex; flex-direction: column; gap: .45rem; min-width: 0; }
.col-span-2 { grid-column: span 2; }
.form-label { display: flex; align-items: center; gap: .35rem; color: #334155; font-size: .75rem; font-weight: 750; }
.required { color: #dc2626; }
.form-input, .form-select, .form-textarea { width: 100%; min-height: 2.7rem; border: 1px solid #cbd5e1; border-radius: .65rem; padding: .65rem .8rem; background: #fff; color: #0f172a; font: inherit; font-size: .84rem; outline: none; transition: border-color .15s, box-shadow .15s; }
.form-input:focus, .form-select:focus, .form-textarea:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.form-textarea { resize: vertical; }
.field-hint { color: #94a3b8; font-size: .7rem; line-height: 1.4; }
.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .65rem; margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.55rem; border-radius: .65rem; padding: .6rem .9rem; font: inherit; font-size: .78rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .8rem; }
.wiz-summary-section { display: flex; flex-wrap: wrap; gap: 1.5rem; margin-bottom: 1.3rem; padding: 1rem; border: 1px solid #dbeafe; border-radius: .75rem; background: #f8fbff; }
.wiz-summary-section > div { display: flex; flex-direction: column; gap: .2rem; }
.wiz-sum-label { color: #64748b; font-size: .67rem; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; }
.wiz-summary-section strong { color: #1e293b; font-size: .86rem; }
.flow-option-card { padding: 0.85rem 1rem; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 0.65rem; transition: all 0.15s ease; }
.flow-option-card:hover { background: #f1f5f9; border-color: #cbd5e1; }
.flow-option-label { display: flex; align-items: flex-start; gap: 0.75rem; cursor: pointer; }
.flow-option-checkbox { margin-top: 0.2rem; width: 1.15rem; height: 1.15rem; border-radius: 0.25rem; accent-color: #2563eb; cursor: pointer; }
.flow-option-text { display: flex; flex-direction: column; gap: 0.2rem; }
.flow-option-title { font-size: 0.84rem; font-weight: 700; color: #1e293b; }
.flow-option-desc { font-size: 0.76rem; color: #64748b; line-height: 1.4; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .form-grid { grid-template-columns: 1fr; }
  .col-span-2 { grid-column: auto; }
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
}
</style>
