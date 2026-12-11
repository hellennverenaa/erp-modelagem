<script setup lang="ts">
import { ref, watch } from 'vue'
import { AlertCircle, ChevronDown, Loader2, Plus, ShieldCheck, X } from '@lucide/vue'
import { isPerfilSistema, type RbacPerfil } from '../../composables/useAdminRbac'

const props = defineProps<{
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
  deletingPerfilId: string | null
  formPerfil: { nome: string; descricao: string }
  onSavePerfil: () => Promise<{ ok: boolean; error?: string }>
  onToggleProfileStatus: (profile: RbacPerfil) => Promise<{ ok: boolean; error?: string }>
  onDeleteProfile: (profile: RbacPerfil) => Promise<{ ok: boolean; error?: string }>
}>()

const emit = defineEmits<{
  'select-profile': [event: Event]
  'toggle-profile-manager': []
  'open-new-profile': []
  'edit-profile': [profile: RbacPerfil]
  'close-perfil-modal': []
  'update:formPerfil': [value: { nome: string; descricao: string }]
}>()

const modalError = ref('')
const managerError = ref('')
const confirmAction = ref<{ perfilId: string; mode: 'desativar' | 'excluir' } | null>(null)

watch(
  () => props.showPerfilModal,
  (open) => {
    if (open) modalError.value = ''
  },
)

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

async function handleSavePerfil() {
  if (props.savingPerfil) return
  modalError.value = ''
  const res = await props.onSavePerfil()
  if (!res.ok && res.error) {
    modalError.value = res.error
  }
}

async function handleConfirmToggleStatus(profile: RbacPerfil) {
  managerError.value = ''
  const res = await props.onToggleProfileStatus(profile)
  if (res.ok) {
    confirmAction.value = null
  } else {
    confirmAction.value = null
    managerError.value = res.error || 'Não foi possível alterar o status do perfil.'
  }
}

async function handleConfirmDelete(profile: RbacPerfil) {
  managerError.value = ''
  const res = await props.onDeleteProfile(profile)
  if (res.ok) {
    confirmAction.value = null
  } else {
    confirmAction.value = null
    managerError.value = res.error || 'Não foi possível excluir o perfil.'
  }
}

function clicarDesativarOuReativar(profile: RbacPerfil) {
  managerError.value = ''
  if (profile.ativo) {
    confirmAction.value = { perfilId: profile.id, mode: 'desativar' }
  } else {
    void handleConfirmToggleStatus(profile)
  }
}
</script>

<template>
  <div>
    <section
      class="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
      aria-label="Perfil em configuração"
    >
      <div class="flex flex-1 flex-col gap-1.5 max-w-xl">
        <label
          for="perfil-select"
          class="text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Perfil de acesso em configuração
        </label>
        <select
          id="perfil-select"
          :value="selectedPerfilId"
          class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50"
          :disabled="loadingRBAC || savingConfiguration"
          @change="emit('select-profile', $event)"
        >
          <option v-for="prof in selectableProfiles" :key="prof.id" :value="prof.id">
            {{ prof.nome }}{{ prof.descricao ? ` — ${prof.descricao}` : '' }}
          </option>
        </select>
        <p v-if="metadataLoadError" class="text-xs font-medium text-slate-700" role="alert">
          {{ metadataLoadError }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          :aria-expanded="showProfileManager"
          aria-controls="rbac-profile-manager"
          @click="emit('toggle-profile-manager')"
        >
          <span>
            {{
              showProfileManager
                ? 'Fechar perfis'
                : `Gerenciar perfis (${manageableProfiles.length})`
            }}
          </span>
          <ChevronDown
            :size="15"
            class="transition-transform"
            :class="{ 'rotate-180': showProfileManager }"
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
          :disabled="savingConfiguration"
          @click="emit('open-new-profile')"
        >
          <Plus :size="16" aria-hidden="true" />
          <span>Novo Perfil</span>
        </button>
      </div>
    </section>

    <section
      v-show="showProfileManager"
      id="rbac-profile-manager"
      class="mt-3 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
      aria-label="Gerenciar perfis"
    >
      <div
        v-if="managerError"
        role="alert"
        class="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
      >
        <AlertCircle :size="15" class="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
        <span>{{ managerError }}</span>
      </div>

      <div
        v-for="profile in manageableProfiles"
        :key="profile.id"
        class="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-white p-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <strong class="text-sm font-semibold text-slate-900">{{ profile.nome }}</strong>
              <span class="neutral-badge" :class="{ 'is-muted': !profile.ativo }">
                {{ profile.ativo ? 'Ativo' : 'Inativo' }}
              </span>
            </div>
            <p class="mt-0.5 truncate text-xs text-slate-500">
              {{ profile.descricao || 'Sem descrição' }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              :disabled="savingConfiguration || deletingPerfilId === profile.id"
              @click="emit('edit-profile', profile)"
            >
              Editar
            </button>
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              :disabled="
                savingConfiguration ||
                deletingPerfilId === profile.id ||
                (isPerfilSistema(profile.nome) && profile.ativo)
              "
              @click="clicarDesativarOuReativar(profile)"
            >
              {{ profile.ativo ? 'Desativar' : 'Reativar' }}
            </button>
            <button
              v-if="!isPerfilSistema(profile.nome)"
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              :disabled="savingConfiguration || deletingPerfilId === profile.id"
              @click="
                managerError = '';
                confirmAction = { perfilId: profile.id, mode: 'excluir' }
              "
            >
              Excluir
            </button>
          </div>
        </div>

        <!-- Confirmação inline -->
        <div
          v-if="confirmAction?.perfilId === profile.id"
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
        >
          <span class="text-xs text-slate-700">
            {{
              confirmAction.mode === 'excluir'
                ? `Excluir permanentemente o perfil "${profile.nome}"? Só é permitido se não houver colaboradores vinculados.`
                : `Desativar o perfil "${profile.nome}"? Colaboradores vinculados precisam ser reatribuídos antes.`
            }}
          </span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              @click="confirmAction = null"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
              :disabled="deletingPerfilId === profile.id"
              @click="
                confirmAction?.mode === 'excluir'
                  ? handleConfirmDelete(profile)
                  : handleConfirmToggleStatus(profile)
              "
            >
              <Loader2
                v-if="deletingPerfilId === profile.id"
                :size="12"
                class="animate-spin"
                aria-hidden="true"
              />
              <span>
                {{ confirmAction.mode === 'excluir' ? 'Confirmar exclusão' : 'Confirmar desativação' }}
              </span>
            </button>
          </div>
        </div>
      </div>

      <p v-if="manageableProfiles.length === 0" class="text-xs text-slate-500">
        Nenhum perfil disponível para gerenciamento.
      </p>
    </section>

    <!-- Modal Novo / Editar Perfil -->
    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="showPerfilModal"
          class="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perfil-modal-title"
          @click.self="!savingPerfil && emit('close-perfil-modal')"
          @keydown.esc="!savingPerfil && emit('close-perfil-modal')"
        >
          <section class="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <header class="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div class="flex items-center gap-2.5">
                <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <ShieldCheck :size="18" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="perfil-modal-title" class="text-base font-semibold text-slate-900">
                    {{ editingPerfilId ? 'Editar Perfil' : 'Novo Perfil de Acesso' }}
                  </h2>
                  <p class="text-xs text-slate-500">
                    Defina o nome e a finalidade do perfil na matriz RBAC.
                  </p>
                </div>
              </div>
              <button
                type="button"
                class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="Fechar modal"
                :disabled="savingPerfil"
                @click="emit('close-perfil-modal')"
              >
                <X :size="18" aria-hidden="true" />
              </button>
            </header>

            <form @submit.prevent="handleSavePerfil">
              <div class="flex flex-col gap-4 p-5">
                <div
                  v-if="modalError"
                  role="alert"
                  class="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700"
                >
                  <AlertCircle :size="16" class="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span>{{ modalError }}</span>
                </div>

                <div class="flex flex-col gap-1.5">
                  <label for="perfil-nome" class="text-xs font-semibold text-slate-700">
                    Nome do Perfil
                  </label>
                  <input
                    id="perfil-nome"
                    :value="formPerfil.nome"
                    class="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-500"
                    maxlength="50"
                    placeholder="Ex: AUDITOR_QUALIDADE"
                    :disabled="!!editingPerfilId && isPerfilSistema(formPerfil.nome)"
                    required
                    @input="
                      updatePerfilField('nome', ($event.target as HTMLInputElement).value, formPerfil)
                    "
                  />
                </div>

                <div class="flex flex-col gap-1.5">
                  <label for="perfil-descricao" class="text-xs font-semibold text-slate-700">
                    Descrição
                  </label>
                  <textarea
                    id="perfil-descricao"
                    :value="formPerfil.descricao"
                    class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                    maxlength="500"
                    rows="3"
                    placeholder="Descreva as responsabilidades deste perfil..."
                    @input="
                      updatePerfilField(
                        'descricao',
                        ($event.target as HTMLTextAreaElement).value,
                        formPerfil,
                      )
                    "
                  ></textarea>
                </div>
              </div>

              <footer class="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
                <button
                  type="button"
                  class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  :disabled="savingPerfil"
                  @click="emit('close-perfil-modal')"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  class="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
                  :disabled="savingPerfil"
                >
                  <Loader2 v-if="savingPerfil" :size="15" class="animate-spin" aria-hidden="true" />
                  <span>Salvar perfil</span>
                </button>
              </footer>
            </form>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
