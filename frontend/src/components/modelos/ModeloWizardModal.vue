<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Layers,
  Loader2,
  Plus,
  Scissors,
  Search,
  Tag,
  Trash2,
  X,
} from '@lucide/vue'
import type {
  CatalogoItem,
  MaquinaOpcao,
  Marca,
  ModeloFormState,
  PecaSelecionada,
} from '../../composables/useGestaoModelos'

const props = defineProps<{
  showModal: boolean
  editingModeloId: string
  modalStep: number
  loadingCreate: boolean
  podeEditarCatalogo: boolean
  marcas: Marca[]
  form: ModeloFormState
  formErrors: Record<string, string>
  pecasSelecionadas: PecaSelecionada[]
  catalogoPecas: CatalogoItem[]
  filteredCatalogo: CatalogoItem[]
  loadingCatalogoPecas?: boolean
  maquinasCorte: MaquinaOpcao[]
  searchPecaText: string
  showAutocomplete: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modalStep', value: number): void
  (e: 'update:searchPecaText', value: string): void
  (e: 'update:showAutocomplete', value: boolean): void
  (e: 'update:form', value: ModeloFormState): void
  (e: 'close'): void
  (e: 'openBrandManager'): void
  (e: 'sanitizeCodigo', event: Event): void
  (e: 'advanceStep2'): void
  (e: 'searchCatalogoImmediate'): void
  (e: 'addPeca', item: CatalogoItem): void
  (e: 'vincularPeca', peca: PecaSelecionada, catalogoPecaId: string): void
  (e: 'removePeca', index: number): void
  (e: 'submit'): void
}>()

function updateFormField<K extends keyof ModeloFormState>(field: K, value: ModeloFormState[K]) {
  emit('update:form', { ...props.form, [field]: value })
}

const autocompleteRef = ref<HTMLElement | null>(null)

function handleClickOutside(e: MouseEvent) {
  if (autocompleteRef.value && !autocompleteRef.value.contains(e.target as Node)) {
    emit('update:showAutocomplete', false)
  }
}

onMounted(() => {
  document.addEventListener('click', handleClickOutside)
})

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="showModal"
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title-modelos"
        @click.self="emit('close')"
      >
        <div class="modal-panel modal-panel--wide">
          <div class="modal-header">
            <div class="modal-header-left">
              <div class="modal-icon-wrap" aria-hidden="true">
                <Layers :size="18" />
              </div>
              <div>
                <h2 id="modal-title-modelos" class="modal-title">
                  {{ editingModeloId ? `Editar peças — ${form.nome}` : 'Novo Modelo de Calçado' }}
                </h2>
                <div class="modal-step-badge">
                  <span v-if="!editingModeloId">Passo {{ modalStep }} de 2 — </span>
                  {{ editingModeloId ? 'Vinculação de Peças' : (modalStep === 1 ? 'Dados Gerais' : 'Vinculação de Peças') }}
                </div>
              </div>
            </div>
            <button
              id="btn-close-modal-modelos"
              type="button"
              class="modal-close"
              @click="emit('close')"
              aria-label="Fechar modal"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>

          <div v-if="modalStep === 1" class="modal-body">
            <p class="modal-description">
              Passo 1: Informe a marca, código, nome e a previsão da data de corte do modelo.
            </p>

            <div class="form-field">
              <div class="form-label-row">
                <label for="sel-marca" class="form-label">
                  Marca <span class="required-star" aria-hidden="true">*</span>
                </label>
                <button
                  id="btn-gerenciar-marcas"
                  v-if="podeEditarCatalogo"
                  type="button"
                  class="brand-manage-link"
                  @click="emit('openBrandManager')"
                >
                  <Tag :size="13" aria-hidden="true" />
                  <span>Gerenciar marcas</span>
                </button>
              </div>
              <div class="select-wrap">
                <select
                  id="sel-marca"
                  :value="form.marcaId"
                  class="form-select"
                  :class="{ 'form-select--error': formErrors.marcaId }"
                  @change="updateFormField('marcaId', ($event.target as HTMLSelectElement).value)"
                >
                  <option value="" disabled>
                    {{ marcas.length ? 'Selecione uma marca...' : 'Nenhuma marca ativa cadastrada' }}
                  </option>
                  <option v-for="m in marcas" :key="m.id" :value="m.id">{{ m.nome }}</option>
                </select>
                <ChevronDown :size="14" class="select-chevron" aria-hidden="true" />
              </div>
              <span v-if="formErrors.marcaId" class="form-error" role="alert">
                <AlertCircle :size="12" aria-hidden="true" />
                {{ formErrors.marcaId }}
              </span>
            </div>

            <div class="form-field">
              <label for="inp-codigo" class="form-label">
                Código do Produto <span class="required-star" aria-hidden="true">*</span>
              </label>
              <input
                id="inp-codigo"
                :value="form.codigoProduto"
                type="text"
                class="form-input"
                :class="{ 'form-input--error': formErrors.codigoProduto }"
                placeholder="Ex: 502698 ou RUN-01"
                maxlength="50"
                @input="emit('sanitizeCodigo', $event)"
              />
              <span v-if="formErrors.codigoProduto" class="form-error" role="alert">
                <AlertCircle :size="12" aria-hidden="true" />
                {{ formErrors.codigoProduto }}
              </span>
            </div>

            <div class="form-field">
              <label for="inp-nome" class="form-label">
                Nome do Modelo <span class="required-star" aria-hidden="true">*</span>
              </label>
              <input
                id="inp-nome"
                :value="form.nome"
                type="text"
                class="form-input"
                :class="{ 'form-input--error': formErrors.nome }"
                placeholder="Ex: AIR MAX EXCELLENCE"
                maxlength="150"
                @input="updateFormField('nome', ($event.target as HTMLInputElement).value)"
              />
              <span v-if="formErrors.nome" class="form-error" role="alert">
                <AlertCircle :size="12" aria-hidden="true" />
                {{ formErrors.nome }}
              </span>
            </div>

            <div class="form-field">
              <label for="inp-datacorte" class="form-label">
                Data de Corte (Previsão) <span class="optional-tag">opcional</span>
              </label>
              <input
                id="inp-datacorte"
                :value="form.dataCorte"
                type="date"
                class="form-input"
                @input="updateFormField('dataCorte', ($event.target as HTMLInputElement).value)"
              />
              <span class="field-hint">Previsão da data de corte para programação da OP.</span>
            </div>
          </div>

          <div v-else-if="modalStep === 2" class="modal-body">
            <p class="modal-description">
              {{ editingModeloId
                ? 'Atualize os vínculos das peças existentes ou adicione peças do catálogo, selecionando o sub-setor de corte de cada uma.'
                : 'Adicione as peças técnicas do catálogo a este modelo e selecione o sub-setor onde cada peça é cortada.' }}
            </p>

            <div class="pecas-ac-container" ref="autocompleteRef">
              <label class="form-label">Pesquisar Peça no Catálogo Global</label>
              <div class="ac-input-wrap">
                <Search :size="15" class="ac-icon" />
                <input
                  type="text"
                  :value="searchPecaText"
                  @input="emit('update:searchPecaText', ($event.target as HTMLInputElement).value); emit('update:showAutocomplete', true)"
                  @focus="emit('update:showAutocomplete', true)"
                  @keydown.enter.prevent="emit('searchCatalogoImmediate')"
                  placeholder="Buscar por número (ex: 026) ou nome (ex: GÁSPEA)..."
                  class="ac-input"
                />
              </div>

              <div
                v-if="showAutocomplete && (loadingCatalogoPecas || filteredCatalogo.length > 0 || searchPecaText.trim().length > 0)"
                class="ac-dropdown"
              >
                <div v-if="loadingCatalogoPecas" class="ac-status">
                  <Loader2 :size="14" class="spin-anim" aria-hidden="true" />
                  <span>Buscando peças no catálogo...</span>
                </div>
                <div v-else-if="searchPecaText.trim().length < 2 && filteredCatalogo.length === 0" class="ac-status">
                  <span>Digite ao menos 2 caracteres ou pressione Enter para buscar.</span>
                </div>
                <div v-else-if="filteredCatalogo.length === 0" class="ac-status">
                  <span>Nenhuma peça encontrada para "{{ searchPecaText.trim() }}".</span>
                </div>
                <template v-else>
                  <div
                    v-for="item in filteredCatalogo"
                    :key="item.id"
                    class="ac-item"
                    @mousedown.prevent="emit('addPeca', item)"
                  >
                    <span class="ac-badge">{{ item.numero }}</span>
                    <span class="ac-name">{{ item.nome }}</span>
                    <span v-if="item.codigoOriginal" class="ac-ref">Ref: {{ item.codigoOriginal }}</span>
                  </div>
                </template>
              </div>
            </div>

            <div class="pecas-list-block">
              <div class="pecas-list-title">Peças Atribuídas ao Modelo ({{ pecasSelecionadas.length }})</div>

              <div v-if="pecasSelecionadas.length === 0" class="pecas-empty">
                <Scissors :size="28" class="text-slate-400" />
                <span>Nenhuma peça vinculada ainda. Utilize o campo de busca acima.</span>
              </div>

              <div v-else class="pecas-table-wrap">
                <table class="pecas-table">
                  <thead>
                    <tr>
                      <th style="width: 70px; text-align: center;">Nº</th>
                      <th>Nome da Peça</th>
                      <th>Máquina de Corte</th>
                      <th style="width: 50px; text-align: center;">Remover</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(p, idx) in pecasSelecionadas" :key="p.pecaModeloId || p.catalogoPecaId || idx" class="peca-row">
                      <td style="text-align: center;">
                        <span v-if="p.catalogoPecaId" class="peca-badge">{{ p.numero }}</span>
                        <select
                          v-else
                          class="maquina-select"
                          :value="p.catalogoPecaId"
                          aria-label="Vincular peça existente ao catálogo"
                          @change="emit('vincularPeca', p, ($event.target as HTMLSelectElement).value)"
                        >
                          <option value="">Vincular ao catálogo…</option>
                          <option v-for="item in catalogoPecas" :key="item.id" :value="item.id">
                            {{ item.numero }} — {{ item.nome }}
                          </option>
                        </select>
                      </td>
                      <td>
                        <strong>{{ p.nome }}</strong>
                      </td>
                      <td>
                        <select v-model="p.setorCorteOpcaoId" class="maquina-select">
                          <option value="">Selecione o sub-setor de corte</option>
                          <option v-for="m in maquinasCorte" :key="m.id" :value="m.id">
                            {{ m.label }}
                          </option>
                        </select>
                      </td>
                      <td style="text-align: center;">
                        <button
                          type="button"
                          class="btn-del-peca"
                          @click="emit('removePeca', idx)"
                          :disabled="loadingCreate || Boolean(editingModeloId)"
                          title="Remover peça"
                        >
                          <Trash2 :size="14" />
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button
              v-if="modalStep === 1"
              id="btn-cancel-modelo"
              type="button"
              class="btn-outline"
              @click="emit('close')"
              :disabled="loadingCreate"
            >
              Cancelar
            </button>
            <button
              v-if="modalStep === 2 && !editingModeloId"
              type="button"
              class="btn-outline"
              @click="emit('update:modalStep', 1)"
              :disabled="loadingCreate"
            >
              <ArrowLeft :size="15" aria-hidden="true" />
              <span>Voltar aos Dados</span>
            </button>

            <button
              v-if="modalStep === 1"
              type="button"
              class="btn-primary"
              @click="emit('advanceStep2')"
            >
              <span>Avançar para Peças</span>
              <ArrowRight :size="15" aria-hidden="true" />
            </button>
            <button
              v-if="modalStep === 2"
              id="btn-confirm-modelo"
              type="button"
              class="btn-primary"
              @click="emit('submit')"
              :disabled="loadingCreate"
            >
              <Loader2 v-if="loadingCreate" :size="15" class="spin-anim" aria-hidden="true" />
              <Plus v-else :size="15" aria-hidden="true" />
              <span>{{ loadingCreate ? 'Salvando...' : (editingModeloId ? 'Salvar Peças' : 'Salvar Modelo') }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15,23,42,0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 1rem;
}
.modal-panel {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.875rem;
  width: 100%;
  max-width: 32rem;
  box-shadow: 0 20px 50px rgba(0,0,0,0.15);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.modal-panel--wide {
  max-width: 38rem;
}
.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.25rem 1.5rem;
  border-bottom: 1px solid #f1f5f9;
  flex-shrink: 0;
}
.modal-header-left { display: flex; align-items: center; gap: 0.75rem; }
.modal-icon-wrap {
  width: 2.25rem;
  height: 2.25rem;
  background: #2563eb;
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  flex-shrink: 0;
}
.modal-title { font-size: 1rem; font-weight: 800; color: #0f172a; margin: 0; letter-spacing: -0.02em; }
.modal-step-badge {
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 600;
  margin-top: 0.1rem;
}
.modal-step-badge span {
  font-weight: 800;
  color: #0f172a;
}
.modal-close {
  width: 2rem; height: 2rem;
  background: transparent;
  border: 1px solid #e2e8f0;
  border-radius: 0.375rem;
  color: #94a3b8;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: background 0.15s, color 0.15s;
}
.modal-close:hover { background: #f1f5f9; color: #0f172a; }
.modal-body { padding: 1.5rem; display: flex; flex-direction: column; gap: 1.125rem; max-height: 75vh; overflow-y: auto; }
.modal-description { font-size: 0.8125rem; color: #64748b; line-height: 1.5; margin: 0; }
.form-field { display: flex; flex-direction: column; gap: 0.375rem; }
.form-label { font-size: 0.8125rem; font-weight: 700; color: #334155; display: flex; align-items: center; gap: 0.25rem; }
.form-label-row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.brand-manage-link { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.15rem 0; border: 0; background: transparent; color: #334155; font: inherit; font-size: 0.72rem; font-weight: 700; cursor: pointer; }
.brand-manage-link:hover { color: #0f172a; text-decoration: underline; }
.required-star { color: #0f172a; font-weight: 900; }
.optional-tag { font-size: 0.7rem; font-weight: 500; color: #94a3b8; background: #f1f5f9; padding: 0.05rem 0.4rem; border-radius: 0.25rem; text-transform: uppercase; letter-spacing: 0.04em; }
.field-hint { font-size: 0.75rem; color: #64748b; margin-top: 0.15rem; }
.select-wrap { position: relative; }
.form-select, .form-input {
  width: 100%;
  padding: 0.5625rem 0.875rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  box-sizing: border-box;
}
.form-select { padding-right: 2.25rem; appearance: none; cursor: pointer; }
.form-select:focus, .form-input:focus { border-color: #1d4ed8; box-shadow: 0 0 0 3px rgba(29,78,216,0.18); }
.form-select--error, .form-input--error { border-color: #dc2626; }
.form-input::placeholder { color: #94a3b8; }
.select-chevron { position: absolute; right: 0.75rem; top: 50%; transform: translateY(-50%); color: #94a3b8; pointer-events: none; }
.form-error { display: flex; align-items: center; gap: 0.25rem; font-size: 0.75rem; font-weight: 600; color: #0f172a; }
.pecas-ac-container { position: relative; }
.ac-input-wrap { position: relative; }
.ac-icon { position: absolute; left: 0.75rem; top: 50%; transform: translateY(-50%); color: #94a3b8; }
.ac-input {
  width: 100%;
  padding: 0.5625rem 0.875rem 0.5625rem 2.25rem;
  font-size: 0.875rem;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
}
.ac-input:focus { border-color: #1d4ed8; box-shadow: 0 0 0 3px rgba(29,78,216,0.18); }
.ac-dropdown {
  position: absolute;
  top: 100%;
  left: 0; right: 0;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1);
  max-height: 14rem;
  overflow-y: auto;
  z-index: 30;
  margin-top: 0.25rem;
}
.ac-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.875rem;
  cursor: pointer;
  border-bottom: 1px solid #f1f5f9;
  font-size: 0.875rem;
}
.ac-item:hover { background: #f8fafc; }
.ac-status {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 0.875rem;
  font-size: 0.8125rem;
  color: #64748b;
}
.ac-badge {
  padding: 0.15rem 0.4rem;
  background: #eff6ff;
  color: #1d4ed8;
  border: 1px solid #bfdbfe;
  font-weight: 800;
  font-family: monospace;
  border-radius: 0.25rem;
  font-size: 0.75rem;
}
.ac-name { font-weight: 700; color: #0f172a; }
.ac-ref { margin-left: auto; font-size: 0.75rem; color: #64748b; font-family: monospace; }
.pecas-list-block {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 1rem;
}
.pecas-list-title {
  font-size: 0.75rem;
  font-weight: 800;
  text-transform: uppercase;
  color: #475569;
  margin-bottom: 0.625rem;
}
.pecas-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.375rem;
  padding: 1.5rem;
  color: #64748b;
  font-size: 0.8125rem;
  text-align: center;
}
.pecas-table-wrap {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.375rem;
  overflow: hidden;
}
.pecas-table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }
.pecas-table th {
  background: #f1f5f9;
  padding: 0.5rem 0.625rem;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  color: #475569;
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
}
.peca-row td { padding: 0.5rem 0.625rem; border-bottom: 1px solid #f1f5f9; }
.peca-badge {
  padding: 0.15rem 0.4rem;
  background: #eff6ff;
  color: #1d4ed8;
  border: 1px solid #bfdbfe;
  font-weight: 800;
  font-family: monospace;
  border-radius: 0.25rem;
  font-size: 0.7rem;
}
.maquina-select {
  width: 100%;
  padding: 0.25rem 0.375rem;
  font-size: 0.8125rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  background: #ffffff;
  color: #0f172a;
}
.btn-del-peca {
  border: none;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  padding: 0.25rem;
  border-radius: 0.25rem;
}
.btn-del-peca:hover { color: #0f172a; background: #e2e8f0; }
.modal-footer {
  display: flex;
  justify-content: space-between;
  gap: 0.625rem;
  padding: 1.125rem 1.5rem;
  border-top: 1px solid #f1f5f9;
  flex-shrink: 0;
  background: #f8fafc;
}
.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  font-size: 0.875rem;
  font-weight: 700;
  font-family: inherit;
  color: #fff;
  background: #2563eb;
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.2s, transform 0.15s;
  white-space: nowrap;
}
.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-primary:active:not(:disabled) { transform: translateY(0); }
.btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  color: #475569;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.btn-outline:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; }
.btn-outline:disabled { opacity: 0.55; cursor: not-allowed; }
.spin-anim { animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.modal-enter-active, .modal-leave-active { transition: opacity 0.2s ease; }
.modal-enter-active .modal-panel, .modal-leave-active .modal-panel { transition: transform 0.25s cubic-bezier(0.32,0.72,0,1), opacity 0.2s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
.modal-enter-from .modal-panel, .modal-leave-to .modal-panel { transform: translateY(1.5rem) scale(0.97); opacity: 0; }
</style>
