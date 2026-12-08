<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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
import {
  formatarValorSlaParaUnidade,
  inferirUnidadeSla,
  type SlaUnidade,
} from '../../utils/sla'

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

const emit = defineEmits<{
  'update:caixaTeste': [value: boolean]
  'update-setor-peca': [index: number, setorCorteOpcaoId: string]
  'update-sla-grupo': [setorIds: string[], valorRaw: string, unidade: SlaUnidade]
  voltar: []
  salvar: []
}>()

const pecasAberto = ref(false)
const rotaAberto = ref(false)
const unidadesPorGrupo = ref<Record<string, SlaUnidade>>({})

watch(
  () => props.selectedOrder.id,
  () => {
    pecasAberto.value = false
    rotaAberto.value = false
    unidadesPorGrupo.value = {}
  },
)

function getSlaMinGrupo(grupo: RotaModelagemGrupo): number {
  if (typeof grupo.slaAlvoMin === 'number' && grupo.slaAlvoMin > 0) {
    return grupo.slaAlvoMin
  }
  return grupo.slaHoras > 0 ? grupo.slaHoras * 60 : 0
}

watch(
  () => props.rotaAgrupadaModelagem,
  (grupos) => {
    const next: Record<string, SlaUnidade> = { ...unidadesPorGrupo.value }
    for (const grupo of grupos) {
      if (!next[grupo.key]) {
        next[grupo.key] = inferirUnidadeSla(getSlaMinGrupo(grupo)).unidade
      }
    }
    unidadesPorGrupo.value = next
  },
  { immediate: true },
)

function getUnidadeGrupo(grupo: RotaModelagemGrupo): SlaUnidade {
  return unidadesPorGrupo.value[grupo.key] ?? inferirUnidadeSla(getSlaMinGrupo(grupo)).unidade
}

function getValorExibidoGrupo(grupo: RotaModelagemGrupo): number {
  const unidade = getUnidadeGrupo(grupo)
  return formatarValorSlaParaUnidade(getSlaMinGrupo(grupo), unidade)
}

function onChangeUnidadeGrupo(grupo: RotaModelagemGrupo, novaUnidade: SlaUnidade) {
  unidadesPorGrupo.value = { ...unidadesPorGrupo.value, [grupo.key]: novaUnidade }
  const novoValor = formatarValorSlaParaUnidade(getSlaMinGrupo(grupo), novaUnidade)
  emit('update-sla-grupo', grupo.setorIds, String(novoValor), novaUnidade)
}

const pecasPendentesCount = computed(
  () => props.pecasSelecionadas.filter((p) => !p.setorCorteOpcaoId).length,
)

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

const resumoPecasLinha = computed(() => {
  const total = props.pecasSelecionadas.length
  const base = `${total} ${total === 1 ? 'peça' : 'peças'}`
  const pendentes = pecasPendentesCount.value
  if (pendentes > 0) {
    return `${base} · ${pendentes} ${pendentes === 1 ? 'pendente' : 'pendentes'}`
  }
  if (resumoSubsetoresCalculado.value.length > 0) {
    const detalhes = resumoSubsetoresCalculado.value
      .map((item) => `${item.label} (${item.count})`)
      .join(' · ')
    return `${base} · ${detalhes}`
  }
  return base
})

const temposConfigurados = computed(
  () =>
    Boolean(props.slasConfiguradosNaImportacao) ||
    (props.rotaAgrupadaModelagem.length > 0 &&
      props.rotaAgrupadaModelagem.every((grupo) => getSlaMinGrupo(grupo) > 0)),
)

const podeLiberar = computed(
  () =>
    !props.loadingModelagem &&
    !props.loadingDetalhesModelagem &&
    !props.loadingMaquinas &&
    props.pecasSelecionadas.length > 0 &&
    pecasPendentesCount.value === 0,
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
      <!-- Bloco 1: Caixa Teste -->
      <section class="block-card" aria-labelledby="caixa-teste-heading">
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
          <label class="choice-option" :class="{ 'choice-option--selected': caixaTeste === true }">
            <input
              type="radio"
              name="caixa-teste-modelagem"
              :checked="caixaTeste === true"
              :disabled="loadingModelagem"
              @change="$emit('update:caixaTeste', true)"
            />
            <span>Sim</span>
          </label>
          <label class="choice-option" :class="{ 'choice-option--selected': caixaTeste === false }">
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

      <!-- Bloco 2: Máquina de corte das peças (RECOLHIDO por padrão) -->
      <section class="block-card" aria-labelledby="corte-pecas-heading">
        <div class="block-head">
          <div class="block-head-main">
            <div class="block-title-row">
              <Scissors :size="16" class="block-icon" aria-hidden="true" />
              <h2 id="corte-pecas-heading" class="block-title">Máquina de corte das peças</h2>
            </div>
            <p class="summary-meta" :class="{ 'summary-meta--pending': pecasPendentesCount > 0 }">
              {{ resumoPecasLinha }}
            </p>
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
                  <td><span class="peca-num-code">{{ peca.numero }}</span></td>
                  <td><strong>{{ peca.nome }}</strong></td>
                  <td>
                    <select
                      :value="peca.setorCorteOpcaoId"
                      class="maquina-select"
                      :class="{ 'maquina-select--empty': !peca.setorCorteOpcaoId }"
                      :aria-label="`Sub-setor de corte da peça ${peca.nome}`"
                      :disabled="loadingMaquinas || loadingModelagem"
                      @change="$emit('update-setor-peca', index, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="">Selecione a máquina...</option>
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

      <!-- Bloco 3: Rota e tempos por etapa (RECOLHIDO por padrão) -->
      <section class="block-card" aria-labelledby="rota-tempos-heading">
        <div class="block-head">
          <div class="block-head-main">
            <div class="block-title-row">
              <Route :size="16" class="block-icon" aria-hidden="true" />
              <h2 id="rota-tempos-heading" class="block-title">
                Rota e tempos por etapa ({{ rotaAgrupadaModelagem.length }} etapas)
              </h2>
            </div>
            <p v-if="temposConfigurados" class="summary-meta">
              Tempos configurados — abra se precisar ajustar
            </p>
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
            <span class="route-strip-item">{{ grupo.label }}</span>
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
              <div class="sla-field">
                <Clock :size="14" class="sla-icon" aria-hidden="true" />
                <input
                  type="number"
                  min="1"
                  :max="getUnidadeGrupo(grupo) === 'h' ? 168 : 10080"
                  step="1"
                  inputmode="numeric"
                  class="sla-input"
                  :value="getValorExibidoGrupo(grupo)"
                  :disabled="loadingModelagem"
                  :aria-label="`SLA para ${grupo.label}`"
                  @input="
                    $emit(
                      'update-sla-grupo',
                      grupo.setorIds,
                      ($event.target as HTMLInputElement).value,
                      getUnidadeGrupo(grupo),
                    )
                  "
                />
                <select
                  :value="getUnidadeGrupo(grupo)"
                  class="sla-unit-select"
                  :disabled="loadingModelagem"
                  :aria-label="`Unidade de SLA para ${grupo.label}`"
                  @change="onChangeUnidadeGrupo(grupo, ($event.target as HTMLSelectElement).value as SlaUnidade)"
                >
                  <option value="h">h</option>
                  <option value="min">min</option>
                </select>
              </div>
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
        :disabled="!podeLiberar"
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
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.25rem; font-weight: 700; letter-spacing: -.02em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .85rem; line-height: 1.5; }
.eyebrow { margin: 0; color: #64748b; font-size: .7rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.loading-box { display: flex; align-items: center; justify-content: center; gap: .75rem; min-height: 10rem; color: #64748b; font-size: .85rem; }
.blocks-stack { display: flex; flex-direction: column; gap: .85rem; }

.block-card { padding: 1rem 1.15rem; border: 1px solid #e2e8f0; border-radius: .5rem; background: #fff; }

.caixa-top { display: flex; align-items: flex-start; gap: .75rem; margin-bottom: .85rem; }
.caixa-icon { width: 2.1rem; height: 2.1rem; border-radius: .45rem; background: #f1f5f9; border: 1px solid #e2e8f0; color: #334155; display: grid; place-items: center; flex-shrink: 0; }
.block-title-row { display: flex; align-items: center; gap: .45rem; }
.block-icon { color: #475569; flex-shrink: 0; }
.block-title { margin: 0; color: #0f172a; font-size: .92rem; font-weight: 700; }
.block-desc { margin: .15rem 0 0; color: #64748b; font-size: .82rem; line-height: 1.4; }
.required { color: #dc2626; }

.choice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 12rem)); gap: .65rem; }
.choice-option { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.6rem; padding: .5rem .9rem; border: 1px solid #cbd5e1; border-radius: .45rem; background: #fff; color: #1e293b; font-size: .88rem; font-weight: 600; cursor: pointer; transition: border-color .15s, background .15s; }
.choice-option:hover { border-color: #94a3b8; background: #f8fafc; }
.choice-option--selected { border-color: #0f172a; background: #f8fafc; color: #0f172a; }
.choice-option input { accent-color: #0f172a; width: 1rem; height: 1rem; }

.block-head { display: flex; align-items: center; justify-content: space-between; gap: .85rem; flex-wrap: wrap; }
.block-head-main { display: flex; flex-direction: column; gap: .25rem; min-width: 0; flex: 1; }
.summary-meta { margin: 0; font-size: .8rem; color: #64748b; font-weight: 500; }
.summary-meta--pending { color: #334155; font-weight: 600; }

.btn-toggle-section { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.3rem; padding: .4rem .8rem; border: 1px solid #cbd5e1; border-radius: .45rem; background: #fff; color: #1e293b; font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; flex-shrink: 0; transition: background .15s, border-color .15s; }
.btn-toggle-section:hover { background: #f8fafc; border-color: #94a3b8; }

.route-strip { display: flex; align-items: center; flex-wrap: wrap; gap: .35rem; margin-top: .75rem; padding-top: .7rem; border-top: 1px solid #f1f5f9; }
.route-strip-item { display: inline-flex; align-items: center; padding: .2rem .5rem; border-radius: .35rem; background: #f8fafc; border: 1px solid #e2e8f0; color: #334155; font-size: .75rem; font-weight: 600; }
.route-strip-arrow { color: #94a3b8; flex-shrink: 0; }

.block-body { margin-top: .85rem; padding-top: .85rem; border-top: 1px solid #f1f5f9; }
.empty-box { padding: 1rem; border: 1px dashed #cbd5e1; border-radius: .45rem; background: #f8fafc; text-align: center; color: #64748b; font-size: .82rem; }
.pecas-table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: .45rem; background: #fff; }
.pecas-table { width: 100%; border-collapse: collapse; min-width: 28rem; }
.pecas-table th { padding: .6rem .75rem; background: #f8fafc; color: #64748b; font-size: .7rem; font-weight: 600; text-align: left; text-transform: uppercase; letter-spacing: .05em; }
.pecas-table td { padding: .55rem .75rem; border-top: 1px solid #f1f5f9; font-size: .84rem; color: #0f172a; }
.peca-num-code { display: inline-grid; min-width: 2.3rem; place-items: center; border-radius: .3rem; padding: .15rem .4rem; background: #f8fafc; color: #334155; border: 1px solid #e2e8f0; font: 600 .74rem ui-monospace, SFMono-Regular, monospace; }
.maquina-select { width: 100%; min-height: 2.5rem; border: 1px solid #cbd5e1; border-radius: .4rem; padding: .4rem .6rem; background: #fff; color: #0f172a; font: inherit; font-size: .84rem; }
.maquina-select--empty { border-color: #94a3b8; color: #475569; }

.rota-list { display: flex; flex-direction: column; gap: .45rem; }
.rota-row { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; padding: .6rem .85rem; border: 1px solid #e2e8f0; border-radius: .45rem; background: #f8fafc; }
.rota-info { display: flex; align-items: center; gap: .6rem; min-width: 0; }
.rota-seq { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .75rem; font-weight: 700; color: #64748b; }
.rota-nome { font-size: .84rem; font-weight: 600; color: #0f172a; }
.rota-sub { margin-left: .45rem; font-size: .74rem; color: #64748b; font-weight: 500; }
.sla-field { display: inline-flex; align-items: center; gap: .35rem; font-size: .82rem; font-weight: 600; color: #334155; }
.sla-icon { color: #64748b; }
.sla-input { width: 4.5rem; min-height: 2.25rem; padding: .25rem .4rem; border: 1px solid #cbd5e1; border-radius: .4rem; background: #fff; text-align: center; font: inherit; font-size: .84rem; font-weight: 600; color: #0f172a; }
.sla-unit-select { min-height: 2.25rem; padding: .25rem .45rem; border: 1px solid #cbd5e1; border-radius: .4rem; background: #fff; color: #334155; font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; }

.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .75rem; margin-top: 1.35rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.65rem; border-radius: .45rem; padding: .55rem 1.05rem; font: inherit; font-size: .84rem; font-weight: 600; cursor: pointer; transition: background .15s, border-color .15s; }
.btn-primary { border: 1px solid #2563eb; background: #2563eb; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; }
.btn-secondary { border: 1px solid #e2e8f0; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .5; cursor: not-allowed; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .45rem; background: #fef2f2; color: #b91c1c; font-size: .82rem; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .choice-grid { grid-template-columns: 1fr 1fr; }
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
}
</style>
