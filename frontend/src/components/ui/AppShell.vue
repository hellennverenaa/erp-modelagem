<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter, useRoute, RouterLink } from 'vue-router'
import { authStore } from '../../api/auth.store'
import { configStore } from '../../api/config.store'
import {
  LayoutDashboard,
  ShieldCheck,
  LogOut,
  Menu,
  ChevronLeft,
  ChevronRight,
  ListOrdered,
  Barcode,
  ClipboardList,
  Layers,
  PlusCircle,
  MonitorPlay,
  Activity,
  Search,
  Settings,
  X,
  Building2,
  ChevronsUpDown,
  Check,
} from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    fullBleed?: boolean
  }>(),
  {
    fullBleed: false,
  },
)

const router = useRouter()
const route = useRoute()
const user = computed(() => authStore.user.value)

const desktopSidebarExpanded = ref(true)
const mobileViewport = ref(false)
const mobileDrawerOpen = ref(false)
const searchQuery = ref('')
const compactSearchOpen = ref(false)
const compactSearchInput = ref<HTMLInputElement | null>(null)
const showUnitModal = ref(false)

const plantasAtivas = computed(() =>
  (configStore.plantas.value || []).filter((p) => p.ativo !== false),
)
const mostrarSeletorUnidade = computed(
  () => Boolean(authStore.isMultiPlanta?.value) && plantasAtivas.value.length >= 2,
)
const plantaAtual = computed(
  () =>
    plantasAtivas.value.find((p) => p.id === authStore.plantaAtivaId?.value) ||
    plantasAtivas.value.find((p) => p.id === user.value?.plantaId) ||
    plantasAtivas.value[0] ||
    null,
)

function carregarPlantasAtivas() {
  if (!isFullscreen.value && authStore.isMultiPlanta?.value && authStore.token?.value) {
    void configStore.getPlantas().catch(() => undefined)
  }
}

function selecionarUnidade(plantaId: string) {
  authStore.setPlantaAtiva?.(plantaId)
  showUnitModal.value = false
  closeMobileDrawer()
}

const isFullscreen = computed(
  () =>
    route.meta?.layout === 'fullscreen' ||
    route.name === 'login' ||
    route.name === 'sessao-indisponivel' ||
    route.path === '/login',
)
const isFullBleed = computed(
  () =>
    props.fullBleed ||
    Boolean(route.meta?.fullBleed) ||
    route.name === 'rastreamento-ordem',
)
const sidebarExpanded = computed(() => mobileViewport.value || desktopSidebarExpanded.value)
const userDisplayName = computed(() => user.value?.nomeCompleto || user.value?.usuario || 'Usuário')
const userInitial = computed(
  () => userDisplayName.value.trim().charAt(0).toLocaleUpperCase('pt-BR') || 'U',
)

const navItems = [
  { to: '/dashboard/gerencial', label: 'Torre de Controle', icon: LayoutDashboard, permission: 'TELA_TORRE_CONTROLE' },
  { to: '/dashboard/rastreamento', label: 'TV Rastreamento', icon: MonitorPlay, permission: 'TELA_RASTREAMENTO' },
  { to: '/dashboard/modelos', label: 'Catálogo de Modelos', icon: Layers, permission: 'TELA_CATALOGO_MODELOS' },
  { to: '/dashboard/catalogo-pecas', label: 'Catálogo de Peças', icon: Layers, permission: 'TELA_CATALOGO_PECAS' },
  { to: '/dashboard/rotas', label: 'Construtor de Rota', icon: ListOrdered, permission: 'TELA_CONSTRUTOR_ROTA' },
  { to: '/dashboard/ordens', label: 'Gestão de Ordens', icon: ClipboardList, permission: 'TELA_GESTAO_ORDENS' },
  { to: '/dashboard/bipagem', label: 'Bipagem Operacional', icon: Barcode, permission: 'TELA_BIPAGEM' },
  { to: '/dashboard/inspecao', label: 'Inspeção de Qualidade', icon: ShieldCheck, permission: 'TELA_INSPECAO_QUALIDADE' },
  { to: '/dashboard/rbac', label: 'Perfis e Permissões', icon: ShieldCheck, permission: 'TELA_GESTAO_RBAC' },
  { to: '/dashboard/historico', label: 'Histórico de Movimentações', icon: Activity, permission: 'TELA_HISTORICO_MOVIMENTACOES' },
  { to: '/dashboard/configuracoes', label: 'Configurações', icon: Settings, permission: 'TELA_CONFIGURACOES' },
]

const navSections = [
  { id: 'overview', label: 'Acesso rápido', items: [navItems[0], navItems[1]] },
  { id: 'modelagem', label: 'Modelagem', items: [navItems[2], navItems[3], navItems[4]] },
  { id: 'producao', label: 'Produção', items: [navItems[5], navItems[6], navItems[7]] },
  { id: 'administracao', label: 'Administração', items: [navItems[8], navItems[9], navItems[10]] },
]

const visibleNavSections = computed(() => {
  const query = normalizeSearchText(searchQuery.value.trim())

  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const allowed =
          item.to === '/dashboard/rbac'
            ? authStore.isAdminAutomacao.value || authStore.hasPermission('TELA_GESTAO_RBAC')
            : item.to === '/dashboard/configuracoes'
              ? authStore.isAdminAutomacao.value ||
                authStore.hasPermission('TELA_CONFIGURACOES') ||
                authStore.hasPermission('ADMINISTRAR_CONFIGURACOES')
              : authStore.hasPermission(item.permission)

        return allowed && (!query || normalizeSearchText(item.label).includes(query))
      }),
    }))
    .filter((section) => section.items.length > 0)
})

const hasNavigationMatches = computed(() => visibleNavSections.value.length > 0)

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
}

function isNavItemActive(path: string): boolean {
  return route.path === path || route.path.startsWith(path + '/')
}

function logout() {
  authStore.logout()
  router.push({ name: 'login' })
}

function toggleSidebar() {
  if (mobileViewport.value) {
    mobileDrawerOpen.value = false
    return
  }

  desktopSidebarExpanded.value = !desktopSidebarExpanded.value
  compactSearchOpen.value = false
}

async function toggleCompactSearch() {
  compactSearchOpen.value = !compactSearchOpen.value
  if (compactSearchOpen.value) {
    await nextTick()
    compactSearchInput.value?.focus()
  }
}

function clearSearch() {
  searchQuery.value = ''
}

function closeMobileDrawer() {
  mobileDrawerOpen.value = false
}

function handleNavigation() {
  searchQuery.value = ''
  compactSearchOpen.value = false
  closeMobileDrawer()
}

function handleMediaChange() {
  const isMobile = mobileQuery?.matches ?? false
  const isTablet = tabletQuery?.matches ?? false
  mobileViewport.value = isMobile
  if (!isMobile) {
    mobileDrawerOpen.value = false
    desktopSidebarExpanded.value = !isTablet
  }
  compactSearchOpen.value = false
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (showUnitModal.value) showUnitModal.value = false
  if (mobileDrawerOpen.value) closeMobileDrawer()
  if (compactSearchOpen.value) compactSearchOpen.value = false
}

let mobileQuery: MediaQueryList | null = null
let tabletQuery: MediaQueryList | null = null
let previousBodyOverflow = ''

onMounted(() => {
  mobileQuery = window.matchMedia('(max-width: 767px)')
  tabletQuery = window.matchMedia('(max-width: 1023px)')
  handleMediaChange()
  mobileQuery.addEventListener('change', handleMediaChange)
  tabletQuery.addEventListener('change', handleMediaChange)
  window.addEventListener('keydown', handleGlobalKeydown)
  carregarPlantasAtivas()
})

watch(
  () => [authStore.user.value?.id, authStore.isMultiPlanta?.value, isFullscreen.value],
  () => {
    carregarPlantasAtivas()
  },
)

watch(
  () => route.fullPath,
  () => {
    searchQuery.value = ''
    closeMobileDrawer()
    compactSearchOpen.value = false
  },
)

watch(
  () => mobileViewport.value && mobileDrawerOpen.value,
  (isOpen) => {
    if (isOpen) {
      previousBodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = previousBodyOverflow
    }
  },
)

onBeforeUnmount(() => {
  mobileQuery?.removeEventListener('change', handleMediaChange)
  tabletQuery?.removeEventListener('change', handleMediaChange)
  window.removeEventListener('keydown', handleGlobalKeydown)
  document.body.style.overflow = previousBodyOverflow
})
</script>

<template>
  <slot v-if="isFullscreen" />
  <div v-else class="dash-root font-sans bg-slate-50/70 text-content-primary">
    <aside
      id="main-sidebar"
      :class="[
        'sidebar',
        {
          'sidebar--collapsed': !sidebarExpanded,
          'sidebar--mobile-open': mobileViewport && mobileDrawerOpen,
        },
      ]"
      aria-label="Navegação principal"
      :aria-hidden="mobileViewport && !mobileDrawerOpen ? 'true' : undefined"
      :inert="mobileViewport && !mobileDrawerOpen"
    >
      <div class="sidebar-brand">
        <div class="brand-lockup">
          <div class="brand-mark" aria-hidden="true">
            <img src="/LogoAutomacao.png" alt="" class="brand-logo-img" />
          </div>
          <div
            class="brand-info"
            :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
            :aria-hidden="!sidebarExpanded || undefined"
          >
            <span class="brand-name">ERP</span>
            <span class="brand-sub">Modelagem</span>
          </div>
        </div>

        <button
          id="btn-sidebar-toggle"
          class="sidebar-toggle"
          type="button"
          :aria-label="
            mobileViewport
              ? 'Fechar menu lateral'
              : desktopSidebarExpanded
                ? 'Recolher barra lateral'
                : 'Expandir barra lateral'
          "
          :aria-controls="'main-sidebar'"
          :aria-expanded="mobileViewport ? mobileDrawerOpen : desktopSidebarExpanded"
          @click="toggleSidebar"
        >
          <ChevronLeft v-if="mobileViewport || desktopSidebarExpanded" :size="18" aria-hidden="true" />
          <ChevronRight v-else :size="18" aria-hidden="true" />
        </button>
      </div>

      <div
        v-if="
          authStore.hasPermission('TELA_NOVA_ORDEM_TESTE') &&
          (authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE') ||
            authStore.hasPermission('CONFIGURAR_MODELO_ORDEM'))
        "
        class="sidebar-action-wrap"
      >
        <RouterLink
          to="/dashboard/novo-teste"
          class="btn-sidebar-action"
          :class="{ 'btn-sidebar-action--active': route.path === '/dashboard/novo-teste' }"
          :aria-label="
            !sidebarExpanded
              ? authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE')
                ? 'Iniciar Novo Teste'
                : 'Fila da Modelagem'
              : undefined
          "
          :title="
            !sidebarExpanded
              ? authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE')
                ? 'Iniciar Novo Teste'
                : 'Fila da Modelagem'
              : undefined
          "
          @click="handleNavigation"
        >
          <PlusCircle :size="19" class="action-icon" aria-hidden="true" />
          <span
            class="action-label"
            :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
            :aria-hidden="!sidebarExpanded || undefined"
          >{{
            authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE')
              ? 'Iniciar Novo Teste'
              : 'Fila da Modelagem'
          }}</span>
        </RouterLink>
      </div>

      <div class="sidebar-search">
        <div class="search-slot">
          <div
            class="search-control search-control--inline"
            :class="{ 'search-layer--hidden': !sidebarExpanded }"
            :inert="!sidebarExpanded"
            :aria-hidden="!sidebarExpanded || undefined"
          >
            <Search :size="16" class="search-icon" aria-hidden="true" />
            <input
              v-model="searchQuery"
              type="search"
              class="search-input pl-9 pr-8"
              placeholder="Buscar tela"
              aria-label="Buscar telas de navegação"
              :tabindex="sidebarExpanded ? 0 : -1"
            />
            <button
              v-if="searchQuery"
              class="search-clear"
              type="button"
              aria-label="Limpar busca"
              :tabindex="sidebarExpanded ? 0 : -1"
              @click="clearSearch"
            >
              <X :size="15" aria-hidden="true" />
            </button>
          </div>

          <button
            class="search-compact"
            :class="{ 'search-layer--hidden': sidebarExpanded }"
            type="button"
            title="Buscar telas"
            aria-label="Buscar telas de navegação"
            :aria-expanded="!sidebarExpanded && compactSearchOpen"
            :inert="sidebarExpanded"
            :aria-hidden="sidebarExpanded || undefined"
            :tabindex="!sidebarExpanded ? 0 : -1"
            @click="toggleCompactSearch"
          >
            <Search :size="18" aria-hidden="true" />
          </button>
        </div>

        <Transition name="popover-pop">
          <div
            v-if="!sidebarExpanded && compactSearchOpen"
            class="sidebar-search-popover"
            @keydown.esc.stop="compactSearchOpen = false"
          >
            <div class="search-control">
              <Search :size="16" class="search-icon" aria-hidden="true" />
              <input
                ref="compactSearchInput"
                v-model="searchQuery"
                type="search"
                class="search-input pl-9 pr-8"
                placeholder="Buscar tela"
                aria-label="Buscar telas de navegação"
              />
              <button
                v-if="searchQuery"
                class="search-clear"
                type="button"
                aria-label="Limpar busca"
                @click="clearSearch"
              >
                <X :size="15" aria-hidden="true" />
              </button>
            </div>
          </div>
        </Transition>
      </div>

      <nav class="sidebar-nav" aria-label="Telas do ERP">
        <section v-for="section in visibleNavSections" :key="section.id" class="nav-section">
          <h2
            class="nav-section-title"
            :class="{ 'nav-section-title--collapsed': !sidebarExpanded }"
            :aria-hidden="!sidebarExpanded || undefined"
          >
            {{ section.label }}
          </h2>
          <RouterLink
            v-for="item in section.items"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            :class="{ 'nav-item--active': isNavItemActive(item.to) }"
            :aria-label="!sidebarExpanded ? item.label : undefined"
            :title="!sidebarExpanded ? item.label : undefined"
            :aria-current="isNavItemActive(item.to) ? 'page' : undefined"
            @click="handleNavigation"
          >
            <component :is="item.icon" :size="19" class="nav-icon" aria-hidden="true" />
            <span
              class="nav-label"
              :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
              :aria-hidden="!sidebarExpanded || undefined"
            >{{ item.label }}</span>
            <ChevronRight
              v-if="isNavItemActive(item.to)"
              :size="15"
              class="nav-active-chevron"
              :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
              aria-hidden="true"
            />
          </RouterLink>
        </section>
        <p v-if="!hasNavigationMatches" class="nav-empty" aria-live="polite">
          Nenhuma tela encontrada
        </p>
      </nav>

      <div class="sidebar-footer">
        <button
          v-if="mostrarSeletorUnidade"
          id="btn-unit-selector"
          data-testid="sidebar-unit-selector"
          type="button"
          class="unit-selector-btn"
          :title="!sidebarExpanded ? `Unidade: ${plantaAtual?.nome || 'Selecionar'}` : 'Trocar unidade'"
          :aria-label="`Unidade: ${plantaAtual?.nome || 'Selecionar'}. Clique para trocar de unidade`"
          @click="showUnitModal = true"
        >
          <Building2 :size="16" class="unit-selector-icon" aria-hidden="true" />
          <span
            class="unit-selector-label"
            :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
            :aria-hidden="!sidebarExpanded || undefined"
          >
            Unidade: {{ plantaAtual?.nome || 'Selecionar' }}
          </span>
          <ChevronsUpDown
            :size="14"
            class="unit-selector-chevron"
            :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
            aria-hidden="true"
          />
        </button>

        <div
          class="user-chip"
          :aria-label="
            userDisplayName + (user?.perfilNome ? ' — ' + user.perfilNome : '')
          "
          :title="
            !sidebarExpanded
              ? userDisplayName + (user?.perfilNome ? ' — ' + user.perfilNome : '')
              : undefined
          "
        >
          <div class="user-avatar" aria-hidden="true">{{ userInitial }}</div>
          <div
            class="user-info"
            :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
            :aria-hidden="!sidebarExpanded || undefined"
          >
            <span class="user-name">{{ userDisplayName }}</span>
            <span v-if="user?.perfilNome" class="user-role">{{ user.perfilNome }}</span>
          </div>
        </div>
        <button
          id="btn-logout"
          class="btn-logout"
          type="button"
          title="Sair do sistema"
          aria-label="Sair do sistema"
          @click="logout"
        >
          <LogOut :size="17" class="logout-icon" aria-hidden="true" />
          <span
            class="logout-label"
            :class="{ 'sidebar-text--hidden': !sidebarExpanded }"
            :aria-hidden="!sidebarExpanded || undefined"
          >Sair</span>
        </button>
      </div>
    </aside>

    <button
      v-if="mobileViewport && mobileDrawerOpen"
      class="sidebar-backdrop"
      type="button"
      aria-label="Fechar menu lateral"
      @click="closeMobileDrawer"
    ></button>

    <div class="main-wrapper bg-slate-50/70">
      <button
        v-if="mobileViewport"
        class="mobile-menu-toggle"
        type="button"
        aria-label="Abrir menu de navegação"
        aria-controls="main-sidebar"
        :aria-expanded="mobileDrawerOpen"
        @click="mobileDrawerOpen = true"
      >
        <Menu :size="20" aria-hidden="true" />
      </button>

      <main
        id="main-content"
        class="main-content"
        :class="{
          'main-content--full-bleed': isFullBleed,
        }"
      >
        <slot />
      </main>
    </div>

    <Teleport to="body">
      <div
        v-if="showUnitModal"
        class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unit-modal-title"
        @click.self="showUnitModal = false"
      >
        <div class="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div class="flex items-center gap-2.5">
              <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Building2 :size="17" aria-hidden="true" />
              </div>
              <div>
                <h2 id="unit-modal-title" class="text-sm font-bold text-slate-900">Trocar Unidade</h2>
                <p class="text-xs text-slate-500">Selecione a planta ativa para o seu contexto de operação</p>
              </div>
            </div>
            <button
              type="button"
              class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800"
              aria-label="Fechar modal de unidade"
              @click="showUnitModal = false"
            >
              <X :size="15" aria-hidden="true" />
            </button>
          </div>

          <div class="max-h-80 space-y-2 overflow-y-auto p-4">
            <button
              v-for="planta in plantasAtivas"
              :key="planta.id"
              type="button"
              class="flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors"
              :class="
                planta.id === plantaAtual?.id
                  ? 'border-blue-600 bg-blue-50/70 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              "
              @click="selecionarUnidade(planta.id)"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold">{{ planta.nome }}</p>
                <p v-if="planta.cidade || planta.estado" class="truncate text-xs text-slate-500">
                  {{ [planta.cidade, planta.estado].filter(Boolean).join(' / ') }}
                </p>
              </div>
              <Check
                v-if="planta.id === plantaAtual?.id"
                :size="16"
                class="shrink-0 text-blue-600"
                aria-hidden="true"
              />
            </button>
          </div>

          <div class="flex justify-end border-t border-slate-100 bg-slate-50 px-5 py-3">
            <button type="button" class="btn-secondary" @click="showUnitModal = false">Fechar</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.dash-root {
  --sidebar-bg: #0b1320;
  --sidebar-surface: #132033;
  --sidebar-border: rgba(148, 163, 184, 0.14);
  --sidebar-muted: #94a3b8;
  --sidebar-text: #e2e8f0;
  --sidebar-accent: #1d4ed8;
  --sidebar-accent-bright: #38bdf8;
  display: flex;
  min-height: 100dvh;
}

.sidebar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  width: 17.5rem;
  height: 100dvh;
  color: var(--sidebar-text);
  background: var(--sidebar-bg);
  border-right: 1px solid rgba(2, 6, 23, 0.35);
  border-radius: 0 1rem 1rem 0;
  backdrop-filter: blur(4px);
  transition: width 0.24s cubic-bezier(0.23, 1, 0.32, 1), transform 0.24s cubic-bezier(0.23, 1, 0.32, 1), box-shadow 0.24s ease;
}

.sidebar--collapsed {
  width: 4.5rem;
}

.sidebar--collapsed .sidebar-brand {
  padding-right: 1.25rem;
}

.sidebar-brand {
  position: relative;
  display: flex;
  min-height: 4.75rem;
  flex: 0 0 auto;
  align-items: center;
  justify-content: flex-start;
  padding: 0.75rem 3.25rem 0.75rem 1.25rem;
  border-bottom: 1px solid var(--sidebar-border);
}

.brand-lockup {
  display: flex;
  min-width: 2rem;
  align-items: center;
  gap: 0.75rem;
  overflow: hidden;
}

.brand-mark {
  display: flex;
  width: 2rem;
  height: 2rem;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  border-radius: 0.5rem;
  background: linear-gradient(135deg, #1d4ed8, #0284c7);
  box-shadow: 0 3px 10px rgba(29, 78, 216, 0.28);
  overflow: hidden;
}

.brand-logo-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 0.45rem;
}

.brand-info {
  display: flex;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  white-space: nowrap;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.brand-name {
  color: #f8fafc;
  font-size: 0.94rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

.brand-sub {
  color: #8b9ab5;
  font-size: 0.65rem;
  font-weight: 600;
  letter-spacing: 0.075em;
  line-height: 1.35;
  text-transform: uppercase;
}

.sidebar-toggle,
.search-compact,
.mobile-menu-toggle {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  color: #9fb0c9;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 0.6rem;
  cursor: pointer;
  transition: color 0.16s ease, background 0.16s ease, border-color 0.16s ease, transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}

.sidebar-toggle {
  position: absolute;
  top: 50%;
  right: 0.8rem;
  z-index: 25;
  width: 2rem;
  height: 2rem;
  transform: translateY(-50%);
}

.sidebar-toggle:active {
  transform: translateY(-50%) scale(0.97);
}

.search-compact:active,
.mobile-menu-toggle:active {
  transform: scale(0.97);
}

.mobile-menu-toggle {
  width: 2.25rem;
  height: 2.25rem;
  color: #334155;
  background: #f8fafc;
  border-color: #dbe4f0;
}

.sidebar-toggle:hover,
.search-compact:hover {
  color: #fff;
  background: rgba(29, 78, 216, 0.24);
  border-color: rgba(56, 189, 248, 0.35);
}

.sidebar--collapsed .sidebar-toggle {
  right: -0.85rem;
  background: #0f172a;
  box-shadow: 0 4px 12px rgba(2, 6, 23, 0.45);
}

.sidebar-action-wrap {
  flex: 0 0 auto;
  padding: 0.75rem 0.55rem;
  border-bottom: 1px solid var(--sidebar-border);
}

.btn-sidebar-action {
  display: flex;
  min-height: 2.8rem;
  align-items: center;
  justify-content: flex-start;
  gap: 0.7rem;
  padding: 0.65rem 1.05rem;
  overflow: hidden;
  color: #fff;
  background: #1d4ed8;
  border: 1px solid rgba(147, 197, 253, 0.28);
  border-radius: 0.5rem;
  box-shadow: 0 4px 12px rgba(29, 78, 216, 0.26);
  font-size: 0.83rem;
  font-weight: 700;
  text-decoration: none;
  transition: background 0.16s ease, transform 0.15s cubic-bezier(0.23, 1, 0.32, 1), box-shadow 0.16s ease;
}

.btn-sidebar-action:hover {
  background: #1e40af;
}

.btn-sidebar-action:active {
  transform: scale(0.97);
}

.btn-sidebar-action--active {
  background: #1e3a8a;
}

.action-icon {
  flex: 0 0 auto;
}

.action-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.sidebar-search {
  position: relative;
  flex: 0 0 auto;
  padding: 0.75rem 0.55rem 0.35rem;
}

.search-slot {
  position: relative;
  height: 2.5rem;
}

.search-control--inline {
  position: absolute;
  inset: 0;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.search-control {
  position: relative;
  display: flex;
  min-width: 0;
  height: 2.5rem;
  align-items: center;
  color: #8ea0bb;
  background: rgba(2, 6, 23, 0.42);
  border: 1px solid rgba(148, 163, 184, 0.13);
  border-radius: 0.65rem;
}

.search-control:focus-within {
  background: rgba(2, 6, 23, 0.58);
  border-color: rgba(56, 189, 248, 0.55);
}

.search-icon {
  position: absolute;
  left: 0.75rem;
  pointer-events: none;
  color: #8ea0bb;
}

.search-input {
  width: 100%;
  height: 100%;
  min-width: 0;
  color: #e2e8f0;
  background: transparent;
  border: 0;
  outline: 0;
  font: inherit;
  font-size: 0.8rem;
}

.search-input::placeholder {
  color: #71829e;
}

.search-input::-webkit-search-cancel-button {
  display: none;
}

.search-clear {
  position: absolute;
  right: 0.45rem;
  display: inline-flex;
  width: 1.5rem;
  height: 1.5rem;
  align-items: center;
  justify-content: center;
  color: #9fb0c9;
  background: transparent;
  border: 0;
  border-radius: 0.35rem;
  cursor: pointer;
}

.search-clear:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}

.search-compact {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 2.5rem;
  transition: color 0.16s ease, background 0.16s ease, border-color 0.16s ease, opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.search-layer--hidden {
  opacity: 0;
  transform: scale(0.96);
  pointer-events: none;
}

.sidebar-search-popover {
  position: absolute;
  top: 0.55rem;
  left: calc(100% + 0.6rem);
  z-index: 30;
  width: 18rem;
  padding: 0.65rem;
  color: #e2e8f0;
  background: #111c30;
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 0.75rem;
  box-shadow: 0 18px 42px rgba(2, 6, 23, 0.38);
  transform-origin: left center;
}

.sidebar-nav {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.55rem 0.55rem 0.75rem;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-color: rgba(148, 163, 184, 0.32) transparent;
  scrollbar-width: thin;
}

.nav-section {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 0.18rem;
}

.nav-section + .nav-section {
  margin-top: 0.35rem;
  padding-top: 0.55rem;
  border-top: 1px solid rgba(148, 163, 184, 0.1);
}

.nav-section-title {
  height: 1.45rem;
  margin: 0;
  padding: 0.1rem 1.05rem 0.42rem;
  overflow: hidden;
  color: #71829e;
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  white-space: nowrap;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.nav-section-title--collapsed {
  opacity: 0;
  transform: translateX(-6px);
  pointer-events: none;
}

.nav-item {
  position: relative;
  display: flex;
  min-height: 2.75rem;
  align-items: center;
  justify-content: flex-start;
  gap: 0.75rem;
  padding: 0.6rem 1.05rem;
  overflow: hidden;
  color: #94a3b8;
  border: 1px solid transparent;
  border-radius: 0.62rem;
  font-size: 0.84rem;
  font-weight: 550;
  text-decoration: none;
  transition: color 0.16s ease, background 0.16s ease, border-color 0.16s ease, transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}

.nav-item:active {
  transform: scale(0.97);
}

.nav-item::before {
  position: absolute;
  top: 0.55rem;
  bottom: 0.55rem;
  left: 0;
  width: 3px;
  background: transparent;
  border-radius: 0 4px 4px 0;
  content: '';
}

.nav-item:hover {
  color: #e2e8f0;
  background: rgba(255, 255, 255, 0.055);
}

.nav-item--active {
  color: #f8fafc;
  background: rgba(29, 78, 216, 0.24);
  border-color: rgba(56, 189, 248, 0.22);
}

.nav-item--active::before {
  background: #38bdf8;
}

.nav-icon {
  flex: 0 0 auto;
  color: #8293ad;
}

.nav-item:hover .nav-icon,
.nav-item--active .nav-icon,
.nav-active-chevron {
  color: #38bdf8;
}

.nav-label {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.nav-active-chevron {
  flex: 0 0 auto;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.sidebar-text--hidden {
  opacity: 0;
  transform: translateX(-6px);
  pointer-events: none;
}

.sidebar--collapsed .nav-empty {
  display: none;
}

.nav-empty {
  margin: 0.5rem 0.65rem;
  color: #8ea0bb;
  font-size: 0.75rem;
}

.sidebar-footer {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.7rem 0.55rem 0.65rem;
  border-top: 1px solid var(--sidebar-border);
}

.unit-selector-btn {
  display: flex;
  min-width: 0;
  min-height: 2.35rem;
  align-items: center;
  justify-content: flex-start;
  gap: 0.55rem;
  padding: 0.4rem 0.68rem;
  overflow: hidden;
  color: #cbd5e1;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(148, 163, 184, 0.13);
  border-radius: 0.6rem;
  cursor: pointer;
  font: inherit;
  font-size: 0.74rem;
  font-weight: 600;
  text-align: left;
  transition: color 0.16s ease, background 0.16s ease, border-color 0.16s ease;
}

.unit-selector-btn:hover {
  color: #f8fafc;
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(148, 163, 184, 0.24);
}

.unit-selector-icon {
  flex: 0 0 auto;
  color: #94a3b8;
}

.unit-selector-label {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.unit-selector-chevron {
  flex: 0 0 auto;
  color: #64748b;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.user-chip {
  display: flex;
  min-width: 0;
  min-height: 3.25rem;
  align-items: center;
  justify-content: flex-start;
  gap: 0.65rem;
  padding: 0.45rem 0.64rem;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(148, 163, 184, 0.13);
  border-radius: 0.65rem;
}

.user-avatar {
  display: flex;
  width: 2rem;
  height: 2rem;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  color: #eff6ff;
  background: linear-gradient(140deg, #1d4ed8, #0284c7);
  border-radius: 50%;
  font-size: 0.75rem;
  font-weight: 800;
}

.user-info {
  display: flex;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.user-name,
.user-role {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-name {
  color: #e2e8f0;
  font-size: 0.75rem;
  font-weight: 700;
}

.user-role {
  color: #91a1ba;
  font-size: 0.65rem;
}

.btn-logout {
  display: flex;
  min-height: 2.5rem;
  align-items: center;
  justify-content: flex-start;
  gap: 0.6rem;
  padding: 0.5rem 1.1rem;
  overflow: hidden;
  color: #b9c5d7;
  background: transparent;
  border: 1px solid rgba(148, 163, 184, 0.12);
  border-radius: 0.62rem;
  cursor: pointer;
  font: inherit;
  font-size: 0.8rem;
  font-weight: 650;
  transition: color 0.16s ease, background 0.16s ease, border-color 0.16s ease, transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}

.logout-icon {
  flex: 0 0 auto;
}

.logout-label {
  overflow: hidden;
  white-space: nowrap;
  transition: opacity 0.16s cubic-bezier(0.23, 1, 0.32, 1), transform 0.16s cubic-bezier(0.23, 1, 0.32, 1);
}

.btn-logout:hover {
  color: #fecaca;
  background: rgba(127, 29, 29, 0.18);
  border-color: rgba(248, 113, 113, 0.23);
}

.btn-logout:active {
  transform: scale(0.97);
}

.main-wrapper {
  position: relative;
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  height: 100dvh;
  overflow: hidden;
}

.main-content {
  min-width: 0;
  flex: 1 1 auto;
  padding: 1rem 1.5rem 1.5rem;
  overflow: auto;
}

@media (min-width: 768px) {
  .main-content {
    padding-top: 1.25rem;
  }
}

.main-content--full-bleed {
  padding: 0;
}

.sidebar-backdrop {
  display: none;
}

.popover-pop-enter-active,
.popover-pop-leave-active {
  transition: opacity 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
}

.popover-pop-enter-from,
.popover-pop-leave-to {
  opacity: 0;
  transform: scale(0.96);
}

@media (max-width: 767px) {
  .dash-root {
    display: block;
  }

  .sidebar,
  .sidebar--collapsed {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    width: min(20rem, 86vw);
    height: 100dvh;
    transform: translateX(-101%);
    visibility: hidden;
    transition: transform 0.24s cubic-bezier(0.32, 0.72, 0, 1), visibility 0s linear 0.24s;
  }

  .sidebar--mobile-open {
    transform: translateX(0);
    visibility: visible;
    box-shadow: 18px 0 42px rgba(2, 6, 23, 0.34);
    transition: transform 0.24s cubic-bezier(0.32, 0.72, 0, 1), visibility 0s;
  }

  .sidebar-backdrop {
    position: fixed;
    inset: 0;
    z-index: 15;
    display: block;
    background: rgba(2, 6, 23, 0.56);
    border: 0;
    backdrop-filter: blur(2px);
  }

  .mobile-menu-toggle {
    position: fixed;
    top: 0.75rem;
    left: 0.75rem;
    z-index: 14;
    width: 2.25rem;
    height: 2.25rem;
    color: #334155;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  }

  .main-content {
    padding: 3.5rem 0.9rem 0.9rem;
  }

  .main-content--full-bleed {
    padding: 0;
  }
}
</style>
