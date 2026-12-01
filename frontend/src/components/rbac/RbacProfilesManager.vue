<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { isPerfilSistema, type RbacPerfil } from '../../composables/useAdminRbac'

defineProps<{
  selectedPerfilId: string
  profiles: RbacPerfil[]
  selectableProfiles: RbacPerfil[]
  manageableProfiles: RbacPerfil[]
  showProfileManager: boolean
  loadingRBAC: boolean
  savingConfiguration: boolean
  metadataLoadError: string
  showPerfilModal: boolean
  editingPerfilId: string | null
  savingPerfil: boolean
  formPerfil: { nome: string; descricao: string }
}>()

const emit = defineEmits<{
  'select-profile': [event: Event]
  'toggle-profile-manager': []
  'open-new-profile': []
  'edit-profile': [profile: RbacPerfil]
  'toggle-profile-status': [profile: RbacPerfil]
  'close-perfil-modal': []
  'save-perfil': []
  'update:formPerfil': [value: { nome: string; descricao: string }]
}>()

function updatePerfilField(
  field: 'nome' | 'descricao',
  value: string,
  current: { nome: string; descricao: string },
) {
  emit('update:formPerfil', {
    ...current,
    [field]: value,
  })
}
</script>

<template>
  <div>
    <section class="profile-config-card" aria-label="Perfil em configuração">
      <div class="profile-choice">
        <label for="perfil-select" class="dropdown-label">Perfil de usuário</label>
        <div class="select-wrapper">
          <select
            id="perfil-select"
            :value="selectedPerfilId"
            class="perfil-select"
            :disabled="loadingRBAC || savingConfiguration"
            @change="emit('select-profile', $event)"
          >
            <option v-for="prof in selectableProfiles" :key="prof.id" :value="prof.id">
              {{ prof.nome }} — {{ prof.descricao || 'Sem descrição' }}
            </option>
          </select>
        </div>
        <p
          v-if="profiles.find((profile) => profile.id === selectedPerfilId)?.descricao"
          class="profile-current-description"
        >
          {{ profiles.find((profile) => profile.id === selectedPerfilId)?.descricao }}
        </p>
        <p v-if="metadataLoadError" class="field-hint-text" role="alert">
          {{ metadataLoadError }}
        </p>
      </div>
      <div class="profile-config-actions">
        <button
          type="button"
          class="btn-edit-user"
          :aria-expanded="showProfileManager"
          aria-controls="rbac-profile-manager"
          @click="emit('toggle-profile-manager')"
        >
          {{
            showProfileManager
              ? 'Fechar perfis'
              : `Gerenciar perfis (${manageableProfiles.length})`
          }}
          <ChevronDown
            :size="15"
            :class="{ 'chevron-open': showProfileManager }"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          class="btn-save"
          :disabled="savingConfiguration"
          @click="emit('open-new-profile')"
        >
          Novo perfil
        </button>
      </div>
    </section>

    <section
      v-show="showProfileManager"
      id="rbac-profile-manager"
      class="profile-manager-panel mt-4"
      aria-label="Gerenciar perfis"
    >
      <div v-for="profile in manageableProfiles" :key="profile.id" class="profile-row">
        <div class="profile-row-info">
          <strong>{{ profile.nome }}</strong>
          <span>{{ profile.descricao || 'Sem descrição' }}</span>
        </div>
        <span
          :class="[
            'status-pill',
            profile.ativo ? 'status-pill--active' : 'status-pill--inactive',
          ]"
        >
          {{ profile.ativo ? 'Ativo' : 'Inativo' }}
        </span>
        <button
          type="button"
          class="btn-edit-user"
          :disabled="savingConfiguration"
          @click="emit('edit-profile', profile)"
        >
          Editar
        </button>
        <button
          type="button"
          class="btn-edit-user"
          :disabled="savingConfiguration || (isPerfilSistema(profile.nome) && profile.ativo)"
          @click="emit('toggle-profile-status', profile)"
        >
          {{ profile.ativo ? 'Desativar' : 'Reativar' }}
        </button>
      </div>
      <p v-if="manageableProfiles.length === 0" class="field-hint-text">
        Nenhum perfil disponível para gerenciamento.
      </p>
    </section>

    <!-- MODAL NOVO / EDITAR PERFIL -->
    <Transition name="fade-slide">
      <div
        v-if="showPerfilModal"
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="perfil-modal-title"
      >
        <div class="modal-window">
          <header class="modal-header">
            <h2 id="perfil-modal-title" class="modal-title-text">
              {{ editingPerfilId ? 'Editar perfil' : 'Novo perfil de acesso' }}
            </h2>
            <button
              type="button"
              class="btn-close-modal"
              aria-label="Fechar modal"
              @click="emit('close-perfil-modal')"
            >
              &times;
            </button>
          </header>
          <form class="modal-body-content" @submit.prevent="emit('save-perfil')">
            <div class="form-input-group">
              <label for="perfil-nome" class="input-label-tag">Nome do perfil</label>
              <input
                id="perfil-nome"
                :value="formPerfil.nome"
                class="modal-select-input"
                maxlength="50"
                :disabled="!!editingPerfilId && isPerfilSistema(formPerfil.nome)"
                required
                @input="
                  updatePerfilField('nome', ($event.target as HTMLInputElement).value, formPerfil)
                "
              />
            </div>
            <div class="form-input-group">
              <label for="perfil-descricao" class="input-label-tag">Descrição</label>
              <textarea
                id="perfil-descricao"
                :value="formPerfil.descricao"
                class="modal-select-input"
                maxlength="500"
                rows="3"
                @input="
                  updatePerfilField(
                    'descricao',
                    ($event.target as HTMLTextAreaElement).value,
                    formPerfil,
                  )
                "
              ></textarea>
            </div>
            <div class="modal-actions-row">
              <button type="button" class="btn-cancel" @click="emit('close-perfil-modal')">
                Cancelar
              </button>
              <button type="submit" class="btn-save" :disabled="savingPerfil">
                {{ savingPerfil ? 'Salvando…' : 'Salvar perfil' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Transition>
  </div>
</template>
