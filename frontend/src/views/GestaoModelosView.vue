<script setup lang="ts">
import {
  Layers,
  Plus,
  RefreshCw,
  Package,
  CheckCircle2,
  XCircle,
  Tag,
  ChevronRight,
} from '@lucide/vue'
import { useRouter } from 'vue-router'
import { formatDate, formatDateOnly } from '../utils/date'
import BrandManagerModal from '../components/BrandManagerModal.vue'
import ModeloWizardModal from '../components/modelos/ModeloWizardModal.vue'
import ModeloHubModal from '../components/modelos/ModeloHubModal.vue'
import ModeloEditModal from '../components/modelos/ModeloEditModal.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import FilterBar from '../components/ui/FilterBar.vue'
import { useGestaoModelos, type Modelo } from '../composables/useGestaoModelos'

const router = useRouter()

const {
  marcas,
  loading,
  loadingCreate,
  showModal,
  showBrandManager,
  modalStep,
  editingModeloId,
  searchQuery,
  toasts,
  form,
  formErrors,
  pecasSelecionadas,
  catalogoPecas,
  loadingCatalogoPecas,
  maquinasCorte,
  searchPecaText,
  showAutocomplete,
  filteredModelos,
  podeEditarCatalogo,
  podeAcessarRotas,
  stats,
  filteredCatalogo,
  selectedHubModelo,
  showHubModal,
  showEditDataModal,
  loadingEditData,
  editDataForm,
  editDataErrors,
  loadingToggleAtivo,
  sanitizeCodigoProduto,
  sanitizeEditCodigoProduto,
  fetchModelos,
  handleMarcaCreated,
  handleMarcaUpdated,
  advanceToStep2,
  searchCatalogoImmediate,
  addPecaFromCatalogo,
  vincularPecaExistente,
  removePeca,
  handleCreateModelo,
  openModal,
  openEditPecas,
  closeModal,
  openHub,
  openEditDados,
  closeEditDados,
  handleUpdateModelo,
  handleToggleAtivoModelo,
} = useGestaoModelos()

const MODELO_STATUS_LABELS: Record<string, string> = {
  CADASTRADO: 'Cadastrado',
  EM_TESTE: 'Em Teste',
  LIBERADO: 'Liberado',
  NAO_LIBERADO: 'Não Liberado',
}

function getModeloPecasCount(modelo: Modelo): number {
  return typeof modelo.pecasCount === 'number' ? modelo.pecasCount : (modelo.pecas?.length ?? 0)
}

function getModeloStatusLabel(modelo: Modelo): string {
  if (modelo.ativo === false) return 'Inativo'
  return MODELO_STATUS_LABELS[modelo.status] ?? modelo.status
}

function abrirConstrutorRota(modelo: Modelo) {
  void router.push({ name: 'rotas', query: { modeloId: modelo.id } })
}
</script>

<template>
  <div class="gm-root">

    <!-- Toast Stack -->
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
            <XCircle      v-else                          :size="16" class="toast-icon" aria-hidden="true" />
            <span class="toast-msg">{{ toast.message }}</span>
          </div>
        </TransitionGroup>
      </div>
    </Teleport>

    <!-- Page Header -->
    <PageHeader
      title="Catálogo de Modelos"
      subtitle="Cadastre e gerencie os modelos de calçado que serão submetidos a testes de produção."
      :breadcrumbs="[{ label: 'Modelagem' }, { label: 'Catálogo de Modelos' }]"
    >
      <template #actions>
        <button
          id="btn-refresh-modelos"
          type="button"
          class="btn-ghost"
          :disabled="loading"
          @click="() => fetchModelos(true)"
          aria-label="Recarregar modelos"
        >
          <RefreshCw :size="15" :class="{ 'spin-anim': loading }" aria-hidden="true" />
        </button>
        <button
          id="btn-novo-modelo"
          v-if="podeEditarCatalogo"
          type="button"
          class="btn-primary"
          @click="openModal"
        >
          <Plus :size="16" aria-hidden="true" />
          <span>Novo Modelo</span>
        </button>
      </template>
    </PageHeader>

    <!-- KPI Strip -->
    <section class="kpi-strip" aria-label="Estatísticas do catálogo">
      <div class="kpi-card">
        <Layers :size="18" class="kpi-icon" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.total }}</span>
          <span class="kpi-lbl">Total</span>
        </div>
      </div>
      <div class="kpi-card">
        <RefreshCw :size="18" class="kpi-icon kpi-icon--blue" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.emTeste }}</span>
          <span class="kpi-lbl">Em Teste</span>
        </div>
      </div>
      <div class="kpi-card">
        <CheckCircle2 :size="18" class="kpi-icon kpi-icon--green" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.liberados }}</span>
          <span class="kpi-lbl">Liberados</span>
        </div>
      </div>
      <div class="kpi-card">
        <Tag :size="18" class="kpi-icon kpi-icon--slate" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.cadastrados }}</span>
          <span class="kpi-lbl">Cadastrados</span>
        </div>
      </div>
    </section>

    <!-- Toolbar -->
    <FilterBar
      v-model="searchQuery"
      input-id="input-search-modelos"
      placeholder="Buscar por nome, código ou marca..."
      aria-label="Buscar modelos"
    />

    <!-- Table Card -->
    <div class="table-card">
      <!-- Loading -->
      <div v-if="loading" class="table-loading" aria-label="Carregando modelos...">
        <div v-for="i in 6" :key="i" class="skeleton-row">
          <div class="skel skel--code"></div>
          <div class="skel skel--long"></div>
          <div class="skel skel--mid"></div>
          <div class="skel skel--short"></div>
          <div class="skel skel--short"></div>
        </div>
      </div>

      <!-- Empty state -->
      <div v-else-if="filteredModelos.length === 0" class="table-empty">
        <Package :size="40" class="empty-icon" aria-hidden="true" />
        <p class="empty-title">Nenhum modelo encontrado</p>
        <p class="empty-sub">Cadastre o primeiro modelo clicando em "Novo Modelo".</p>
      </div>

      <!-- Data table -->
      <div v-else class="table-outer" role="region" aria-label="Tabela de modelos de calçado">
        <table class="gm-table">
          <thead>
            <tr>
              <th scope="col">Código</th>
              <th scope="col">Nome do Modelo</th>
              <th scope="col">Marca</th>
              <th scope="col" class="text-center">Data de Corte</th>
              <th scope="col" class="text-center">Peças</th>
              <th scope="col" class="text-center">Status</th>
              <th scope="col">Cadastrado em</th>
              <th scope="col" class="w-10"></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="modelo in filteredModelos"
              :key="modelo.id"
              class="gm-row gm-row--clickable cursor-pointer hover:bg-slate-50 transition-colors"
              tabindex="0"
              role="button"
              :aria-label="`Abrir ações do modelo ${modelo.nome}`"
              @click="openHub(modelo)"
              @keydown.enter.prevent="openHub(modelo)"
              @keydown.space.prevent="openHub(modelo)"
            >
              <td>
                <span class="code-cell tabular-nums">{{ modelo.codigoProduto }}</span>
              </td>
              <td>
                <span class="nome-cell" :class="{ 'text-slate-400': modelo.ativo === false }">
                  {{ modelo.nome }}
                </span>
              </td>
              <td>
                <span class="marca-cell">{{ modelo.marca?.nome ?? '—' }}</span>
              </td>
              <td class="text-center">
                <span v-if="modelo.dataCorte" class="date-cell tabular-nums">
                  {{ formatDateOnly(modelo.dataCorte) }}
                </span>
                <span v-else class="empty-dash">—</span>
              </td>
              <td class="text-center">
                <span v-if="getModeloPecasCount(modelo) > 0" class="pecas-text tabular-nums">
                  {{ getModeloPecasCount(modelo) }} peça{{ getModeloPecasCount(modelo) !== 1 ? 's' : '' }}
                </span>
                <span v-else class="empty-dash">—</span>
              </td>
              <td class="text-center">
                <span class="status-neutral-badge">
                  {{ getModeloStatusLabel(modelo) }}
                </span>
              </td>
              <td class="date-cell tabular-nums">{{ formatDate(modelo.createdAt) }}</td>
              <td class="text-right">
                <ChevronRight :size="16" class="row-chevron" aria-hidden="true" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Footer -->
      <div v-if="!loading && filteredModelos.length > 0" class="table-footer">
        <span>{{ filteredModelos.length }} modelo{{ filteredModelos.length !== 1 ? 's' : '' }} no catálogo</span>
      </div>
    </div>

    <!-- Modal — Wizard de Cadastro de Modelo (2 Passos) -->
    <ModeloWizardModal
      :show-modal="showModal"
      :editing-modelo-id="editingModeloId"
      v-model:modal-step="modalStep"
      :loading-create="loadingCreate"
      :pode-editar-catalogo="podeEditarCatalogo"
      :marcas="marcas"
      v-model:form="form"
      :form-errors="formErrors"
      :pecas-selecionadas="pecasSelecionadas"
      :catalogo-pecas="catalogoPecas"
      :filtered-catalogo="filteredCatalogo"
      :loading-catalogo-pecas="loadingCatalogoPecas"
      :maquinas-corte="maquinasCorte"
      v-model:search-peca-text="searchPecaText"
      v-model:show-autocomplete="showAutocomplete"
      @close="closeModal"
      @open-brand-manager="showBrandManager = true"
      @sanitize-codigo="sanitizeCodigoProduto"
      @advance-step2="advanceToStep2"
      @search-catalogo-immediate="searchCatalogoImmediate"
      @add-peca="addPecaFromCatalogo"
      @vincular-peca="vincularPecaExistente"
      @remove-peca="removePeca"
      @submit="handleCreateModelo"
    />

    <ModeloHubModal
      v-model="showHubModal"
      :modelo="selectedHubModelo"
      :pode-editar-catalogo="podeEditarCatalogo"
      :pode-acessar-rotas="podeAcessarRotas"
      :busy="loadingCreate || loadingEditData || loadingToggleAtivo"
      @editar-pecas="openEditPecas"
      @abrir-rota="abrirConstrutorRota"
      @editar-dados="openEditDados"
      @toggle-ativo="handleToggleAtivoModelo"
    />

    <ModeloEditModal
      :show="showEditDataModal"
      :loading="loadingEditData"
      :pode-editar-catalogo="podeEditarCatalogo"
      :marcas="marcas"
      v-model:form="editDataForm"
      :form-errors="editDataErrors"
      @close="closeEditDados"
      @open-brand-manager="showBrandManager = true"
      @sanitize-codigo="sanitizeEditCodigoProduto"
      @submit="handleUpdateModelo"
    />

    <BrandManagerModal
      v-if="showBrandManager"
      @close="showBrandManager = false"
      @created="handleMarcaCreated"
      @updated="handleMarcaUpdated"
    />

  </div>
</template>

<style scoped>
/* ══════════════════════════════════════════════════════
   DESIGN SYSTEM — CATALOGO DE MODELOS (MONOCROMÁTICO)
   Estética: Industrial Utilitarian · Monochrome
   Paleta: slate-50 base · slate-900 texto · zinc accents
══════════════════════════════════════════════════════ */

.gm-root {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
  min-height: 100%;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

/* ─── Header ───────────────────────────────────────── */
.gm-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.gm-header-left {
  display: flex;
  align-items: flex-start;
  gap: 0.875rem;
}
.page-icon-wrap {
  width: 2.5rem;
  height: 2.5rem;
  background: #1d4ed8;
  border-radius: 0.625rem;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  flex-shrink: 0;
  box-shadow: 0 2px 6px rgba(29, 78, 216, 0.25);
}
.gm-title {
  font-size: 1.25rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.025em;
  line-height: 1.2;
  margin: 0;
}
.gm-subtitle {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0.25rem 0 0;
  line-height: 1.5;
}
.gm-header-actions {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  flex-shrink: 0;
}

/* ─── Buttons ──────────────────────────────────────── */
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
.btn-primary:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }

.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  color: #475569;
  background: transparent;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.btn-outline:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; }
.btn-outline:disabled { opacity: 0.55; cursor: not-allowed; }

.btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  background: transparent;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  color: #64748b;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.btn-ghost:hover:not(:disabled) { background: #f1f5f9; color: #0f172a; }
.btn-ghost:disabled { opacity: 0.5; cursor: not-allowed; }

/* ─── KPI Strip ────────────────────────────────────── */
.kpi-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.875rem;
}
@media (max-width: 900px) { .kpi-strip { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 540px) { .kpi-strip { grid-template-columns: 1fr; } }

.kpi-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1rem 1.125rem;
  display: flex;
  align-items: center;
  gap: 0.875rem;
  box-shadow: 0 1px 3px rgba(0,0,0,0.04);
}
.kpi-icon         { color: #475569; flex-shrink: 0; }
.kpi-icon--blue   { color: #0f172a; }
.kpi-icon--green  { color: #0f172a; }
.kpi-icon--slate  { color: #64748b; }
.kpi-data  { display: flex; flex-direction: column; }
.kpi-val   { font-size: 1.5rem; font-weight: 800; color: #0f172a; line-height: 1; }
.kpi-lbl   { font-size: 0.75rem; font-weight: 500; color: #64748b; margin-top: 0.2rem; text-transform: uppercase; letter-spacing: 0.04em; }

/* ─── Toolbar ──────────────────────────────────────── */
.gm-toolbar { display: flex; align-items: center; gap: 0.75rem; }
.search-wrap { position: relative; flex: 1; max-width: 28rem; }
.search-icon { position: absolute; left: 0.75rem; top: 50%; transform: translateY(-50%); color: #94a3b8; pointer-events: none; }
.search-input {
  width: 100%;
  padding: 0.5625rem 0.875rem 0.5625rem 2.25rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  box-sizing: border-box;
}
.search-input:focus { border-color: #1d4ed8; box-shadow: 0 0 0 3px rgba(29,78,216,0.18); }
.search-input::placeholder { color: #94a3b8; }

/* ─── Table Card ───────────────────────────────────── */
.table-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.875rem;
  box-shadow: 0 1px 4px rgba(0,0,0,0.04);
  overflow: hidden;
}

/* Skeleton */
.table-loading { padding: 1rem 1.25rem; display: flex; flex-direction: column; gap: 0.625rem; }
.skeleton-row  { display: flex; gap: 1rem; align-items: center; }
.skel {
  height: 1rem;
  background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
  border-radius: 0.25rem;
}
.skel--code  { width: 6rem; }
.skel--long  { width: 12rem; }
.skel--mid   { width: 8rem; }
.skel--short { width: 5rem; }
@keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

/* Empty */
.table-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.5rem; padding: 3.5rem 2rem; text-align: center; }
.empty-icon  { color: #cbd5e1; margin-bottom: 0.25rem; }
.empty-title { font-size: 1rem; font-weight: 700; color: #334155; }
.empty-sub   { font-size: 0.875rem; color: #94a3b8; max-width: 28rem; line-height: 1.5; }

/* Table */
.table-outer { overflow-x: auto; }
.gm-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
.gm-table thead tr { background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
.gm-table th {
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #64748b;
  text-align: left;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
}
.gm-row { border-bottom: 1px solid #f1f5f9; transition: background 0.12s; }
.gm-row:hover { background: #f8fafc; }
.gm-row--clickable { cursor: pointer; }
.gm-row--clickable:focus-visible { outline: 2px solid #2563eb; outline-offset: -2px; }
.gm-row--clickable:hover .row-chevron { color: #2563eb; transform: translateX(2px); }
.gm-row:last-child { border-bottom: none; }
.gm-table td { padding: 0.875rem 1rem; color: #0f172a; vertical-align: middle; }
.text-center { text-align: center !important; }
.text-right { text-align: right !important; }
.w-10 { width: 2.5rem; }

.code-cell {
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
  color: #334155;
}
.nome-cell  { font-weight: 600; color: #0f172a; }
.marca-cell { font-size: 0.875rem; color: #475569; }
.date-cell  { font-size: 0.8125rem; color: #64748b; white-space: nowrap; }
.pecas-text { font-size: 0.8125rem; font-weight: 500; color: #475569; white-space: nowrap; }
.empty-dash { color: #cbd5e1; }
.row-chevron { color: #94a3b8; transition: color 0.15s, transform 0.15s; display: inline-block; vertical-align: middle; }

.status-neutral-badge {
  display: inline-block;
  padding: 0.1875rem 0.5rem;
  border-radius: 0.375rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  white-space: nowrap;
}

/* Badges */
.badge { display: inline-block; padding: 0.2rem 0.625rem; border-radius: 9999px; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase; white-space: nowrap; }
.badge--green { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
.badge--red   { background: #f1f5f9; color: #64748b; border: 1px solid #cbd5e1; }
.badge--blue  { background: #1d4ed8; color: #ffffff; }
.badge--slate { background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; }

/* Footer */
.table-footer { padding: 0.75rem 1rem; border-top: 1px solid #f1f5f9; font-size: 0.75rem; color: #94a3b8; font-weight: 500; text-align: right; }

/* ─── Modal ────────────────────────────────────────── */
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
  background: #1d4ed8;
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

/* Form */
.form-row-2 {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1rem;
}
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
.form-select:focus, .form-input:focus { border-color: #1d4ed8; box-shadow: 0 0 0 3px rgba(29,78,216,0.16); }
.form-select--error, .form-input--error { border-color: #dc2626; }
.form-input::placeholder { color: #94a3b8; }

.select-chevron { position: absolute; right: 0.75rem; top: 50%; transform: translateY(-50%); color: #94a3b8; pointer-events: none; }

.form-error { display: flex; align-items: center; gap: 0.25rem; font-size: 0.75rem; font-weight: 600; color: #0f172a; }

/* Passo 2 Peças Autocomplete */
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
.ac-input:focus { border-color: #1d4ed8; box-shadow: 0 0 0 3px rgba(29,78,216,0.16); }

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

/* ─── Toast ────────────────────────────────────────── */
.toast-stack { position: fixed; bottom: 1.5rem; right: 1.5rem; display: flex; flex-direction: column; gap: 0.5rem; z-index: 99999; pointer-events: none; }
.toast { display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 1.125rem; border-radius: 0.625rem; font-size: 0.875rem; font-weight: 600; box-shadow: 0 4px 16px rgba(0,0,0,0.15); max-width: 24rem; pointer-events: auto; }
.toast--success { background: #0f172a; color: #ffffff; }
.toast--error   { background: #0f172a; color: #ffffff; border: 1px solid #334155; }
.toast-icon     { flex-shrink: 0; }
.toast-msg      { line-height: 1.4; }

/* ─── Animations ───────────────────────────────────── */
.spin-anim { animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.modal-enter-active, .modal-leave-active { transition: opacity 0.2s ease; }
.modal-enter-active .modal-panel, .modal-leave-active .modal-panel { transition: transform 0.25s cubic-bezier(0.32,0.72,0,1), opacity 0.2s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
.modal-enter-from .modal-panel, .modal-leave-to .modal-panel { transform: translateY(1.5rem) scale(0.97); opacity: 0; }

.toast-enter-active { transition: all 0.3s cubic-bezier(0.32,0.72,0,1); }
.toast-leave-active { transition: all 0.25s ease; }
.toast-enter-from   { opacity: 0; transform: translateX(1.5rem); }
.toast-leave-to     { opacity: 0; transform: translateX(1.5rem); }
</style>
