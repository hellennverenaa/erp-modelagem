<script setup lang="ts">
import { Activity, AlertCircle, CheckCircle2, RefreshCw, Sliders, Users } from '@lucide/vue'
import { useAdminRbac } from '../composables/useAdminRbac'
import PageHeader from './ui/PageHeader.vue'
import RbacUsersTab from './rbac/RbacUsersTab.vue'
import RbacProfilesManager from './rbac/RbacProfilesManager.vue'
import RbacPermissionsMatrix from './rbac/RbacPermissionsMatrix.vue'

const {
  activeTab,
  profiles,
  sectors,
  selectedPerfilId,
  manageableProfiles,
  isAdminAutomacao,
  selectableProfiles,
  expandedWizardStep,
  showProfileManager,
  configurationJustSaved,
  filterText,
  showPerfilModal,
  editingPerfilId,
  savingPerfil,
  formPerfil,
  loadingUsers,
  usersLoadError,
  loadingRBAC,
  metadataLoadError,
  permissionLoadError,
  savingConfiguration,
  auditLoading,
  auditError,
  auditItems,
  auditTotal,
  updatingUserProfile,
  updatingUserSlaPermission,
  showEditModal,
  selectedUser,
  formUsuario,
  toasts,
  globalActions,
  sectorActions,
  screenDefinitions,
  pendingChanges,
  pendingChangesByStep,
  activeWizardIndex,
  filteredUsers,
  fetchUsers,
  abrirNovoPerfil,
  editarPerfil,
  salvarPerfil,
  alternarStatusPerfil,
  alterarPerfilColaborador,
  alternarPermissaoPausaSla,
  abrirEditarUsuario,
  salvarUsuario,
  isAllowed,
  toggleWizardStep,
  moveWizardStep,
  togglePermission,
  discardConfiguration,
  saveConfiguration,
  selectProfile,
  fetchAudit,
  getActionLabel,
} = useAdminRbac()
</script>

<template>
  <div class="rbac-container">
    <!-- View Header -->
    <PageHeader
      title="Gestão de Perfis & Permissões (RBAC)"
      subtitle="Controle matriz de acesso a setores, bipagem e auditorias no chão de fábrica."
      :breadcrumbs="[{ label: 'Administração' }, { label: 'Permissões RBAC' }]"
    />

    <p v-if="!isAdminAutomacao" class="field-hint-text" role="note">
      A equipe de automação gerencia o acesso a esta Matriz e o perfil ADMIN_AUTOMACAO.
    </p>

    <!-- Barra de Navegação por Abas -->
    <nav class="rbac-tabs-nav" role="tablist" aria-label="Abas de Permissões RBAC">
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'usuarios' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'usuarios'"
        @click="activeTab = 'usuarios'"
      >
        <Users :size="16" aria-hidden="true" />
        <span>Colaboradores</span>
      </button>
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'permissoes' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'permissoes'"
        @click="activeTab = 'permissoes'"
      >
        <Sliders :size="16" aria-hidden="true" />
        <span>Matriz de Acessos</span>
      </button>
      <button
        v-if="isAdminAutomacao"
        class="tab-btn"
        :class="{ active: activeTab === 'auditoria' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'auditoria'"
        @click="activeTab = 'auditoria'; if (!auditItems.length) fetchAudit(true)"
      >
        <Activity :size="16" aria-hidden="true" />
        <span>Auditoria de Acessos</span>
      </button>
    </nav>

    <!-- CONTENT MODULES -->
    <div class="tab-content">
      <!-- TAB 1: USERS -->
      <Transition name="fade-slide">
        <RbacUsersTab
          v-if="activeTab === 'usuarios'"
          v-model:filter-text="filterText"
          v-model:form-usuario="formUsuario"
          :loading-users="loadingUsers"
          :users-load-error="usersLoadError"
          :filtered-users="filteredUsers"
          :profiles="profiles"
          :sectors="sectors"
          :is-admin-automacao="isAdminAutomacao"
          :updating-user-profile="updatingUserProfile"
          :updating-user-sla-permission="updatingUserSlaPermission"
          :show-edit-modal="showEditModal"
          :selected-user="selectedUser"
          @refresh="fetchUsers"
          @change-profile="alterarPerfilColaborador"
          @toggle-sla="alternarPermissaoPausaSla"
          @open-edit="abrirEditarUsuario"
          @close-edit="showEditModal = false"
          @save-user="salvarUsuario"
        />
      </Transition>

      <!-- TAB 2: PERMISSIONS -->
      <Transition name="fade-slide">
        <div v-if="activeTab === 'permissoes'" class="tab-panel" role="tabpanel">
          <div class="matrix-setup">
            <RbacProfilesManager
              v-model:form-perfil="formPerfil"
              :selected-perfil-id="selectedPerfilId"
              :profiles="profiles"
              :selectable-profiles="selectableProfiles"
              :manageable-profiles="manageableProfiles"
              :show-profile-manager="showProfileManager"
              :loading-r-b-a-c="loadingRBAC"
              :saving-configuration="savingConfiguration"
              :metadata-load-error="metadataLoadError"
              :show-perfil-modal="showPerfilModal"
              :editing-perfil-id="editingPerfilId"
              :saving-perfil="savingPerfil"
              @select-profile="selectProfile"
              @toggle-profile-manager="showProfileManager = !showProfileManager"
              @open-new-profile="abrirNovoPerfil"
              @edit-profile="editarPerfil"
              @toggle-profile-status="alternarStatusPerfil"
              @close-perfil-modal="showPerfilModal = false"
              @save-perfil="salvarPerfil"
            />

            <RbacPermissionsMatrix
              :loading-r-b-a-c="loadingRBAC"
              :permission-load-error="permissionLoadError"
              :saving-configuration="savingConfiguration"
              :configuration-just-saved="configurationJustSaved"
              :expanded-wizard-step="expandedWizardStep"
              :active-wizard-index="activeWizardIndex"
              :pending-changes="pendingChanges"
              :pending-changes-by-step="pendingChangesByStep"
              :screen-definitions="screenDefinitions"
              :global-actions="globalActions"
              :sector-actions="sectorActions"
              :sectors="sectors"
              :is-admin-automacao="isAdminAutomacao"
              :is-allowed="isAllowed"
              :get-action-label="getActionLabel"
              @toggle-step="toggleWizardStep"
              @move-step="moveWizardStep"
              @toggle-permission="togglePermission"
              @discard="discardConfiguration"
              @save="saveConfiguration"
            />
          </div>
        </div>
      </Transition>

      <!-- TAB 3: AUDIT -->
      <Transition name="fade-slide">
        <div
          v-if="activeTab === 'auditoria' && isAdminAutomacao"
          class="tab-panel"
          role="tabpanel"
          aria-label="Histórico de acessos RBAC"
        >
          <div class="panel-card">
            <div class="filter-bar">
              <div>
                <h2 class="text-sm font-semibold text-slate-900">Histórico de Alterações RBAC</h2>
                <p class="text-xs text-slate-500">
                  Registro cronológico de alterações em perfis, permissões e vínculos de colaboradores.
                </p>
              </div>
              <button
                type="button"
                class="refresh-btn"
                :disabled="auditLoading"
                title="Atualizar auditoria"
                @click="fetchAudit(true)"
              >
                <RefreshCw :size="16" :class="{ 'spin-anim': auditLoading }" aria-hidden="true" />
              </button>
            </div>

            <div class="p-5 space-y-3">
              <p v-if="auditError" class="text-sm font-medium text-rose-700" role="alert">
                {{ auditError }}
              </p>
              <div v-else-if="auditLoading && !auditItems.length" class="loading-state">
                <RefreshCw :size="24" class="spin-anim loading-spinner" />
                <span>Carregando auditoria...</span>
              </div>
              <p v-else-if="!auditItems.length" class="table-empty">
                Nenhuma alteração registrada.
              </p>
              <div v-else class="space-y-3">
                <div
                  v-for="entry in auditItems"
                  :key="entry.id"
                  class="rounded-lg border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <strong class="text-xs font-bold uppercase tracking-wide text-slate-900">
                      {{ entry.acao.replaceAll('_', ' ') }}
                    </strong>
                    <small class="text-xs text-slate-500 tabular-nums">
                      {{ new Date(entry.createdAt).toLocaleString('pt-BR') }} ·
                      {{ entry.usuario?.nomeCompleto || 'Sistema' }}
                    </small>
                  </div>
                  <details class="mt-2">
                    <summary class="cursor-pointer text-xs font-semibold text-brand-primary hover:underline">
                      Ver dados alterados
                    </summary>
                    <pre class="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-white p-3 text-[11px] text-slate-700">Antes: {{ JSON.stringify(entry.dadosAnteriores, null, 2) }}
Depois: {{ JSON.stringify(entry.dadosNovos, null, 2) }}</pre>
                  </details>
                </div>

                <div v-if="auditItems.length < auditTotal" class="pt-2">
                  <button
                    type="button"
                    class="btn-edit-user"
                    :disabled="auditLoading"
                    @click="fetchAudit(false)"
                  >
                    {{ auditLoading ? 'Carregando...' : 'Carregar mais' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </div>

    <!-- TOAST NOTIFICATION CONTAINER -->
    <div class="toast-container" aria-live="polite">
      <TransitionGroup name="toast-anim">
        <div
          v-for="toast in toasts"
          :key="toast.id"
          :class="['toast-card', `toast-card--${toast.type}`]"
        >
          <CheckCircle2
            v-if="toast.type === 'success'"
            :size="18"
            class="toast-icon"
            aria-hidden="true"
          />
          <AlertCircle v-else :size="18" class="toast-icon" aria-hidden="true" />
          <span class="toast-message">{{ toast.message }}</span>
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>

<style>
.audit-control {
  position: relative;
}
.audit-dropdown {
  position: absolute;
  z-index: 30;
  right: 0;
  top: calc(100% + 8px);
  width: min(430px, calc(100vw - 2rem));
  max-height: min(70vh, 560px);
  overflow: auto;
  padding: 16px;
  background: white;
  border: 1px solid #dce5f0;
  border-radius: 12px;
  box-shadow: 0 12px 30px #11224426;
}
.audit-heading,
.profile-config-actions,
.wizard-navigation,
.wizard-review-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
}
.audit-entry {
  border-top: 1px solid #e4e9f2;
  padding: 12px 0;
  display: grid;
  gap: 4px;
}
.audit-entry small {
  color: #52627b;
}
.audit-entry pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 11px;
}

.rbac-container {
  --rbac-primary: #1d4ed8;
  --rbac-ink: #0f172a;
  --rbac-muted: #64748b;
  --rbac-line: #dbe4ef;
  --rbac-surface: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
}

.profile-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem;
  border: 1px solid #e2e8f0;
  border-radius: 0.625rem;
  background: #fff;
}

.profile-row-info {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
}

.profile-row-info span {
  overflow: hidden;
  color: #64748b;
  font-size: 0.75rem;
  text-overflow: ellipsis;
}

@media (max-width: 640px) {
  .profile-row {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .profile-row-info {
    flex-basis: 100%;
  }
}

.rbac-tabs-nav {
  display: flex;
  gap: 0.5rem;
  border-bottom: 2px solid #e2e8f0;
  padding-bottom: 0.25rem;
  overflow-x: auto;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  border-radius: 0.5rem 0.5rem 0 0;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.tab-btn:hover {
  color: #0f172a;
  background: #f1f5f9;
}

.tab-btn.active {
  color: #2563eb;
  background: #eff6ff;
  border-bottom: 2px solid #2563eb;
  margin-bottom: -0.25rem;
}

.tab-content {
  position: relative;
}

.tab-panel {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.panel-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  box-shadow:
    0 1px 3px rgba(0, 0, 0, 0.02),
    0 4px 12px rgba(0, 0, 0, 0.03);
  overflow: hidden;
}

.filter-bar {
  display: flex;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #e2e8f0;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  background: #f8fafc;
}

.search-input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  max-width: 28rem;
}

.search-icon {
  position: absolute;
  left: 0.875rem;
  color: #94a3b8;
  pointer-events: none;
}

.search-input {
  width: 100%;
  padding: 0.5rem 0.875rem 0.5rem 2.5rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  background: #ffffff;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}

.search-input:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.refresh-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.5rem;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  color: #475569;
  cursor: pointer;
  transition:
    border-color 0.15s,
    color 0.15s,
    background 0.15s;
}

.refresh-btn:hover:not(:disabled) {
  border-color: #cbd5e1;
  color: #0f172a;
  background: #f8fafc;
}

.refresh-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.table-outer {
  width: 100%;
  overflow-x: auto;
}

.corp-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 0.875rem;
}

.corp-table th {
  background: #f8fafc;
  padding: 0.875rem 1.25rem;
  font-weight: 700;
  color: #475569;
  border-bottom: 1.5px solid #e2e8f0;
  text-transform: uppercase;
  font-size: 0.75rem;
  letter-spacing: 0.05em;
}

.corp-table td {
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #f1f5f9;
  color: #1e293b;
}

.corp-table tbody tr:hover {
  background: #f8fafc;
}

.td-primary {
  font-weight: 600;
  color: #0f172a;
}

.user-meta {
  display: flex;
  flex-direction: column;
}

.user-display-name {
  font-weight: 700;
  font-size: 0.875rem;
  color: #0f172a;
}

.user-email {
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 400;
}

.user-code {
  font-family: monospace;
  font-weight: 600;
  background: #f1f5f9;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  font-size: 0.8125rem;
  color: #475569;
  border: 1px solid #e2e8f0;
}

.text-muted {
  color: #475569;
}

.table-select-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.table-select-profile {
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #1e40af;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  padding: 0.25rem 1.5rem 0.25rem 0.5rem;
  border-radius: 0.375rem;
  outline: none;
  cursor: pointer;
  transition: all 0.15s ease;
  -webkit-appearance: none;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%231e40af' stroke-width='3'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19.5 8.25l-7.5 7.5-7.5-7.5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0.375rem center;
  background-size: 0.75rem;
}

.table-select-profile:hover:not(:disabled) {
  background: #dbeafe;
  border-color: #93c5fd;
}

.table-select-profile:focus {
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.12);
}

.table-select-profile:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.select-spinner {
  color: #1e40af;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.5rem;
  border-radius: 2rem;
  font-size: 0.75rem;
  font-weight: 700;
}

.status-pill--active {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #bbf7d0;
}

.status-pill--inactive {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.table-empty {
  text-align: center;
  padding: 3rem 1rem;
  color: #64748b;
  font-style: italic;
}

.text-center {
  text-align: center;
}

.matrix-setup {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.profile-config-card {
  display: grid;
  grid-template-columns: minmax(260px, 1fr) auto;
  align-items: center;
  gap: 1.5rem;
  padding: 1.125rem 1.25rem;
  background: var(--rbac-surface);
  border: 1px solid var(--rbac-line);
  border-radius: 0.75rem;
  box-shadow: 0 2px 8px rgb(15 23 42 / 4%);
}

.profile-choice {
  display: grid;
  gap: 0.4rem;
  max-width: 42rem;
}

.profile-current-description {
  margin: 0;
  color: var(--rbac-muted);
  font-size: 0.78rem;
}

.profile-config-actions {
  justify-content: flex-end;
  flex-wrap: wrap;
}

.profile-config-actions .btn-edit-user,
.profile-config-actions .btn-save {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.5rem;
  white-space: nowrap;
}

.chevron-open {
  transform: rotate(180deg);
}

.profile-config-actions svg,
.wizard-chevron {
  transition: transform 160ms ease;
}

.profile-manager-panel {
  display: grid;
  gap: 0.5rem;
  padding: 0.75rem;
  background: #f8fafc;
  border: 1px solid var(--rbac-line);
  border-radius: 0.75rem;
}

.permission-wizard {
  display: grid;
  gap: 0.75rem;
}

.wizard-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(120px, 240px);
  align-items: center;
  gap: 1rem;
  padding: 0.25rem 0 0.5rem;
}

.wizard-overview-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.2rem 0.7rem;
}

.wizard-eyebrow,
.step-panel-kicker {
  color: var(--rbac-primary);
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.wizard-overview-copy strong {
  color: var(--rbac-ink);
  font-size: 0.9rem;
}

.wizard-overview-copy > span:last-child {
  flex-basis: 100%;
  color: var(--rbac-muted);
  font-size: 0.76rem;
}

.wizard-progress {
  height: 0.4rem;
  overflow: hidden;
  background: #e7edf6;
  border-radius: 999px;
}

.wizard-progress > span {
  display: block;
  height: 100%;
  background: var(--rbac-primary);
  border-radius: inherit;
  transition: width 180ms ease;
}

.wizard-step {
  overflow: hidden;
  background: var(--rbac-surface);
  border: 1px solid var(--rbac-line);
  border-radius: 0.75rem;
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease;
}

.wizard-step--active {
  border-color: #a9bee9;
  box-shadow: 0 4px 14px rgb(30 64 175 / 6%);
}

.wizard-step-heading {
  margin: 0;
}

.wizard-step-trigger {
  display: grid;
  width: 100%;
  grid-template-columns: 2.35rem minmax(0, 1fr) auto 1.25rem;
  align-items: center;
  gap: 0.8rem;
  padding: 0.85rem 1rem;
  color: var(--rbac-ink);
  text-align: left;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.wizard-step-trigger:hover {
  background: #f8faff;
}

.wizard-step-trigger:focus-visible,
.wizard-back:focus-visible {
  outline: 3px solid rgb(30 64 175 / 32%);
  outline-offset: -3px;
}

.wizard-step-number {
  display: grid;
  width: 2.25rem;
  height: 2.25rem;
  place-items: center;
  color: #334155;
  font-size: 0.75rem;
  font-weight: 800;
  background: #eef2f8;
  border-radius: 0.6rem;
}

.wizard-step--active .wizard-step-number {
  color: white;
  background: var(--rbac-primary);
}

.wizard-step-title {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}

.wizard-step-title strong {
  font-size: 0.9rem;
}

.wizard-step-title small {
  overflow: hidden;
  color: var(--rbac-muted);
  font-size: 0.74rem;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wizard-step-count {
  padding: 0.3rem 0.55rem;
  color: #52627b;
  font-size: 0.68rem;
  font-weight: 700;
  background: #f1f5f9;
  border-radius: 999px;
  white-space: nowrap;
}

.wizard-step-count--pending {
  color: #1e3a8a;
  background: #eaf1ff;
}

.wizard-chevron {
  color: #64748b;
}

.wizard-step-panel {
  padding: 0.15rem 1rem 1rem;
  border-top: 1px solid #edf1f6;
}

.step-panel-intro {
  display: flex;
  align-items: baseline;
  gap: 0.65rem;
  padding: 0.9rem 0;
}

.step-panel-intro p {
  margin: 0;
  color: #52627b;
  font-size: 0.8rem;
  line-height: 1.45;
}

.wizard-navigation {
  min-height: 2.75rem;
  margin-top: 0.85rem;
  padding-top: 0.85rem;
  border-top: 1px solid #edf1f6;
}

.wizard-navigation-note {
  color: var(--rbac-muted);
  font-size: 0.75rem;
}

.wizard-navigation-note--end {
  margin-left: auto;
}

.wizard-back,
.wizard-continue {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  min-height: 2.5rem;
}

.wizard-back {
  padding: 0.5rem 0.75rem;
  color: #334155;
  font: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  background: white;
  border: 1px solid var(--rbac-line);
  border-radius: 0.5rem;
  cursor: pointer;
}

.wizard-continue {
  margin-left: auto;
}

.wizard-empty-state {
  display: grid;
  gap: 0.25rem;
  padding: 1.25rem;
  color: #475569;
  background: #f8fafc;
  border: 1px dashed #cbd5e1;
  border-radius: 0.65rem;
}

.wizard-empty-state strong {
  color: var(--rbac-ink);
  font-size: 0.85rem;
}

.wizard-empty-state span {
  font-size: 0.76rem;
}

.review-list {
  display: grid;
  border-top: 1px solid #e5ebf3;
}

.review-change {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(160px, auto);
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 0.25rem;
  border-bottom: 1px solid #e5ebf3;
}

.review-change-info {
  display: grid;
  gap: 0.15rem;
}

.review-category {
  color: var(--rbac-primary);
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.review-change-info strong {
  color: var(--rbac-ink);
  font-size: 0.82rem;
}

.review-change-info small {
  color: var(--rbac-muted);
  font-size: 0.72rem;
}

.review-diff {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.55rem;
  color: #64748b;
  font-size: 0.75rem;
}

.review-before,
.review-after {
  padding: 0.3rem 0.5rem;
  border-radius: 0.4rem;
  white-space: nowrap;
}

.review-before {
  color: #475569;
  background: #f1f5f9;
}

.review-after--allowed {
  color: #166534;
  font-weight: 700;
  background: #f0fdf4;
}

.review-after--blocked {
  color: #991b1b;
  font-weight: 700;
  background: #fef2f2;
}

.review-success {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.85rem 1rem;
  color: #166534;
  font-size: 0.82rem;
  font-weight: 600;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 0.6rem;
}

.wizard-review-actions {
  justify-content: flex-end;
  padding-top: 1rem;
}

.dropdown-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.select-wrapper {
  position: relative;
}

.perfil-select {
  width: 100%;
  padding: 0.625rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  color: #0f172a;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  cursor: pointer;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}

.perfil-select:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.card-loading {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 4rem 1.5rem;
}

.global-actions-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
  gap: 1rem;
}

.global-action-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.625rem;
  padding: 1rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.01);
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}

.global-action-card:hover {
  border-color: #cbd5e1;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.02);
}

.action-info {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.action-title-label {
  font-size: 0.875rem;
  font-weight: 700;
  color: #0f172a;
}

.action-code-tag {
  font-family: monospace;
  font-size: 0.75rem;
  color: #64748b;
}

.matrix-toggle {
  width: 2.75rem;
  height: 1.5rem;
  background-color: #cbd5e1;
  border: 1px solid #cbd5e1;
  border-radius: 9999px;
  position: relative;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  padding: 0;
  outline: none;
  transition:
    background-color 0.25s cubic-bezier(0.32, 0.72, 0, 1),
    border-color 0.25s;
}

.matrix-toggle:focus-visible {
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.2);
}

.matrix-toggle--active {
  background-color: #1d4ed8;
  border-color: #1d4ed8;
}

.matrix-toggle-thumb {
  width: 1.125rem;
  height: 1.125rem;
  background-color: #ffffff;
  border-radius: 50%;
  position: absolute;
  left: 2px;
  transition: transform 0.25s cubic-bezier(0.32, 0.72, 0, 1);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
}

.matrix-toggle--active .matrix-toggle-thumb {
  transform: translateX(20px);
}

.matrix-toggle:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.shadow-matrix {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
}

.matrix-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.sector-matrix-table {
  min-width: 48rem;
}

.matrix-table th {
  background: #f8fafc;
  padding: 1rem;
  font-weight: 700;
  color: #475569;
  border-bottom: 1.5px solid #e2e8f0;
  min-width: 9rem;
}

.matrix-table th.sticky-col,
.matrix-table td.sticky-col {
  position: sticky;
  left: 0;
  background: #f8fafc;
  border-right: 1.5px solid #e2e8f0;
  z-index: 1;
  min-width: 14rem;
}

.matrix-table td.sticky-col {
  background: #ffffff;
}

.matrix-table tr:hover td.sticky-col {
  background: #f8fafc;
}

.matrix-table td {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid #f1f5f9;
  border-right: 1px solid #f1f5f9;
}

.matrix-table tr:hover {
  background: #f8fafc;
}

.action-header-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.125rem;
  text-align: center;
}

.action-header-code {
  font-family: monospace;
  font-size: 0.6875rem;
  color: #94a3b8;
  font-weight: 400;
}

.sector-name-cell {
  font-weight: 700;
  color: #0f172a;
}

.sector-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.cond-badge {
  font-size: 0.6875rem;
  background: #fef3c7;
  color: #92400e;
  border: 1px solid #fde68a;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  font-weight: 600;
}

.loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 4rem 1rem;
  color: #64748b;
  font-weight: 500;
}

.loading-spinner {
  color: #1e40af;
}

.spin-anim {
  animation: rotateSpinner 0.8s linear infinite;
}

@keyframes rotateSpinner {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.fade-slide-enter-active,
.fade-slide-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}
.fade-slide-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.fade-slide-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.toast-container {
  position: fixed;
  bottom: 1.5rem;
  right: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  z-index: 50;
}

.toast-card {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.75rem 1rem;
  border-radius: 0.5rem;
  background: #ffffff;
  color: #0f172a;
  box-shadow:
    0 10px 15px -3px rgba(0, 0, 0, 0.1),
    0 4px 6px -4px rgba(0, 0, 0, 0.1);
  border-left: 4px solid #cbd5e1;
  min-width: 16rem;
  max-width: 24rem;
}

.toast-card--success {
  border-left-color: #166534;
  background: #f0fdf4;
  color: #166534;
}

.toast-card--error {
  border-left-color: #991b1b;
  background: #fef2f2;
  color: #991b1b;
}

.toast-icon {
  flex-shrink: 0;
}

.toast-message {
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.4;
}

.toast-anim-enter-active {
  transition: all 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}
.toast-anim-leave-active {
  transition: all 0.2s ease;
}
.toast-anim-enter-from {
  opacity: 0;
  transform: translateY(12px) scale(0.95);
}
.toast-anim-leave-to {
  opacity: 0;
  transform: translateX(20px);
}

.btn-edit-user {
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  color: #334155;
  padding: 0.375rem 0.75rem;
  border-radius: 0.375rem;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-edit-user:hover {
  background: #cbd5e1;
  color: #0f172a;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background-color: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 1rem;
}

.modal-window {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  width: 100%;
  max-width: 28rem;
  box-shadow:
    0 20px 25px -5px rgba(0, 0, 0, 0.1),
    0 10px 10px -5px rgba(0, 0, 0, 0.04);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.modal-header {
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #f8fafc;
}

.modal-title-text {
  font-size: 1rem;
  font-weight: 800;
  color: #0f172a;
}

.btn-close-modal {
  background: transparent;
  border: none;
  font-size: 1.5rem;
  font-weight: 300;
  color: #94a3b8;
  cursor: pointer;
  line-height: 1;
}

.btn-close-modal:hover {
  color: #0f172a;
}

.modal-body-content {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.modal-field-group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.modal-field-label {
  font-size: 0.6875rem;
  font-weight: 700;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.modal-field-val {
  font-size: 0.875rem;
  color: #0f172a;
}

.modal-field-code {
  font-family: monospace;
  font-weight: 600;
  background: #f1f5f9;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  font-size: 0.8125rem;
  color: #475569;
  align-self: flex-start;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin-top: 0.5rem;
  border-top: 1px dashed #e2e8f0;
  padding-top: 1rem;
}

.form-input-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.input-label-tag {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.modal-select-input {
  width: 100%;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #0f172a;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.375rem;
  outline: none;
  background: #ffffff;
  cursor: pointer;
  transition: border-color 0.15s;
}

.modal-select-input:focus {
  border-color: #1e40af;
}

.field-hint-text {
  font-size: 0.6875rem;
  color: #64748b;
  line-height: 1.4;
  margin: 0;
}

.modal-actions-row {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.btn-cancel {
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  color: #475569;
  padding: 0.5rem 1rem;
  border-radius: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-cancel:hover {
  background: #f8fafc;
  color: #0f172a;
}

.btn-save {
  background: #1d4ed8;
  border: 1px solid #1d4ed8;
  color: #ffffff;
  padding: 0.5rem 1rem;
  border-radius: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 700;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  transition: all 0.15s ease;
}

.btn-save:hover:not(:disabled) {
  opacity: 0.9;
}

.btn-save:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media (max-width: 760px) {
  .profile-config-card {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.85rem;
  }

  .profile-config-actions {
    justify-content: flex-start;
  }

  .wizard-overview {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.65rem;
  }

  .wizard-step-trigger {
    grid-template-columns: 2.25rem minmax(0, 1fr) 1.25rem;
    gap: 0.6rem;
    padding: 0.75rem;
  }

  .wizard-step-number {
    grid-column: 1;
    grid-row: 1;
  }
  .wizard-step-title {
    grid-column: 2;
    grid-row: 1;
  }
  .wizard-step-title small {
    white-space: normal;
  }
  .wizard-step-count {
    grid-column: 2;
    grid-row: 2;
    justify-self: start;
  }
  .wizard-chevron {
    grid-column: 3;
    grid-row: 1 / span 2;
  }

  .wizard-step-panel {
    padding: 0.1rem 0.75rem 0.75rem;
  }

  .step-panel-intro {
    align-items: flex-start;
    flex-direction: column;
    gap: 0.25rem;
  }

  .review-change {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.55rem;
  }

  .review-diff {
    justify-content: flex-start;
  }

  .wizard-review-actions {
    justify-content: flex-start;
    flex-wrap: wrap;
  }
}
</style>
