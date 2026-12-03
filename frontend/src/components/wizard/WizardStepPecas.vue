<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  PackageCheck,
  Route,
  Scissors,
} from '@lucide/vue'
import type {
  FormModeloState,
  MaquinaOpcao,
  OrdemTeste,
  PecaSelecionada,
  RotaModelagemGrupo,
} from '../../composables/useWizardCriacaoTeste'

const props = defineProps<{
  selectedOrder: OrdemTeste
  formModelo: FormModeloState
  errorModelagem: string
  errorMaquinas: string
  caixaTeste: boolean | null
  maquinasCorte: MaquinaOpcao[]
  pecasSelecionadas: PecaSelecionada[]
  resumoSubsetoresCorte?: Array<{ id: string; label: string; count: number }>
  rotaAgrupadaModelagem: RotaModelagemGrupo[]
  slasConfiguradosNaImportacao?: boolean
  loadingMaquinas: boolean
  loadingDetalhesModelagem: boolean
  loadingModelagem: boolean
}>()

defineEmits<{
  'update:caixaTeste': [value: boolean]
  'update-setor-peca': [index: number, setorCorteOpcaoId: string]
  'update-sla-grupo': [setorIds: string[], horasRaw: string]
  voltar: []
  salvar: []
}>()

const pecasAberto = ref(true)
const rotaAberto = ref(false)

const resumoPecasTexto = computed(() => {
  const total = props.pecasSelecionadas.length
  return `${total} ${total === 1 ? 'peça do corte' : 'peças do corte'}`
})

const resumoSubsetoresCalculado = computed(() => {
  if (props.resumoSubsetoresCorte) return props.resumoSubsetoresCorte
  const labelPorId = new Map(props.maquinasCorte.map((m) => [m.id, m.label || m.valor]))
  const contagem = new Map<string, { id: string; label: string; count: number }>()
  for (const peca of props.pecasSelecionadas) {
    if (!peca.setorCorteOpcaoId) continue
    const label = labelPorId.get(peca.setorCorteOpcaoId) || 'Outro'
    const atual = contagem.get(peca.setorCorteOpcaoId)
    if (atual) atual.count += 1
    else contagem.set(peca.setorCorteOpcaoId, { id: peca.setorCorteOpcaoId, label, count: 1 })
  }
  return Array.from(contagem.values())
})

const temposConfigurados = computed(
  () =>
    Boolean(props.slasConfiguradosNaImportacao) ||
    (props.rotaAgrupadaModelagem.length > 0 &&
      props.rotaAgrupadaModelagem.every((grupo) => grupo.slaHoras > 0)),
)
</script>

<template>
  <section class="wiz-step-panel">
    <header class="wiz-panel-header">
      <p class="eyebrow">MODELAGEM · {{ selectedOrder.codigoBarras }}</p>
      <h1 class="wiz-panel-title">Configuração da Modelagem</h1>
      <p class="wiz-panel-subtitle">
        {{ formModelo.nome }} · Código {{ formModelo.codigoProduto }} · {{ selectedOrder.planta?.nome || 'Planta selecionada' }}.
      </p>
    </header>

    <div v-if="errorModelagem || errorMaquinas" class="wiz-error-banner" role="alert">
      <AlertCircle :size="16" aria-hidden="true" />
      <span>{{ errorModelagem || errorMaquinas }}</span>
    </div>

    <div v-if="loadingDetalhesModelagem" class="loading-box" role="status">
      <Loader2 :size="22" class="wiz-spinner" aria-hidden="true" />
      <span>Carregando peças, sub-setores de corte e rota do modelo...</span>
    </div>

    <div v-else class="blocks-stack">
      <!-- Bloco 1: Caixa Teste (sempre visível no topo, em destaque) -->
      <section class="block-card block-card--highlight" aria-labelledby="caixa-teste-heading">
        <div class="caixa-top">
          <div class="caixa-icon" aria-hidden="true">
            <PackageCheck :size="18" />
          </div>
          <div>
            <h2 id="caixa-teste-heading" class="block-title">
              Este modelo possui Caixa Teste? <span class="required">*</span>
            </h2>
            <p class="block-desc">Gera fluxo e tickets de Caixa Teste junto com o Lote Principal.</p>
          </div>
        </div>

        <div class="choice-grid" role="radiogroup" aria-labelledby="caixa-teste-heading">
          <label class="choice-pill" :class="{ 'choice-pill--selected': caixaTeste === true }">
            <input
              type="radio"
              name="caixa-teste-modelagem"
              :checked="caixaTeste === true"
              :disabled="loadingModelagem"
              @change="$emit('update:caixaTeste', true)"
            />
            <span>Sim</span>
          </label>
          <label class="choice-pill" :class="{ 'choice-pill--selected': caixaTeste === false }">
            <input
              type="radio"
              name="caixa-teste-modelagem"
              :checked="caixaTeste === false"
              :disabled="loadingModelagem"
              @change="$emit('update:caixaTeste', false)"
            />
            <span>Não</span>
          </label>
        </div>
      </section>

      <!-- Bloco 2: Máquina de corte das peças (recolhível) -->
      <section class="block-card" aria-labelledby="corte-pecas-heading">
        <div class="block-head">
          <div class="block-head-main">
            <div class="block-title-row">
              <Scissors :size="16" class="block-icon" aria-hidden="true" />
              <h2 id="corte-pecas-heading" class="block-title">Máquina de corte das peças</h2>
            </div>
            <div class="summary-row">
              <span class="summary-count">{{ resumoPecasTexto }}</span>
              <span
                v-for="item in resumoSubsetoresCalculado"
                :key="item.id"
                class="summary-chip"
              >
                {{ item.label }} ({{ item.count }})
              </span>
            </div>
          </div>
          <button
            type="button"
            class="btn-toggle-section"
            :aria-expanded="pecasAberto"
            @click="pecasAberto = !pecasAberto"
          >
            <ChevronDown v-if="pecasAberto" :size="15" aria-hidden="true" />
            <ChevronRight v-else :size="15" aria-hidden="true" />
            <span>{{ pecasAberto ? 'Recolher' : 'Abrir' }}</span>
          </button>
        </div>

        <div v-if="pecasAberto" class="block-body">
          <div v-if="pecasSelecionadas.length === 0" class="empty-box">
            Nenhuma peça importada encontrada para este modelo.
          </div>

          <div v-else class="pecas-table-wrap">
            <table class="pecas-table">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Peça</th>
                  <th>Sub-setor de corte</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(peca, index) in pecasSelecionadas" :key="peca.id || peca.catalogoPecaId">
                  <td><span class="peca-num-badge">{{ peca.numero }}</span></td>
                  <td><strong>{{ peca.nome }}</strong></td>
                  <td>
                    <select
                      :value="peca.setorCorteOpcaoId"
                      class="maquina-select"
                      :aria-label="`Sub-setor de corte da peça ${peca.nome}`"
                      :disabled="loadingMaquinas || loadingModelagem"
                      @change="$emit('update-setor-peca', index, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="">Selecione...</option>
                      <option v-for="maquina in maquinasCorte" :key="maquina.id" :value="maquina.id">
                        {{ maquina.label }}
                      </option>
                    </select>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Bloco 3: Rota e tempos por etapa (recolhível, FECHADO por padrão) -->
      <section class="block-card" aria-labelledby="rota-tempos-heading">
        <div class="block-head">
          <div class="block-head-main">
            <div class="block-title-row">
              <Route :size="16" class="block-icon" aria-hidden="true" />
              <h2 id="rota-tempos-heading" class="block-title">
                Rota e tempos por etapa ({{ rotaAgrupadaModelagem.length }} etapas)
              </h2>
            </div>
            <div class="summary-row">
              <span v-if="temposConfigurados" class="sla-configured-badge">
                Tempos já configurados — abra apenas se precisar ajustar
              </span>
            </div>
          </div>
          <button
            type="button"
            class="btn-toggle-section"
            :aria-expanded="rotaAberto"
            @click="rotaAberto = !rotaAberto"
          >
            <ChevronDown v-if="rotaAberto" :size="15" aria-hidden="true" />
            <ChevronRight v-else :size="15" aria-hidden="true" />
            <span>{{ rotaAberto ? 'Recolher' : 'Abrir' }}</span>
          </button>
        </div>

        <div v-if="rotaAgrupadaModelagem.length > 0" class="route-strip" aria-label="Resumo da rota">
          <template v-for="(grupo, idx) in rotaAgrupadaModelagem" :key="`strip-${grupo.key}`">
            <span class="route-strip-pill">{{ grupo.label }}</span>
            <ChevronRight
              v-if="idx < rotaAgrupadaModelagem.length - 1"
              :size="13"
              class="route-strip-arrow"
              aria-hidden="true"
            />
          </template>
        </div>

        <div v-if="rotaAberto" class="block-body">
          <div v-if="rotaAgrupadaModelagem.length === 0" class="empty-box">
            Nenhuma etapa de rota encontrada para este modelo nesta planta.
          </div>

          <div v-else class="rota-list">
            <div v-for="(grupo, idx) in rotaAgrupadaModelagem" :key="grupo.key" class="rota-row">
              <div class="rota-info">
                <span class="rota-seq">#{{ idx + 1 }}</span>
                <div>
                  <span class="rota-nome">{{ grupo.label }}</span>
                  <span v-if="grupo.sublabel" class="rota-sub">{{ grupo.sublabel }}</span>
                </div>
              </div>
              <label class="sla-field">
                <Clock :size="14" class="sla-icon" aria-hidden="true" />
                <input
                  type="number"
                  min="1"
                  max="168"
                  step="1"
                  inputmode="numeric"
                  class="sla-input"
                  :value="grupo.slaHoras"
                  :disabled="loadingModelagem"
                  :aria-label="`SLA em horas para ${grupo.label}`"
                  @input="$emit('update-sla-grupo', grupo.setorIds, ($event.target as HTMLInputElement).value)"
                />
                <span>h</span>
              </label>
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="wiz-footer-actions">
      <button type="button" class="btn-secondary" :disabled="loadingModelagem" @click="$emit('voltar')">
        <ArrowLeft :size="16" aria-hidden="true" /> Voltar à fila
      </button>
      <button
        id="btn-salvar-vinculos-liberar-producao"
        type="button"
        class="btn-primary"
        :disabled="loadingModelagem || loadingDetalhesModelagem || loadingMaquinas"
        @click="$emit('salvar')"
      >
        <Loader2 v-if="loadingModelagem" :size="16" class="wiz-spinner" aria-hidden="true" />
        <CheckCircle v-else :size="16" aria-hidden="true" />
        <span>Salvar Vínculos e Liberar para Produção</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.25rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.03em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #475569; font-size: .88rem; line-height: 1.5; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .68rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.loading-box { display: flex; align-items: center; justify-content: center; gap: .75rem; min-height: 10rem; color: #475569; font-size: .86rem; }
.blocks-stack { display: flex; flex-direction: column; gap: 1rem; }

.block-card { padding: 1.1rem 1.15rem; border: 1px solid #e2e8f0; border-radius: .9rem; background: #fff; }
.block-card--highlight { border-color: #bfdbfe; background: #f8fbff; }

.caixa-top { display: flex; align-items: flex-start; gap: .75rem; margin-bottom: .9rem; }
.caixa-icon { width: 2.25rem; height: 2.25rem; border-radius: .65rem; background: #dbeafe; color: #1d4ed8; display: grid; place-items: center; flex-shrink: 0; }
.block-title-row { display: flex; align-items: center; gap: .45rem; }
.block-icon { color: #334155; flex-shrink: 0; }
.block-title { margin: 0; color: #0f172a; font-size: .95rem; font-weight: 800; }
.block-desc { margin: .2rem 0 0; color: #475569; font-size: .82rem; line-height: 1.45; }
.required { color: #dc2626; }

.choice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 12rem)); gap: .75rem; }
.choice-pill { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.75rem; padding: .55rem 1rem; border: 1.5px solid #cbd5e1; border-radius: .7rem; background: #fff; color: #1e293b; font-size: .9rem; font-weight: 750; cursor: pointer; transition: border-color .15s, background .15s; }
.choice-pill:hover { border-color: #93c5fd; }
.choice-pill--selected { border-color: #1d4ed8; background: #eff6ff; color: #1e3a8a; }
.choice-pill input { accent-color: #1d4ed8; width: 1rem; height: 1rem; }

.block-head { display: flex; align-items: flex-start; justify-content: space-between; gap: .85rem; flex-wrap: wrap; }
.block-head-main { display: flex; flex-direction: column; gap: .45rem; min-width: 0; flex: 1; }
.summary-row { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
.summary-count { font-size: .8rem; font-weight: 700; color: #334155; }
.summary-chip { display: inline-flex; align-items: center; padding: .18rem .55rem; border-radius: 999px; background: #f1f5f9; border: 1px solid #e2e8f0; color: #334155; font-size: .74rem; font-weight: 650; }
.sla-configured-badge { display: inline-flex; align-items: center; padding: .22rem .65rem; border-radius: 999px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: .75rem; font-weight: 700; }

.btn-toggle-section { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.5rem; padding: .45rem .85rem; border: 1px solid #cbd5e1; border-radius: .65rem; background: #f8fafc; color: #1e293b; font: inherit; font-size: .8rem; font-weight: 750; cursor: pointer; flex-shrink: 0; transition: background .15s, border-color .15s; }
.btn-toggle-section:hover { background: #f1f5f9; border-color: #94a3b8; }

.route-strip { display: flex; align-items: center; flex-wrap: wrap; gap: .35rem; margin-top: .75rem; padding-top: .75rem; border-top: 1px solid #f1f5f9; }
.route-strip-pill { display: inline-flex; align-items: center; padding: .22rem .55rem; border-radius: .45rem; background: #f8fafc; border: 1px solid #e2e8f0; color: #1e293b; font-size: .75rem; font-weight: 650; }
.route-strip-arrow { color: #94a3b8; flex-shrink: 0; }

.block-body { margin-top: .85rem; padding-top: .85rem; border-top: 1px solid #f1f5f9; }
.empty-box { padding: 1.1rem; border: 1px dashed #cbd5e1; border-radius: .65rem; background: #f8fafc; text-align: center; color: #475569; font-size: .82rem; }
.pecas-table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: .65rem; background: #fff; }
.pecas-table { width: 100%; border-collapse: collapse; min-width: 28rem; }
.pecas-table th { padding: .65rem .75rem; background: #f8fafc; color: #475569; font-size: .7rem; text-align: left; text-transform: uppercase; letter-spacing: .05em; }
.pecas-table td { padding: .6rem .75rem; border-top: 1px solid #f1f5f9; font-size: .84rem; color: #0f172a; }
.peca-num-badge { display: inline-grid; min-width: 2.3rem; place-items: center; border-radius: .35rem; padding: .18rem .4rem; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font: 750 .72rem ui-monospace, SFMono-Regular, monospace; }
.maquina-select { width: 100%; min-height: 2.6rem; border: 1px solid #cbd5e1; border-radius: .5rem; padding: .45rem .6rem; background: #fff; color: #0f172a; font: inherit; font-size: .84rem; }

.rota-list { display: flex; flex-direction: column; gap: .5rem; }
.rota-row { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; padding: .65rem .85rem; border: 1px solid #e2e8f0; border-radius: .65rem; background: #f8fafc; }
.rota-info { display: flex; align-items: center; gap: .6rem; min-width: 0; }
.rota-seq { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .76rem; font-weight: 800; color: #1d4ed8; }
.rota-nome { font-size: .85rem; font-weight: 700; color: #0f172a; }
.rota-sub { margin-left: .45rem; font-size: .74rem; color: #475569; font-weight: 600; }
.sla-field { display: inline-flex; align-items: center; gap: .35rem; font-size: .82rem; font-weight: 700; color: #334155; }
.sla-icon { color: #64748b; }
.sla-input { width: 4.5rem; min-height: 2.35rem; padding: .3rem .4rem; border: 1px solid #cbd5e1; border-radius: .45rem; background: #fff; text-align: center; font: inherit; font-size: .84rem; font-weight: 700; color: #0f172a; }

.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .75rem; margin-top: 1.35rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.75rem; border-radius: .65rem; padding: .6rem 1.1rem; font: inherit; font-size: .84rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .82rem; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .choice-grid { grid-template-columns: 1fr 1fr; }
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
}
</style>
