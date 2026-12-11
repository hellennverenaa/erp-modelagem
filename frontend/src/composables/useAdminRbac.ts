import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import axios from 'axios'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import { useConfirmModal } from './useConfirmModal'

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
  plantaId?: string
  isCondicional: boolean
  ativo?: boolean
}

export interface RbacPlanta {
  id: string
  nome: string
  ativo: boolean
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

export interface CreateUsuarioForm {
  usuario: string
  nomeCompleto: string
  perfilId: string
  plantaId: string
  setorId: string
}

export function isUsuarioAdminAutomacao(user?: Pick<RbacUser, 'perfil'> | null): boolean {
  return user?.perfil?.nome?.trim().toUpperCase() === 'ADMIN_AUTOMACAO'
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
  const { confirm } = useConfirmModal()
  const activeTab = ref<'usuarios' | 'permissoes'>('usuarios')
  const users = ref<RbacUser[]>([])
  const profiles = ref<RbacPerfil[]>([])
  const sectors = ref<RbacSector[]>([])
  const plantas = ref<RbacPlanta[]>([])
  const permissions = ref<RbacPermission[]>([])
  const persistedPermissions = ref<RbacPermission[]>([])
  const permissionCatalog = ref<PermissionCatalog>({
    screens: [],
    globalActions: [],
    sectorActions: [],
  })

  const selectedPerfilId = ref<string>('')
  const selectedPerfil = computed(
    () => profiles.value.find((profile) => profile.id === selectedPerfilId.value) ?? null,
  )
  const isSelectedPerfilAdminAutomacao = computed(
    () => selectedPerfil.value?.nome?.trim().toUpperCase() === 'ADMIN_AUTOMACAO',
  )
  const manageableProfiles = computed(() =>
    profiles.value.filter(
      (profile) => authStore.isAdminAutomacao.value || profile.nome !== 'ADMIN_AUTOMACAO',
    ),
  )
  const isAdminAutomacao = computed(() => authStore.isAdminAutomacao.value)
  const currentUserId = computed(() => authStore.user.value?.id || '')
  const canViewHistorico = computed(() =>
    isAdminAutomacao.value || authStore.hasPermission('TELA_HISTORICO_MOVIMENTACOES'),
  )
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
  const deletingPerfilId = ref<string | null>(null)
  const formPerfil = ref({ nome: '', descricao: '' })

  const loadingUsers = ref(false)
  const usersLoadError = ref('')
  const loadingRBAC = ref(false)
  const metadataLoadError = ref('')
  const permissionLoadError = ref('')
  const savingConfiguration = ref(false)
  let permissionFetchSequence = 0
  let usersTabLoaded = false
  let userFormOptionsLoaded = false
  let permissionsTabLoaded = false
  let usersAbortController: AbortController | null = null
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null

  const updatingUserProfile = ref<Record<string, boolean>>({})
  const showEditModal = ref(false)
  const selectedUser = ref<RbacUser | null>(null)
  const formUsuario = ref({
    perfilId: '',
    setorId: '',
    plantaId: '',
    ativo: true,
    podeInterromperSla: false,
  })

  const showCreateUserModal = ref(false)
  const creatingUser = ref(false)
  const formNovoUsuario = ref<CreateUsuarioForm>({
    usuario: '',
    nomeCompleto: '',
    perfilId: '',
    plantaId: '',
    setorId: '',
  })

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

  async function fetchUsers(query = filterText.value) {
    usersAbortController?.abort()
    const controller = new AbortController()
    usersAbortController = controller
    loadingUsers.value = true
    usersLoadError.value = ''
    try {
      const trimmed = query.trim()
      const { data } = await api.get('/admin/usuarios', {
        params: trimmed ? { q: trimmed } : undefined,
        signal: controller.signal,
      })
      if (usersAbortController !== controller) return
      users.value = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : [])
      usersTabLoaded = true
    } catch (error: any) {
      if (
        axios.isCancel(error) ||
        error?.code === 'ERR_CANCELED' ||
        error?.name === 'AbortError'
      ) {
        return
      }
      if (usersAbortController !== controller) return
      usersLoadError.value = error.response?.data?.error || 'Falha ao carregar lista de usuários.'
      users.value = []
      showToast(usersLoadError.value, 'error')
    } finally {
      if (usersAbortController === controller) {
        loadingUsers.value = false
      }
    }
  }

  async function fetchUserFormOptions() {
    metadataLoadError.value = ''
    try {
      const [profilesRes, sectorsRes, plantasRes] = await Promise.all([
        api.get('/admin/perfis'),
        api.get('/admin/setores', isAdminAutomacao.value ? { params: { incluirInativos: true } } : undefined),
        api.get('/admin/plantas'),
      ])
      profiles.value = profilesRes.data
      sectors.value = (Array.isArray(sectorsRes.data) ? sectorsRes.data : []).filter(
        (sector: RbacSector) => sector.ativo !== false,
      )
      plantas.value = Array.isArray(plantasRes.data) ? plantasRes.data : []
      userFormOptionsLoaded = true

      if (!selectableProfiles.value.some((profile) => profile.id === selectedPerfilId.value)) {
        selectedPerfilId.value = selectableProfiles.value[0]?.id || ''
      }

      if (showCreateUserModal.value) {
        if (!formNovoUsuario.value.perfilId) {
          formNovoUsuario.value.perfilId = selectableProfiles.value[0]?.id || ''
        }
        if (!formNovoUsuario.value.plantaId) {
          formNovoUsuario.value.plantaId =
            authStore.plantaAtivaId?.value ||
            authStore.user.value?.plantaId ||
            plantas.value[0]?.id ||
            ''
        }
      }
    } catch (error: any) {
      metadataLoadError.value =
        error.response?.data?.error ||
        'Erro ao carregar perfis, setores e unidades.'
      showToast(metadataLoadError.value, 'error')
    }
  }

  async function fetchMetadata() {
    metadataLoadError.value = ''
    try {
      const [catalogRes] = await Promise.all([
        api.get('/admin/permissoes/catalogo'),
        userFormOptionsLoaded ? Promise.resolve() : fetchUserFormOptions(),
      ])
      permissionCatalog.value = catalogRes.data
      permissionsTabLoaded = true
    } catch (error: any) {
      metadataLoadError.value =
        error.response?.data?.error ||
        'Erro ao carregar perfis, setores e catálogo de permissões.'
      showToast(metadataLoadError.value, 'error')
    }
  }

  async function recarregarTudo() {
    if (activeTab.value === 'permissoes') {
      userFormOptionsLoaded = false
      await fetchMetadata()
      if (selectedPerfilId.value) {
        await fetchPermissions(selectedPerfilId.value)
      }
      return
    }
    userFormOptionsLoaded = false
    await fetchUsers()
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

  async function salvarPerfil(): Promise<{ ok: boolean; error?: string }> {
    if (savingConfiguration.value) return { ok: false, error: 'Aguarde o salvamento da matriz.' }
    const nome = formPerfil.value.nome.trim()
    if (nome.length < 2) {
      const msg = 'Informe um nome de perfil com pelo menos 2 caracteres.'
      showToast(msg, 'error')
      return { ok: false, error: msg }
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
      userFormOptionsLoaded = false
      await fetchMetadata()
      selectedPerfilId.value = perfilSalvo.id
      showToast(isEditing ? 'Perfil atualizado.' : 'Perfil criado.')
      return { ok: true }
    } catch (error: any) {
      const msg = error.response?.data?.error || 'Não foi possível salvar o perfil.'
      showToast(msg, 'error')
      return { ok: false, error: msg }
    } finally {
      savingPerfil.value = false
    }
  }

  async function alternarStatusPerfil(perfil: RbacPerfil): Promise<{ ok: boolean; error?: string }> {
    if (savingConfiguration.value) return { ok: false, error: 'Aguarde o salvamento da matriz.' }
    const ativo = !perfil.ativo
    if (!ativo && isPerfilSistema(perfil.nome)) {
      const msg = `O perfil ${perfil.nome} é protegido.`
      showToast(msg, 'error')
      return { ok: false, error: msg }
    }

    try {
      await api.patch(`/admin/perfis/${perfil.id}`, { ativo })
      resetConfigurationDraft()
      userFormOptionsLoaded = false
      await fetchMetadata()
      if (!ativo && selectedPerfilId.value === perfil.id) {
        selectedPerfilId.value = profiles.value.find((item) => item.ativo)?.id || ''
      }
      showToast(ativo ? 'Perfil reativado.' : 'Perfil desativado.')
      return { ok: true }
    } catch (error: any) {
      const msg = error.response?.data?.error || 'Não foi possível alterar o status do perfil.'
      showToast(msg, 'error')
      return { ok: false, error: msg }
    }
  }

  async function excluirPerfil(perfil: RbacPerfil): Promise<{ ok: boolean; error?: string }> {
    if (savingConfiguration.value || deletingPerfilId.value) {
      return { ok: false, error: 'Operação em andamento.' }
    }
    if (isPerfilSistema(perfil.nome)) {
      const msg = `O perfil ${perfil.nome} é protegido e não pode ser excluído.`
      showToast(msg, 'error')
      return { ok: false, error: msg }
    }

    deletingPerfilId.value = perfil.id
    try {
      await api.delete(`/admin/perfis/${perfil.id}`)
      resetConfigurationDraft()
      userFormOptionsLoaded = false
      await fetchMetadata()
      if (selectedPerfilId.value === perfil.id) {
        selectedPerfilId.value = selectableProfiles.value[0]?.id || ''
      }
      showToast('Perfil excluído com sucesso.')
      return { ok: true }
    } catch (error: any) {
      const msg = error.response?.data?.error || 'Não foi possível excluir o perfil.'
      showToast(msg, 'error')
      return { ok: false, error: msg }
    } finally {
      deletingPerfilId.value = null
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

  function abrirEditarUsuario(user: RbacUser) {
    selectedUser.value = user
    formUsuario.value = {
      perfilId: user.perfil?.id || '',
      setorId: user.setorId || '',
      plantaId: user.planta?.id || '',
      ativo: user.ativo,
      podeInterromperSla: user.podeInterromperSla,
    }
    showEditModal.value = true
    if (!userFormOptionsLoaded) {
      void fetchUserFormOptions()
    }
  }

  function abrirCriarUsuario() {
    formNovoUsuario.value = {
      usuario: '',
      nomeCompleto: '',
      perfilId: selectableProfiles.value[0]?.id || '',
      plantaId:
        authStore.plantaAtivaId?.value ||
        authStore.user.value?.plantaId ||
        plantas.value[0]?.id ||
        '',
      setorId: '',
    }
    showCreateUserModal.value = true
    if (!userFormOptionsLoaded) {
      void fetchUserFormOptions()
    }
  }

  async function criarUsuario(): Promise<{ ok: boolean; error?: string; code?: string }> {
    if (creatingUser.value) return { ok: false, error: 'Operação em andamento.' }

    const usuario = formNovoUsuario.value.usuario.trim().toLowerCase()
    const nomeCompleto = formNovoUsuario.value.nomeCompleto.trim()
    const perfilId = formNovoUsuario.value.perfilId

    if (usuario.length < 2) {
      return { ok: false, error: 'Informe o login corporativo com pelo menos 2 caracteres.' }
    }
    if (nomeCompleto.length < 2) {
      return { ok: false, error: 'Informe o nome completo com pelo menos 2 caracteres.' }
    }
    if (!perfilId) {
      return { ok: false, error: 'Selecione um perfil de acesso.' }
    }

    creatingUser.value = true
    try {
      const payload: {
        usuario: string
        nomeCompleto: string
        perfilId: string
        plantaId?: string
        setorId?: string | null
      } = {
        usuario,
        nomeCompleto,
        perfilId,
      }
      if (isAdminAutomacao.value && formNovoUsuario.value.plantaId) {
        payload.plantaId = formNovoUsuario.value.plantaId
      }
      if (formNovoUsuario.value.setorId) {
        payload.setorId = formNovoUsuario.value.setorId
      }

      await api.post('/admin/usuarios', payload)
      showCreateUserModal.value = false
      showToast('Colaborador pré-cadastrado com sucesso.')
      await fetchUsers()
      return { ok: true }
    } catch (error: any) {
      const status = error.response?.status
      const code = error.response?.data?.code
      const msg = error.response?.data?.error || 'Falha ao pré-cadastrar colaborador.'
      if (status === 409 || code === 'USUARIO_JA_EXISTE') {
        return { ok: false, error: msg, code: 'USUARIO_JA_EXISTE' }
      }
      showToast(msg, 'error')
      return { ok: false, error: msg, code }
    } finally {
      creatingUser.value = false
    }
  }

  async function salvarUsuario(): Promise<{ ok: boolean; error?: string }> {
    if (!selectedUser.value) return { ok: false, error: 'Nenhum colaborador selecionado.' }

    const id = selectedUser.value.id
    const anteriorSla = selectedUser.value.podeInterromperSla
    const ehContaAutomacao = isUsuarioAdminAutomacao(selectedUser.value)
    updatingUserProfile.value[id] = true
    try {
      const payload: {
        perfilId: string
        setorId: string | null
        ativo: boolean
        plantaId?: string
      } = {
        perfilId: formUsuario.value.perfilId,
        setorId: formUsuario.value.setorId || null,
        ativo: formUsuario.value.ativo,
      }
      if (isAdminAutomacao.value && formUsuario.value.plantaId) {
        payload.plantaId = formUsuario.value.plantaId
      }

      await api.put(`/admin/usuarios/${id}/perfil`, payload)

      const perfilDestino = profiles.value.find((profile) => profile.id === formUsuario.value.perfilId)
      const destinoEhAdminAutomacao =
        perfilDestino?.nome?.trim().toUpperCase() === 'ADMIN_AUTOMACAO'

      if (
        isAdminAutomacao.value &&
        !ehContaAutomacao &&
        !destinoEhAdminAutomacao &&
        formUsuario.value.podeInterromperSla !== anteriorSla
      ) {
        await api.patch(`/admin/usuarios/${id}/permissao-pausa-sla`, {
          permitido: formUsuario.value.podeInterromperSla,
        })
      }

      showToast('Colaborador atualizado com sucesso.')
      showEditModal.value = false
      await fetchUsers()
      if (id === currentUserId.value) {
        try {
          await authStore.refreshCurrentUser(true)
        } catch {
          // Sessão será atualizada na próxima validação caso falhe
        }
      }
      return { ok: true }
    } catch (error: any) {
      const msg = error.response?.data?.error || 'Falha ao atualizar colaborador.'
      showToast(msg, 'error')
      return { ok: false, error: msg }
    } finally {
      updatingUserProfile.value[id] = false
    }
  }

  function isAllowed(setorId: string | null, acao: string): boolean {
    if (isSelectedPerfilAdminAutomacao.value) return true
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
    if (savingConfiguration.value || isSelectedPerfilAdminAutomacao.value) return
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
          await authStore.refreshCurrentUser(true)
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

  async function selectProfile(event: Event) {
    const target = event.target as HTMLSelectElement
    const nextPerfilId = target.value
    if (nextPerfilId === selectedPerfilId.value) return

    if (pendingPermissions.value.length > 0) {
      target.value = selectedPerfilId.value
      const confirmed = await confirm({
        title: 'Descartar alterações não salvas?',
        message: 'Descartar as alterações não salvas deste perfil?',
        confirmLabel: 'Descartar e trocar',
        cancelLabel: 'Cancelar',
      })
      if (!confirmed) return
    }
    selectedPerfilId.value = nextPerfilId
  }

  async function switchTab(nextTab: 'usuarios' | 'permissoes') {
    if (nextTab === activeTab.value) return

    if (activeTab.value === 'permissoes' && pendingPermissions.value.length > 0) {
      if (savingConfiguration.value) {
        showToast('Aguarde o salvamento da configuração antes de sair.', 'error')
        return
      }
      const confirmed = await confirm({
        title: 'Alterações não salvas',
        message: 'Existem alterações de permissões não salvas. Deseja sair da aba e descartá-las?',
        confirmLabel: 'Sair e descartar',
        cancelLabel: 'Continuar editando',
      })
      if (!confirmed) return
      discardConfiguration()
    }
    activeTab.value = nextTab
    if (nextTab === 'permissoes' && !permissionsTabLoaded) {
      const prevPerfilId = selectedPerfilId.value
      await fetchMetadata()
      if (selectedPerfilId.value && selectedPerfilId.value === prevPerfilId) {
        await fetchPermissions(selectedPerfilId.value)
      }
    } else if (nextTab === 'usuarios' && !usersTabLoaded) {
      await fetchUsers()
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
        (u.perfil && u.perfil.nome.toLowerCase().includes(query)) ||
        (u.planta && u.planta.nome.toLowerCase().includes(query)) ||
        (u.setor && u.setor.nome.toLowerCase().includes(query)),
    )
  })

  watch(filterText, (value) => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
    }
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null
      if (activeTab.value === 'usuarios') {
        void fetchUsers(value)
      }
    }, 400)
  })

  watch(selectedPerfilId, (profileId) => {
    expandedWizardStep.value = 'telas'
    configurationJustSaved.value = false
    if (activeTab.value === 'permissoes') {
      void fetchPermissions(profileId)
    }
  })

  function protectUnsavedDraft(event: BeforeUnloadEvent) {
    if (!pendingPermissions.value.length) return
    event.preventDefault()
    event.returnValue = ''
  }

  onBeforeRouteLeave(async () => {
    if (savingConfiguration.value) {
      showToast('Aguarde o salvamento da configuração antes de sair.', 'error')
      return false
    }
    if (!pendingPermissions.value.length) return true
    return confirm({
      title: 'Alterações não salvas',
      message: 'Existem alterações de permissões não salvas. Deseja sair e descartá-las?',
      confirmLabel: 'Sair e descartar',
      cancelLabel: 'Permanecer',
    })
  })

  onMounted(() => {
    window.addEventListener('beforeunload', protectUnsavedDraft)
    void fetchUsers()
  })

  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', protectUnsavedDraft)
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
      searchDebounceTimer = null
    }
    usersAbortController?.abort()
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
  }
}
