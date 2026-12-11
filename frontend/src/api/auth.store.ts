import api, {
  clearStoredAuth,
  getSelectedPlantaId,
  isTransientApiFailure,
  revokeRemoteSession,
  setSelectedPlantaId,
  storeAccessToken,
} from './axios'
import axios from 'axios'
import { ref, computed } from 'vue'

// Interfaces
export interface UsuarioLogado {
  id: string
  nomeCompleto: string
  usuario: string
  perfilId?: string
  perfilNome?: string | null
  permissoes?: Record<string, boolean>
  podeInterromperSla?: boolean
  acessoMultiPlanta?: boolean
  setorId?: string | null
  plantaId?: string | null
  plantaCodigo?: string | null
  plantaNome?: string | null
}

const token = ref<string | null>(localStorage.getItem('erp_token'))
const userRaw = localStorage.getItem('erp_user')
let initialUser: UsuarioLogado | null = null
if (userRaw) {
  try {
    initialUser = JSON.parse(userRaw) as UsuarioLogado
  } catch {
    localStorage.removeItem('erp_user')
    localStorage.removeItem('erp_token')
    localStorage.removeItem('token')
    localStorage.removeItem('jwt_token')
  }
}
const user = ref<UsuarioLogado | null>(initialUser)
const selectedPlantaId = ref<string | null>(getSelectedPlantaId())
const plantaSwitchVersion = ref(0)
let retrySessionEndpointAfter = 0
const sessionValidationIntervalMs = 30_000
const transientRetryDelayMs = 10_000

window.addEventListener('erp:auth-token-refreshed', (event) => {
  const refreshedToken = (event as CustomEvent<string>).detail
  if (refreshedToken) {
    token.value = refreshedToken
    retrySessionEndpointAfter = Date.now() + sessionValidationIntervalMs
  }
})

window.addEventListener('erp:auth-session-ended', () => {
  retrySessionEndpointAfter = 0
  token.value = null
  user.value = null
  selectedPlantaId.value = null
})

window.addEventListener('erp:planta-context-invalid', () => {
  selectedPlantaId.value = null
  plantaSwitchVersion.value += 1
})

const isAdminAutomacao = computed(() => {
  if (!user.value) return false
  const perfil = user.value.perfilNome?.trim().toUpperCase()
  return perfil === 'ADMIN_AUTOMACAO'
})

const isMultiPlanta = computed(() => {
  if (!user.value) return false
  if (typeof user.value.acessoMultiPlanta === 'boolean') {
    return user.value.acessoMultiPlanta && isAdminAutomacao.value
  }
  return isAdminAutomacao.value
})

const plantaAtivaId = computed(() =>
  isMultiPlanta.value ? selectedPlantaId.value || user.value?.plantaId || null : user.value?.plantaId || null,
)

function setPlantaAtiva(plantaId: string | null): void {
  const normalized = plantaId?.trim() || null
  if (!isMultiPlanta.value) {
    setSelectedPlantaId(null)
    selectedPlantaId.value = null
    return
  }

  const prev = plantaAtivaId.value
  setSelectedPlantaId(normalized)
  selectedPlantaId.value = normalized

  if (plantaAtivaId.value !== prev) {
    plantaSwitchVersion.value += 1
    window.dispatchEvent(new CustomEvent('erp:planta-changed', { detail: plantaAtivaId.value }))
  }
}

const podeInterromperSla = computed(() =>
  isAdminAutomacao.value || user.value?.podeInterromperSla === true,
)

// Avaliador de permissões dinâmicas (se tiver permissão global ou específica para a ação)
function hasPermission(acao: string): boolean {
  if (!user.value) return false
  return user.value.permissoes?.[acao] === true
}

async function refreshCurrentUser(force = false): Promise<void> {
  if (!token.value) return
  if (!force && user.value && Date.now() < retrySessionEndpointAfter) return

  try {
    const { data } = await api.get<UsuarioLogado>('/auth/me')
    user.value = data
    localStorage.setItem('erp_user', JSON.stringify(data))
    retrySessionEndpointAfter = Date.now() + sessionValidationIntervalMs
  } catch (error) {
    // Durante a atualização do backend, a versão anterior ainda não expõe /auth/me.
    // A sessão veio do login pelo gateway; o backend continua validando cada API.
    if (axios.isAxiosError(error) && error.response?.status === 404 && user.value) {
      retrySessionEndpointAfter = Date.now() + sessionValidationIntervalMs
      return
    }

    if (user.value && isTransientApiFailure(error)) {
      retrySessionEndpointAfter = Date.now() + transientRetryDelayMs
      return
    }
    throw error
  }
}

function login(newToken: string, userData: UsuarioLogado) {
  retrySessionEndpointAfter = Date.now() + sessionValidationIntervalMs
  token.value = newToken
  user.value = userData
  storeAccessToken(newToken)
  localStorage.setItem('erp_user', JSON.stringify(userData))
  if (isMultiPlanta.value && userData.plantaId) {
    setSelectedPlantaId(userData.plantaId)
    selectedPlantaId.value = userData.plantaId
  } else {
    setSelectedPlantaId(null)
    selectedPlantaId.value = null
  }
}

function logout() {
  retrySessionEndpointAfter = 0
  void revokeRemoteSession().catch(() => undefined)
  clearStoredAuth()
}

export const authStore = {
  token,
  user,
  isAdminAutomacao,
  isMultiPlanta,
  selectedPlantaId,
  plantaAtivaId,
  plantaSwitchVersion,
  podeInterromperSla,
  hasPermission,
  setPlantaAtiva,
  refreshCurrentUser,
  login,
  logout
}
