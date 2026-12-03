<script setup lang="ts">
import { computed } from 'vue'
import { AlertCircle, ArrowLeft, ArrowRight, Calendar, Loader2 } from '@lucide/vue'
import type {
  FormModeloState,
  FormOrdemState,
  ModeloPecaResumo,
  ModeloRotaEtapaResumo,
  Planta,
} from '../../composables/useWizardCriacaoTeste'

const props = defineProps<{
  errorOrdem: string
  formModelo: FormModeloState
  formOrdem: FormOrdemState
  plantasPermitidas: Planta[]
  podeTrocarPlanta: boolean
  modeloPecasResumo: ModeloPecaResumo[]
  modeloRotaResumo: ModeloRotaEtapaResumo[]
  loadingResumoModelo: boolean
  loadingOrdem: boolean
}>()

const emit = defineEmits<{
  'update:formModelo': [value: FormModeloState]
  'update:formOrdem': [value: FormOrdemState]
  voltar: []
  submit: []
}>()

const resumoSelo = computed(() => {
  const totalPecas = props.modeloPecasResumo.length
  const totalEtapas = new Set(props.modeloRotaResumo.map((e) => e.ordem)).size
  const partes: string[] = []
  if (totalPecas > 0) {
    partes.push(`${totalPecas} ${totalPecas === 1 ? 'peça' : 'peças'}`)
  }
  if (totalEtapas > 0) {
    partes.push(`${totalEtapas} ${totalEtapas === 1 ? 'etapa pronta' : 'etapas prontas'}`)
  }
  return partes.join(' · ')
})

function updateDataCorte(value: string) {
  emit('update:formModelo', { ...props.formModelo, dataCorte: value })
}

function updatePlanta(value: string) {
  emit('update:formOrdem', { ...props.formOrdem, plantaId: value })
}
</script>

<template>
  <section class="wiz-step-panel">
    <div class="wiz-panel-header">
      <p class="eyebrow">PASSO 2 · PCP</p>
      <h1 class="wiz-panel-title">Criação da ordem de teste</h1>
      <p class="wiz-panel-subtitle">
        Informe a data prevista de corte para enviar o modelo à fila da Modelagem.
      </p>
    </div>

    <div v-if="errorOrdem" class="wiz-error-banner" role="alert">
      <AlertCircle :size="16" aria-hidden="true" />
      <span>{{ errorOrdem }}</span>
    </div>

    <div class="wiz-model-summary-card">
      <div class="wiz-model-summary-main">
        <span class="wiz-sum-label">Modelo selecionado</span>
        <div class="wiz-model-identity">
          <strong class="wiz-model-name">{{ formModelo.nome }}</strong>
          <span class="wiz-model-code">{{ formModelo.codigoProduto }}</span>
        </div>
      </div>
      <span v-if="resumoSelo" class="wiz-model-badge">{{ resumoSelo }}</span>
    </div>

    <form class="wiz-form" @submit.prevent="$emit('submit')">
      <div class="form-stack">
        <div class="form-group">
          <label for="dataCorte" class="form-label">
            <Calendar :size="14" aria-hidden="true" />
            <span>Previsão de corte <span class="required">*</span></span>
          </label>
          <input
            id="dataCorte"
            :value="formModelo.dataCorte"
            class="form-input form-input--comfortable"
            type="date"
            required
            @input="updateDataCorte(($event.target as HTMLInputElement).value)"
          />
          <span class="field-hint">Data prevista para o modelo estar pronto para corte.</span>
        </div>

        <div v-if="podeTrocarPlanta" class="form-group">
          <label for="plantaId" class="form-label">
            Planta <span class="required">*</span>
          </label>
          <select
            id="plantaId"
            :value="formOrdem.plantaId"
            class="form-select form-input--comfortable"
            required
            @change="updatePlanta(($event.target as HTMLSelectElement).value)"
          >
            <option value="">Selecione a planta</option>
            <option v-for="planta in plantasPermitidas" :key="planta.id" :value="planta.id">
              {{ planta.nome }} {{ planta.cidade ? `(${planta.cidade})` : '' }}
            </option>
          </select>
        </div>
      </div>

      <div class="wiz-footer-actions">
        <button type="button" class="btn-secondary" :disabled="loadingOrdem" @click="$emit('voltar')">
          <ArrowLeft :size="16" aria-hidden="true" /> Voltar ao modelo
        </button>
        <button type="submit" class="btn-primary" :disabled="loadingOrdem">
          <Loader2 v-if="loadingOrdem" :size="16" class="wiz-spinner" aria-hidden="true" />
          <span>Criar ordem e avisar a unidade</span>
          <ArrowRight v-if="!loadingOrdem" :size="16" aria-hidden="true" />
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.5rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .9rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1.25rem; padding: .8rem .95rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .82rem; }
.wiz-model-summary-card { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem; padding: 1.1rem 1.25rem; border: 1px solid #dbeafe; border-radius: .85rem; background: #f8fbff; }
.wiz-model-summary-main { display: flex; flex-direction: column; gap: .3rem; min-width: 0; }
.wiz-sum-label { color: #64748b; font-size: .68rem; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; }
.wiz-model-identity { display: flex; align-items: center; flex-wrap: wrap; gap: .55rem; }
.wiz-model-name { color: #0f172a; font-size: .98rem; font-weight: 800; }
.wiz-model-code { padding: .18rem .5rem; border: 1px solid #bfdbfe; border-radius: .4rem; background: #eff6ff; color: #1d4ed8; font-family: 'IBM Plex Mono', ui-monospace, monospace; font-size: .76rem; font-weight: 700; }
.wiz-model-badge { padding: .35rem .7rem; border: 1px solid #e2e8f0; border-radius: 999px; background: #fff; color: #475569; font-size: .76rem; font-weight: 700; white-space: nowrap; }
.wiz-form { display: flex; flex-direction: column; gap: 1.5rem; }
.form-stack { display: flex; flex-direction: column; gap: 1.25rem; max-width: 28rem; }
.form-group { display: flex; flex-direction: column; gap: .5rem; min-width: 0; }
.form-label { display: flex; align-items: center; gap: .4rem; color: #1e293b; font-size: .82rem; font-weight: 750; }
.required { color: #dc2626; }
.form-input, .form-select { width: 100%; border: 1px solid #cbd5e1; border-radius: .65rem; padding: .65rem .85rem; background: #fff; color: #0f172a; font: inherit; font-size: .88rem; outline: none; transition: border-color .15s, box-shadow .15s; }
.form-input--comfortable { min-height: 2.95rem; }
.form-input:focus, .form-select:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.field-hint { color: #64748b; font-size: .75rem; line-height: 1.4; }
.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .65rem; margin-top: .5rem; padding-top: 1.15rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.65rem; border-radius: .65rem; padding: .65rem 1rem; font: inherit; font-size: .8rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .form-stack { max-width: none; }
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
}
</style>
