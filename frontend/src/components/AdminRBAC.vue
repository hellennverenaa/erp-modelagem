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
  plantas,
  selectedPerfilId,
  isSelectedPerfilAdminAutomacao,
  manageableProfiles,
  isAdminAutomacao,
  currentUserId,
  canViewHistorico,
  selectableProfiles,
  expandedWizardStep,
  showProfileManager,
  configurationJustSaved,
  filterText,
  showPerfilModal,
  editingPerfilId,
  savingPerfil,
  deletingPerfilId,
  formPerfil,
  loadingUsers,
  usersLoadError,
  loadingRBAC,
  metadataLoadError,
  permissionLoadError,
  savingConfiguration,
  updatingUserProfile,
  showEditModal,
  selectedUser,
  formUsuario,
  showCreateUserModal,
  creatingUser,
  formNovoUsuario,
  toasts,
  globalActions,
  sectorActions,
  screenDefinitions,
  pendingChanges,
  pendingChangesByStep,
  activeWizardIndex,
  filteredUsers,
  fetchUsers,
  recarregarTudo,
  abrirNovoPerfil,
  editarPerfil,
  salvarPerfil,
  alternarStatusPerfil,
  excluirPerfil,
  abrirEditarUsuario,
  salvarUsuario,
  abrirCriarUsuario,
  criarUsuario,
  isAllowed,
  toggleWizardStep,
  moveWizardStep,
  togglePermission,
  discardConfiguration,
  saveConfiguration,
  selectProfile,
  switchTab,
  getActionLabel,
} = useAdminRbac()
</script>

<template>
  <div class="rbac-container">
    <!-- Header Principal -->
    <PageHeader
      title="Gestão de Perfis & Permissões"
      :breadcrumbs="[{ label: 'Administração' }, { label: 'Permissões RBAC' }]"
    >
      <template #actions>
        <RouterLink
          v-if="canViewHistorico"
          :to="{ path: '/dashboard/historico', query: { categoria: 'RBAC' } }"
          class="btn-refresh"
          title="Ver histórico de acessos"
        >
          <Activity :size="16" aria-hidden="true" />
          <span>Histórico de Acessos</span>
        </RouterLink>
        <button
          type="button"
          class="btn-refresh"
          :disabled="loadingUsers || loadingRBAC"
          title="Recarregar dados RBAC"
          @click="recarregarTudo"
        >
          <RefreshCw
            :size="16"
            :class="{ 'spin-anim': loadingUsers || loadingRBAC }"
            aria-hidden="true"
          />
          <span>{{ loadingUsers || loadingRBAC ? 'Sincronizando...' : 'Recarregar' }}</span>
        </button>
      </template>
    </PageHeader>

    <p v-if="!isAdminAutomacao" class="text-xs text-slate-500" role="note">
      A equipe de automação gerencia o acesso a esta Matriz e o perfil ADMIN_AUTOMACAO.
    </p>

    <!-- Barra de Navegação por Abas (Pílulas limpas no padrão de Configurações do Sistema) -->
    <nav class="rbac-tabs-nav" role="tablist" aria-label="Abas de Permissões RBAC">
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'usuarios' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'usuarios'"
        @click="switchTab('usuarios')"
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
        @click="switchTab('permissoes')"
      >
        <Sliders :size="16" aria-hidden="true" />
        <span>Matriz de Acessos</span>
      </button>
    </nav>

    <!-- Conteúdo Principal -->
    <div class="tab-content">
      <RbacUsersTab
        v-if="activeTab === 'usuarios'"
        v-model:filter-text="filterText"
        v-model:form-usuario="formUsuario"
        v-model:form-novo-usuario="formNovoUsuario"
        :loading-users="loadingUsers"
        :users-load-error="usersLoadError"
        :filtered-users="filteredUsers"
        :profiles="profiles"
        :sectors="sectors"
        :plantas="plantas"
        :is-admin-automacao="isAdminAutomacao"
        :current-user-id="currentUserId"
        :updating-user-profile="updatingUserProfile"
        :show-edit-modal="showEditModal"
        :selected-user="selectedUser"
        :on-save-user="salvarUsuario"
        :show-create-modal="showCreateUserModal"
        :creating-user="creatingUser"
        :on-create-user="criarUsuario"
        @refresh="fetchUsers"
        @open-edit="abrirEditarUsuario"
        @close-edit="showEditModal = false"
        @open-create="abrirCriarUsuario"
        @close-create="showCreateUserModal = false"
      />

      <div v-else-if="activeTab === 'permissoes'" class="tab-panel" role="tabpanel">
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
            :deleting-perfil-id="deletingPerfilId"
            :on-save-perfil="salvarPerfil"
            :on-toggle-profile-status="alternarStatusPerfil"
            :on-delete-profile="excluirPerfil"
            @select-profile="selectProfile"
            @toggle-profile-manager="showProfileManager = !showProfileManager"
            @open-new-profile="abrirNovoPerfil"
            @edit-profile="editarPerfil"
            @close-perfil-modal="showPerfilModal = false"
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
            :is-selected-perfil-admin-automacao="isSelectedPerfilAdminAutomacao"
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
    </div>

    <!-- Toast Notification Container -->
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
.rbac-container {
  --rbac-primary: #2563eb;
  --rbac-ink: #0f172a;
  --rbac-muted: #64748b;
  --rbac-line: #e2e8f0;
  --rbac-surface: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
}

/* Botões Header */
.btn-refresh {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  color: #475569;
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-refresh:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #1e293b;
}
.btn-refresh:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* Abas em Pílulas Limpas (Padrão Configurações do Sistema) */
.rbac-tabs-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.875rem;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
  white-space: nowrap;
}

.tab-btn:hover {
  color: #1e293b;
  background: #f8fafc;
  border-color: #cbd5e1;
}

.tab-btn.active {
  color: #1d4ed8;
  background: #eff6ff;
  border-color: #bfdbfe;
}

.tab-content {
  position: relative;
}

.tab-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* Seções e Tabelas Limpas (100% Largura) */
.section-block {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  width: 100%;
}

.section-title-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: #1e293b;
}

.table-container {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
  text-align: left;
}

.data-table th {
  background: #f8fafc;
  color: #475569;
  font-weight: 700;
  padding: 0.625rem 0.875rem;
  border-bottom: 1px solid #e2e8f0;
  white-space: nowrap;
}

.data-table td {
  padding: 0.75rem 0.875rem;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}

.data-table tr:hover {
  background: #f8fafc;
}

.clickable-row {
  cursor: pointer;
  transition: background 0.15s;
}

.clickable-row:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: -2px;
}

.row-manage-hint {
  display: inline-flex;
  align-items: center;
  color: #94a3b8;
  transition: color 0.15s;
}

.clickable-row:hover .row-manage-hint {
  color: #2563eb;
}

.neutral-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.15rem 0.55rem;
  font-size: 0.6875rem;
  font-weight: 600;
  color: #334155;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 9999px;
  white-space: nowrap;
}

.neutral-badge.is-muted {
  color: #64748b;
  background: #f8fafc;
  border-color: #e2e8f0;
}

.empty-cell {
  text-align: center;
  color: #94a3b8;
  padding: 2rem !important;
}

.text-muted {
  color: #64748b;
}

/* Matriz de Permissões */
.matrix-setup {
  display: flex;
  flex-direction: column;
  gap: 1rem;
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
  background: #e2e8f0;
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
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.wizard-step--active {
  border-color: #bfdbfe;
  box-shadow: 0 2px 10px rgb(37 99 235 / 6%);
}

.wizard-step-heading {
  margin: 0;
}

.wizard-step-trigger {
  display: grid;
  width: 100%;
  grid-template-columns: 2.25rem minmax(0, 1fr) auto 1.25rem;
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
  background: #f8fafc;
}

.wizard-step-trigger:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: -2px;
}

.wizard-step-number {
  display: grid;
  width: 2.125rem;
  height: 2.125rem;
  place-items: center;
  color: #475569;
  font-size: 0.75rem;
  font-weight: 700;
  background: #f1f5f9;
  border-radius: 0.5rem;
}

.wizard-step--active .wizard-step-number {
  color: #ffffff;
  background: var(--rbac-primary);
}

.wizard-step-title {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

.wizard-step-title strong {
  font-size: 0.875rem;
}

.wizard-step-title small {
  overflow: hidden;
  color: var(--rbac-muted);
  font-size: 0.75rem;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wizard-step-count {
  padding: 0.25rem 0.6rem;
  color: #475569;
  font-size: 0.6875rem;
  font-weight: 600;
  background: #f1f5f9;
  border-radius: 999px;
  white-space: nowrap;
}

.wizard-step-count--pending {
  color: #1d4ed8;
  background: #eff6ff;
}

.wizard-chevron {
  color: #64748b;
  transition: transform 160ms ease;
}

.chevron-open {
  transform: rotate(180deg);
}

.wizard-step-panel {
  padding: 0.15rem 1rem 1rem;
  border-top: 1px solid #f1f5f9;
}

.step-panel-intro {
  display: flex;
  align-items: baseline;
  gap: 0.65rem;
  padding: 0.85rem 0;
}

.step-panel-intro p {
  margin: 0;
  color: #64748b;
  font-size: 0.8rem;
  line-height: 1.45;
}

.wizard-navigation {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 2.75rem;
  margin-top: 0.85rem;
  padding-top: 0.85rem;
  border-top: 1px solid #f1f5f9;
}

.wizard-navigation-note {
  color: var(--rbac-muted);
  font-size: 0.75rem;
}

.wizard-navigation-note--end {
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
  border-top: 1px solid #e2e8f0;
}

.review-change {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(160px, auto);
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 0.25rem;
  border-bottom: 1px solid #f1f5f9;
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
  padding: 0.25rem 0.5rem;
  border-radius: 0.375rem;
  white-space: nowrap;
}

.review-before {
  color: #475569;
  background: #f1f5f9;
}

.review-after--allowed {
  color: #1d4ed8;
  font-weight: 600;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
}

.review-after--blocked {
  color: #475569;
  font-weight: 600;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
}

.review-success {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.85rem 1rem;
  color: #1d4ed8;
  font-size: 0.82rem;
  font-weight: 600;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 0.6rem;
}

.wizard-review-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.75rem;
  padding-top: 1rem;
}

.global-actions-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
  gap: 0.75rem;
}

.global-action-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 0.875rem 1rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
}

.global-action-card:hover {
  border-color: #cbd5e1;
}

.action-info {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.action-title-label {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #0f172a;
  margin: 0;
}

/* Toggle Switch (Azul / Neutro) */
.matrix-toggle {
  width: 2.5rem;
  height: 1.375rem;
  background-color: #cbd5e1;
  border: 1px solid #cbd5e1;
  border-radius: 9999px;
  position: relative;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  padding: 0;
  outline: none;
  transition: background-color 0.2s, border-color 0.2s;
}

.matrix-toggle:focus-visible {
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.2);
}

.matrix-toggle--active {
  background-color: #2563eb;
  border-color: #2563eb;
}

.matrix-toggle-thumb {
  width: 1rem;
  height: 1rem;
  background-color: #ffffff;
  border-radius: 50%;
  position: absolute;
  left: 2px;
  transition: transform 0.2s;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
}

.matrix-toggle--active .matrix-toggle-thumb {
  transform: translateX(18px);
}

.matrix-toggle:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.matrix-toggle--active:disabled {
  opacity: 0.72;
}

/* Loading & Spin */
.card-loading {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 3rem 1.5rem;
}

.loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 3rem 1rem;
  color: #64748b;
  font-size: 0.875rem;
  font-weight: 500;
}

.loading-spinner {
  color: #2563eb;
}

.spin-anim {
  animation: rotateSpinner 0.8s linear infinite;
}

@keyframes rotateSpinner {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* Toasts (Estritamente Azul / Neutro) */
.toast-container {
  position: fixed;
  bottom: 1.5rem;
  right: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  z-index: 10050;
}

.toast-card {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.75rem 1rem;
  border-radius: 0.5rem;
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #e2e8f0;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.08);
  border-left: 4px solid #64748b;
  min-width: 16rem;
  max-width: 24rem;
}

.toast-card--success {
  border-left-color: #2563eb;
  background: #eff6ff;
  color: #1e3a8a;
  border-color: #bfdbfe;
}

.toast-card--error {
  border-left-color: #475569;
  background: #f8fafc;
  color: #0f172a;
  border-color: #cbd5e1;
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
  transition: all 0.25s ease;
}
.toast-anim-leave-active {
  transition: all 0.2s ease;
}
.toast-anim-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.toast-anim-leave-to {
  opacity: 0;
  transform: translateX(16px);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 760px) {
  .wizard-overview {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.65rem;
  }

  .wizard-step-trigger {
    grid-template-columns: 2.125rem minmax(0, 1fr) 1.25rem;
    gap: 0.6rem;
    padding: 0.75rem;
  }

  .wizard-step-count {
    display: none;
  }
}
</style>
