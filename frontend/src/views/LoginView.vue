<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertCircle,
  Building2,
  ChevronDown,
  ExternalLink,
  Loader2,
  Lock,
  LogIn,
  User,
} from '@lucide/vue'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import {
  DEFAULT_DASS_IDENTITIES_URL,
  DEFAULT_PORTAL_UNIX_URL,
  externalLoginMessage,
  getLoginPresentation,
  isLegacyUnit,
  normalizeUnitCode,
  type LoginUnitOption,
} from '../services/loginFlow'

const router = useRouter()

const portalUnixUrl = import.meta.env.VITE_PORTAL_UNIX_URL || DEFAULT_PORTAL_UNIX_URL
const dassIdentitiesUrl = import.meta.env.VITE_DASS_IDENTITIES_URL || DEFAULT_DASS_IDENTITIES_URL
const lastUnitStorageKey = 'erp_modelagem_selected_unit'

const form = reactive({ usuario: '', senha: '' })
const loading = ref(false)
const unitsLoading = ref(true)
const errorMsg = ref('')
const errorCode = ref('')
const units = ref<LoginUnitOption[]>([])
const selectedUnit = ref('')
const externalCatalogUnavailable = ref(false)
const unitCatalogUnavailable = ref(false)

function loadLastUnit(): string {
  try {
    return localStorage.getItem(lastUnitStorageKey) || ''
  } catch {
    return ''
  }
}

function rememberLastUnit(unitCode: string): void {
  if (!unitCode) return
  try {
    localStorage.setItem(lastUnitStorageKey, unitCode)
  } catch {
    // A indisponibilidade do armazenamento local não deve impedir o login.
  }
}

const presentation = computed(() =>
  getLoginPresentation(selectedUnit.value, {
    portalUnixUrl,
    dassIdentitiesUrl,
  }),
)

const registrationUrl = computed(() => presentation.value.registrationUrl)
const recoveryUrl = computed(() => presentation.value.recoveryUrl)

watch(selectedUnit, (newVal) => {
  if (newVal) {
    rememberLastUnit(newVal)
  }
})

onMounted(async () => {
  try {
    const { data } = await api.get<{
      unidades?: LoginUnitOption[]
      externalCatalogUnavailable?: boolean
    }>('/auth/unidades', { skipPlantaContext: true })

    const loadedUnits = Array.isArray(data?.unidades)
      ? data.unidades
          .map((unit) => ({
            ...unit,
            codigo: normalizeUnitCode(unit.codigo),
          }))
          .filter((unit) => Boolean(unit.codigo))
      : []

    units.value = loadedUnits
    externalCatalogUnavailable.value = Boolean(data?.externalCatalogUnavailable)

    const lastUnit = normalizeUnitCode(loadLastUnit())
    selectedUnit.value = loadedUnits.some((unit) => unit.codigo === lastUnit)
      ? lastUnit
      : loadedUnits.find((unit) => isLegacyUnit(unit.codigo))?.codigo ||
        loadedUnits[0]?.codigo ||
        ''

    if (loadedUnits.length === 0) {
      errorMsg.value = 'Nenhuma unidade está disponível para acesso.'
    }
  } catch {
    unitCatalogUnavailable.value = true
    units.value = []
    selectedUnit.value = ''
    errorMsg.value = 'Não foi possível carregar as unidades. O login está indisponível.'
  } finally {
    unitsLoading.value = false
  }
})

async function handleLogin() {
  errorMsg.value = ''
  errorCode.value = ''

  if (!selectedUnit.value) {
    errorMsg.value = 'Selecione uma unidade para continuar.'
    return
  }

  if (!form.usuario.trim() || !form.senha.trim()) {
    errorMsg.value = `Preencha o ${presentation.value.usernameLabel.toLowerCase()} e a senha para continuar.`
    return
  }

  loading.value = true

  try {
    const { data } = await api.post(
      '/auth/login',
      {
        unidade: selectedUnit.value,
        usuario: form.usuario.trim(),
        senha: form.senha,
      },
      { skipPlantaContext: true },
    )

    const token = data.token
    if (!token) throw new Error('Token não retornado pelo servidor.')

    rememberLastUnit(selectedUnit.value)

    if (data.usuario) {
      authStore.login(token, data.usuario)
    }

    router.push({ name: 'dashboard' })
  } catch (err: any) {
    const status = err?.response?.status
    const code = err?.response?.data?.code || ''
    const backendMessage = err?.response?.data?.error || err?.response?.data?.message
    errorCode.value = code

    const knownExternalMessage = !presentation.value.legacy ? externalLoginMessage(code) : null
    if (knownExternalMessage) {
      errorMsg.value = knownExternalMessage
    } else if (status === 401 || status === 403) {
      errorMsg.value =
        backendMessage || 'Credenciais inválidas. Verifique sua unidade, usuário e senha.'
    } else if (status === 429) {
      errorMsg.value = backendMessage || 'Muitas tentativas de acesso. Aguarde alguns minutos.'
    } else if (status >= 500) {
      errorMsg.value = backendMessage || 'Serviço indisponível. Tente novamente mais tarde.'
    } else if (backendMessage) {
      errorMsg.value = backendMessage
    } else {
      errorMsg.value = 'Não foi possível conectar ao servidor de autenticação.'
    }
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-root">
    <!-- Subtle dot-grid background -->
    <div class="bg-grid" aria-hidden="true"></div>

    <main class="login-main">
      <!-- Card -->
      <div class="login-card" role="main">
        <div class="card-inner">
          <header class="brand-header">
            <div class="brand-logo" aria-hidden="true">
              <div class="logo-mark"></div>
            </div>
            <div class="brand-text">
              <h1 class="brand-name">ERP Modelagem</h1>
              <p class="brand-subtitle">Sistema de Rastreamento de Teste de Producao</p>
            </div>
          </header>

          <div class="card-heading">
            <h2 class="card-title">Acesso ao Sistema</h2>
            <p class="card-desc">{{ presentation.cardDescription }}</p>
          </div>

          <!-- Error -->
          <Transition name="error-fade">
            <div v-if="errorMsg" class="error-banner" role="alert" aria-live="assertive">
              <AlertCircle :size="18" class="error-icon" aria-hidden="true" />
              <span class="error-text">
                {{ errorMsg }}
                <a
                  v-if="errorCode === 'PASSWORD_CHANGE_REQUIRED'"
                  :href="recoveryUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Alterar senha no DASS Identidades
                </a>
                <a
                  v-if="errorCode === 'REGISTRATION_PENDING' || errorCode === 'REGISTRATION_REJECTED'"
                  :href="recoveryUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Consultar cadastro no DASS Identidades
                </a>
              </span>
            </div>
          </Transition>

          <!-- Form -->
          <form @submit.prevent="handleLogin" class="login-form" :aria-busy="loading" novalidate>
            <div class="field-group">
              <label for="unidade" class="field-label">Unidade</label>
              <div class="input-wrapper">
                <Building2 :size="16" class="input-icon" aria-hidden="true" />
                <select
                  id="unidade"
                  v-model="selectedUnit"
                  class="field-input field-select"
                  :disabled="loading || unitsLoading || units.length === 0"
                  required
                >
                  <option value="" disabled>
                    {{ unitsLoading ? 'Carregando unidades...' : 'Selecione uma unidade' }}
                  </option>
                  <option v-for="unit in units" :key="unit.codigo" :value="unit.codigo">
                    {{ unit.codigo }} — {{ unit.nome }}
                  </option>
                </select>
                <ChevronDown :size="16" class="select-chevron" aria-hidden="true" />
              </div>
            </div>

            <p v-if="externalCatalogUnavailable && !unitCatalogUnavailable" class="card-desc">
              As unidades externas não puderam ser carregadas. O acesso SEST pelo Portal Unix continua disponível.
            </p>

            <div class="field-group">
              <label for="usuario" class="field-label">{{ presentation.usernameLabel }}</label>
              <div class="input-wrapper">
                <User :size="16" class="input-icon" aria-hidden="true" />
                <input
                  id="usuario"
                  v-model="form.usuario"
                  type="text"
                  autocomplete="username"
                  spellcheck="false"
                  autocapitalize="off"
                  :placeholder="presentation.usernamePlaceholder"
                  :aria-label="presentation.usernameLabel"
                  class="field-input"
                  :disabled="loading"
                  required
                />
              </div>
            </div>

            <div class="field-group">
              <label for="senha" class="field-label">Senha</label>
              <div class="input-wrapper">
                <Lock :size="16" class="input-icon" aria-hidden="true" />
                <input
                  id="senha"
                  v-model="form.senha"
                  type="password"
                  autocomplete="current-password"
                  placeholder="••••••••"
                  aria-label="Senha"
                  class="field-input"
                  :disabled="loading"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              class="btn-submit"
              :disabled="loading || unitsLoading || units.length === 0"
              :aria-busy="loading"
            >
              <Loader2 v-if="loading" :size="18" class="btn-spinner" aria-hidden="true" />
              <LogIn v-else :size="18" aria-hidden="true" />
              <span>{{ loading ? 'Autenticando...' : 'Entrar' }}</span>
            </button>
          </form>

          <div class="login-links">
            <span>
              {{
                presentation.legacy
                  ? 'Esqueceu sua senha ou precisa de uma nova conta?'
                  : 'Gerencie seu cadastro ou recupere sua senha no DASS Identidades.'
              }}
            </span>
            <a :href="registrationUrl" target="_blank" rel="noopener noreferrer">
              {{
                presentation.legacy
                  ? 'Gerenciar acesso no Portal Unix'
                  : 'Criar cadastro no DASS Identidades'
              }}
              <ExternalLink :size="14" aria-hidden="true" />
            </a>
            <a
              v-if="!presentation.legacy"
              :href="recoveryUrl"
              target="_blank"
              rel="noopener noreferrer"
            >
              Recuperar senha
              <ExternalLink :size="14" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <footer class="login-footer">
        <span>© 2026 Grupo DASS • Desenvolvido por DASS SEST</span>
      </footer>
    </main>
  </div>
</template>

<style scoped>
/* ==============================
   ROOT & BACKGROUND
============================== */
.login-root {
  min-height: 100dvh;
  background-color: #f8fafc;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  position: relative;
  overflow: hidden;
}

.bg-grid {
  position: fixed;
  inset: 0;
  background-image: radial-gradient(circle, #cbd5e1 1px, transparent 1px);
  background-size: 24px 24px;
  opacity: 0.45;
  pointer-events: none;
  z-index: 0;
}

/* ==============================
   MAIN LAYOUT — scales from mobile to 4K TVs
============================== */
.login-main {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 24rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.5rem;
}

@media (min-width: 1280px) { .login-main { max-width: 29rem; } }
@media (min-width: 1536px) { .login-main { max-width: 34rem; } }
@media (min-width: 1920px) { .login-main { max-width: 41rem; gap: 2rem; } }
@media (min-width: 2560px) { .login-main { max-width: 52rem; gap: 2.5rem; } }

/* ==============================
   BRAND HEADER
============================== */
.brand-header {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  text-align: left;
}

.brand-text {
  text-align: left;
}

.brand-logo {
  width: 2.5rem;
  height: 2.5rem;
  background: linear-gradient(135deg, #0f172a 0%, #1e40af 100%);
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.3);
  flex-shrink: 0;
}

.logo-mark {
  width: 1.65rem;
  height: 1.65rem;
  background: #ffffff;
  -webkit-mask: url('../assets/brand-symbol-white.png') center / 235% auto no-repeat;
  mask: url('../assets/brand-symbol-white.png') center / 235% auto no-repeat;
  mask-mode: luminance;
}

.brand-name {
  font-size: 1.1rem;
  font-weight: 700;
  color: #0f172a;
  letter-spacing: -0.025em;
  line-height: 1.2;
  margin: 0;
}

.brand-subtitle {
  font-size: 0.625rem;
  font-weight: 600;
  color: #64748b;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  margin: 0.125rem 0 0;
}

@media (min-width: 1536px) {
  .brand-logo { width: 3.4rem; height: 3.4rem; border-radius: 0.9rem; }
  .logo-mark { width: 2.2rem; height: 2.2rem; }
  .brand-name { font-size: 1.5rem; }
  .brand-subtitle { font-size: 0.7rem; }
}
@media (min-width: 2560px) {
  .brand-logo { width: 4.6rem; height: 4.6rem; border-radius: 1rem; }
  .logo-mark { width: 3rem; height: 3rem; }
  .brand-name { font-size: 2.1rem; }
  .brand-subtitle { font-size: 0.95rem; }
}

/* ==============================
   LOGIN CARD
============================== */
.login-card {
  width: 94%;
  background: #ffffff;
  border: 1px solid rgba(226, 232, 240, 0.8);
  border-radius: 1.25rem;
  box-shadow:
    0 1px 3px rgba(0, 0, 0, 0.05),
    0 8px 32px rgba(0, 0, 0, 0.08),
    0 0 0 1px rgba(255, 255, 255, 0.7) inset;
}

.card-inner {
  padding: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

@media (min-width: 1536px) { .card-inner { padding: 2.25rem; gap: 1.6rem; } }
@media (min-width: 2560px) { .card-inner { padding: 3rem; gap: 2rem; } }

/* ==============================
   CARD HEADING
============================== */
.card-title {
  font-size: 1.1rem;
  font-weight: 700;
  color: #0f172a;
  letter-spacing: -0.03em;
  margin: 0 0 0.25rem;
}

.card-desc {
  font-size: 0.8rem;
  color: #64748b;
  margin: 0;
  line-height: 1.5;
}

@media (min-width: 1536px) { .card-title { font-size: 1.4rem; } .card-desc { font-size: 0.95rem; } }
@media (min-width: 2560px) { .card-title { font-size: 1.8rem; } .card-desc { font-size: 1.25rem; } }

/* ==============================
   ERROR BANNER
============================== */
.error-banner {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  padding: 0.875rem 1rem;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 0.75rem;
  color: #b91c1c;
}

.error-icon { flex-shrink: 0; margin-top: 1px; }

.error-text {
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.45;
}

@media (min-width: 2560px) {
  .error-text { font-size: 1.25rem; }
}

.error-fade-enter-active,
.error-fade-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; }
.error-fade-enter-from,
.error-fade-leave-to { opacity: 0; transform: translateY(-6px); }

/* ==============================
   FORM
============================== */
.login-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* ==============================
   FIELD
============================== */
.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.field-label {
  font-size: 0.7rem;
  font-weight: 700;
  color: #374151;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

@media (min-width: 1536px) { .field-label { font-size: 0.85rem; } }
@media (min-width: 2560px) { .field-label { font-size: 1.1rem; } }

.input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.input-icon {
  position: absolute;
  left: 0.875rem;
  color: #94a3b8;
  pointer-events: none;
  flex-shrink: 0;
  transition: color 0.15s ease;
}

.input-wrapper:focus-within .input-icon { color: #1e40af; }

.field-input {
  width: 100%;
  padding: 0.65rem 0.75rem 0.65rem 2.5rem;
  font-size: 0.875rem;
  font-family: inherit;
  font-weight: 500;
  color: #0f172a;
  background: #f8fafc;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.625rem;
  outline: none;
  -webkit-appearance: none;
  appearance: none;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease,
    background 0.15s ease;
}

.field-select {
  padding-right: 2.5rem;
}

.select-chevron {
  position: absolute;
  right: 0.875rem;
  color: #94a3b8;
  pointer-events: none;
}

.field-input::placeholder { color: #94a3b8; font-weight: 400; }

.field-input:focus {
  border-color: #1e40af;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.12);
}

.field-input:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  background: #f1f5f9;
}

@media (min-width: 1536px) {
  .field-input {
    font-size: 1rem;
    padding: 0.85rem 1rem 0.85rem 3rem;
    border-radius: 0.7rem;
  }
  .field-select { padding-right: 2.75rem; }
  .input-icon { left: 1.125rem; }
}
@media (min-width: 2560px) {
  .field-input {
    font-size: 1.3rem;
    padding: 1.1rem 1.1rem 1.1rem 3.6rem;
    border-radius: 0.85rem;
  }
  .field-select { padding-right: 3.25rem; }
  .input-icon { left: 1.375rem; }
}

/* ==============================
   SUBMIT BUTTON
============================== */
.btn-submit {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  width: 100%;
  padding: 0.75rem 1.25rem;
  font-size: 0.875rem;
  font-weight: 700;
  font-family: inherit;
  letter-spacing: 0.01em;
  color: #ffffff;
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 50%, #1e40af 100%);
  border: none;
  border-radius: 0.625rem;
  cursor: pointer;
  margin-top: 0.5rem;
  will-change: transform;
  transition:
    opacity 0.15s ease,
    box-shadow 0.2s ease,
    transform 0.1s cubic-bezier(0.32, 0.72, 0, 1);
}

.btn-submit:hover:not(:disabled) {
  opacity: 0.92;
  box-shadow: 0 8px 24px rgba(30, 64, 175, 0.35);
  transform: translateY(-1px);
}

.btn-submit:active:not(:disabled) {
  transform: scale(0.98) translateY(0px);
  box-shadow: none;
}

.btn-submit:focus-visible {
  outline: 3px solid #1e40af;
  outline-offset: 2px;
}

.btn-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-spinner {
  animation: spin 0.8s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

@media (min-width: 1536px) {
  .btn-submit {
    font-size: 1rem;
    padding: 0.95rem 1.5rem;
    border-radius: 0.7rem;
  }
}
@media (min-width: 2560px) {
  .btn-submit {
    font-size: 1.3rem;
    padding: 1.2rem 2rem;
    border-radius: 0.85rem;
    gap: 0.65rem;
  }
}

/* ==============================
   LINKS & FOOTER
============================== */
.login-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.5rem 0.85rem;
  padding-top: 0.9rem;
  border-top: 1px solid #e2e8f0;
  color: #64748b;
  font-size: 0.7rem;
  text-align: center;
}

.login-links a,
.error-text a {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  color: #1e40af;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.login-links a:hover,
.error-text a:hover {
  color: #1e3a8a;
}

.login-footer {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  font-size: 0.625rem;
  font-weight: 600;
  color: #94a3b8;
  letter-spacing: 0.05em;
  text-transform: none;
}

@media (min-width: 2560px) {
  .login-footer { font-size: 0.875rem; gap: 0.8rem; }
}
</style>
