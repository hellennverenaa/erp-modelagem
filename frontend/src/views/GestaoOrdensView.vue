<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Plus,
  RefreshCw,
  Package,
  CheckCircle2,
  XCircle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
} from '@lucide/vue'
import api from '../api/axios'
import { subscribeSocketEvents } from '../api/socket'
import { authStore } from '../api/auth.store'
import { configStore } from '../api/config.store'
import { formatDate } from '../utils/date'
import OrderCreateModal from '../components/ordens/OrderCreateModal.vue'
import OrderPrintModal from '../components/ordens/OrderPrintModal.vue'
import OrderHistoryModal from '../components/ordens/OrderHistoryModal.vue'
import OrderMaintenanceModal from '../components/ordens/OrderMaintenanceModal.vue'
import OrderVerdictModal from '../components/ordens/OrderVerdictModal.vue'
import OrderHubModal from '../components/ordens/OrderHubModal.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import FilterBar from '../components/ui/FilterBar.vue'
import StatusBadge from '../components/ui/StatusBadge.vue'
import type { OrdemTeste, Modelo } from '../components/ordens/types'

interface Toast {
  id: number
  type: 'success' | 'error'
  message: string
}

// ─── Estado Reativo ────────────────────────────────────────────
const route = useRoute()
const router = useRouter()
const ordens = ref<OrdemTeste[]>([])
const modelos = computed<Modelo[]>(() => (configStore.modelos.value || []) as Modelo[])

const loading = ref(true)
const searchQuery = ref('')
const toasts = ref<Toast[]>([])

// ─── Permissões ────────────────────────────────────────────────
const canEditOrdens = computed(() => authStore.hasPermission('EDITAR_TELA_GESTAO_ORDENS'))
const canConfigureOrdem = computed(() =>
  canEditOrdens.value && authStore.hasPermission('CONFIGURAR_ORDEM_TESTE')
)
const canEditSla = computed(() => canConfigureOrdem.value && authStore.hasPermission('EDITAR_ROTA'))
const canViewRastreamento = computed(() => authStore.hasPermission('TELA_RASTREAMENTO'))
const canCreateOrdem = computed(() =>
  authStore.hasPermission('TELA_NOVA_ORDEM_TESTE') && authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE')
)
const canPrintOrdens = computed(() =>
  authStore.hasPermission('EDITAR_TELA_GESTAO_ORDENS') ||
  authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE') ||
  authStore.hasPermission('EDITAR_TELA_BIPAGEM')
)
const canAvaliarVeredito = computed(() => {
  const perfil = authStore.user.value?.perfilNome?.trim().toUpperCase()
  return (
    authStore.isAdminAutomacao.value ||
    perfil === 'GERENTE_MODELAGEM' ||
    authStore.hasPermission('REGISTRAR_VEREDICTO_FINAL') ||
    authStore.hasPermission('ADMINISTRAR_RBAC') ||
    authStore.hasPermission('ADMINISTRAR_CONFIGURACOES')
  )
})

// ─── Resolução de Nomes do Catálogo via Cache ──────────────────
function getModeloNome(modeloId: string) {
  return configStore.getModeloNome(modeloId)
}

function getModeloReferencia(modeloId: string) {
  return configStore.getModeloReferencia(modeloId)
}

let toastCounter = 0

// ─── Modais Desacoplados ───────────────────────────────────────
const showModal = ref(false)
const showTicketsSetorModal = ref(false)
const ticketsSetorOrdem = ref<OrdemTeste | null>(null)
const ticketsSetorModeloNome = computed(() =>
  ticketsSetorOrdem.value ? (ticketsSetorOrdem.value.modelo?.nome || getModeloNome(ticketsSetorOrdem.value.modeloId)) : ''
)

const showAcompanharModal = ref(false)
const acompanharOrdem = ref<OrdemTeste | null>(null)

const showManutencaoModal = ref(false)
const manutencaoOrdem = ref<OrdemTeste | null>(null)

const showVereditoModal = ref(false)
const vereditoOrdem = ref<OrdemTeste | null>(null)
const vereditoModeloNome = computed(() =>
  vereditoOrdem.value ? (vereditoOrdem.value.modelo?.nome || getModeloNome(vereditoOrdem.value.modeloId)) : ''
)
const downloadingDossieIds = ref<Record<string, boolean>>({})

const showHubModal = ref(false)
const hubOrdem = ref<OrdemTeste | null>(null)
const hubModeloNome = computed(() =>
  hubOrdem.value ? (hubOrdem.value.modelo?.nome || getModeloNome(hubOrdem.value.modeloId)) : ''
)
const hubModeloReferencia = computed(() =>
  hubOrdem.value ? getModeloReferencia(hubOrdem.value.modeloId) : ''
)

function abrirHubOrdem(ordem: OrdemTeste) {
  hubOrdem.value = ordem
  showHubModal.value = true
}

function openModal() {
  showModal.value = true
}

function abrirTicketsSetor(ordem: OrdemTeste) {
  ticketsSetorOrdem.value = ordem
  showTicketsSetorModal.value = true
}

function abrirAcompanhamento(ordem: OrdemTeste) {
  acompanharOrdem.value = ordem
  showAcompanharModal.value = true
}

function abrirRastreamentoDaOrdem(ordem: OrdemTeste) {
  void router.push({ name: 'rastreamento-ordem', params: { ordemTesteId: ordem.id } })
}

function abrirManutencao(ordem: OrdemTeste) {
  manutencaoOrdem.value = ordem
  showManutencaoModal.value = true
}

function abrirVeredito(ordem: OrdemTeste) {
  vereditoOrdem.value = ordem
  showVereditoModal.value = true
}

function podeBaixarDossie(ordem: OrdemTeste): boolean {
  return (
    [
      'AGUARDANDO_RESULTADO_FINAL',
      'LIBERADO_PRODUCAO',
      'APROVADO',
      'APROVACAO_CONCESSAO',
      'REPROVADO',
    ].includes(ordem.status) ||
    Boolean(ordem.aprovacaoFinal) ||
    Boolean(ordem.dossie)
  )
}

async function baixarDossiePdf(ordem: OrdemTeste, mode: 'download' | 'view' = 'download') {
  if (downloadingDossieIds.value[ordem.id]) return
  downloadingDossieIds.value = { ...downloadingDossieIds.value, [ordem.id]: true }

  try {
    const response = await api.get(`/dossies/ordem/${ordem.id}/pdf`, {
      responseType: 'blob',
    })
    const blob = new Blob([response.data], { type: 'application/pdf' })
    const url = window.URL.createObjectURL(blob)
    if (mode === 'view') {
      window.open(url, '_blank', 'noopener,noreferrer')
      setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
    } else {
      const link = document.createElement('a')
      link.href = url
      link.download = `dossie_${ordem.codigoBarras || ordem.id}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      addToast('success', `Dossiê PDF da ordem ${ordem.codigoBarras} baixado com sucesso.`)
    }
  } catch (err: any) {
    let message = 'Não foi possível gerar ou baixar o dossiê PDF.'
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text()
        const parsed = JSON.parse(text)
        if (parsed?.error) message = parsed.error
      } catch {
        // Mantém mensagem padrão
      }
    } else if (err?.response?.data?.error) {
      message = err.response.data.error
    }
    addToast('error', message)
  } finally {
    const next = { ...downloadingDossieIds.value }
    delete next[ordem.id]
    downloadingDossieIds.value = next
  }
}

// ─── Paginação e Busca ──────────────────────────────────────────
const currentPage = ref(1)
const pageSize = ref(15)
const totalItems = ref(0)
const totalPages = ref(1)
const kpis = ref<{ total: number; emAndamento: number; aprovados: number } | null>(null)

async function onOrdemCreated() {
  currentPage.value = 1
  await Promise.all([fetchOrdens(), fetchDropdownData()])
}

function onManutencaoSaved(loteAtualizado: any) {
  const idx = ordens.value.findIndex(o => o.id === loteAtualizado.id)
  if (idx !== -1) {
    ordens.value[idx] = { ...ordens.value[idx], ...loteAtualizado }
  }
}

async function onVereditoSaved(payload: { ordem: OrdemTeste }) {
  const idx = ordens.value.findIndex(o => o.id === payload.ordem?.id)
  if (idx !== -1) {
    ordens.value[idx] = { ...ordens.value[idx], ...payload.ordem }
  }
  await fetchOrdens()
}

// ─── Computed ──────────────────────────────────────────────────
const stats = computed(() => {
  if (kpis.value) {
    return {
      total: kpis.value.total,
      emAndamento: kpis.value.emAndamento,
      aprovados: kpis.value.aprovados,
    }
  }
  return {
    total: totalItems.value,
    emAndamento: ordens.value.filter(
      (o) => !['APROVADO', 'APROVACAO_CONCESSAO', 'REPROVADO', 'LIBERADO_PRODUCAO'].includes(o.status)
    ).length,
    aprovados: ordens.value.filter((o) =>
      ['APROVADO', 'APROVACAO_CONCESSAO', 'LIBERADO_PRODUCAO'].includes(o.status)
    ).length,
  }
})

// ─── Controles de Busca e Paginação ────────────────────────────
function onSearchTriggered() {
  currentPage.value = 1
  void fetchOrdens()
}

function clearSearch() {
  searchQuery.value = ''
  currentPage.value = 1
  void fetchOrdens()
}

function goToPage(p: number) {
  if (p < 1 || p > totalPages.value || p === currentPage.value) return
  currentPage.value = p
  void fetchOrdens()
}

function onPageSizeChange(e: Event) {
  const target = e.target as HTMLSelectElement
  pageSize.value = Number(target.value) || 15
  currentPage.value = 1
  void fetchOrdens()
}

// ─── Toast ─────────────────────────────────────────────────────
function addToast(type: 'success' | 'error', message: string) {
  const id = ++toastCounter
  toasts.value.push({ id, type, message })
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }, 4000)
}

// ─── Requisições ───────────────────────────────────────────────
let fetchOrdensAbortController: AbortController | null = null

async function fetchOrdens() {
  fetchOrdensAbortController?.abort()
  const controller = new AbortController()
  fetchOrdensAbortController = controller

  loading.value = true
  try {
    const q = searchQuery.value.trim()
    const { data, headers } = await api.get('/lotes', {
      params: {
        page: currentPage.value,
        limit: pageSize.value,
        compact: 'true',
        ...(q ? { q } : {})
      },
      signal: controller.signal
    })

    if (data && typeof data === 'object' && Array.isArray((data as any).data)) {
      ordens.value = (data as any).data
      totalItems.value = (data as any).total || 0
      totalPages.value = (data as any).totalPages || 1
      currentPage.value = (data as any).page || 1
      kpis.value = (data as any).kpis ?? null
    } else {
      ordens.value = Array.isArray(data) ? (data as OrdemTeste[]) : []
      const headerTotal = headers['x-total-count']
      totalItems.value = headerTotal ? Number(headerTotal) : ordens.value.length
      totalPages.value = Math.max(1, Math.ceil(totalItems.value / pageSize.value))
      kpis.value = null
    }

    if (hubOrdem.value) {
      const atualizada = ordens.value.find((o) => o.id === hubOrdem.value?.id)
      if (atualizada) {
        hubOrdem.value = atualizada
      }
    }
  } catch (err: any) {
    if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
      return
    }
    addToast('error', 'Erro ao carregar ordens de produção.')
  } finally {
    if (fetchOrdensAbortController === controller) {
      loading.value = false
    }
  }
}

async function fetchDropdownData() {
  try {
    await Promise.all([
      configStore.getModelos(),
      configStore.getCatalogoModelos(),
    ])
  } catch {
    addToast('error', 'Erro ao carregar opções do formulário.')
  }
}

// ─── Lifecycle & WebSocket ─────────────────────────────────────
let unsubscribeSocket: (() => void) | null = null
let wsRefreshTimer: ReturnType<typeof setTimeout> | null = null

function scheduleSocketRefresh() {
  if (wsRefreshTimer) return
  wsRefreshTimer = setTimeout(() => {
    wsRefreshTimer = null
    void fetchOrdens()
  }, 400)
}

function initWebSocket() {
  unsubscribeSocket?.()
  unsubscribeSocket = subscribeSocketEvents(
    [
      'ordem:status',
      'ordem:atualizada',
      'dossie:concluido',
      'dossie:erro',
      'rastreamento:atualizado',
      'transferencia:realizada',
      'transferencia:reaberta',
      'gargalo:update',
    ],
    scheduleSocketRefresh,
  )
}

onMounted(async () => {
  if (typeof route.query.busca === 'string' && route.query.busca.trim()) {
    searchQuery.value = route.query.busca.trim()
  }
  await Promise.all([fetchOrdens(), fetchDropdownData()])
  initWebSocket()
})

onUnmounted(() => {
  fetchOrdensAbortController?.abort()
  if (wsRefreshTimer) {
    clearTimeout(wsRefreshTimer)
    wsRefreshTimer = null
  }
  unsubscribeSocket?.()
  unsubscribeSocket = null
})
</script>

<template>
  <div class="go-root">

    <!-- ── Toast Stack ────────────────────────────────────── -->
    <Teleport to="body">
      <div class="toast-stack" aria-live="polite">
        <TransitionGroup name="toast">
          <div
            v-for="toast in toasts"
            :key="toast.id"
            class="toast"
            :class="toast.type === 'success' ? 'toast--success' : 'toast--error'"
            role="alert"
          >
            <CheckCircle2 v-if="toast.type === 'success'" :size="16" class="toast-icon" aria-hidden="true" />
            <XCircle      v-else                          :size="16" class="toast-icon" aria-hidden="true" />
            <span class="toast-msg">{{ toast.message }}</span>
          </div>
        </TransitionGroup>
      </div>
    </Teleport>

    <!-- ── PAGE HEADER ────────────────────────────────────── -->
    <PageHeader
      title="Gestão de Ordens de Teste"
      subtitle="Crie e acompanhe as ordens de produção que geram códigos de barras para o chão de fábrica."
      :breadcrumbs="[{ label: 'Produção' }, { label: 'Gestão de Ordens' }]"
    >
      <template #actions>
        <button
          id="btn-refresh-ordens"
          type="button"
          class="btn-ghost"
          :disabled="loading"
          @click="fetchOrdens"
          aria-label="Recarregar ordens"
        >
          <RefreshCw :size="15" :class="{ 'spin-anim': loading }" aria-hidden="true" />
        </button>
        <button
          id="btn-nova-ordem"
          v-if="canCreateOrdem"
          type="button"
          class="btn-primary"
          @click="openModal"
        >
          <Plus :size="16" aria-hidden="true" />
          <span>Nova Ordem de Teste</span>
        </button>
      </template>
    </PageHeader>

    <!-- ── KPI STRIP ──────────────────────────────────────── -->
    <section class="kpi-strip" aria-label="Estatísticas de ordens">
      <div class="kpi-card">
        <BarChart3 :size="18" class="kpi-icon" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.total }}</span>
          <span class="kpi-lbl">Total</span>
        </div>
      </div>
      <div class="kpi-card">
        <RefreshCw :size="18" class="kpi-icon kpi-icon--blue" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.emAndamento }}</span>
          <span class="kpi-lbl">Em Andamento</span>
        </div>
      </div>
      <div class="kpi-card">
        <CheckCircle2 :size="18" class="kpi-icon kpi-icon--green" aria-hidden="true" />
        <div class="kpi-data">
          <span class="kpi-val">{{ stats.aprovados }}</span>
          <span class="kpi-lbl">Aprovadas</span>
        </div>
      </div>
    </section>

    <!-- ── TOOLBAR ────────────────────────────────────────── -->
    <FilterBar
      v-model="searchQuery"
      input-id="input-search-ordens"
      placeholder="Buscar por código de barras ou modelo..."
      aria-label="Buscar ordens"
      :debounce-ms="400"
      @search="onSearchTriggered"
      @clear="clearSearch"
    />

    <!-- ── TABLE ──────────────────────────────────────────── -->
    <div class="table-card">
      <!-- Loading skeleton -->
      <div v-if="loading" class="table-loading" aria-label="Carregando ordens...">
        <div v-for="i in 5" :key="i" class="skeleton-row">
          <div class="skel skel--code"></div>
          <div class="skel skel--mid"></div>
          <div class="skel skel--short"></div>
          <div class="skel skel--short"></div>
          <div class="skel skel--short"></div>
        </div>
      </div>

      <!-- Empty state -->
      <div v-else-if="ordens.length === 0" class="table-empty">
        <Package :size="40" class="empty-icon" aria-hidden="true" />
        <p class="empty-title">Nenhuma ordem encontrada</p>
        <p class="empty-sub">
          {{ searchQuery ? 'Nenhum resultado para a pesquisa informada.' : 'Crie a primeira ordem de teste clicando em "Nova Ordem de Teste".' }}
        </p>
      </div>

      <!-- Data table -->
      <div v-else class="table-outer" role="region" aria-label="Tabela de ordens de produção">
        <table class="go-table">
          <thead>
            <tr>
              <th scope="col">Ordem (OP)</th>
              <th scope="col">Modelo</th>
              <th scope="col" class="text-center">Status</th>
              <th scope="col" class="text-center">Liberado</th>
              <th scope="col">Criado em</th>
              <th scope="col" class="text-right"></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="ordem in ordens"
              :key="ordem.id"
              class="go-row go-row--clickable"
              :class="{ 'go-row--awaiting-verdict': ordem.status === 'AGUARDANDO_RESULTADO_FINAL' }"
              tabindex="0"
              role="button"
              :aria-label="`Abrir ações da ordem ${ordem.codigoBarras}`"
              @click="abrirHubOrdem(ordem)"
              @keydown.enter.prevent="abrirHubOrdem(ordem)"
              @keydown.space.prevent="abrirHubOrdem(ordem)"
            >
              <td>
                <span class="barcode-cell">{{ ordem.codigoBarras }}</span>
                <StatusBadge
                  v-if="ordem.permitirAvancoParcial"
                  status="PARCIAL"
                  label="Parcial"
                  size="xs"
                  class="ml-1.5"
                  title="Ordem com avanço parcial ativo (TASK-048)"
                />
              </td>
              <td>
                <div class="model-info-cell">
                  <strong class="model-name-text">{{ getModeloNome(ordem.modeloId) }}</strong>
                  <span class="model-ref-sub">Ref: {{ getModeloReferencia(ordem.modeloId) }}</span>
                </div>
              </td>
              <td class="text-center">
                <StatusBadge :status="ordem.status" size="xs" />
              </td>
              <td class="text-center">
                <span
                  class="liberado-text"
                  :class="ordem.liberadoProducao ? 'liberado-text--yes' : 'liberado-text--no'"
                >
                  {{ ordem.liberadoProducao ? 'Sim' : '—' }}
                </span>
              </td>
              <td class="date-cell">{{ formatDate(ordem.createdAt) }}</td>
              <td class="text-right">
                <div class="actions-flex-minimal">
                  <button
                    v-if="ordem.status === 'AGUARDANDO_RESULTADO_FINAL' && canAvaliarVeredito"
                    type="button"
                    class="btn-action-verdict"
                    @click.stop="abrirVeredito(ordem)"
                    :aria-label="`Avaliar liberação da ordem ${ordem.codigoBarras}`"
                    title="Abrir Dossiê e Avaliar Liberação"
                  >
                    <ClipboardCheck :size="14" aria-hidden="true" />
                    <span>Avaliar</span>
                  </button>
                  <ChevronRight :size="16" class="row-chevron" aria-hidden="true" />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Rodapé com Paginação -->
      <div v-if="!loading && ordens.length > 0" class="table-footer-pagination">
        <div class="pagination-info">
          <span>Mostrando {{ ((currentPage - 1) * pageSize) + 1 }}–{{ Math.min(currentPage * pageSize, totalItems) }} de {{ totalItems }} ordem{{ totalItems !== 1 ? 's' : '' }}</span>
          <div class="page-size-selector">
            <label for="sel-page-size-ordens">Exibir:</label>
            <select id="sel-page-size-ordens" :value="pageSize" @change="onPageSizeChange">
              <option :value="15">15</option>
              <option :value="25">25</option>
              <option :value="50">50</option>
              <option :value="100">100</option>
            </select>
          </div>
        </div>
        <div class="pagination-controls">
          <button
            type="button"
            class="pagination-btn"
            :disabled="currentPage <= 1 || loading"
            @click="goToPage(currentPage - 1)"
            aria-label="Página anterior"
          >
            <ChevronLeft :size="15" />
            <span>Anterior</span>
          </button>
          <span class="pagination-pages">
            Página {{ currentPage }} de {{ totalPages }}
          </span>
          <button
            type="button"
            class="pagination-btn"
            :disabled="currentPage >= totalPages || loading"
            @click="goToPage(currentPage + 1)"
            aria-label="Próxima página"
          >
            <span>Próxima</span>
            <ChevronRight :size="15" />
          </button>
        </div>
      </div>
    </div>

    <!-- ── Modais Desacoplados ──────────────────────────────── -->
    <OrderCreateModal
      v-model="showModal"
      :modelos="modelos"
      @created="onOrdemCreated"
      @success="msg => addToast('success', msg)"
      @error="msg => addToast('error', msg)"
    />

    <OrderPrintModal
      v-model="showTicketsSetorModal"
      :ordem="ticketsSetorOrdem"
      :can-print="canPrintOrdens"
      :modelo-nome="ticketsSetorModeloNome"
      @error="msg => addToast('error', msg)"
    />

    <OrderHistoryModal
      v-model="showAcompanharModal"
      :ordem="acompanharOrdem"
      :can-view-rastreamento="canViewRastreamento"
      :modelo-nome="ticketsSetorModeloNome"
      @open-rastreamento="abrirRastreamentoDaOrdem"
      @error="msg => addToast('error', msg)"
    />

    <OrderMaintenanceModal
      v-model="showManutencaoModal"
      :ordem="manutencaoOrdem"
      :can-configure-ordem="canConfigureOrdem"
      :can-edit-sla="canEditSla"
      :ordens="ordens"
      @saved="onManutencaoSaved"
      @success="msg => addToast('success', msg)"
      @error="msg => addToast('error', msg)"
    />

    <OrderVerdictModal
      v-model="showVereditoModal"
      :ordem="vereditoOrdem"
      :modelo-nome="vereditoModeloNome"
      @saved="onVereditoSaved"
      @success="msg => addToast('success', msg)"
      @error="msg => addToast('error', msg)"
    />

    <OrderHubModal
      v-model="showHubModal"
      :ordem="hubOrdem"
      :modelo-nome="hubModeloNome"
      :modelo-referencia="hubModeloReferencia"
      :can-avaliar-veredito="canAvaliarVeredito"
      :can-print-ordens="canPrintOrdens"
      :can-configure-ordem="canConfigureOrdem"
      :pode-baixar-dossie="hubOrdem ? podeBaixarDossie(hubOrdem) : false"
      :downloading-dossie="hubOrdem ? Boolean(downloadingDossieIds[hubOrdem.id]) : false"
      @avaliar="abrirVeredito"
      @acompanhar="abrirAcompanhamento"
      @etiquetas="abrirTicketsSetor"
      @configurar="abrirManutencao"
      @visualizar-dossie="o => baixarDossiePdf(o, 'view')"
      @baixar-dossie="o => baixarDossiePdf(o, 'download')"
    />

  </div>
</template>

<style scoped>
/* ══════════════════════════════════════════════════════
   DESIGN SYSTEM — GESTÃO DE ORDENS
   Estética: Industrial Utilitarian + Light Mode Antirreflexo
   Paleta: slate-50 base · slate-900 texto · blue-700 accent
══════════════════════════════════════════════════════ */

/* ─── Root ─────────────────────────────────────────── */
.go-root {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
  min-height: 100%;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

/* ─── Page Header ──────────────────────────────────── */
.go-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.go-header-left {
  display: flex;
  align-items: flex-start;
  gap: 0.875rem;
}

.page-icon-wrap {
  width: 2.5rem;
  height: 2.5rem;
  background: linear-gradient(135deg, #1e3a8a, #1d4ed8);
  border-radius: 0.625rem;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  flex-shrink: 0;
  box-shadow: 0 2px 8px rgba(29, 78, 216, 0.3);
}

.go-title {
  font-size: 1.25rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.025em;
  line-height: 1.2;
  margin: 0;
}

.go-subtitle {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0.25rem 0 0;
  line-height: 1.5;
}

.go-header-actions {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  flex-shrink: 0;
}

/* ─── Buttons ──────────────────────────────────────── */
.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  font-size: 0.875rem;
  font-weight: 700;
  font-family: inherit;
  color: #fff;
  background: #2563eb;
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.2s, transform 0.15s;
  white-space: nowrap;
}

.btn-primary:hover:not(:disabled) { background: #1d4ed8; transform: translateY(-1px); }
.btn-primary:active:not(:disabled) { transform: translateY(0); }
.btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }

.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  color: #475569;
  background: transparent;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.btn-outline:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; }
.btn-outline:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-outline:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }

.btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  background: transparent;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  color: #64748b;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.btn-ghost:hover:not(:disabled) { background: #f1f5f9; color: #0f172a; }
.btn-ghost:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-ghost:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }

/* ─── KPI Strip ────────────────────────────────────── */
.kpi-strip {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.875rem;
}

@media (max-width: 900px) { .kpi-strip { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 540px) { .kpi-strip { grid-template-columns: 1fr; } }

.kpi-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1rem 1.125rem;
  display: flex;
  align-items: center;
  gap: 0.875rem;
  box-shadow: 0 1px 3px rgba(0,0,0,0.04);
}

.kpi-icon {
  color: #94a3b8;
  flex-shrink: 0;
}
.kpi-icon--blue  { color: #2563eb; }
.kpi-icon--green { color: #16a34a; }
.kpi-icon--red   { color: #dc2626; }

.kpi-data {
  display: flex;
  flex-direction: column;
}

.kpi-val {
  font-size: 1.5rem;
  font-weight: 800;
  color: #0f172a;
  line-height: 1;
}

.kpi-lbl {
  font-size: 0.75rem;
  font-weight: 500;
  color: #64748b;
  margin-top: 0.2rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* ─── Toolbar ──────────────────────────────────────── */
.go-toolbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.search-wrap {
  position: relative;
  flex: 1;
  max-width: 28rem;
}

.search-icon {
  position: absolute;
  left: 0.75rem;
  top: 50%;
  transform: translateY(-50%);
  color: #94a3b8;
  pointer-events: none;
}

.search-input {
  width: 100%;
  padding: 0.5625rem 2rem 0.5625rem 2.25rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  box-sizing: border-box;
}
.search-input:focus { border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59,130,246,0.12); }
.search-input::placeholder { color: #94a3b8; }

.btn-clear-search {
  position: absolute;
  right: 0.625rem;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  color: #94a3b8;
  cursor: pointer;
  padding: 0.25rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
}
.btn-clear-search:hover {
  color: #0f172a;
  background: #f1f5f9;
}

/* ─── Table Card ───────────────────────────────────── */
.table-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.875rem;
  box-shadow: 0 1px 4px rgba(0,0,0,0.04);
  overflow: hidden;
}

/* Loading Skeletons */
.table-loading {
  padding: 1rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.skeleton-row {
  display: flex;
  gap: 1rem;
  align-items: center;
}

.skel {
  height: 1rem;
  background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
  border-radius: 0.25rem;
}

.skel--code  { width: 10rem; }
.skel--mid   { width: 8rem; }
.skel--short { width: 5rem; }

@keyframes shimmer {
  0%   { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

/* Empty state */
.table-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 3.5rem 2rem;
  text-align: center;
}

.empty-icon { color: #cbd5e1; margin-bottom: 0.25rem; }
.empty-title { font-size: 1rem; font-weight: 700; color: #334155; }
.empty-sub { font-size: 0.875rem; color: #94a3b8; max-width: 28rem; line-height: 1.5; }

/* Table */
.table-outer {
  overflow-x: auto;
}

.go-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.go-table thead tr {
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.go-table th {
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #64748b;
  text-align: left;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.go-row {
  border-bottom: 1px solid #f1f5f9;
  transition: background 0.12s;
}
.go-row--clickable {
  cursor: pointer;
}
.go-row--clickable:hover,
.go-row--clickable:focus-visible {
  background: #f8fafc;
  outline: none;
}
.go-row--awaiting-verdict {
  background: #f8fafc;
  box-shadow: inset 3px 0 0 #1d4ed8;
}
.go-row:last-child { border-bottom: none; }

.text-right { text-align: right !important; }

.actions-flex-minimal {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.625rem;
}

.row-chevron {
  color: #94a3b8;
  transition: transform 0.15s, color 0.15s;
}
.go-row--clickable:hover .row-chevron {
  color: #1d4ed8;
  transform: translateX(2px);
}

.liberado-text {
  font-size: 0.75rem;
  font-weight: 600;
}
.liberado-text--yes {
  color: #0f172a;
}
.liberado-text--no {
  color: #94a3b8;
}

.go-table td {
  padding: 0.875rem 1rem;
  color: #0f172a;
  vertical-align: middle;
}

.text-center { text-align: center !important; }

.barcode-cell {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #0f172a;
  background: #f1f5f9;
  padding: 0.25rem 0.625rem;
  border-radius: 0.25rem;
  white-space: nowrap;
}

.id-cell {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 0.75rem;
  color: #64748b;
}

.date-cell {
  font-size: 0.8125rem;
  color: #64748b;
  white-space: nowrap;
}

/* ─── Badges ───────────────────────────────────────── */
.badge {
  display: inline-block;
  padding: 0.2rem 0.625rem;
  border-radius: 9999px;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  white-space: nowrap;
}

.badge--green  { background: #dcfce7; color: #15803d; }
.badge--red    { background: #fee2e2; color: #b91c1c; }
.badge--amber  { background: #fef3c7; color: #b45309; }
.badge--orange { background: #ffedd5; color: #c2410c; }
.badge--blue   { background: #dbeafe; color: #1d4ed8; }
.badge--indigo { background: #eff6ff; color: #1d4ed8; }
.badge--violet { background: #e0f2fe; color: #0369a1; }
.badge--slate  { background: #f1f5f9; color: #475569; }

/* Liberado dot indicator */
.liberado-dot {
  display: inline-block;
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
}
.liberado-dot--yes { background: #16a34a; box-shadow: 0 0 0 2px #dcfce7; }
.liberado-dot--no  { background: #cbd5e1; }

/* Table footer com paginação */
.table-footer-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
  font-size: 0.8125rem;
  color: #64748b;
}

.pagination-info {
  display: flex;
  align-items: center;
  gap: 1.25rem;
}

.page-size-selector {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.8125rem;
}

.page-size-selector select {
  padding: 0.25rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  background: #ffffff;
  color: #0f172a;
  font-size: 0.8125rem;
  outline: none;
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.pagination-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.375rem 0.625rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: #334155;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s;
}

.pagination-btn:hover:not(:disabled) {
  background: #f1f5f9;
  border-color: #94a3b8;
  color: #0f172a;
}

.pagination-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pagination-pages {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #475569;
  padding: 0 0.5rem;
}

/* Toast transitions */
.toast-enter-active  { transition: all 0.3s cubic-bezier(0.32, 0.72, 0, 1); }
.toast-leave-active  { transition: all 0.25s ease; }
.toast-enter-from    { opacity: 0; transform: translateX(1.5rem); }
.toast-leave-to      { opacity: 0; transform: translateX(1.5rem); }

/* ─── Botão de ação — Timeline ─────────────────────────────── */
.btn-action-timeline {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #1d4ed8;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
  white-space: nowrap;
  letter-spacing: 0.01em;
}
.btn-action-timeline:hover { background: #dbeafe; border-color: #93c5fd; color: #1e40af; }
.btn-action-timeline:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }

.btn-action-verdict {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #ffffff;
  background: #2563eb;
  border: 1px solid #2563eb;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
  white-space: nowrap;
}
.btn-action-verdict:hover { background: #1d4ed8; border-color: #1d4ed8; }
.btn-action-verdict:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }

.btn-action-dossie {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #1e3a8a;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
  white-space: nowrap;
}
.btn-action-dossie:hover:not(:disabled) { background: #dbeafe; border-color: #93c5fd; }
.btn-action-dossie:disabled { opacity: 0.65; cursor: not-allowed; }
.btn-action-dossie:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }

.btn-action-more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.875rem;
  height: 1.875rem;
  color: #475569;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.btn-action-more:hover {
  background: #f1f5f9;
  border-color: #94a3b8;
  color: #0f172a;
}
.btn-action-more:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }

.action-menu-dropdown {
  position: fixed;
  z-index: 80;
  width: 216px;
  padding: 0.375rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

.action-menu-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.625rem;
  font-size: 0.8125rem;
  font-weight: 600;
  font-family: inherit;
  color: #1e293b;
  background: transparent;
  border: none;
  border-radius: 0.375rem;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
.action-menu-item:hover:not(:disabled) {
  background: #eff6ff;
  color: #1d4ed8;
}
.action-menu-item:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* ─── Botão de Impressão e Layouts Extras ─────────────────── */
.actions-flex {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}

.btn-action-print {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0.375rem 0.75rem;
  font-size: 0.75rem;
  font-family: inherit;
  font-weight: 700;
  color: #475569;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s ease;
}
.btn-action-print:hover {
  background: #f1f5f9;
  border-color: #cbd5e1;
  color: #0f172a;
}

.model-info-cell {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  text-align: left;
  max-width: 280px;
}
.model-name-text {
  font-size: 0.8125rem;
  font-weight: 700;
  color: #0f172a;
}
.model-ref-sub {
  font-size: 0.6875rem;
  color: #64748b;
  font-weight: 500;
}
</style>
