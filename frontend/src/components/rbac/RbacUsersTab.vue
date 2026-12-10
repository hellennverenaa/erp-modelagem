<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, ChevronRight, Loader2, Users, X } from '@lucide/vue'
import FilterBar from '../ui/FilterBar.vue'
import {
  isUsuarioAdminAutomacao,
  type RbacPerfil,
  type RbacPlanta,
  type RbacSector,
  type RbacUser,
} from '../../composables/useAdminRbac'

export interface UserEditForm {
  perfilId: string
  setorId: string
  plantaId: string
  ativo: boolean
  podeInterromperSla: boolean
}

const props = defineProps<{
  filterText: string
  loadingUsers: boolean
  usersLoadError: string
  filteredUsers: RbacUser[]
  profiles: RbacPerfil[]
  sectors: RbacSector[]
  plantas: RbacPlanta[]
  isAdminAutomacao: boolean
  currentUserId: string
  updatingUserProfile: Record<string, boolean>
  showEditModal: boolean
  selectedUser: RbacUser | null
  formUsuario: UserEditForm
  onSaveUser: () => Promise<{ ok: boolean; error?: string }>
}>()

const emit = defineEmits<{
  'update:filterText': [value: string]
  refresh: []
  'open-edit': [user: RbacUser]
  'close-edit': []
  'update:formUsuario': [value: UserEditForm]
}>()

const modalError = ref('')

watch(
  () => props.showEditModal,
  (open) => {
    if (open) modalError.value = ''
  },
)

const isBusy = computed(
  () => Boolean(props.selectedUser && props.updatingUserProfile[props.selectedUser.id]),
)

const isSelfUser = computed(() =>
  Boolean(props.selectedUser && props.selectedUser.id === props.currentUserId),
)

const isSelectedPerfilAdminAutomacao = computed(() => {
  const perfilSelecionado = props.profiles.find((item) => item.id === props.formUsuario.perfilId)
  if (perfilSelecionado) {
    return perfilSelecionado.nome?.trim().toUpperCase() === 'ADMIN_AUTOMACAO'
  }
  return isUsuarioAdminAutomacao(props.selectedUser)
})

const availableProfilesForUser = computed(() =>
  props.profiles.filter(
    (item) =>
      (item.ativo || item.id === props.selectedUser?.perfil?.id) &&
      (item.nome !== 'ADMIN_AUTOMACAO' || props.isAdminAutomacao),
  ),
)

const sectorsForSelectedPlant = computed(() => {
  const targetPlantId = props.formUsuario.plantaId || props.selectedUser?.planta?.id || ''
  return props.sectors.filter((sec) => !sec.plantaId || !targetPlantId || sec.plantaId === targetPlantId)
})

function updateFormField<K extends keyof UserEditForm>(field: K, value: UserEditForm[K]) {
  const next: UserEditForm = {
    ...props.formUsuario,
    [field]: value,
  }
  if (field === 'plantaId') {
    const validSector = props.sectors.some(
      (sec) => sec.id === next.setorId && (!sec.plantaId || sec.plantaId === value),
    )
    if (!validSector) next.setorId = ''
  }
  emit('update:formUsuario', next)
}

async function handleSave() {
  if (isBusy.value) return
  modalError.value = ''
  const res = await props.onSaveUser()
  if (!res.ok && res.error) {
    modalError.value = res.error
  }
}
</script>

<template>
  <div class="tab-panel" role="tabpanel">
    <div class="section-block">
      <div class="section-title-wrap justify-between flex-wrap gap-3">
        <FilterBar
          :model-value="filterText"
          class="flex-1"
          placeholder="Buscar por nome, usuário, perfil, unidade ou setor..."
          aria-label="Filtrar colaboradores"
          @update:model-value="emit('update:filterText', $event)"
        />
      </div>

      <div class="table-container">
        <div v-if="loadingUsers" class="loading-state">
          <Loader2 :size="26" class="spin-anim loading-spinner" />
          <span>Carregando colaboradores...</span>
        </div>

        <table v-else class="data-table">
          <thead>
            <tr>
              <th>Colaborador</th>
              <th>Perfil</th>
              <th>Unidade / Setor</th>
              <th class="text-right" style="width: 140px;">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="usersLoadError">
              <td colspan="4" class="empty-cell" role="alert">
                {{ usersLoadError }}
              </td>
            </tr>
            <template v-else>
              <tr
                v-for="user in filteredUsers"
                :key="user.id"
                class="clickable-row"
                tabindex="0"
                @click="emit('open-edit', user)"
                @keydown.enter.prevent="emit('open-edit', user)"
              >
                <td>
                  <div class="flex flex-col">
                    <span class="font-semibold text-slate-900">{{ user.nomeCompleto }}</span>
                    <span class="text-xs text-slate-500">
                      @{{ user.usuario }}{{ user.cargo ? ` · ${user.cargo}` : '' }}
                    </span>
                  </div>
                </td>
                <td class="text-sm font-medium text-slate-700">
                  {{ user.perfil?.nome || '-' }}
                </td>
                <td class="text-sm text-slate-600">
                  {{ user.planta?.nome || '-' }} · {{ user.setor?.nome || 'Geral/Global' }}
                </td>
                <td class="text-right">
                  <div class="inline-flex items-center justify-end gap-2">
                    <span class="neutral-badge" :class="{ 'is-muted': !user.ativo }">
                      {{ user.ativo ? 'Ativo' : 'Inativo' }}
                    </span>
                    <span class="row-manage-hint">
                      <ChevronRight :size="15" aria-hidden="true" />
                    </span>
                  </div>
                </td>
              </tr>
              <tr v-if="filteredUsers.length === 0">
                <td colspan="4" class="empty-cell">
                  Nenhum colaborador corresponde aos filtros de busca.
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal de Gerenciamento do Colaborador -->
    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="showEditModal && selectedUser"
          class="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Gerenciar Colaborador"
          @click.self="!isBusy && emit('close-edit')"
          @keydown.esc="!isBusy && emit('close-edit')"
        >
          <section class="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <header class="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <Users :size="18" aria-hidden="true" />
                </div>
                <div class="min-w-0">
                  <h3 class="truncate text-base font-semibold text-slate-900">
                    {{ selectedUser.nomeCompleto }}
                  </h3>
                  <p class="truncate text-xs text-slate-500">
                    @{{ selectedUser.usuario }}{{ selectedUser.cargo ? ` · ${selectedUser.cargo}` : '' }}
                  </p>
                </div>
              </div>
              <button
                type="button"
                class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="Fechar modal"
                :disabled="isBusy"
                @click="emit('close-edit')"
              >
                <X :size="18" aria-hidden="true" />
              </button>
            </header>

            <form @submit.prevent="handleSave">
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
                  <label for="modal-perfil" class="text-xs font-semibold text-slate-700">
                    Perfil de Acesso
                  </label>
                  <select
                    id="modal-perfil"
                    :value="formUsuario.perfilId"
                    class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-500"
                    :disabled="isBusy || isSelfUser"
                    required
                    @change="updateFormField('perfilId', ($event.target as HTMLSelectElement).value)"
                  >
                    <option
                      v-for="prof in availableProfilesForUser"
                      :key="prof.id"
                      :value="prof.id"
                    >
                      {{ prof.nome }}
                    </option>
                  </select>
                </div>

                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div class="flex flex-col gap-1.5">
                    <label for="modal-planta" class="text-xs font-semibold text-slate-700">
                      Planta Fabril
                    </label>
                    <select
                      v-if="isAdminAutomacao && plantas.length > 0"
                      id="modal-planta"
                      :value="formUsuario.plantaId"
                      class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50"
                      :disabled="isBusy"
                      @change="updateFormField('plantaId', ($event.target as HTMLSelectElement).value)"
                    >
                      <option v-for="planta in plantas" :key="planta.id" :value="planta.id">
                        {{ planta.nome }}
                      </option>
                    </select>
                    <div
                      v-else
                      class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
                    >
                      {{ selectedUser.planta?.nome || '-' }}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <label for="modal-status" class="text-xs font-semibold text-slate-700">
                      Status
                    </label>
                    <select
                      id="modal-status"
                      :value="formUsuario.ativo ? 'ativo' : 'inativo'"
                      class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-500"
                      :disabled="isBusy || isSelfUser"
                      @change="
                        updateFormField(
                          'ativo',
                          ($event.target as HTMLSelectElement).value === 'ativo',
                        )
                      "
                    >
                      <option value="ativo">Ativo</option>
                      <option value="inativo">Inativo</option>
                    </select>
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <label for="modal-setor" class="text-xs font-semibold text-slate-700">
                    Setor de Lotação
                  </label>
                  <select
                    id="modal-setor"
                    :value="formUsuario.setorId"
                    class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50"
                    :disabled="isBusy"
                    @change="updateFormField('setorId', ($event.target as HTMLSelectElement).value)"
                  >
                    <option value="">Geral / Global</option>
                    <option v-for="sec in sectorsForSelectedPlant" :key="sec.id" :value="sec.id">
                      {{ sec.nome }}
                    </option>
                  </select>
                  <p class="text-[11px] text-slate-500">
                    Define o setor padrão para bipagem e apontamento no chão de fábrica.
                  </p>
                </div>

                <div
                  v-if="isAdminAutomacao"
                  class="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                >
                  <div>
                    <p class="text-xs font-semibold text-slate-800">Pausar SLA na Esteira</p>
                    <p class="text-[11px] text-slate-500">
                      Permite interromper o prazo de etapas em andamento.
                    </p>
                  </div>
                  <span
                    v-if="isSelectedPerfilAdminAutomacao"
                    class="text-xs font-medium text-slate-500"
                  >
                    Permanente
                  </span>
                  <button
                    v-else
                    type="button"
                    class="matrix-toggle"
                    :class="{ 'matrix-toggle--active': formUsuario.podeInterromperSla }"
                    role="switch"
                    :aria-checked="formUsuario.podeInterromperSla"
                    aria-label="Permitir pausar SLA"
                    :disabled="isBusy"
                    @click="updateFormField('podeInterromperSla', !formUsuario.podeInterromperSla)"
                  >
                    <span class="matrix-toggle-thumb"></span>
                  </button>
                </div>
              </div>

              <footer class="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
                <button
                  type="button"
                  class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  :disabled="isBusy"
                  @click="emit('close-edit')"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  class="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
                  :disabled="isBusy"
                >
                  <Loader2 v-if="isBusy" :size="15" class="animate-spin" aria-hidden="true" />
                  <span>Salvar alterações</span>
                </button>
              </footer>
            </form>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
