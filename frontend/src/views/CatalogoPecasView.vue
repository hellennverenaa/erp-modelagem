import { devError } from '../utils/devLog'
<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue'
import {
  Plus,
  RefreshCw,
  X,
  Loader2,
  CheckCircle2,
  XCircle,
  Package,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Archive,
} from '@lucide/vue'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import { useConfirmModal } from '../composables/useConfirmModal'
import PageHeader from '../components/ui/PageHeader.vue'
import FilterBar from '../components/ui/FilterBar.vue'

interface CatalogoPeca {
  id: string
  numero: string
  nome: string
  codigoOriginal: string | null
  descricao: string | null
  ativo: boolean
  createdAt?: string
  updatedAt?: string
}

interface Toast {
  id: number
  type: 'success' | 'error'
  message: string
}

const pecas = ref<CatalogoPeca[]>([])
const loading = ref(true)
const loadingSave = ref(false)
const showModal = ref(false)
const editingPeca = ref<CatalogoPeca | null>(null)
const searchQuery = ref('')
const toasts = ref<Toast[]>([])
let toastCounter = 0

const { confirm } = useConfirmModal()

// ─── Paginação, Busca e Virtualização ───────────────────────────
const currentPage = ref(1)
const pageSize = ref(25)
const totalItems = ref(0)
const totalPages = ref(1)
let searchAbortController: AbortController | null = null

const ROW_HEIGHT = 48
const OVERSCAN = 8
const tableOuterRef = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(600)

const startIndex = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN)
)
const visibleCount = computed(() =>
  Math.ceil(viewportHeight.value / ROW_HEIGHT) + OVERSCAN * 2
)
const endIndex = computed(() =>
  Math.min(pecas.value.length, startIndex.value + visibleCount.value)
)
const visiblePecas = computed(() =>
  pecas.value.slice(startIndex.value, endIndex.value)
)
const topSpacerHeight = computed(() => startIndex.value * ROW_HEIGHT)
const bottomSpacerHeight = computed(() =>
  Math.max(0, (pecas.value.length - endIndex.value) * ROW_HEIGHT)
)

function resetScroll() {
  scrollTop.value = 0
  if (tableOuterRef.value) {
    tableOuterRef.value.scrollTop = 0
  }
}

function onTableScroll(e: Event) {
  const el = e.target as HTMLElement | null
  if (!el) return
  scrollTop.value = el.scrollTop
  if (el.clientHeight > 0) {
    viewportHeight.value = el.clientHeight
  }
}

const form = ref({
  numero: '',
  nome: '',
  codigoOriginal: '',
  descricao: ''
})
const formErrors = ref<Record<string, string>>({})

function addToast(type: 'success' | 'error', message: string) {
  const id = ++toastCounter
  toasts.value.push({ id, type, message })
  setTimeout(() => {
    toasts.value = toasts.value.filter(t => t.id !== id)
  }, 4000)
}

async function fetchPecas() {
  searchAbortController?.abort()
  const controller = new AbortController()
  searchAbortController = controller

  loading.value = true
  try {
    const q = searchQuery.value.trim()
    const { data, headers } = await api.get('/catalogo-pecas', {
      params: {
        page: currentPage.value,
        limit: pageSize.value,
        ...(q ? { q } : {})
      },
      signal: controller.signal
    })

    if (data && typeof data === 'object' && Array.isArray(data.data)) {
      pecas.value = data.data
      totalItems.value = data.total || 0
      totalPages.value = data.totalPages || 1
      currentPage.value = data.page || 1
    } else {
      pecas.value = Array.isArray(data) ? data : []
      const headerTotal = headers['x-total-count']
      totalItems.value = headerTotal ? Number(headerTotal) : pecas.value.length
      totalPages.value = Math.max(1, Math.ceil(totalItems.value / pageSize.value))
    }
    resetScroll()
  } catch (err: any) {
    if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
      return
    }
    devError('[CatalogoPecasView] Erro ao carregar peças:', err)
    addToast('error', 'Erro ao carregar catálogo de peças.')
  } finally {
    if (searchAbortController === controller) {
      loading.value = false
    }
  }
}

function onSearchImmediate() {
  currentPage.value = 1
  resetScroll()
  void fetchPecas()
}

function clearSearch() {
  searchQuery.value = ''
  currentPage.value = 1
  resetScroll()
  void fetchPecas()
}

function goToPage(p: number) {
  if (p < 1 || p > totalPages.value || p === currentPage.value) return
  currentPage.value = p
  resetScroll()
  void fetchPecas()
}

function onPageSizeChange(e: Event) {
  const target = e.target as HTMLSelectElement
  const parsed = Number(target.value) || 25
  pageSize.value = Math.min(200, Math.max(1, parsed))
  currentPage.value = 1
  resetScroll()
  void fetchPecas()
}

const podeEditarCatalogo = computed(() => authStore.hasPermission('EDITAR_TELA_CATALOGO_PECAS'))

const isEditing = computed(() => editingPeca.value !== null)
const canModify = computed(() => podeEditarCatalogo.value)

function openModal() {
  editingPeca.value = null
  form.value = { numero: '', nome: '', codigoOriginal: '', descricao: '' }
  formErrors.value = {}
  showModal.value = true
}

function openEditModal(peca: CatalogoPeca) {
  editingPeca.value = peca
  form.value = {
    numero: peca.numero || '',
    nome: peca.nome || '',
    codigoOriginal: peca.codigoOriginal || '',
    descricao: peca.descricao || '',
  }
  formErrors.value = {}
  showModal.value = true
}

function closeModal() {
  if (loadingSave.value) return
  showModal.value = false
  editingPeca.value = null
}

async function handleSavePeca() {
  if (loadingSave.value || !canModify.value) return
  formErrors.value = {}

  if (!form.value.numero.trim()) {
    formErrors.value.numero = 'Informe o número da peça (ex: 026).'
  }
  if (!form.value.nome.trim()) {
    formErrors.value.nome = 'Informe o nome da peça (ex: GÁSPEA).'
  }

  if (Object.keys(formErrors.value).length > 0) return

  loadingSave.value = true
  try {
    const payload = {
      numero: form.value.numero.trim(),
      nome: form.value.nome.trim().toUpperCase(),
      codigoOriginal: form.value.codigoOriginal.trim() || null,
      descricao: form.value.descricao.trim() || null,
    }

    if (editingPeca.value) {
      await api.put(`/catalogo-pecas/${editingPeca.value.id}`, payload)
      addToast('success', 'Peça atualizada com sucesso no catálogo.')
    } else {
      await api.post('/catalogo-pecas', payload)
      addToast('success', 'Peça cadastrada com sucesso no catálogo.')
    }

    showModal.value = false
    editingPeca.value = null
    await fetchPecas()
  } catch (err: any) {
    devError('[CatalogoPecasView] Erro ao salvar peça:', err)
    const code = err?.response?.data?.code
    const msg = err?.response?.data?.error || 'Erro ao salvar peça.'
    if (code === 'PECA_CATALOGO_DUPLICATE_NUMERO') {
      formErrors.value.numero = msg
    } else {
      addToast('error', msg)
    }
  } finally {
    loadingSave.value = false
  }
}

async function handleInativarPeca() {
  const target = editingPeca.value
  if (!target || loadingSave.value || !canModify.value) return

  const confirmed = await confirm({
    title: 'Inativar peça do catálogo',
    message: `Deseja inativar a peça "${target.numero} - ${target.nome}"? Ela deixará de aparecer nas buscas para novos modelos.`,
    confirmLabel: 'Inativar',
    cancelLabel: 'Cancelar',
  })
  if (!confirmed) return

  loadingSave.value = true
  try {
    await api.delete(`/catalogo-pecas/${target.id}`)
    addToast('success', `Peça "${target.numero} - ${target.nome}" inativada com sucesso.`)
    showModal.value = false
    editingPeca.value = null
    await fetchPecas()
  } catch (err: any) {
    devError('[CatalogoPecasView] Erro ao inativar peça:', err)
    const msg = err?.response?.data?.error || 'Erro ao inativar peça.'
    addToast('error', msg)
  } finally {
    loadingSave.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && showModal.value && !loadingSave.value) {
    event.preventDefault()
    closeModal()
  }
}

watch(
  showModal,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)

onMounted(() => {
  fetchPecas()
})

onUnmounted(() => {
  searchAbortController?.abort()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})
</script>

<template>
  <div class="cat-root">
    <!-- Toasts -->
    <Teleport to="body">
      <div class="toast-stack" aria-live="polite">
        <TransitionGroup name="toast">
          <div
            v-for="toast in toasts"
            :key="toast.id"
            class="toast"
            :class="toast.type === 'success' ? 'toast--success' : 'toast--error'"
            role="alert"
          >
            <CheckCircle2 v-if="toast.type === 'success'" :size="16" class="toast-icon" aria-hidden="true" />
            <XCircle v-else :size="16" class="toast-icon" aria-hidden="true" />
            <span class="toast-msg">{{ toast.message }}</span>
          </div>
        </TransitionGroup>
      </div>
    </Teleport>

    <!-- Header -->
    <PageHeader
      title="Catálogo Técnico de Peças"
      subtitle="Cadastre e gerencie a lista mestra de peças padronizadas para corte e modelagem."
      :breadcrumbs="[{ label: 'Modelagem' }, { label: 'Catálogo de Peças' }]"
    >
      <template #actions>
        <button
          type="button"
          class="btn-ghost"
          :disabled="loading"
          @click="fetchPecas"
          aria-label="Recarregar catálogo"
        >
          <RefreshCw :size="15" :class="{ 'spin-anim': loading }" aria-hidden="true" />
        </button>
        <button
          type="button"
          v-if="podeEditarCatalogo"
          class="btn-primary"
          @click="openModal"
        >
          <Plus :size="16" aria-hidden="true" />
          <span>Nova Peça Técnica</span>
        </button>
      </template>
    </PageHeader>

    <!-- Toolbar -->
    <FilterBar
      v-model="searchQuery"
      placeholder="Buscar por número (ex: 026), nome (ex: GÁSPEA) ou código..."
      aria-label="Buscar peças no catálogo"
      :debounce-ms="400"
      :min-chars="3"
      @search="onSearchImmediate"
      @clear="clearSearch"
    />

    <!-- Tabela -->
    <div class="table-card">
      <div v-if="loading" class="table-loading">
        <div v-for="i in 5" :key="i" class="skeleton-row">
          <div class="skel skel--short"></div>
          <div class="skel skel--mid"></div>
          <div class="skel skel--mid"></div>
        </div>
      </div>

      <div v-else-if="pecas.length === 0" class="table-empty">
        <Package :size="40" class="empty-icon" aria-hidden="true" />
        <p class="empty-title">Nenhuma peça encontrada</p>
        <p class="empty-sub">
          {{ searchQuery ? 'Nenhum resultado para a pesquisa informada.' : 'Cadastre peças técnicas no catálogo para uso no fluxo de corte.' }}
        </p>
      </div>

      <div v-else ref="tableOuterRef" class="table-outer" @scroll="onTableScroll">
        <table class="cat-table">
          <thead>
            <tr>
              <th scope="col" style="width: 100px; text-align: center;">Número</th>
              <th scope="col">Nome da Peça Técnica</th>
              <th scope="col">Código Original / Referência</th>
              <th scope="col">Descrição / Observações</th>
              <th scope="col" class="w-10"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="topSpacerHeight > 0" class="virtual-spacer" aria-hidden="true">
              <td colspan="5" :style="{ height: `${topSpacerHeight}px`, padding: 0, border: 0 }"></td>
            </tr>
            <tr
              v-for="peca in visiblePecas"
              :key="peca.id"
              class="cat-row cat-row--clickable cursor-pointer hover:bg-slate-50 transition-colors"
              tabindex="0"
              role="button"
              :aria-label="`Gerenciar peça ${peca.numero} - ${peca.nome}`"
              @click="openEditModal(peca)"
              @keydown.enter.prevent="openEditModal(peca)"
              @keydown.space.prevent="openEditModal(peca)"
            >
              <td style="text-align: center;">
                <span class="peca-numero font-medium text-slate-700 tabular-nums">{{ peca.numero }}</span>
              </td>
              <td>
                <strong class="peca-nome">{{ peca.nome }}</strong>
              </td>
              <td class="code-cell">
                {{ peca.codigoOriginal || '—' }}
              </td>
              <td class="desc-cell">
                {{ peca.descricao || '—' }}
              </td>
              <td class="text-right">
                <ChevronRight :size="16" class="row-chevron" aria-hidden="true" />
              </td>
            </tr>
            <tr v-if="bottomSpacerHeight > 0" class="virtual-spacer" aria-hidden="true">
              <td colspan="5" :style="{ height: `${bottomSpacerHeight}px`, padding: 0, border: 0 }"></td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Rodapé com Paginação -->
      <div v-if="!loading && pecas.length > 0" class="table-footer-pagination">
        <div class="pagination-info">
          <span>Mostrando {{ ((currentPage - 1) * pageSize) + 1 }}–{{ Math.min(currentPage * pageSize, totalItems) }} de {{ totalItems }} peça{{ totalItems !== 1 ? 's' : '' }}</span>
          <div class="page-size-selector">
            <label for="sel-page-size">Exibir:</label>
            <select id="sel-page-size" :value="pageSize" @change="onPageSizeChange">
              <option :value="25">25</option>
              <option :value="50">50</option>
              <option :value="100">100</option>
              <option :value="200">200</option>
            </select>
          </div>
        </div>
        <div class="pagination-controls">
          <button
            type="button"
            class="pagination-btn"
            :disabled="currentPage <= 1 || loading"
            @click="goToPage(currentPage - 1)"
            aria-label="Página anterior"
          >
            <ChevronLeft :size="15" />
            <span>Anterior</span>
          </button>
          <span class="pagination-pages">
            Página {{ currentPage }} de {{ totalPages }}
          </span>
          <button
            type="button"
            class="pagination-btn"
            :disabled="currentPage >= totalPages || loading"
            @click="goToPage(currentPage + 1)"
            aria-label="Próxima página"
          >
            <span>Próxima</span>
            <ChevronRight :size="15" />
          </button>
        </div>
      </div>
    </div>

    <!-- Modal Criar / Gerenciar Peça -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="showModal"
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title-pecas"
          @click.self="closeModal"
        >
          <div class="modal-panel">
            <div class="modal-header">
              <div class="modal-header-left">
                <div class="modal-icon-wrap" aria-hidden="true">
                  <Pencil v-if="isEditing" :size="16" />
                  <Plus v-else :size="18" />
                </div>
                <div>
                  <h2 id="modal-title-pecas" class="modal-title">
                    {{ isEditing ? 'Gerenciar Peça Técnica' : 'Nova Peça no Catálogo' }}
                  </h2>
                  <p v-if="isEditing && editingPeca" class="modal-subtitle">
                    Código {{ editingPeca.numero }} · {{ editingPeca.nome }}
                  </p>
                </div>
              </div>
              <button
                type="button"
                class="modal-close"
                :disabled="loadingSave"
                @click="closeModal"
                aria-label="Fechar modal"
              >
                <X :size="16" aria-hidden="true" />
              </button>
            </div>

            <form @submit.prevent="handleSavePeca">
              <div class="modal-body">
                <!-- Número -->
                <div class="form-field">
                  <label for="txt-numero" class="form-label">
                    Número Identificador <span class="required-star">*</span>
                  </label>
                  <input
                    id="txt-numero"
                    v-model="form.numero"
                    type="text"
                    class="form-input"
                    :class="{ 'form-input--error': formErrors.numero }"
                    placeholder="Ex: 026, 620"
                    :disabled="loadingSave || !canModify"
                  />
                  <span v-if="formErrors.numero" class="form-error" role="alert">
                    <AlertCircle :size="12" aria-hidden="true" />
                    {{ formErrors.numero }}
                  </span>
                </div>

                <!-- Nome -->
                <div class="form-field">
                  <label for="txt-nome" class="form-label">
                    Nome da Peça Técnica <span class="required-star">*</span>
                  </label>
                  <input
                    id="txt-nome"
                    v-model="form.nome"
                    type="text"
                    class="form-input"
                    :class="{ 'form-input--error': formErrors.nome }"
                    placeholder="Ex: GÁSPEA, BIQUEIRA, VISTA"
                    :disabled="loadingSave || !canModify"
                  />
                  <span v-if="formErrors.nome" class="form-error" role="alert">
                    <AlertCircle :size="12" aria-hidden="true" />
                    {{ formErrors.nome }}
                  </span>
                </div>

                <!-- Código Original -->
                <div class="form-field">
                  <label for="txt-codigo" class="form-label">
                    Código Original / Referência <span class="optional-tag">opcional</span>
                  </label>
                  <input
                    id="txt-codigo"
                    v-model="form.codigoOriginal"
                    type="text"
                    class="form-input"
                    placeholder="Ex: 026_GAS-1"
                    :disabled="loadingSave || !canModify"
                  />
                </div>

                <!-- Descrição -->
                <div class="form-field">
                  <label for="txt-desc" class="form-label">
                    Descrição / Notas <span class="optional-tag">opcional</span>
                  </label>
                  <textarea
                    id="txt-desc"
                    v-model="form.descricao"
                    class="form-textarea"
                    placeholder="Observações técnicas sobre o corte ou material desta peça..."
                    rows="3"
                    :disabled="loadingSave || !canModify"
                  ></textarea>
                </div>
              </div>

              <div class="modal-footer modal-footer--split">
                <button
                  v-if="isEditing && canModify"
                  type="button"
                  class="btn-danger-outline"
                  :disabled="loadingSave"
                  @click="handleInativarPeca"
                >
                  <Archive :size="14" aria-hidden="true" />
                  <span>Inativar Peça</span>
                </button>
                <div class="modal-footer-right">
                  <button
                    type="button"
                    class="btn-outline"
                    @click="closeModal"
                    :disabled="loadingSave"
                  >
                    {{ canModify ? 'Cancelar' : 'Fechar' }}
                  </button>
                  <button
                    v-if="canModify"
                    type="submit"
                    class="btn-primary"
                    :disabled="loadingSave"
                  >
                    <Loader2 v-if="loadingSave" :size="15" class="spin-anim" aria-hidden="true" />
                    <Plus v-else-if="!isEditing" :size="15" aria-hidden="true" />
                    <span>
                      {{ loadingSave
                        ? (isEditing ? 'Salvando...' : 'Cadastrando...')
                        : (isEditing ? 'Salvar Alterações' : 'Cadastrar Peça') }}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.cat-root {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
}

.cat-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.cat-header-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.page-icon-wrap {
  width: 2.5rem;
  height: 2.5rem;
  background: #1d4ed8;
  color: #ffffff;
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
}
.cat-title {
  font-size: 1.25rem;
  font-weight: 800;
  color: #0f172a;
  margin: 0;
}
.cat-subtitle {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0.125rem 0 0;
}
.cat-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

/* Toolbar */
.cat-toolbar {
  display: flex;
  gap: 1rem;
}
.search-wrap {
  position: relative;
  flex: 1;
  max-width: 28rem;
}
.search-icon {
  position: absolute;
  left: 0.75rem;
  top: 50%;
  transform: translateY(-50%);
  color: #64748b;
}
.search-input {
  width: 100%;
  padding: 0.5rem 2rem 0.5rem 2.25rem;
  font-size: 0.875rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  outline: none;
}
.search-input:focus {
  border-color: #1d4ed8;
  box-shadow: 0 0 0 3px rgba(29, 78, 216, 0.18);
}
.btn-clear-search {
  position: absolute;
  right: 0.625rem;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  color: #94a3b8;
  cursor: pointer;
  padding: 0.25rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
}
.btn-clear-search:hover {
  color: #0f172a;
  background: #f1f5f9;
}

/* Table */
.table-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}
.table-outer {
  max-height: 600px;
  overflow-y: auto;
}
.cat-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 0.875rem;
}
.cat-table thead {
  position: sticky;
  top: 0;
  z-index: 1;
}
.cat-table th {
  background: #f8fafc;
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  color: #475569;
  border-bottom: 1px solid #e2e8f0;
}
.cat-row {
  height: 48px;
}
.cat-row td {
  padding: 0.5rem 1rem;
  border-bottom: 1px solid #f1f5f9;
  color: #0f172a;
  vertical-align: middle;
}
.cat-row:hover {
  background: #f8fafc;
}
.cat-row--clickable {
  cursor: pointer;
}
.cat-row--clickable:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: -2px;
}
.cat-row--clickable:hover .row-chevron {
  color: #2563eb;
  transform: translateX(2px);
}
.w-10 {
  width: 2.5rem;
}
.text-right {
  text-align: right;
}
.row-chevron {
  color: #94a3b8;
  transition: color 0.15s, transform 0.15s;
  display: inline-block;
  vertical-align: middle;
}
.peca-numero {
  font-size: 0.875rem;
  font-weight: 500;
  color: #334155;
  font-variant-numeric: tabular-nums;
}
.peca-nome {
  font-weight: 700;
  color: #0f172a;
}
.code-cell {
  font-family: monospace;
  color: #475569;
  font-size: 0.8125rem;
}
.desc-cell {
  color: #64748b;
  font-size: 0.8125rem;
}

.table-footer {
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 600;
}

.table-footer-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
  font-size: 0.8125rem;
  color: #64748b;
}

.pagination-info {
  display: flex;
  align-items: center;
  gap: 1.25rem;
}

.page-size-selector {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.8125rem;
}

.page-size-selector select {
  padding: 0.25rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  background: #ffffff;
  color: #0f172a;
  font-size: 0.8125rem;
  outline: none;
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.pagination-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.375rem 0.625rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: #334155;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s;
}

.pagination-btn:hover:not(:disabled) {
  background: #f1f5f9;
  border-color: #94a3b8;
  color: #0f172a;
}

.pagination-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pagination-pages {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #475569;
  padding: 0 0.5rem;
}

/* Modal */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  padding: 1rem;
}
.modal-panel {
  background: #ffffff;
  border-radius: 0.75rem;
  width: 100%;
  max-width: 28rem;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
  overflow: hidden;
}
.modal-header {
  padding: 1.25rem;
  border-bottom: 1px solid #f1f5f9;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.modal-header-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.modal-icon-wrap {
  width: 2rem;
  height: 2rem;
  background: #2563eb;
  color: #ffffff;
  border-radius: 0.375rem;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.modal-title {
  font-size: 1rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.modal-subtitle {
  margin: 0.125rem 0 0;
  font-size: 0.75rem;
  color: #64748b;
}
.modal-close {
  border: none;
  background: transparent;
  color: #64748b;
  cursor: pointer;
}
.modal-body {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}
.form-label {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  color: #475569;
}
.required-star {
  color: #0f172a;
  font-weight: 900;
}
.optional-tag {
  font-size: 0.6875rem;
  color: #94a3b8;
  text-transform: lowercase;
  font-weight: normal;
}
.form-input, .form-textarea {
  width: 100%;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  outline: none;
}
.form-input:focus, .form-textarea:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.16);
}
.form-input:disabled, .form-textarea:disabled {
  background: #f8fafc;
  color: #64748b;
  cursor: not-allowed;
}
.form-input--error {
  border-color: #dc2626;
}
.form-error {
  font-size: 0.75rem;
  color: #dc2626;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.modal-footer {
  padding: 1rem 1.25rem;
  background: #f8fafc;
  border-top: 1px solid #f1f5f9;
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.modal-footer--split {
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
}
.modal-footer-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-left: auto;
}
.btn-danger-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: #b91c1c;
  background: #ffffff;
  border: 1px solid #fecaca;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: background-color 0.15s, border-color 0.15s;
}
.btn-danger-outline:hover:not(:disabled) {
  background: #fef2f2;
  border-color: #fca5a5;
}
.btn-danger-outline:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Buttons */
.btn-primary {
  background: #2563eb;
  color: #ffffff;
  border: none;
  padding: 0.5rem 1rem;
  font-size: 0.8125rem;
  font-weight: 700;
  border-radius: 0.5rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  transition: background 0.15s;
}
.btn-primary:hover {
  background: #1d4ed8;
}
.btn-ghost, .btn-outline {
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  padding: 0.5rem 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
  border-radius: 0.375rem;
  cursor: pointer;
}
.spin-anim {
  animation: spin 1s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

/* Toast */
.toast-stack {
  position: fixed;
  bottom: 1.5rem;
  right: 1.5rem;
  z-index: 100;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.toast {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  border-radius: 0.5rem;
  background: #0f172a;
  color: #ffffff;
  font-size: 0.8125rem;
  font-weight: 600;
  box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
}
</style>
