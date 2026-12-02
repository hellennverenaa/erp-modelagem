<script setup lang="ts">
import { AlertCircle, ArrowLeft, ArrowRight, Calendar, Clock, Loader2, Route, Scissors } from '@lucide/vue'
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
  podeEditarSla: boolean
  modeloPecasResumo: ModeloPecaResumo[]
  modeloRotaResumo: ModeloRotaEtapaResumo[]
  slasExcecaoOrdem: Record<string, number>
  loadingResumoModelo: boolean
  loadingOrdem: boolean
}>()

const emit = defineEmits<{
  'update:formModelo': [value: FormModeloState]
  'update:formOrdem': [value: FormOrdemState]
  'update-sla-excecao': [setorId: string, slaAlvoMin: number]
  voltar: []
  submit: []
}>()

function formatSla(min: number): string {
  const safe = Math.max(1, Math.round(min || 1))
  const h = Math.floor(safe / 60)
  const m = safe % 60
  if (h > 0 && m > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (h > 0) return `${h}h`
  return `${m}m`
}

function updateSlaHoras(setorId: string, horasRaw: string, currentMin: number) {
  const h = Math.max(0, Math.min(168, Number(horasRaw) || 0))
  const m = currentMin % 60
  emit('update-sla-excecao', setorId, Math.max(1, h * 60 + m))
}

function updateSlaMinutos(setorId: string, minRaw: string, currentMin: number) {
  const h = Math.floor(Math.max(1, currentMin) / 60)
  const m = Math.max(0, Math.min(59, Number(minRaw) || 0))
  emit('update-sla-excecao', setorId, Math.max(1, h * 60 + m))
}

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
      <div v-if="!podeTrocarPlanta && plantasPermitidas.length">
        <span class="wiz-sum-label">Unidade</span>
        <strong>{{ plantasPermitidas.find((p) => p.id === formOrdem.plantaId)?.nome || plantasPermitidas[0]?.nome }}</strong>
      </div>
    </div>

    <div v-if="modeloPecasResumo.length > 0 || modeloRotaResumo.length > 0" class="ficha-resumo-box">
      <div v-if="modeloPecasResumo.length > 0" class="ficha-resumo-col">
        <div class="ficha-resumo-head">
          <Scissors :size="14" aria-hidden="true" />
          <span>Peças da Ficha Técnica ({{ modeloPecasResumo.length }})</span>
        </div>
        <div class="ficha-pecas-chips">
          <span v-for="p in modeloPecasResumo" :key="p.id" class="ficha-peca-chip">
            <span class="chip-num">{{ p.numero }}</span>
            <span>{{ p.nome }}</span>
            <span class="chip-setor">{{ p.setorCorteLabel }}</span>
          </span>
        </div>
      </div>

      <div v-if="modeloRotaResumo.length > 0" class="ficha-resumo-col">
        <div class="ficha-resumo-head">
          <Route :size="14" aria-hidden="true" />
          <span>Rota Pronta e SLA Padrão ({{ modeloRotaResumo.length }} etapas)</span>
        </div>
        <div class="ficha-rota-list">
          <div v-for="etapa in modeloRotaResumo" :key="etapa.setorId" class="ficha-rota-item">
            <span class="rota-seq">#{{ etapa.ordem }}</span>
            <span class="rota-nome">{{ etapa.setorNome }}</span>
            <div v-if="podeEditarSla" class="rota-sla-edit">
              <Clock :size="12" aria-hidden="true" />
              <input
                type="number"
                min="0"
                max="168"
                class="sla-mini-input"
                :value="Math.floor((slasExcecaoOrdem[etapa.setorId] ?? etapa.slaAlvoMin) / 60)"
                :aria-label="`Horas SLA ${etapa.setorNome}`"
                @input="updateSlaHoras(etapa.setorId, ($event.target as HTMLInputElement).value, slasExcecaoOrdem[etapa.setorId] ?? etapa.slaAlvoMin)"
              />
              <span>h</span>
              <input
                type="number"
                min="0"
                max="59"
                class="sla-mini-input"
                :value="(slasExcecaoOrdem[etapa.setorId] ?? etapa.slaAlvoMin) % 60"
                :aria-label="`Minutos SLA ${etapa.setorNome}`"
                @input="updateSlaMinutos(etapa.setorId, ($event.target as HTMLInputElement).value, slasExcecaoOrdem[etapa.setorId] ?? etapa.slaAlvoMin)"
              />
              <span>m</span>
            </div>
            <span v-else class="rota-sla-readonly">
              {{ formatSla(slasExcecaoOrdem[etapa.setorId] ?? etapa.slaAlvoMin) }}
            </span>
          </div>
        </div>
      </div>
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
        <div v-if="podeTrocarPlanta" class="form-group col-span-2">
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
.ficha-resumo-box { display: grid; grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr)); gap: 1rem; margin-bottom: 1.25rem; padding: 1rem; border: 1px solid #e2e8f0; border-radius: .75rem; background: #f8fafc; }
.ficha-resumo-col { display: flex; flex-direction: column; gap: .6rem; }
.ficha-resumo-head { display: flex; align-items: center; gap: .4rem; font-size: .72rem; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #334155; }
.ficha-pecas-chips { display: flex; flex-wrap: wrap; gap: .4rem; }
.ficha-peca-chip { display: inline-flex; align-items: center; gap: .35rem; padding: .25rem .5rem; border: 1px solid #cbd5e1; border-radius: .4rem; background: #fff; font-size: .73rem; color: #0f172a; }
.chip-num { font-family: 'IBM Plex Mono', monospace; font-weight: 700; color: #1d4ed8; }
.chip-setor { font-size: .68rem; color: #64748b; background: #f1f5f9; padding: .1rem .3rem; border-radius: .25rem; }
.ficha-rota-list { display: flex; flex-direction: column; gap: .35rem; }
.ficha-rota-item { display: flex; align-items: center; gap: .5rem; padding: .35rem .55rem; border: 1px solid #e2e8f0; border-radius: .45rem; background: #fff; font-size: .75rem; }
.rota-seq { font-family: 'IBM Plex Mono', monospace; font-weight: 800; color: #1d4ed8; }
.rota-nome { flex: 1; font-weight: 600; color: #0f172a; }
.rota-sla-edit { display: inline-flex; align-items: center; gap: .2rem; color: #475569; font-size: .72rem; }
.sla-mini-input { width: 2.75rem; padding: .15rem .25rem; border: 1px solid #cbd5e1; border-radius: .3rem; font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; font-size: .72rem; text-align: right; }
.rota-sla-readonly { font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; font-weight: 700; color: #334155; }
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
