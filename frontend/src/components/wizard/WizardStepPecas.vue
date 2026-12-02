<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, Scissors, Search, Trash2 } from '@lucide/vue'
import type {
  CatalogoItem,
  FormModeloState,
  MaquinaOpcao,
  OrdemTeste,
  PecaSelecionada,
} from '../../composables/useWizardCriacaoTeste'

const props = defineProps<{
  selectedOrder: OrdemTeste
  formModelo: FormModeloState
  errorPecas: string
  errorCatalogo: string
  errorMaquinas: string
  caixaTeste: boolean | null
  catalogoPecas: CatalogoItem[]
  maquinasCorte: MaquinaOpcao[]
  pecasSelecionadas: PecaSelecionada[]
  podeCadastrarPecasLivres: boolean
  loadingCatalogo: boolean
  loadingMaquinas: boolean
  loadingPecas: boolean
}>()

const emit = defineEmits<{
  'update:caixaTeste': [value: boolean]
  'recarregar-catalogo': []
  'add-peca': [item: CatalogoItem]
  'remover-peca': [index: number]
  'update-setor-peca': [index: number, setorCorteOpcaoId: string]
  voltar: []
  avancar: []
}>()

const searchPecaText = ref('')
const showAutocomplete = ref(false)
const autocompleteIndex = ref(0)
const autocompleteContainerRef = ref<HTMLElement | null>(null)

const filteredCatalogo = computed(() => {
  const query = searchPecaText.value.trim().toLocaleLowerCase('pt-BR')
  const itens = !query
    ? props.catalogoPecas
    : props.catalogoPecas.filter(
        (item) =>
          item.numero.toLocaleLowerCase('pt-BR').includes(query) ||
          item.nome.toLocaleLowerCase('pt-BR').includes(query) ||
          (item.codigoOriginal || '').toLocaleLowerCase('pt-BR').includes(query),
      )
  return itens
    .filter((item) => !props.pecasSelecionadas.some((peca) => peca.catalogoPecaId === item.id))
    .slice(0, 15)
})

function selectPeca(item: CatalogoItem) {
  emit('add-peca', item)
  searchPecaText.value = ''
  showAutocomplete.value = false
  autocompleteIndex.value = 0
}

function navigateAutocomplete(direction: 1 | -1) {
  if (!filteredCatalogo.value.length) return
  showAutocomplete.value = true
  autocompleteIndex.value =
    (autocompleteIndex.value + direction + filteredCatalogo.value.length) % filteredCatalogo.value.length
}

function addHighlightedPiece() {
  const item = filteredCatalogo.value[autocompleteIndex.value]
  if (item) selectPeca(item)
}

function handleClickOutside(event: MouseEvent) {
  if (autocompleteContainerRef.value && !autocompleteContainerRef.value.contains(event.target as Node)) {
    showAutocomplete.value = false
  }
}

onMounted(() => document.addEventListener('click', handleClickOutside))
onUnmounted(() => document.removeEventListener('click', handleClickOutside))
</script>

<template>
  <section class="wiz-step-panel">
    <div class="wiz-panel-header">
      <p class="eyebrow">PASSO 3 · MODELAGEM · {{ selectedOrder.codigoBarras }}</p>
      <h1 class="wiz-panel-title">Peças e Caixa Teste</h1>
      <p class="wiz-panel-subtitle">{{ formModelo.nome }} · Código {{ formModelo.codigoProduto }} · {{ selectedOrder.planta?.nome || 'Planta selecionada' }}. Defina o sub-setor de corte de cada peça.</p>
    </div>
    <div v-if="errorPecas || errorCatalogo || errorMaquinas" class="wiz-error-banner" role="alert">
      <AlertCircle :size="16" /><span>{{ errorPecas || errorCatalogo || errorMaquinas }}</span>
    </div>

    <div class="form-group caixa-choice">
      <span class="form-label">Este modelo possui Caixa Teste? <span class="required">*</span></span>
      <div class="choice-row">
        <label>
          <input type="radio" :checked="caixaTeste === true" @change="$emit('update:caixaTeste', true)" /> Sim
        </label>
        <label>
          <input type="radio" :checked="caixaTeste === false" @change="$emit('update:caixaTeste', false)" /> Não
        </label>
      </div>
    </div>

    <div v-if="!podeCadastrarPecasLivres" class="pecas-locked-note" role="note">
      <AlertCircle :size="15" aria-hidden="true" />
      <span>Peças carregadas da Ficha Técnica oficial. Apenas usuários com permissão <strong>ADMINISTRAR_MODELOS</strong> podem adicionar ou remover peças manualmente.</span>
    </div>

    <div v-if="podeCadastrarPecasLivres" ref="autocompleteContainerRef" class="pecas-autocomplete-container">
      <label for="buscarPeca" class="form-label">Adicionar peça do catálogo</label>
      <div class="autocomplete-wrap">
        <Search :size="16" class="ac-icon" aria-hidden="true" />
        <input
          id="buscarPeca"
          v-model="searchPecaText"
          class="ac-input"
          type="search"
          autocomplete="off"
          placeholder="Buscar por número ou nome da peça..."
          aria-autocomplete="list"
          :aria-expanded="showAutocomplete"
          @focus="showAutocomplete = true"
          @input="showAutocomplete = true; autocompleteIndex = 0"
          @keydown.down.prevent="navigateAutocomplete(1)"
          @keydown.up.prevent="navigateAutocomplete(-1)"
          @keydown.enter.prevent="addHighlightedPiece"
          @keydown.esc="showAutocomplete = false"
        />
      </div>
      <div v-if="showAutocomplete" class="ac-dropdown" role="listbox">
        <div v-if="loadingCatalogo" class="ac-empty">Carregando catálogo...</div>
        <div v-else-if="errorCatalogo" class="ac-empty">
          {{ errorCatalogo }}
          <button type="button" class="link-button" @click="$emit('recarregar-catalogo')">Tentar novamente</button>
        </div>
        <div v-else-if="filteredCatalogo.length === 0" class="ac-empty">Nenhuma peça encontrada.</div>
        <button
          v-for="(item, index) in filteredCatalogo"
          v-else
          :key="item.id"
          type="button"
          role="option"
          :aria-selected="index === autocompleteIndex"
          class="ac-item"
          :class="{ highlighted: index === autocompleteIndex }"
          @mousedown.prevent="selectPeca(item)"
        >
          <span class="ac-badge">{{ item.numero }}</span>
          <span class="ac-name">{{ item.nome }}</span>
          <span v-if="item.codigoOriginal" class="ac-ref">Ref.: {{ item.codigoOriginal }}</span>
        </button>
      </div>
    </div>

    <div class="pecas-selected-list">
      <div class="pecas-list-header">
        <span class="pecas-list-title">Peças atribuídas ao modelo ({{ pecasSelecionadas.length }})</span>
        <span class="field-hint">Lectra e Ponte são obrigatórios</span>
      </div>
      <div v-if="pecasSelecionadas.length === 0" class="pecas-empty">
        <Scissors :size="26" />
        <p>Busque no catálogo e adicione as peças do modelo.</p>
      </div>
      <div v-else class="pecas-table-wrap">
        <table class="pecas-table">
          <thead>
            <tr>
              <th>Número</th>
              <th>Peça</th>
              <th>Sub-setor de corte</th>
              <th>Ação</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(peca, index) in pecasSelecionadas" :key="peca.catalogoPecaId">
              <td><span class="peca-num-badge">{{ peca.numero }}</span></td>
              <td><strong>{{ peca.nome }}</strong></td>
              <td>
                <select
                  :value="peca.setorCorteOpcaoId"
                  class="maquina-select"
                  :disabled="loadingMaquinas"
                  @change="$emit('update-setor-peca', index, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">Selecione...</option>
                  <option v-for="maquina in maquinasCorte" :key="maquina.id" :value="maquina.id">{{ maquina.label }}</option>
                </select>
              </td>
              <td>
                <button
                  v-if="podeCadastrarPecasLivres"
                  type="button"
                  class="btn-remove-peca"
                  :disabled="!!peca.id"
                  :title="peca.id ? 'Esta peça já está vinculada ao modelo' : 'Remover peça'"
                  @click="$emit('remover-peca', index)"
                >
                  <Trash2 :size="14" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="wiz-footer-actions">
      <button type="button" class="btn-secondary" @click="$emit('voltar')">
        <ArrowLeft :size="16" /> Voltar à fila
      </button>
      <button
        type="button"
        class="btn-primary"
        :disabled="loadingPecas || loadingCatalogo || loadingMaquinas"
        @click="$emit('avancar')"
      >
        <Loader2 v-if="loadingPecas" :size="16" class="wiz-spinner" />
        Salvar peças e avançar para rota
        <ArrowRight v-if="!loadingPecas" :size="16" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.wiz-panel-header { margin-bottom: 1.3rem; }
.wiz-panel-title { margin: .2rem 0 .35rem; color: #0f172a; font-size: 1.3rem; font-weight: 800; letter-spacing: -.035em; }
.wiz-panel-subtitle { margin: 0; max-width: 58rem; color: #64748b; font-size: .88rem; line-height: 1.55; }
.eyebrow { margin: 0; color: #1d4ed8; font-size: .65rem; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.form-group { display: flex; flex-direction: column; gap: .45rem; min-width: 0; }
.form-label { display: flex; align-items: center; gap: .35rem; color: #334155; font-size: .75rem; font-weight: 750; }
.required { color: #dc2626; }
.field-hint { color: #94a3b8; font-size: .7rem; line-height: 1.4; }
.link-button { border: 0; padding: 0; background: transparent; color: #1d4ed8; font: inherit; font-size: .7rem; font-weight: 700; cursor: pointer; }
.wiz-footer-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .65rem; margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
.btn-primary, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 2.55rem; border-radius: .65rem; padding: .6rem .9rem; font: inherit; font-size: .78rem; font-weight: 750; cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
.btn-primary { border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-secondary { border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.btn-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.btn-primary:disabled, .btn-secondary:disabled { opacity: .55; cursor: not-allowed; }
.wiz-error-banner { display: flex; align-items: flex-start; gap: .55rem; margin: 0 0 1rem; padding: .75rem .9rem; border: 1px solid #fecaca; border-radius: .65rem; background: #fef2f2; color: #b91c1c; font-size: .8rem; }
.caixa-choice { margin-bottom: 1.1rem; padding: .85rem 1rem; border: 1px solid #e2e8f0; border-radius: .75rem; background: #f8fafc; }
.pecas-locked-note { display: flex; align-items: center; gap: .5rem; margin-bottom: 1rem; padding: .7rem .9rem; border: 1px solid #cbd5e1; border-radius: .65rem; background: #f8fafc; color: #334155; font-size: .78rem; }
.choice-row { display: flex; gap: 1.2rem; }
.choice-row label { display: inline-flex; align-items: center; gap: .45rem; color: #334155; font-size: .82rem; font-weight: 700; cursor: pointer; }
.choice-row input { accent-color: #1d4ed8; }
.pecas-autocomplete-container { position: relative; z-index: 20; margin-bottom: 1.15rem; }
.autocomplete-wrap { position: relative; margin-top: .4rem; }
.ac-icon { position: absolute; left: .75rem; top: 50%; transform: translateY(-50%); color: #94a3b8; pointer-events: none; }
.ac-input { width: 100%; height: 2.7rem; border: 1px solid #cbd5e1; border-radius: .65rem; padding: .65rem .8rem .65rem 2.3rem; color: #0f172a; font: inherit; font-size: .84rem; outline: none; }
.ac-input:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.ac-dropdown { position: absolute; z-index: 100; top: calc(100% + .3rem); left: 0; right: 0; max-height: 19rem; overflow: auto; border: 1px solid #cbd5e1; border-radius: .7rem; background: #fff; box-shadow: 0 14px 34px rgba(15, 23, 42, .18); }
.ac-item { display: flex; align-items: center; gap: .7rem; width: 100%; min-height: 2.7rem; padding: .55rem .7rem; border: 0; border-bottom: 1px solid #f1f5f9; background: #fff; text-align: left; color: #1e293b; cursor: pointer; }
.ac-item:hover, .ac-item.highlighted { background: #eff6ff; }
.ac-empty { padding: .8rem; color: #64748b; font-size: .78rem; }
.ac-badge, .peca-num-badge { display: inline-grid; min-width: 2.25rem; place-items: center; border-radius: .35rem; padding: .18rem .35rem; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font: 750 .68rem ui-monospace, SFMono-Regular, monospace; }
.ac-name { flex: 1; font-size: .8rem; font-weight: 650; }
.ac-ref { color: #94a3b8; font-size: .68rem; }
.pecas-selected-list { margin-top: 1rem; padding: 1rem; border: 1px solid #e2e8f0; border-radius: .8rem; background: #f8fafc; }
.pecas-list-header { display: flex; justify-content: space-between; align-items: center; gap: .6rem; margin-bottom: .7rem; }
.pecas-list-title { color: #334155; font-size: .72rem; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
.pecas-empty { display: flex; align-items: center; justify-content: center; gap: .65rem; min-height: 6rem; border: 1px dashed #cbd5e1; border-radius: .6rem; color: #94a3b8; font-size: .8rem; text-align: center; }
.pecas-empty p { margin: .5rem; }
.pecas-table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: .65rem; background: #fff; }
.pecas-table { width: 100%; border-collapse: collapse; min-width: 35rem; }
.pecas-table th { padding: .65rem; background: #f8fafc; color: #64748b; font-size: .65rem; text-align: left; text-transform: uppercase; letter-spacing: .05em; }
.pecas-table td { padding: .6rem; border-top: 1px solid #f1f5f9; font-size: .78rem; }
.maquina-select { width: 100%; min-height: 2.25rem; border: 1px solid #cbd5e1; border-radius: .5rem; padding: .4rem .55rem; background: #fff; color: #334155; font: inherit; font-size: .75rem; }
.btn-remove-peca { display: grid; place-items: center; width: 2rem; height: 2rem; margin: auto; border: 0; border-radius: .5rem; background: transparent; color: #64748b; cursor: pointer; }
.btn-remove-peca:hover:not(:disabled) { background: #fee2e2; color: #b91c1c; }
.btn-remove-peca:disabled { opacity: .35; cursor: not-allowed; }
.wiz-spinner { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) {
  .wiz-footer-actions { align-items: stretch; }
  .wiz-footer-actions button { flex: 1 1 auto; }
}
</style>
