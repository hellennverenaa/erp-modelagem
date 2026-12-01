<script setup lang="ts">
import { CheckCircle2, RefreshCw, Search, XCircle } from '@lucide/vue'
import {
  isContaAdminAutomacao,
  isUsuarioAdminAutomacao,
  type RbacPerfil,
  type RbacSector,
  type RbacUser,
} from '../../composables/useAdminRbac'

defineProps<{
  filterText: string
  loadingUsers: boolean
  usersLoadError: string
  filteredUsers: RbacUser[]
  profiles: RbacPerfil[]
  sectors: RbacSector[]
  isAdminAutomacao: boolean
  updatingUserProfile: Record<string, boolean>
  updatingUserSlaPermission: Record<string, boolean>
  showEditModal: boolean
  selectedUser: RbacUser | null
  formUsuario: { perfilId: string; setorId: string }
}>()

const emit = defineEmits<{
  'update:filterText': [value: string]
  refresh: []
  'change-profile': [userId: string, event: Event]
  'toggle-sla': [user: RbacUser]
  'open-edit': [user: RbacUser]
  'close-edit': []
  'save-user': []
  'update:formUsuario': [value: { perfilId: string; setorId: string }]
}>()

function onFilterInput(event: Event) {
  emit('update:filterText', (event.target as HTMLInputElement).value)
}

function updateFormField(field: 'perfilId' | 'setorId', value: string, current: { perfilId: string; setorId: string }) {
  emit('update:formUsuario', {
    ...current,
    [field]: value,
  })
}
</script>

<template>
  <div class="tab-panel" role="tabpanel">
    <div class="panel-card">
      <!-- Filter Bar -->
      <div class="filter-bar">
        <div class="search-input-wrapper">
          <Search :size="16" class="search-icon" aria-hidden="true" />
          <input
            type="text"
            :value="filterText"
            placeholder="Filtrar por nome, usuário, perfil ou cargo..."
            class="search-input"
            @input="onFilterInput"
          />
        </div>
        <button
          class="refresh-btn"
          type="button"
          :disabled="loadingUsers"
          title="Atualizar dados"
          @click="emit('refresh')"
        >
          <RefreshCw :size="16" :class="{ 'spin-anim': loadingUsers }" aria-hidden="true" />
        </button>
      </div>

      <!-- Table Container -->
      <div class="table-outer">
        <div v-if="loadingUsers" class="loading-state">
          <RefreshCw :size="32" class="spin-anim loading-spinner" />
          <span>Carregando lista de colaboradores...</span>
        </div>

        <table v-else class="corp-table">
          <thead>
            <tr>
              <th>Nome Completo</th>
              <th>Usuário</th>
              <th class="min-w-[200px]">Cargo</th>
              <th>Perfil Acesso</th>
              <th class="min-w-[160px]">Setor Lotação</th>
              <th>Planta Fabril</th>
              <th class="text-center">Status</th>
              <th v-if="isAdminAutomacao" class="text-center">Pausar SLA</th>
              <th class="text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="usersLoadError">
              <td :colspan="isAdminAutomacao ? 9 : 8" class="table-empty" role="alert">
                {{ usersLoadError }}
              </td>
            </tr>
            <template v-else>
              <tr v-for="user in filteredUsers" :key="user.id">
                <td class="td-primary">
                  <div class="user-meta">
                    <span class="user-display-name">{{ user.nomeCompleto }}</span>
                    <span class="user-email">{{ user.email || 'Sem e-mail cadastrado' }}</span>
                  </div>
                </td>
                <td>
                  <code class="user-code">{{ user.usuario }}</code>
                </td>
                <td class="min-w-[200px] text-muted">{{ user.cargo }}</td>
                <td>
                  <div class="table-select-wrapper">
                    <select
                      :value="user.perfil?.id"
                      class="table-select-profile"
                      :disabled="updatingUserProfile[user.id] || isContaAdminAutomacao(user.usuario)"
                      @change="emit('change-profile', user.id, $event)"
                    >
                      <option
                        v-for="prof in profiles.filter(
                          (item) =>
                            item.ativo &&
                            (item.nome !== 'ADMIN_AUTOMACAO' || user.perfil?.nome === item.nome),
                        )"
                        :key="prof.id"
                        :value="prof.id"
                      >
                        {{ prof.nome }}
                      </option>
                    </select>
                    <RefreshCw
                      v-if="updatingUserProfile[user.id]"
                      :size="12"
                      class="spin-anim select-spinner"
                      aria-hidden="true"
                    />
                  </div>
                </td>
                <td class="min-w-[160px]">
                  <span class="text-muted">{{ user.setor?.nome || 'Geral/Global' }}</span>
                </td>
                <td class="text-muted">{{ user.planta?.nome || '-' }}</td>
                <td class="text-center">
                  <span
                    :class="[
                      'status-pill',
                      user.ativo ? 'status-pill--active' : 'status-pill--inactive',
                    ]"
                  >
                    <CheckCircle2 v-if="user.ativo" :size="12" aria-hidden="true" />
                    <XCircle v-else :size="12" aria-hidden="true" />
                    <span>{{ user.ativo ? 'Ativo' : 'Inativo' }}</span>
                  </span>
                </td>
                <td v-if="isAdminAutomacao" class="text-center">
                  <span v-if="isUsuarioAdminAutomacao(user)" class="text-xs font-medium text-slate-500">
                    Permanente
                  </span>
                  <button
                    v-else
                    type="button"
                    class="matrix-toggle"
                    :class="{ 'matrix-toggle--active': user.podeInterromperSla }"
                    role="switch"
                    :aria-checked="user.podeInterromperSla"
                    :aria-label="`${user.podeInterromperSla ? 'Revogar' : 'Conceder'} permissão de pausa do SLA para ${user.nomeCompleto}`"
                    :disabled="updatingUserSlaPermission[user.id]"
                    @click="emit('toggle-sla', user)"
                  >
                    <span class="matrix-toggle-thumb"></span>
                  </button>
                </td>
                <td class="text-center">
                  <button
                    type="button"
                    class="btn-edit-user"
                    :aria-label="`Editar colaborador ${user.nomeCompleto}`"
                    @click="emit('open-edit', user)"
                  >
                    <span>Editar</span>
                  </button>
                </td>
              </tr>
              <tr v-if="filteredUsers.length === 0">
                <td :colspan="isAdminAutomacao ? 9 : 8" class="table-empty">
                  Nenhum colaborador corresponde aos filtros de busca.
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODAL DE EDICAO DE COLABORADOR -->
    <Transition name="fade-slide">
      <div
        v-if="showEditModal && selectedUser"
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div class="modal-window">
          <header class="modal-header">
            <h2 id="modal-title" class="modal-title-text">Editar Colaborador</h2>
            <button
              type="button"
              class="btn-close-modal"
              aria-label="Fechar modal"
              @click="emit('close-edit')"
            >
              &times;
            </button>
          </header>

          <main class="modal-body-content">
            <div class="modal-field-group">
              <span class="modal-field-label">Nome Completo</span>
              <strong class="modal-field-val">{{ selectedUser.nomeCompleto }}</strong>
            </div>

            <div class="modal-field-group">
              <span class="modal-field-label">Usuario</span>
              <code class="modal-field-code">{{ selectedUser.usuario }}</code>
            </div>

            <div class="modal-field-group">
              <span class="modal-field-label">Cargo</span>
              <span class="modal-field-val text-muted">{{ selectedUser.cargo }}</span>
            </div>

            <form class="modal-form" @submit.prevent="emit('save-user')">
              <div class="form-input-group">
                <label for="modal-perfil" class="input-label-tag">Perfil de Acesso</label>
                <div class="select-wrapper">
                  <select
                    id="modal-perfil"
                    :value="formUsuario.perfilId"
                    class="modal-select-input"
                    required
                    @change="
                      updateFormField(
                        'perfilId',
                        ($event.target as HTMLSelectElement).value,
                        formUsuario,
                      )
                    "
                  >
                    <option
                      v-for="prof in profiles.filter(
                        (item) =>
                          item.ativo &&
                          (item.nome !== 'ADMIN_AUTOMACAO' ||
                            isContaAdminAutomacao(selectedUser?.usuario || '')),
                      )"
                      :key="prof.id"
                      :value="prof.id"
                    >
                      {{ prof.nome }}
                    </option>
                  </select>
                </div>
              </div>

              <div class="form-input-group">
                <label for="modal-setor" class="input-label-tag">Setor de Lotacao</label>
                <div class="select-wrapper">
                  <select
                    id="modal-setor"
                    :value="formUsuario.setorId"
                    class="modal-select-input"
                    @change="
                      updateFormField(
                        'setorId',
                        ($event.target as HTMLSelectElement).value,
                        formUsuario,
                      )
                    "
                  >
                    <option value="">Geral / Sem Setor Mapeado</option>
                    <option v-for="sec in sectors" :key="sec.id" :value="sec.id">
                      {{ sec.nome }}
                    </option>
                  </select>
                </div>
                <p class="field-hint-text">
                  Necessario para controle de bipagem e permissoes nos setores do chao de fabrica.
                </p>
              </div>

              <div class="modal-actions-row">
                <button type="button" class="btn-cancel" @click="emit('close-edit')">
                  Cancelar
                </button>
                <button
                  type="submit"
                  class="btn-save"
                  :disabled="updatingUserProfile[selectedUser.id]"
                >
                  <RefreshCw
                    v-if="updatingUserProfile[selectedUser.id]"
                    :size="14"
                    class="spin-anim"
                    aria-hidden="true"
                  />
                  <span>Salvar Alteracoes</span>
                </button>
              </div>
            </form>
          </main>
        </div>
      </div>
    </Transition>
  </div>
</template>
