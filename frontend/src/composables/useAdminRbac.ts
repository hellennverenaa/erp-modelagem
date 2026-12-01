import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import api from '../api/axios'
import { authStore } from '../api/auth.store'

export interface RbacUser {
  id: string
  nomeCompleto: string
  usuario: string
  cargo: string
  email: string | null
  ativo: boolean
  ultimoAcesso: string | null
  perfil: {
    id: string
    nome: string
    descricao: string | null
  }
  planta: {
    id: string
    nome: string
  }
  setorId: string | null
  setor: {
    id: string
    nome: string
  } | null
  podeInterromperSla: boolean
}

export interface RbacPerfil {
  id: string
  nome: string
  descricao: string | null
  ativo: boolean
}

export interface RbacSector {
  id: string
  nome: string
  isCondicional: boolean
}

export interface RbacPermission {
  id?: string
  perfilId: string
  setorId: string | null
  acao: string
  permitido: boolean
}

export interface PermissionDefinition {
  acao: string
  label: string
}

export interface ScreenDefinition {
  routeName: string
  routePath: string
  label: string
  viewPermission: string
  editPermission?: string
}

export interface PermissionCatalog {
  screens: ScreenDefinition[]
  globalActions: PermissionDefinition[]
  sectorActions: PermissionDefinition[]
}

export interface RbacToast {
  id: number
  message: string
  type: 'success' | 'error'
}

export interface AuditEntry {
  id: string
  acao: string
  entidadeTipo: string
  dadosAnteriores: Record<string, unknown> | null
  dadosNovos: Record<string, unknown> | null
  createdAt: string
  usuario: { nomeCompleto: string; usuario: string } | null
}

export type WizardStep = 'telas' | 'globais' | 'setores' | 'revisao'

export interface PendingChangeItem {
  key: string
  section: string
  label: string
  scope: string | null
  before: string
  after: string
  permitido: boolean
}

const contasAdminAutomacao = new Set([
  'hellen.magalhaes',
  'jose.falcao',
  'leone.santana',
])

export function isContaAdminAutomacao(usuario: string): boolean {
  return contasAdminAutomacao.has(usuario.trim().toLowerCase())
}

export function isUsuarioAdminAutomacao(user: RbacUser): boolean {
  return user.perfil?.nome === 'ADMIN_AUTOMACAO' && isContaAdminAutomacao(user.usuario)
}

export function isPerfilSistema(nome: string): boolean {
  return ['ADMIN', 'VISUALIZADOR', 'ADMIN_AUTOMACAO'].includes(nome)
}

export function formatChangeCount(count: number): string {
  return count === 1 ? '1 mudança' : `${count} mudanças`
}

export const wizardSteps: Array<{ id: WizardStep; title: string; description: string }> = [
  {
    id: 'telas',
    title: 'Acesso às telas',
    description: 'Escolha quais áreas do ERP o perfil pode consultar ou editar.',
  },
  {
    id: 'globais',
    title: 'Ações globais',
    description: 'Configure ações que valem para toda a aplicação.',
  },
  {
    id: 'setores',
    title: 'Permissões por setor',
    description: 'Defina as operações disponíveis em cada setor ativo.',
  },
  {
    id: 'revisao',
    title: 'Revisão',
    description: 'Confira as diferenças antes de gravá-las.',
  },
]

export function useAdminRbac() {
  const activeTab = ref<'usuarios' | 'permissoes' | 'auditoria'>('usuarios')
  const users = ref<RbacUser[]>([])
  const profiles = ref<RbacPerfil[]>([])
  const sectors = ref<RbacSector[]>([])
  const permissions = ref<RbacPermission[]>([])
  const persistedPermissions = ref<RbacPermission[]>([])
  const permissionCatalog = ref<PermissionCatalog>({
    screens: [],
    globalActions: [],
    sectorActions: [],
  })

  const selectedPerfilId = ref<string>('')
  const manageableProfiles = computed(() =>
    profiles.value.filter(
      (profile) => authStore.isAdminAutomacao.value || profile.nome !== 'ADMIN_AUTOMACAO',
    ),
  )
  const isAdminAutomacao = computed(() => authStore.isAdminAutomacao.value)
  const selectableProfiles = computed(() =>
    manageableProfiles.value.filter((profile) => profile.ativo),
  )

  const expandedWizardStep = ref<WizardStep | null>('telas')
  const showProfileManager = ref(false)
  const configurationJustSaved = ref(false)
  const filterText = ref<string>('')
  const showPerfilModal = ref(false)
  const editingPerfilId = ref<string | null>(null)
  const savingPerfil = ref(false)
  const formPerfil = ref({ nome: '', descricao: '' })

  const loadingUsers = ref(false)
  const usersLoadError = ref('')
  const loadingRBAC = ref(false)
  const metadataLoadError = ref('')
  const permissionLoadError = ref('')
  const savingConfiguration = ref(false)
  let permissionFetchSequence = 0

  const showAudit = ref(false)
  const auditLoading = ref(false)
  const auditError = ref('')
  const auditItems = ref<AuditEntry[]>([])
  const auditTotal = ref(0)

  const updatingUserProfile = ref<Record<string, boolean>>({})
  const updatingUserSlaPermission = ref<Record<string, boolean>>({})
  const showEditModal = ref(false)
  const selectedUser = ref<RbacUser | null>(null)
  const formUsuario = ref({ perfilId: '', setorId: '' })

  const toasts = ref<RbacToast[]>([])
  let toastIdCounter = 0
  const toastTimers = new Set<ReturnType<typeof setTimeout>>()

  function showToast(message: string, type: 'success' | 'error' = 'success') {
    const id = toastIdCounter++
    toasts.value.push({ id, message, type })
    const timer = setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id)
      toastTimers.delete(timer)
    }, 4000)
    toastTimers.add(timer)
  }

  async function fetchUsers() {
    loadingUsers.value = true
    usersLoadError.value = ''
    try {
      const { data } = await api.get('/admin/usuarios')
      users.value = data
    } catch (error: any) {
      usersLoadError.value = error.response?.data?.error || 'Falha ao carregar lista de usuários.'
      users.value = []
      showToast(usersLoadError.value, 'error')
    } finally {
      loadingUsers.value = false
    }
  }

  async function fetchMetadata() {
    metadataLoadError.value = ''
    try {
      const [profilesRes, sectorsRes, catalogRes] = await Promise.all([
        api.get('/admin/perfis'),
        api.get('/admin/setores'),
        api.get('/admin/permissoes/catalogo'),
      ])
      profiles.value = profilesRes.data
      sectors.value = sectorsRes.data
      permissionCatalog.value = catalogRes.data

      if (!selectableProfiles.value.some((profile) => profile.id === selectedPerfilId.value)) {
        selectedPerfilId.value = selectableProfiles.value[0]?.id || ''
      }
    } catch (error: any) {
      metadataLoadError.value =
        error.response?.data?.error ||
        'Erro ao carregar perfis, setores e catálogo de permissões.'
      showToast(metadataLoadError.value, 'error')
    }
  }

  function abrirNovoPerfil() {
    editingPerfilId.value = null
    formPerfil.value = { nome: '', descricao: '' }
    showPerfilModal.value = true
  }

  function editarPerfil(perfil: RbacPerfil) {
    editingPerfilId.value = perfil.id
    formPerfil.value = { nome: perfil.nome, descricao: perfil.descricao || '' }
    showPerfilModal.value = true
  }

  async function salvarPerfil() {
    if (savingConfiguration.value) return
    if (
      pendingPermissions.value.length &&
      !window.confirm('Descartar as alterações não salvas da matriz antes de salvar o perfil?')
    ) {
      return
    }
    const nome = formPerfil.value.nome.trim()
    if (nome.length < 2) {
      showToast('Informe um nome de perfil com pelo menos 2 caracteres.', 'error')
      return
    }

    savingPerfil.value = true
    try {
      const payload = { nome, descricao: formPerfil.value.descricao.trim() || null }
      const response = editingPerfilId.value
        ? await api.patch(`/admin/perfis/${editingPerfilId.value}`, payload)
        : await api.post('/admin/perfis', payload)

      const perfilSalvo = response.data as RbacPerfil
      resetConfigurationDraft()
      const isEditing = editingPerfilId.value !== null
      showPerfilModal.value = false
      await fetchMetadata()
      selectedPerfilId.value = perfilSalvo.id
      showToast(isEditing ? 'Perfil atualizado.' : 'Perfil criado.')
    } catch (error: any) {
      showToast(error.response?.data?.error || 'Não foi possível salvar o perfil.', 'error')
    } finally {
      savingPerfil.value = false
    }
  }

  async function alternarStatusPerfil(perfil: RbacPerfil) {
    if (savingConfiguration.value) return
    if (
      pendingPermissions.value.length &&
      !window.confirm('Descartar as alterações não salvas da matriz?')
    ) {
      return
    }
    const ativo = !perfil.ativo
    if (!ativo && isPerfilSistema(perfil.nome)) {
      showToast(`O perfil ${perfil.nome} é protegido.`, 'error')
      return
    }
    if (
      !ativo &&
      !window.confirm(
        `Desativar o perfil ${perfil.nome}? Usuários vinculados precisam ser reatribuídos antes.`,
      )
    ) {
      return
    }

    try {
      await api.patch(`/admin/perfis/${perfil.id}`, { ativo })
      resetConfigurationDraft()
      await fetchMetadata()
      if (!ativo && selectedPerfilId.value === perfil.id) {
        selectedPerfilId.value = profiles.value.find((item) => item.ativo)?.id || ''
      }
      showToast(ativo ? 'Perfil reativado.' : 'Perfil desativado.')
    } catch (error: any) {
      showToast(
        error.response?.data?.error || 'Não foi possível alterar o status do perfil.',
        'error',
      )
    }
  }

  async function fetchPermissions(
    profileId = selectedPerfilId.value,
    options: { clearBeforeLoad?: boolean; notifyError?: boolean } = {},
  ): Promise<boolean> {
    const requestSequence = ++permissionFetchSequence
    const { clearBeforeLoad = true, notifyError = true } = options

    if (!profileId) {
      permissions.value = []
      persistedPermissions.value = []
      permissionLoadError.value = ''
      loadingRBAC.value = false
      return true
    }

    loadingRBAC.value = true
    permissionLoadError.value = ''
    if (clearBeforeLoad) {
      permissions.value = []
      persistedPermissions.value = []
    }

    try {
      const { data } = await api.get(`/admin/permissoes/${profileId}`)
      if (requestSequence !== permissionFetchSequence || profileId !== selectedPerfilId.value) {
        return false
      }

      const loadedPermissions = data.map((item: RbacPermission) => ({ ...item }))
      permissions.value = loadedPermissions.map((item: RbacPermission) => ({ ...item }))
      persistedPermissions.value = loadedPermissions
      return true
    } catch (error: any) {
      if (requestSequence !== permissionFetchSequence || profileId !== selectedPerfilId.value) {
        return false
      }

      const message = error.response?.data?.error || 'Erro ao obter matriz de acessos.'
      permissionLoadError.value = notifyError ? message : ''
      if (notifyError) showToast(message, 'error')
      return false
    } finally {
      if (requestSequence === permissionFetchSequence) loadingRBAC.value = false
    }
  }

  async function alterarPerfilColaborador(usuarioId: string, event: Event) {
    const target = event.target as HTMLSelectElement
    const novoPerfilId = target.value

    updatingUserProfile.value[usuarioId] = true
    try {
      await api.put(`/admin/usuarios/${usuarioId}/perfil`, {
        perfilId: novoPerfilId,
      })

      showToast('Perfil do colaborador atualizado com sucesso.')

      const idx = users.value.findIndex((u) => u.id === usuarioId)
      if (idx !== -1) {
        const perfilEncontrado = profiles.value.find((p) => p.id === novoPerfilId)
        if (perfilEncontrado) {
          users.value[idx].perfil = {
            id: perfilEncontrado.id,
            nome: perfilEncontrado.nome,
            descricao: perfilEncontrado.descricao,
          }
        }
      }
    } catch (error: any) {
      showToast(
        error.response?.data?.error || 'Falha ao atualizar perfil do colaborador.',
        'error',
      )
      await fetchUsers()
    } finally {
      updatingUserProfile.value[usuarioId] = false
    }
  }

  async function alternarPermissaoPausaSla(user: RbacUser) {
    if (
      !isAdminAutomacao.value ||
      isUsuarioAdminAutomacao(user) ||
      updatingUserSlaPermission.value[user.id]
    ) {
      return
    }

    updatingUserSlaPermission.value[user.id] = true
    try {
      const { data } = await api.patch(`/admin/usuarios/${user.id}/permissao-pausa-sla`, {
        permitido: !user.podeInterromperSla,
      })
      user.podeInterromperSla = data.podeInterromperSla === true
      showToast(
        user.podeInterromperSla
          ? `Permissão para interromper o SLA concedida a ${user.nomeCompleto}.`
          : `Permissão para interromper o SLA removida de ${user.nomeCompleto}.`,
      )
    } catch (error: any) {
      showToast(
        error.response?.data?.error || 'Não foi possível atualizar a permissão de pausa do SLA.',
        'error',
      )
      await fetchUsers()
    } finally {
      updatingUserSlaPermission.value[user.id] = false
    }
  }

  function abrirEditarUsuario(user: RbacUser) {
    selectedUser.value = user
    formUsuario.value = {
      perfilId: user.perfil?.id || '',
      setorId: user.setorId || '',
    }
    showEditModal.value = true
  }

  async function salvarUsuario() {
    if (!selectedUser.value) return

    const id = selectedUser.value.id
    updatingUserProfile.value[id] = true
    try {
      const payload = {
        perfilId: formUsuario.value.perfilId,
        setorId: formUsuario.value.setorId || null,
      }

      await api.put(`/admin/usuarios/${id}/perfil`, payload)

      showToast('Colaborador atualizado com sucesso.')
      showEditModal.value = false
      await fetchUsers()
    } catch (error: any) {
      showToast(error.response?.data?.error || 'Falha ao atualizar colaborador.', 'error')
    } finally {
      if (selectedUser.value && selectedUser.value.id === id) {
        updatingUserProfile.value[id] = false
      }
    }
  }

  function isAllowed(setorId: string | null, acao: string): boolean {
    const perm = permissions.value.find((p) => p.setorId === setorId && p.acao === acao)
    return perm ? perm.permitido : false
  }

  function permissionKey(permission: Pick<RbacPermission, 'setorId' | 'acao'>): string {
    return `${permission.setorId || 'global'}|${permission.acao}`
  }

  const globalActions = computed(() =>
    permissionCatalog.value.globalActions.map(({ acao }) => acao),
  )
  const sectorActions = computed(() =>
    permissionCatalog.value.sectorActions.map(({ acao }) => acao),
  )
  const screenDefinitions = computed(() => permissionCatalog.value.screens)

  const pendingPermissions = computed(() =>
    permissions.value.filter((permission) => {
      const persisted = persistedPermissions.value.find(
        (item) => permissionKey(item) === permissionKey(permission),
      )
      return permission.permitido !== (persisted?.permitido ?? false)
    }),
  )

  const pendingChanges = computed<PendingChangeItem[]>(() =>
    pendingPermissions.value.map((permission) => {
      const previous = persistedPermissions.value.find(
        (item) => permissionKey(item) === permissionKey(permission),
      )
      const screen = screenDefinitions.value.find(
        (item) => item.viewPermission === permission.acao || item.editPermission === permission.acao,
      )
      const globalAction = permissionCatalog.value.globalActions.find(
        (item) => item.acao === permission.acao,
      )
      const sectorAction = permissionCatalog.value.sectorActions.find(
        (item) => item.acao === permission.acao,
      )
      const sectorName = permission.setorId
        ? sectors.value.find((item) => item.id === permission.setorId)?.nome || 'Setor'
        : null
      const section = screen
        ? 'Acesso às telas'
        : globalAction
          ? 'Ações globais'
          : 'Permissões por setor'
      const permissionType = screen
        ? screen.editPermission === permission.acao
          ? 'Editar'
          : 'Visualizar'
        : globalAction || sectorAction
          ? (globalAction || sectorAction)!.label
          : permission.acao
      return {
        key: permissionKey(permission),
        section,
        label: screen?.label || permissionType,
        scope: screen ? permissionType : sectorName,
        before: previous?.permitido ? 'Permitido' : 'Bloqueado',
        after: permission.permitido ? 'Permitido' : 'Bloqueado',
        permitido: permission.permitido,
      }
    }),
  )

  const pendingChangesByStep = computed<Record<WizardStep, number>>(() => ({
    telas: pendingChanges.value.filter((item) => item.section === 'Acesso às telas').length,
    globais: pendingChanges.value.filter((item) => item.section === 'Ações globais').length,
    setores: pendingChanges.value.filter((item) => item.section === 'Permissões por setor').length,
    revisao: pendingChanges.value.length,
  }))

  const activeWizardIndex = computed(() =>
    wizardSteps.findIndex((step) => step.id === expandedWizardStep.value),
  )

  function toggleWizardStep(step: WizardStep) {
    expandedWizardStep.value = expandedWizardStep.value === step ? null : step
  }

  function moveWizardStep(direction: -1 | 1) {
    const current = Math.max(0, activeWizardIndex.value)
    const next = Math.min(wizardSteps.length - 1, Math.max(0, current + direction))
    expandedWizardStep.value = wizardSteps[next].id
  }

  function togglePermission(setorId: string | null, acao: string) {
    if (savingConfiguration.value) return
    if (acao === 'TELA_GESTAO_RBAC' && !authStore.isAdminAutomacao.value) return
    configurationJustSaved.value = false
    const screen = screenDefinitions.value.find(
      (item) => item.viewPermission === acao || item.editPermission === acao,
    )
    const nextValue = !isAllowed(setorId, acao)
    const apply = (action: string, permitido: boolean) => {
      const existing = permissions.value.find(
        (item) => item.setorId === setorId && item.acao === action,
      )
      if (existing) existing.permitido = permitido
      else {
        permissions.value.push({
          perfilId: selectedPerfilId.value,
          setorId,
          acao: action,
          permitido,
        })
      }
    }
    apply(acao, nextValue)
    if (screen?.editPermission === acao && nextValue) apply(screen.viewPermission, true)
    if (screen?.viewPermission === acao && !nextValue && screen.editPermission) {
      apply(screen.editPermission, false)
    }
  }

  function resetConfigurationDraft() {
    permissions.value = persistedPermissions.value.map((item) => ({ ...item }))
    configurationJustSaved.value = false
  }

  function discardConfiguration() {
    if (!pendingChanges.value.length) {
      showToast('Não há alterações pendentes para descartar.')
      return
    }
    resetConfigurationDraft()
    showToast('Rascunho descartado. Nenhuma alteração pendente foi gravada.')
  }

  async function saveConfiguration() {
    const profileId = selectedPerfilId.value
    const changesToSave = pendingPermissions.value.map(
      ({ perfilId, setorId, acao, permitido }) => ({ perfilId, setorId, acao, permitido }),
    )
    if (!changesToSave.length || savingConfiguration.value) return

    const savedPermissionsSnapshot = permissions.value.map((item) => ({ ...item }))
    savingConfiguration.value = true
    try {
      try {
        await api.put('/admin/permissoes', changesToSave)
      } catch (error: any) {
        showToast(error.response?.data?.error || 'Falha ao salvar configuração do perfil.', 'error')
        return
      }

      const refreshed = await fetchPermissions(profileId, {
        clearBeforeLoad: false,
        notifyError: false,
      })
      const notices: string[] = []
      if (!refreshed) {
        if (selectedPerfilId.value === profileId) {
          permissions.value = savedPermissionsSnapshot.map((item) => ({ ...item }))
          persistedPermissions.value = savedPermissionsSnapshot.map((item) => ({ ...item }))
          configurationJustSaved.value = true
        }
        notices.push('não foi possível recarregar a matriz')
      } else {
        configurationJustSaved.value = true
      }

      if (authStore.user.value?.perfilId === profileId) {
        try {
          await authStore.refreshCurrentUser()
        } catch {
          notices.push('a sessão atual não foi atualizada')
        }
      }

      if (notices.length) {
        showToast(`Permissões salvas, mas ${notices.join(' e ')}.`, 'error')
      } else {
        showToast('Configuração do perfil salva no banco de dados.')
      }
    } finally {
      savingConfiguration.value = false
    }
  }

  function selectProfile(event: Event) {
    const target = event.target as HTMLSelectElement
    if (
      pendingPermissions.value.length &&
      !window.confirm('Descartar as alterações não salvas deste perfil?')
    ) {
      target.value = selectedPerfilId.value
      return
    }
    selectedPerfilId.value = target.value
  }

  async function toggleAudit() {
    showAudit.value = !showAudit.value
    if (showAudit.value) await fetchAudit(true)
  }

  async function fetchAudit(reset = false) {
    auditLoading.value = true
    auditError.value = ''
    try {
      const offset = reset ? 0 : auditItems.value.length
      const { data } = await api.get('/admin/auditoria/rbac', { params: { offset, limit: 30 } })
      auditItems.value = reset ? data.items : [...auditItems.value, ...data.items]
      auditTotal.value = data.total
    } catch (error: any) {
      auditError.value = error.response?.data?.error || 'Falha ao carregar auditoria.'
    } finally {
      auditLoading.value = false
    }
  }

  function getActionLabel(action: string): string {
    return (
      [
        ...permissionCatalog.value.globalActions,
        ...permissionCatalog.value.sectorActions,
      ].find((definition) => definition.acao === action)?.label || action
    )
  }

  const filteredUsers = computed(() => {
    if (!filterText.value.trim()) return users.value
    const query = filterText.value.toLowerCase()
    return users.value.filter(
      (u) =>
        u.nomeCompleto.toLowerCase().includes(query) ||
        u.usuario.toLowerCase().includes(query) ||
        u.cargo.toLowerCase().includes(query) ||
        (u.perfil && u.perfil.nome.toLowerCase().includes(query)),
    )
  })

  watch(selectedPerfilId, (profileId) => {
    expandedWizardStep.value = 'telas'
    configurationJustSaved.value = false
    void fetchPermissions(profileId)
  })

  function protectUnsavedDraft(event: BeforeUnloadEvent) {
    if (!pendingPermissions.value.length) return
    event.preventDefault()
    event.returnValue = ''
  }

  onBeforeRouteLeave(() => {
    if (savingConfiguration.value) {
      showToast('Aguarde o salvamento da configuração antes de sair.', 'error')
      return false
    }
    if (!pendingPermissions.value.length) return true
    return window.confirm('Existem alterações de permissões não salvas. Deseja sair e descartá-las?')
  })

  onMounted(() => {
    window.addEventListener('beforeunload', protectUnsavedDraft)
    void fetchUsers()
    void fetchMetadata()
  })

  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', protectUnsavedDraft)
    for (const timer of toastTimers) {
      clearTimeout(timer)
    }
    toastTimers.clear()
  })

  return {
    activeTab,
    users,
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
    showAudit,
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
    toggleAudit,
    fetchAudit,
    getActionLabel,
  }
}
