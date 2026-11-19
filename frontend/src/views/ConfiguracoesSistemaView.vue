<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import {
  Settings,
  Sliders,
  Building2,
  Workflow,
  Tag,
  ShieldCheck,
  Activity,
  RefreshCw,
  Search,
  Plus,
  Save,
  X,
  Check,
  AlertCircle,
  CheckCircle2,
  XCircle,
  GitFork,
  Clock,
  ChevronRight,
  Loader2
} from '@lucide/vue'
import {
  configuracoesSistemaService,
  type ConfiguracaoSistemaItem,
  type ConfiguracaoHistoricoItem,
  type TransicaoFluxoItem,
  type ConfigCategoriaItem,
  type ConfigOpcaoItem,
  type PlantaItem,
  type SetorItem,
} from '../api/configuracoes-sistema.service'
import { authStore } from '../api/auth.store'

// ─── Interfaces Locais ──────────────────────────────────────────────────
type TabId = 'geral' | 'plantas_setores' | 'regras_fluxo' | 'catalogos' | 'slas_qualidade' | 'historico'

interface Toast {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
}

// ─── Estados Reativos ───────────────────────────────────────────────────
const activeTab = ref<TabId>('geral')
const loading = ref(true)
const saving = ref(false)
const toasts = ref<Toast[]>([])
let toastSeq = 0

// Dados do Backend
const configuracoes = ref<ConfiguracaoSistemaItem[]>([])
const historico = ref<ConfiguracaoHistoricoItem[]>([])
const transicoes = ref<TransicaoFluxoItem[]>([])
const categorias = ref<ConfigCategoriaItem[]>([])
const plantas = ref<PlantaItem[]>([])
const setores = ref<SetorItem[]>([])

// Filtros
const searchFluxo = ref('')
const searchHistorico = ref('')
const selectedCategoriaSlug = ref<string>('subsetor_corte')

// Modal de Edição de Configuração
const showEditModal = ref(false)
const editingConfig = ref<ConfiguracaoSistemaItem | null>(null)
const editValor = ref<any>('')
const editJustificativa = ref('')
const editError = ref('')

// Modal de Nova Opção de Catálogo
const showNovaOpcaoModal = ref(false)
const novaOpcaoValor = ref('')
const novaOpcaoLabel = ref('')
const novaOpcaoOrdem = ref<number | null>(null)
const novaOpcaoError = ref('')

// Permissões
const podeEditar = computed(() => {
  return (
    authStore.isAdminAutomacao.value ||
    authStore.hasPermission('ADMINISTRAR_CONFIGURACOES') ||
    authStore.hasPermission('TELA_GESTAO_RBAC')
  )
})

// ─── Toast Feedback ─────────────────────────────────────────────────────
function addToast(type: 'success' | 'error' | 'info', message: string) {
  const id = ++toastSeq
  toasts.value.push({ id, type, message })
  setTimeout(() => {
    toasts.value = toasts.value.filter(t => t.id !== id)
  }, 4000)
}

// ─── Carregamento Geral ─────────────────────────────────────────────────
async function carregarTodosDados() {
  loading.value = true
  try {
    const [configsRes, transicoesRes, categoriasRes, plantasRes, setoresRes, histRes] = await Promise.all([
      configuracoesSistemaService.listarConfiguracoes(),
      configuracoesSistemaService.listarTransicoes().catch(() => []),
      configuracoesSistemaService.listarCategorias().catch(() => []),
      configuracoesSistemaService.listarPlantas(true).catch(() => []),
      configuracoesSistemaService.listarSetores(true).catch(() => []),
      configuracoesSistemaService.obterHistoricoGeral(50).catch(() => []),
    ])

    configuracoes.value = configsRes
    transicoes.value = transicoesRes
    categorias.value = categoriasRes
    plantas.value = plantasRes
    setores.value = setoresRes
    historico.value = histRes

    if (categorias.value.length > 0 && !selectedCategoriaSlug.value) {
      selectedCategoriaSlug.value = categorias.value[0].slug
    }
  } catch (err: any) {
    addToast('error', 'Erro ao carregar dados das configurações do sistema.')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  carregarTodosDados()
})

// ─── Helpers de Formatação ──────────────────────────────────────────────
function formatarData(dataStr?: string): string {
  if (!dataStr) return '-'
  try {
    const d = new Date(dataStr)
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return dataStr
  }
}

function formatarValorVisual(valor: any): string {
  if (valor === null || valor === undefined) return 'Não definido'
  if (typeof valor === 'boolean') return valor ? 'SIM' : 'NÃO'
  if (typeof valor === 'object') return JSON.stringify(valor)
  return String(valor)
}

// ─── Filtros Computados ─────────────────────────────────────────────────
const configsGerais = computed(() => {
  return configuracoes.value.filter(c => ['geral', 'producao', 'etiquetas'].includes(c.categoria))
})

const configsSlasQualidade = computed(() => {
  return configuracoes.value.filter(c => ['sla', 'qualidade'].includes(c.categoria))
})

const transicoesFiltradas = computed(() => {
  const q = searchFluxo.value.trim().toLowerCase()
  if (!q) return transicoes.value
  return transicoes.value.filter(
    t =>
      t.statusOrigem.toLowerCase().includes(q) ||
      t.statusDestino.toLowerCase().includes(q) ||
      t.acaoNecessaria.toLowerCase().includes(q) ||
      (t.descricao && t.descricao.toLowerCase().includes(q))
  )
})

const categoriaAtiva = computed(() => {
  return categorias.value.find(c => c.slug === selectedCategoriaSlug.value) || null
})

const historicoFiltrado = computed(() => {
  const q = searchHistorico.value.trim().toLowerCase()
  if (!q) return historico.value
  return historico.value.filter(
    h =>
      (h.configuracao?.chave && h.configuracao.chave.toLowerCase().includes(q)) ||
      (h.usuarioNome && h.usuarioNome.toLowerCase().includes(q)) ||
      (h.justificativa && h.justificativa.toLowerCase().includes(q))
  )
})

// ─── Edição de Configuração ─────────────────────────────────────────────
function abrirModalEdicao(config: ConfiguracaoSistemaItem) {
  editingConfig.value = config
  editValor.value = config.valorJson
  editJustificativa.value = ''
  editError.value = ''
  showEditModal.value = true
}

function fecharModalEdicao() {
  showEditModal.value = false
  editingConfig.value = null
  editValor.value = ''
  editJustificativa.value = ''
  editError.value = ''
}

async function salvarEdicaoConfiguracao() {
  if (!editingConfig.value) return
  if (!editJustificativa.value.trim()) {
    editError.value = 'A justificativa operacional é obrigatória para registrar a trilha de auditoria.'
    return
  }

  saving.value = true
  editError.value = ''

  try {
    let valorConvertido = editValor.value
    if (editingConfig.value.tipo === 'number') {
      valorConvertido = Number(editValor.value)
      if (isNaN(valorConvertido)) {
        editError.value = 'O valor informado deve ser um número válido.'
        saving.value = false
        return
      }
    } else if (editingConfig.value.tipo === 'boolean') {
      valorConvertido = Boolean(editValor.value)
    }

    const res = await configuracoesSistemaService.atualizarConfiguracao(editingConfig.value.chave, {
      valor: valorConvertido,
      justificativa: editJustificativa.value.trim(),
    })

    // Atualiza estado local
    const idx = configuracoes.value.findIndex(c => c.chave === res.configuracao.chave)
    if (idx !== -1) {
      configuracoes.value[idx] = res.configuracao
    }

    // Recarrega histórico recente
    const histRes = await configuracoesSistemaService.obterHistoricoGeral(50)
    historico.value = histRes

    addToast('success', `Configuração ${res.configuracao.chave} atualizada com sucesso!`)
    fecharModalEdicao()
  } catch (err: any) {
    editError.value = err.response?.data?.error || err.message || 'Erro ao atualizar configuração.'
  } finally {
    saving.value = false
  }
}

// ─── Toggle Rápido de Configuração Booleana ──────────────────────────────
async function toggleConfiguracaoBooleana(config: ConfiguracaoSistemaItem) {
  if (!podeEditar.value || !config.editavel || config.tipo !== 'boolean') return

  const novoValor = !config.valorJson
  const justificativa = `Alteração rápida via toggle de interface para: ${novoValor ? 'ATIVADO' : 'DESATIVADO'}`

  try {
    const res = await configuracoesSistemaService.atualizarConfiguracao(config.chave, {
      valor: novoValor,
      justificativa,
    })

    const idx = configuracoes.value.findIndex(c => c.chave === res.configuracao.chave)
    if (idx !== -1) {
      configuracoes.value[idx] = res.configuracao
    }

    // Recarrega histórico recente
    const histRes = await configuracoesSistemaService.obterHistoricoGeral(50)
    historico.value = histRes

    addToast('success', `${config.chave} agora está ${novoValor ? 'ATIVADA' : 'DESATIVADA'}`)
  } catch (err: any) {
    addToast('error', err.response?.data?.error || 'Erro ao alternar configuração.')
  }
}

// ─── Ações de Plantas e Setores ─────────────────────────────────────────
async function toggleStatusPlanta(planta: PlantaItem) {
  if (!podeEditar.value) return
  const novoStatus = !planta.ativo
  try {
    await configuracoesSistemaService.atualizarPlanta(planta.id, { ativo: novoStatus })
    planta.ativo = novoStatus
    addToast('success', `Planta "${planta.nome}" ${novoStatus ? 'ativada' : 'desativada'}.`)
  } catch (err: any) {
    addToast('error', 'Falha ao atualizar status da planta.')
  }
}

async function toggleStatusSetor(setor: SetorItem) {
  if (!podeEditar.value) return
  const novoStatus = !setor.ativo
  try {
    await configuracoesSistemaService.atualizarSetor(setor.id, { ativo: novoStatus })
    setor.ativo = novoStatus
    addToast('success', `Setor "${setor.nome}" ${novoStatus ? 'ativado' : 'desativado'}.`)
  } catch (err: any) {
    addToast('error', 'Falha ao atualizar status do setor.')
  }
}

// ─── Ações de Regras de Fluxo ───────────────────────────────────────────
async function toggleFlagTransicao(
  transicao: TransicaoFluxoItem,
  campo: 'ativo' | 'exigeChecklist' | 'bloqueiaSeDivergencia'
) {
  if (!podeEditar.value) return
  const novoValor = !transicao[campo]
  try {
    await configuracoesSistemaService.atualizarTransicao(transicao.id, { [campo]: novoValor })
    transicao[campo] = novoValor as never
    addToast('success', `Regra de transição "${transicao.acaoNecessaria}" atualizada.`)
  } catch (err: any) {
    addToast('error', 'Falha ao atualizar regra da esteira.')
  }
}

// ─── Ações de Catálogos Auxiliares ──────────────────────────────────────
async function toggleStatusOpcao(opcao: ConfigOpcaoItem) {
  if (!podeEditar.value) return
  const novoStatus = !opcao.ativo
  try {
    await configuracoesSistemaService.atualizarOpcao(opcao.id, { ativo: novoStatus })
    opcao.ativo = novoStatus
    addToast('success', `Opção "${opcao.label}" ${novoStatus ? 'ativada' : 'desativada'}.`)
  } catch (err: any) {
    addToast('error', 'Falha ao atualizar opção auxiliar.')
  }
}

function abrirModalNovaOpcao() {
  novaOpcaoValor.value = ''
  novaOpcaoLabel.value = ''
  novaOpcaoOrdem.value = null
  novaOpcaoError.value = ''
  showNovaOpcaoModal.value = true
}

function fecharModalNovaOpcao() {
  showNovaOpcaoModal.value = false
  novaOpcaoValor.value = ''
  novaOpcaoLabel.value = ''
  novaOpcaoOrdem.value = null
  novaOpcaoError.value = ''
}

async function salvarNovaOpcao() {
  if (!selectedCategoriaSlug.value) return
  if (!novaOpcaoValor.value.trim() || !novaOpcaoLabel.value.trim()) {
    novaOpcaoError.value = 'Código (valor) e Rótulo (label) são obrigatórios.'
    return
  }

  saving.value = true
  novaOpcaoError.value = ''

  try {
    const res = await configuracoesSistemaService.criarOpcao({
      categoria: selectedCategoriaSlug.value,
      valor: novaOpcaoValor.value.trim().toUpperCase(),
      label: novaOpcaoLabel.value.trim(),
      ordem: novaOpcaoOrdem.value !== null ? Number(novaOpcaoOrdem.value) : undefined,
    })

    // Adiciona ao estado local da categoria
    const cat = categoriaAtiva.value
    if (cat) {
      if (!cat.opcoes) cat.opcoes = []
      cat.opcoes.push(res.opcao)
      cat.opcoes.sort((a, b) => a.ordem - b.ordem)
    }

    addToast('success', `Opção "${res.opcao.label}" adicionada ao catálogo!`)
    fecharModalNovaOpcao()
  } catch (err: any) {
    novaOpcaoError.value = err.response?.data?.error || err.message || 'Erro ao criar opção.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="config-root">
    <!-- Header Principal -->
    <header class="config-header">
      <div class="header-left">
        <div class="header-icon-wrap" aria-hidden="true">
          <Settings :size="24" />
        </div>
        <div>
          <h1 class="header-title">Configurações do Sistema</h1>
          <p class="header-subtitle">
            Gestão unificada de parâmetros industriais, regras da esteira, plantas, SLAs e catálogos auxiliares.
          </p>
        </div>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="btn-refresh"
          :disabled="loading"
          @click="carregarTodosDados"
          title="Recarregar configurações"
        >
          <RefreshCw :size="16" :class="{ 'spin-anim': loading }" />
          <span>{{ loading ? 'Sincronizando...' : 'Recarregar' }}</span>
        </button>
      </div>
    </header>

    <!-- Barra de Navegação por Abas (Accessible Tablist) -->
    <nav class="config-tabs-nav" role="tablist" aria-label="Abas de Configuração">
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'geral'"
        :class="['tab-btn', { active: activeTab === 'geral' }]"
        @click="activeTab = 'geral'"
      >
        <Sliders :size="16" />
        <span>Geral & Industrial</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'plantas_setores'"
        :class="['tab-btn', { active: activeTab === 'plantas_setores' }]"
        @click="activeTab = 'plantas_setores'"
      >
        <Building2 :size="16" />
        <span>Plantas e Setores</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'regras_fluxo'"
        :class="['tab-btn', { active: activeTab === 'regras_fluxo' }]"
        @click="activeTab = 'regras_fluxo'"
      >
        <Workflow :size="16" />
        <span>Regras de Fluxo & Esteira</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'catalogos'"
        :class="['tab-btn', { active: activeTab === 'catalogos' }]"
        @click="activeTab = 'catalogos'"
      >
        <Tag :size="16" />
        <span>Catálogos Auxiliares</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'slas_qualidade'"
        :class="['tab-btn', { active: activeTab === 'slas_qualidade' }]"
        @click="activeTab = 'slas_qualidade'"
      >
        <ShieldCheck :size="16" />
        <span>SLAs & Qualidade</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'historico'"
        :class="['tab-btn', { active: activeTab === 'historico' }]"
        @click="activeTab = 'historico'"
      >
        <Activity :size="16" />
        <span>Auditoria & Histórico</span>
      </button>
    </nav>

    <!-- Conteúdo Principal -->
    <main class="config-content">
      <!-- ─── ABA 1: Geral & Parâmetros Industriais ────────────────────── -->
      <section v-if="activeTab === 'geral'" class="tab-pane" aria-labelledby="aba-geral">
        <div class="pane-header">
          <div>
            <h2 class="pane-title">Parâmetros Gerais e Industriais</h2>
            <p class="pane-subtitle">
              Regras centrais de produção, emissão de etiquetas e parametrizações fabris com versionamento.
            </p>
          </div>
        </div>

        <div v-if="loading" class="loading-state">
          <Loader2 :size="28" class="spin-anim" />
          <span>Carregando parâmetros...</span>
        </div>

        <div v-else class="config-cards-grid">
          <div
            v-for="config in configsGerais"
            :key="config.id"
            class="config-card"
            :class="{ 'card-disabled': !config.ativo }"
          >
            <div class="card-top">
              <span class="category-pill">{{ config.categoria.toUpperCase() }}</span>
              <span class="scope-pill">Escopo {{ config.escopo }}</span>
              <span class="version-tag">v{{ config.versao }}</span>
            </div>

            <div class="card-body">
              <h3 class="config-key">{{ config.chave }}</h3>
              <p class="config-desc">{{ config.descricao }}</p>

              <div class="config-value-box">
                <span class="value-label">Valor Vigente:</span>
                <span
                  class="value-content"
                  :class="{
                    'bool-true': config.tipo === 'boolean' && config.valorJson === true,
                    'bool-false': config.tipo === 'boolean' && config.valorJson === false
                  }"
                >
                  {{ formatarValorVisual(config.valorJson) }}
                </span>
              </div>
            </div>

            <div class="card-footer">
              <div v-if="config.tipo === 'boolean'" class="toggle-wrap">
                <button
                  type="button"
                  class="btn-toggle"
                  :class="{ active: config.valorJson === true }"
                  :disabled="!podeEditar || !config.editavel"
                  @click="toggleConfiguracaoBooleana(config)"
                  :title="config.valorJson ? 'Clique para desativar' : 'Clique para ativar'"
                >
                  <span class="toggle-indicator"></span>
                  <span class="toggle-text">{{ config.valorJson ? 'ATIVADO' : 'DESATIVADO' }}</span>
                </button>
              </div>

              <button
                type="button"
                class="btn-edit"
                :disabled="!podeEditar || !config.editavel"
                @click="abrirModalEdicao(config)"
              >
                <span>Ajustar Parâmetro</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- ─── ABA 2: Plantas e Setores ─────────────────────────────────── -->
      <section v-else-if="activeTab === 'plantas_setores'" class="tab-pane">
        <div class="pane-header">
          <div>
            <h2 class="pane-title">Plantas Industriais e Setores Fabris</h2>
            <p class="pane-subtitle">
              Configuração de unidades fabris, alinhamento sequencial da esteira e ativação de etapas.
            </p>
          </div>
          <div class="stats-pills">
            <span class="stat-pill"><strong>{{ plantas.length }}</strong> Plantas</span>
            <span class="stat-pill"><strong>{{ setores.length }}</strong> Setores</span>
          </div>
        </div>

        <div class="split-tables-grid">
          <!-- Coluna 1: Plantas -->
          <div class="panel-section">
            <div class="section-title-wrap">
              <Building2 :size="18" />
              <h3>Plantas Fabris</h3>
            </div>
            <div class="table-container">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Nome da Planta</th>
                    <th>Localidade</th>
                    <th style="width: 100px; text-align: center;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in plantas" :key="p.id">
                    <td class="font-bold text-slate-800">{{ p.nome }}</td>
                    <td class="text-slate-500">{{ p.cidade ? `${p.cidade}/${p.estado || ''}` : '-' }}</td>
                    <td style="text-align: center;">
                      <button
                        type="button"
                        class="status-badge-btn"
                        :class="p.ativo ? 'badge-active' : 'badge-inactive'"
                        :disabled="!podeEditar"
                        @click="toggleStatusPlanta(p)"
                      >
                        {{ p.ativo ? 'ATIVA' : 'INATIVA' }}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Coluna 2: Setores -->
          <div class="panel-section">
            <div class="section-title-wrap">
              <Workflow :size="18" />
              <h3>Setores da Linha de Produção</h3>
            </div>
            <div class="table-container">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width: 60px;">Ordem</th>
                    <th>Setor</th>
                    <th>Tipo</th>
                    <th style="width: 80px; text-align: center;">Condicional</th>
                    <th style="width: 90px; text-align: center;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="s in setores" :key="s.id">
                    <td class="font-mono text-center font-bold text-slate-700">#{{ s.ordemFluxo }}</td>
                    <td class="font-medium text-slate-800">{{ s.nome }}</td>
                    <td>
                      <span class="sub-pill">{{ s.tipoOpcaoLabel || s.tipoOpcaoValor || '-' }}</span>
                    </td>
                    <td style="text-align: center;">
                      <span v-if="s.isCondicional" class="badge-tag-amber">Condicional</span>
                      <span v-else class="text-slate-400 text-xs">Padrão</span>
                    </td>
                    <td style="text-align: center;">
                      <button
                        type="button"
                        class="status-badge-btn"
                        :class="s.ativo ? 'badge-active' : 'badge-inactive'"
                        :disabled="!podeEditar"
                        @click="toggleStatusSetor(s)"
                      >
                        {{ s.ativo ? 'ATIVO' : 'INATIVO' }}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- ─── ABA 3: Regras de Fluxo e Transições ───────────────────────── -->
      <section v-else-if="activeTab === 'regras_fluxo'" class="tab-pane">
        <div class="pane-header">
          <div>
            <h2 class="pane-title">Matriz de Transições de Fluxo</h2>
            <p class="pane-subtitle">
              Validações formais do ciclo de vida da ordem de teste. Garante integridade de esteira e gates de qualidade.
            </p>
          </div>
          <div class="dual-mode-badge" title="Arquitetura Task-048">
            <GitFork :size="16" />
            <span>Modo Dual: Fluxo Total & Transferências Parciais (Task-048)</span>
          </div>
        </div>

        <!-- Banner Explicativo da Máquina de Estados -->
        <div class="workflow-banner">
          <div class="workflow-chain">
            <div class="chain-step">
              <span class="step-num">01</span>
              <span class="step-label">Modelagem</span>
            </div>
            <ChevronRight :size="16" class="chain-arrow" />
            <div class="chain-step">
              <span class="step-num">02</span>
              <span class="step-label">Almoxarifado</span>
            </div>
            <ChevronRight :size="16" class="chain-arrow" />
            <div class="chain-step">
              <span class="step-num">03</span>
              <span class="step-label">Corte</span>
            </div>
            <ChevronRight :size="16" class="chain-arrow" />
            <div class="chain-step highlight-step">
              <span class="step-num">04</span>
              <span class="step-label">Inspeção Qualidade</span>
            </div>
            <ChevronRight :size="16" class="chain-arrow" />
            <div class="chain-step">
              <span class="step-num">05</span>
              <span class="step-label">Apoio (Serigrafia/Bordado)</span>
            </div>
            <ChevronRight :size="16" class="chain-arrow" />
            <div class="chain-step">
              <span class="step-num">06</span>
              <span class="step-label">Expedição</span>
            </div>
          </div>
        </div>

        <!-- Barra de Busca -->
        <div class="filter-bar">
          <div class="search-box">
            <Search :size="16" />
            <input
              v-model="searchFluxo"
              type="text"
              placeholder="Buscar por status de origem, destino ou ação..."
              aria-label="Filtrar transições"
            />
          </div>
          <span class="results-count">{{ transicoesFiltradas.length }} regras cadastradas</span>
        </div>

        <!-- Tabela de Transições -->
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 50px;">Seq</th>
                <th>Status Origem</th>
                <th>Ação Disparadora</th>
                <th>Status Destino</th>
                <th>Permissão Mínima</th>
                <th style="text-align: center;">Exige Checklist</th>
                <th style="text-align: center;">Bloqueia Divergência</th>
                <th style="text-align: center; width: 90px;">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in transicoesFiltradas" :key="t.id">
                <td class="font-mono text-center font-bold text-slate-700">#{{ t.ordem }}</td>
                <td>
                  <span class="badge-status-origin">{{ t.statusOrigem }}</span>
                </td>
                <td class="font-medium text-slate-800">
                  <span class="action-tag">{{ t.acaoNecessaria }}</span>
                </td>
                <td>
                  <span class="badge-status-dest">{{ t.statusDestino }}</span>
                </td>
                <td>
                  <span v-if="t.permissaoNecessaria" class="rbac-pill">{{ t.permissaoNecessaria }}</span>
                  <span v-else class="text-slate-400 text-xs">Qualquer Operador</span>
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="flag-toggle-btn"
                    :class="{ active: t.exigeChecklist }"
                    :disabled="!podeEditar"
                    @click="toggleFlagTransicao(t, 'exigeChecklist')"
                    :title="t.exigeChecklist ? 'Desativar obrigatoriedade de checklist' : 'Exigir checklist aprovado'"
                  >
                    <Check v-if="t.exigeChecklist" :size="14" />
                    <X v-else :size="14" />
                  </button>
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="flag-toggle-btn flag-alert"
                    :class="{ active: t.bloqueiaSeDivergencia }"
                    :disabled="!podeEditar"
                    @click="toggleFlagTransicao(t, 'bloqueiaSeDivergencia')"
                    :title="t.bloqueiaSeDivergencia ? 'Desativar bloqueio por divergência' : 'Bloquear se houver divergência aberta'"
                  >
                    <AlertCircle :size="14" />
                  </button>
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="status-badge-btn"
                    :class="t.ativo ? 'badge-active' : 'badge-inactive'"
                    :disabled="!podeEditar"
                    @click="toggleFlagTransicao(t, 'ativo')"
                  >
                    {{ t.ativo ? 'ATIVA' : 'INATIVA' }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- ─── ABA 4: Catálogos Auxiliares ──────────────────────────────── -->
      <section v-else-if="activeTab === 'catalogos'" class="tab-pane">
        <div class="pane-header">
          <div>
            <h2 class="pane-title">Catálogos Auxiliares e Opções Paramétricas</h2>
            <p class="pane-subtitle">
              Gestão de listas suspensas (subtipos de corte, tipos de setores, materiais e opções de formulários).
            </p>
          </div>
          <button
            type="button"
            class="btn-primary"
            :disabled="!podeEditar"
            @click="abrirModalNovaOpcao"
          >
            <Plus :size="16" />
            <span>Nova Opção</span>
          </button>
        </div>

        <!-- Seletor de Categoria (Pills) -->
        <div class="category-tabs-bar">
          <button
            v-for="cat in categorias"
            :key="cat.id"
            type="button"
            :class="['cat-tab-btn', { active: selectedCategoriaSlug === cat.slug }]"
            @click="selectedCategoriaSlug = cat.slug"
          >
            <Tag :size="14" />
            <span>{{ cat.nomeExibicao }}</span>
            <span class="cat-count">({{ cat.opcoes?.length || 0 }})</span>
          </button>
        </div>

        <!-- Tabela de Opções da Categoria Selecionada -->
        <div v-if="categoriaAtiva" class="table-container mt-4">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 60px;">Ordem</th>
                <th>Código / Valor Interno</th>
                <th>Rótulo de Exibição (Label)</th>
                <th style="width: 100px; text-align: center;">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="op in categoriaAtiva.opcoes" :key="op.id">
                <td class="font-mono text-center font-bold text-slate-700">#{{ op.ordem }}</td>
                <td class="font-mono font-medium text-slate-900">{{ op.valor }}</td>
                <td class="font-medium text-slate-700">{{ op.label }}</td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="status-badge-btn"
                    :class="op.ativo ? 'badge-active' : 'badge-inactive'"
                    :disabled="!podeEditar"
                    @click="toggleStatusOpcao(op)"
                  >
                    {{ op.ativo ? 'ATIVO' : 'INATIVO' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!categoriaAtiva.opcoes || categoriaAtiva.opcoes.length === 0">
                <td colspan="4" class="empty-cell">Nenhuma opção cadastrada nesta categoria.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- ─── ABA 5: SLAs e Qualidade ─────────────────────────────────── -->
      <section v-else-if="activeTab === 'slas_qualidade'" class="tab-pane">
        <div class="pane-header">
          <div>
            <h2 class="pane-title">Políticas de SLA e Gates de Qualidade</h2>
            <p class="pane-subtitle">
              Tempo limite de permanência nos postos fabris, tolerâncias de atraso e travas para itens não-conformes.
            </p>
          </div>
        </div>

        <div class="sla-overview-grid">
          <div
            v-for="config in configsSlasQualidade"
            :key="config.id"
            class="sla-card"
          >
            <div class="sla-card-top">
              <div class="sla-icon-wrap" :class="config.categoria === 'sla' ? 'icon-clock' : 'icon-shield'">
                <Clock v-if="config.categoria === 'sla'" :size="20" />
                <ShieldCheck v-else :size="20" />
              </div>
              <div>
                <span class="sub-pill">{{ config.categoria.toUpperCase() }}</span>
                <h3 class="sla-card-title">{{ config.chave }}</h3>
              </div>
            </div>

            <p class="sla-card-desc">{{ config.descricao }}</p>

            <div class="sla-metric-box">
              <span class="metric-label">Valor Vigente</span>
              <div class="metric-display">
                <span v-if="config.tipo === 'number'" class="metric-number">
                  {{ config.valorJson }} <span class="metric-unit">minutos</span>
                </span>
                <span
                  v-else
                  class="metric-bool"
                  :class="config.valorJson ? 'metric-true' : 'metric-false'"
                >
                  {{ config.valorJson ? 'ATIVADO / BLOQUEANTE' : 'DESATIVADO / PERMISSIVO' }}
                </span>
              </div>
            </div>

            <div class="sla-card-actions">
              <button
                type="button"
                class="btn-primary-outline"
                :disabled="!podeEditar || !config.editavel"
                @click="abrirModalEdicao(config)"
              >
                <span>Editar Parâmetro</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- ─── ABA 6: Histórico e Auditoria ────────────────────────────── -->
      <section v-else-if="activeTab === 'historico'" class="tab-pane">
        <div class="pane-header">
          <div>
            <h2 class="pane-title">Trilha de Auditoria e Versões</h2>
            <p class="pane-subtitle">
              Histórico rastreável de todas as mutações de configurações com justificativa operacional e usuário responsável.
            </p>
          </div>
        </div>

        <!-- Barra de Busca no Histórico -->
        <div class="filter-bar">
          <div class="search-box">
            <Search :size="16" />
            <input
              v-model="searchHistorico"
              type="text"
              placeholder="Buscar por chave de configuração, operador ou justificativa..."
              aria-label="Filtrar histórico de auditoria"
            />
          </div>
          <span class="results-count">{{ historicoFiltrado.length }} alterações auditadas</span>
        </div>

        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 140px;">Data & Hora</th>
                <th>Configuração</th>
                <th>Valor Anterior</th>
                <th>Novo Valor</th>
                <th>Usuário Responsável</th>
                <th>Justificativa Operacional</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="h in historicoFiltrado" :key="h.id">
                <td class="font-mono text-xs text-slate-600 whitespace-nowrap">
                  {{ formatarData(h.createdAt) }}
                </td>
                <td class="font-bold text-slate-800">
                  {{ h.configuracao?.chave || 'Configuração' }}
                </td>
                <td>
                  <span class="pill-diff-old">{{ formatarValorVisual(h.valorAnterior) }}</span>
                </td>
                <td>
                  <span class="pill-diff-new">{{ formatarValorVisual(h.valorNovo) }}</span>
                </td>
                <td class="text-slate-700 font-medium">
                  {{ h.usuarioNome || 'Administrador' }}
                </td>
                <td class="text-slate-600 text-sm">
                  {{ h.justificativa || 'Sem justificativa registrada' }}
                </td>
              </tr>
              <tr v-if="historicoFiltrado.length === 0">
                <td colspan="6" class="empty-cell">Nenhum registro de auditoria encontrado.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>

    <!-- ─── Modal de Edição de Configuração ────────────────────────────── -->
    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="showEditModal && editingConfig"
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          @click.self="fecharModalEdicao"
        >
          <div class="modal-card">
            <div class="modal-header">
              <div class="modal-header-icon">
                <Sliders :size="20" />
              </div>
              <div>
                <h3 class="modal-title">Editar Parâmetro</h3>
                <p class="modal-subtitle">{{ editingConfig.chave }}</p>
              </div>
              <button type="button" class="btn-close" @click="fecharModalEdicao" aria-label="Fechar modal">
                <X :size="18" />
              </button>
            </div>

            <div class="modal-body">
              <p class="config-modal-desc">{{ editingConfig.descricao }}</p>

              <!-- Alerta de Erro -->
              <div v-if="editError" class="alert-box alert-error">
                <AlertCircle :size="16" />
                <span>{{ editError }}</span>
              </div>

              <!-- Input Dinâmico de Acordo com o Tipo -->
              <div class="form-group">
                <label class="form-label" for="input-edit-valor">Novo Valor</label>
                <!-- Boolean -->
                <div v-if="editingConfig.tipo === 'boolean'" class="radio-toggle-group">
                  <label class="radio-chip" :class="{ selected: editValor === true }">
                    <input type="radio" :value="true" v-model="editValor" />
                    <span>ATIVADO / SIM</span>
                  </label>
                  <label class="radio-chip" :class="{ selected: editValor === false }">
                    <input type="radio" :value="false" v-model="editValor" />
                    <span>DESATIVADO / NÃO</span>
                  </label>
                </div>

                <!-- Number -->
                <input
                  v-else-if="editingConfig.tipo === 'number'"
                  id="input-edit-valor"
                  v-model.number="editValor"
                  type="number"
                  class="form-input"
                  placeholder="Informe o valor numérico"
                />

                <!-- String / JSON -->
                <input
                  v-else
                  id="input-edit-valor"
                  v-model="editValor"
                  type="text"
                  class="form-input"
                  placeholder="Informe o novo valor"
                />
              </div>

              <!-- Justificativa Operacional Obrigatória -->
              <div class="form-group">
                <label class="form-label" for="textarea-justificativa">
                  Justificativa Operacional <span class="required-asterisk">*</span>
                </label>
                <textarea
                  id="textarea-justificativa"
                  v-model="editJustificativa"
                  rows="3"
                  class="form-textarea"
                  placeholder="Explique o motivo operacional desta alteração para registro de auditoria..."
                  required
                ></textarea>
                <span class="form-hint">Obrigatório para rastreabilidade de conformidade industrial e ISO 9001.</span>
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn-cancel" @click="fecharModalEdicao">Cancelar</button>
              <button
                type="button"
                class="btn-primary"
                :disabled="saving"
                @click="salvarEdicaoConfiguracao"
              >
                <Save :size="16" />
                <span>{{ saving ? 'Salvando...' : 'Salvar Alteração' }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ─── Modal Nova Opção de Catálogo ───────────────────────────────── -->
    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="showNovaOpcaoModal && categoriaAtiva"
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          @click.self="fecharModalNovaOpcao"
        >
          <div class="modal-card">
            <div class="modal-header">
              <div class="modal-header-icon">
                <Plus :size="20" />
              </div>
              <div>
                <h3 class="modal-title">Nova Opção no Catálogo</h3>
                <p class="modal-subtitle">Categoria: {{ categoriaAtiva.nomeExibicao }}</p>
              </div>
              <button type="button" class="btn-close" @click="fecharModalNovaOpcao" aria-label="Fechar modal">
                <X :size="18" />
              </button>
            </div>

            <div class="modal-body">
              <div v-if="novaOpcaoError" class="alert-box alert-error">
                <AlertCircle :size="16" />
                <span>{{ novaOpcaoError }}</span>
              </div>

              <div class="form-group">
                <label class="form-label" for="nova-opcao-valor">Código / Valor Interno *</label>
                <input
                  id="nova-opcao-valor"
                  v-model="novaOpcaoValor"
                  type="text"
                  class="form-input font-mono uppercase"
                  placeholder="Ex: NOVO_SUBTIPO"
                  required
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="nova-opcao-label">Rótulo de Exibição (Label) *</label>
                <input
                  id="nova-opcao-label"
                  v-model="novaOpcaoLabel"
                  type="text"
                  class="form-input"
                  placeholder="Ex: Novo Subtipo Operacional"
                  required
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="nova-opcao-ordem">Ordem de Exibição</label>
                <input
                  id="nova-opcao-ordem"
                  v-model.number="novaOpcaoOrdem"
                  type="number"
                  class="form-input"
                  placeholder="Ex: 10 (opcional)"
                />
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn-cancel" @click="fecharModalNovaOpcao">Cancelar</button>
              <button
                type="button"
                class="btn-primary"
                :disabled="saving"
                @click="salvarNovaOpcao"
              >
                <Plus :size="16" />
                <span>{{ saving ? 'Cadastrando...' : 'Cadastrar Opção' }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ─── Toast Container Flutuante ──────────────────────────────────── -->
    <div class="toast-container" aria-live="polite">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="toast-pill"
        :class="`toast-${toast.type}`"
      >
        <CheckCircle2 v-if="toast.type === 'success'" :size="18" />
        <XCircle v-else-if="toast.type === 'error'" :size="18" />
        <AlertCircle v-else :size="18" />
        <span>{{ toast.message }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.config-root {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  max-width: 90rem;
  margin: 0 auto;
  padding: 0.5rem;
}

/* Header */
.config-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 1rem;
}
.header-icon-wrap {
  width: 3rem;
  height: 3rem;
  background: #0f172a;
  color: #38bdf8;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 6px -1px rgba(15, 23, 42, 0.1);
}
.header-title {
  font-size: 1.5rem;
  font-weight: 800;
  color: #0f172a;
  margin: 0;
  letter-spacing: -0.025em;
}
.header-subtitle {
  font-size: 0.875rem;
  color: #64748b;
  margin: 0.25rem 0 0;
}
.header-actions {
  display: flex;
  gap: 0.75rem;
}

/* Botões Globais */
.btn-refresh {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  color: #334155;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}
.btn-refresh:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #94a3b8;
}
.btn-primary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  background: #2563eb;
  color: #ffffff;
  border: none;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}
.btn-primary:hover:not(:disabled) {
  background: #1d4ed8;
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.btn-primary-outline {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 1rem;
  background: #ffffff;
  border: 1px solid #2563eb;
  color: #2563eb;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}
.btn-primary-outline:hover:not(:disabled) {
  background: #eff6ff;
}

/* Tabs Nav */
.config-tabs-nav {
  display: flex;
  gap: 0.5rem;
  border-bottom: 2px solid #e2e8f0;
  padding-bottom: 0.25rem;
  overflow-x: auto;
}
.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 0.875rem;
  font-weight: 600;
  border-radius: 0.5rem 0.5rem 0 0;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}
.tab-btn:hover {
  color: #0f172a;
  background: #f1f5f9;
}
.tab-btn.active {
  color: #2563eb;
  background: #eff6ff;
  border-bottom: 2px solid #2563eb;
  margin-bottom: -0.25rem;
}

/* Pane Header */
.pane-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 1.25rem;
  gap: 1rem;
}
.pane-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.pane-subtitle {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0.25rem 0 0;
}

/* Cards Grid (Geral) */
.config-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: 1rem;
}
.config-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.05);
  transition: box-shadow 0.2s;
}
.config-card:hover {
  box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.07);
}
.card-top {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}
.category-pill {
  font-size: 0.6875rem;
  font-weight: 700;
  padding: 0.125rem 0.5rem;
  background: #f1f5f9;
  color: #475569;
  border-radius: 9999px;
}
.scope-pill {
  font-size: 0.6875rem;
  font-weight: 600;
  padding: 0.125rem 0.5rem;
  background: #e0f2fe;
  color: #0369a1;
  border-radius: 9999px;
}
.version-tag {
  font-size: 0.6875rem;
  font-family: monospace;
  color: #94a3b8;
  margin-left: auto;
}
.config-key {
  font-size: 0.9375rem;
  font-weight: 700;
  color: #0f172a;
  font-family: monospace;
  margin: 0 0 0.5rem;
}
.config-desc {
  font-size: 0.8125rem;
  color: #64748b;
  line-height: 1.4;
  margin: 0 0 1rem;
  min-height: 2.5rem;
}
.config-value-box {
  background: #f8fafc;
  border: 1px solid #f1f5f9;
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}
.value-label {
  font-size: 0.75rem;
  font-weight: 600;
  color: #64748b;
}
.value-content {
  font-size: 0.875rem;
  font-weight: 700;
  color: #0f172a;
  font-family: monospace;
}
.value-content.bool-true {
  color: #16a34a;
}
.value-content.bool-false {
  color: #dc2626;
}
.card-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  border-top: 1px solid #f1f5f9;
  padding-top: 0.75rem;
}
.btn-edit {
  padding: 0.375rem 0.75rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: #334155;
  cursor: pointer;
  transition: all 0.2s;
}
.btn-edit:hover:not(:disabled) {
  background: #f1f5f9;
  border-color: #94a3b8;
}

/* Toggle Switch */
.btn-toggle {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #f1f5f9;
  border: 1px solid #cbd5e1;
  border-radius: 9999px;
  padding: 0.25rem 0.625rem;
  cursor: pointer;
  transition: all 0.2s;
}
.btn-toggle.active {
  background: #dcfce7;
  border-color: #86efac;
}
.toggle-indicator {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 9999px;
  background: #94a3b8;
  transition: background 0.2s;
}
.btn-toggle.active .toggle-indicator {
  background: #16a34a;
}
.toggle-text {
  font-size: 0.6875rem;
  font-weight: 700;
  color: #475569;
}
.btn-toggle.active .toggle-text {
  color: #15803d;
}

/* Plantas e Setores Grid */
.split-tables-grid {
  display: grid;
  grid-template-columns: 1fr 1.3fr;
  gap: 1.25rem;
}
@media (max-width: 1024px) {
  .split-tables-grid {
    grid-template-columns: 1fr;
  }
}
.panel-section {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1rem;
}
.section-title-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  color: #0f172a;
  font-weight: 700;
}
.section-title-wrap h3 {
  margin: 0;
  font-size: 0.9375rem;
}

/* Tabelas */
.table-container {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  overflow-x: auto;
}
.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
  text-align: left;
}
.data-table th {
  background: #f8fafc;
  color: #475569;
  font-weight: 700;
  padding: 0.625rem 0.875rem;
  border-bottom: 1px solid #e2e8f0;
  white-space: nowrap;
}
.data-table td {
  padding: 0.625rem 0.875rem;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}
.data-table tr:hover {
  background: #f8fafc;
}
.status-badge-btn {
  padding: 0.125rem 0.5rem;
  font-size: 0.6875rem;
  font-weight: 700;
  border-radius: 9999px;
  border: none;
  cursor: pointer;
  transition: opacity 0.2s;
}
.badge-active {
  background: #dcfce7;
  color: #15803d;
}
.badge-inactive {
  background: #fee2e2;
  color: #b91c1c;
}
.badge-tag-amber {
  font-size: 0.6875rem;
  font-weight: 700;
  background: #fef3c7;
  color: #92400e;
  padding: 0.125rem 0.5rem;
  border-radius: 9999px;
}
.sub-pill {
  font-size: 0.75rem;
  font-weight: 600;
  color: #475569;
  background: #f1f5f9;
  padding: 0.125rem 0.5rem;
  border-radius: 0.25rem;
}
.empty-cell {
  text-align: center;
  color: #94a3b8;
  padding: 2rem !important;
}

/* Regras de Fluxo */
.dual-mode-badge {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #e0f2fe;
  color: #0369a1;
  padding: 0.375rem 0.75rem;
  border-radius: 9999px;
  font-size: 0.75rem;
  font-weight: 700;
}
.workflow-banner {
  background: #0f172a;
  border-radius: 0.75rem;
  padding: 1rem 1.25rem;
  margin-bottom: 1.25rem;
  overflow-x: auto;
}
.workflow-chain {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 48rem;
}
.chain-step {
  display: flex;
  flex-direction: column;
  background: #1e293b;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid #334155;
}
.chain-step.highlight-step {
  background: #1e3a8a;
  border-color: #3b82f6;
}
.step-num {
  font-size: 0.6875rem;
  font-family: monospace;
  color: #94a3b8;
}
.step-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #f8fafc;
}
.chain-arrow {
  color: #64748b;
  flex-shrink: 0;
}
.filter-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.75rem;
  gap: 1rem;
}
.search-box {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  padding: 0.375rem 0.75rem;
  flex: 1;
  max-width: 28rem;
}
.search-box input {
  border: none;
  outline: none;
  font-size: 0.8125rem;
  width: 100%;
}
.results-count {
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 600;
}
.badge-status-origin {
  font-size: 0.6875rem;
  font-weight: 700;
  font-family: monospace;
  background: #f1f5f9;
  color: #334155;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}
.badge-status-dest {
  font-size: 0.6875rem;
  font-weight: 700;
  font-family: monospace;
  background: #eff6ff;
  color: #1e40af;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}
.action-tag {
  font-size: 0.75rem;
  font-weight: 600;
  color: #0f172a;
}
.rbac-pill {
  font-size: 0.6875rem;
  font-weight: 600;
  background: #fef3c7;
  color: #92400e;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}
.flag-toggle-btn {
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 0.375rem;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #94a3b8;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;
}
.flag-toggle-btn.active {
  background: #dcfce7;
  border-color: #86efac;
  color: #16a34a;
}
.flag-toggle-btn.flag-alert.active {
  background: #fee2e2;
  border-color: #fca5a5;
  color: #dc2626;
}

/* Catálogos Auxiliares */
.category-tabs-bar {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.cat-tab-btn {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.75rem;
  border-radius: 9999px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #475569;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}
.cat-tab-btn.active {
  background: #0f172a;
  border-color: #0f172a;
  color: #ffffff;
}
.cat-count {
  font-size: 0.6875rem;
  opacity: 0.8;
}

/* SLAs e Qualidade */
.sla-overview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: 1.25rem;
}
.sla-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.05);
}
.sla-card-top {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}
.sla-icon-wrap {
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
}
.icon-clock {
  background: #fef3c7;
  color: #d97706;
}
.icon-shield {
  background: #dcfce7;
  color: #16a34a;
}
.sla-card-title {
  font-size: 0.9375rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0.125rem 0 0;
  font-family: monospace;
}
.sla-card-desc {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0 0 1rem;
  line-height: 1.4;
  min-height: 2.5rem;
}
.sla-metric-box {
  background: #f8fafc;
  border: 1px solid #f1f5f9;
  border-radius: 0.5rem;
  padding: 0.75rem;
  margin-bottom: 1rem;
}
.metric-label {
  font-size: 0.6875rem;
  font-weight: 700;
  color: #64748b;
  text-transform: uppercase;
}
.metric-display {
  margin-top: 0.25rem;
}
.metric-number {
  font-size: 1.5rem;
  font-weight: 800;
  color: #0f172a;
}
.metric-unit {
  font-size: 0.875rem;
  font-weight: 500;
  color: #64748b;
}
.metric-bool {
  font-size: 0.875rem;
  font-weight: 700;
}
.metric-true {
  color: #16a34a;
}
.metric-false {
  color: #dc2626;
}

/* Auditoria & Histórico */
.pill-diff-old {
  font-size: 0.75rem;
  font-family: monospace;
  background: #fee2e2;
  color: #991b1b;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}
.pill-diff-new {
  font-size: 0.75rem;
  font-family: monospace;
  background: #dcfce7;
  color: #166534;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
}

/* Modais */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 1rem;
}
.modal-card {
  background: #ffffff;
  border-radius: 0.75rem;
  max-width: 32rem;
  width: 100%;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.2);
  display: flex;
  flex-direction: column;
}
.modal-header {
  padding: 1.25rem;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.modal-header-icon {
  width: 2.25rem;
  height: 2.25rem;
  background: #eff6ff;
  color: #2563eb;
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
}
.modal-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.modal-subtitle {
  font-size: 0.75rem;
  font-family: monospace;
  color: #64748b;
  margin: 0.125rem 0 0;
}
.btn-close {
  margin-left: auto;
  border: none;
  background: transparent;
  color: #94a3b8;
  cursor: pointer;
  padding: 0.25rem;
  border-radius: 0.25rem;
}
.btn-close:hover {
  color: #334155;
  background: #f1f5f9;
}
.modal-body {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.config-modal-desc {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0;
}
.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}
.form-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #334155;
}
.required-asterisk {
  color: #dc2626;
}
.form-input, .form-textarea {
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  color: #0f172a;
  outline: none;
  transition: border-color 0.2s;
}
.form-input:focus, .form-textarea:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
}
.form-hint {
  font-size: 0.6875rem;
  color: #64748b;
}
.radio-toggle-group {
  display: flex;
  gap: 0.5rem;
}
.radio-chip {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  transition: all 0.2s;
}
.radio-chip.selected {
  background: #eff6ff;
  border-color: #3b82f6;
  color: #1e40af;
}
.radio-chip input {
  display: none;
}
.alert-box {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 0.875rem;
  border-radius: 0.375rem;
  font-size: 0.8125rem;
}
.alert-error {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
}
.modal-footer {
  padding: 1rem 1.25rem;
  border-top: 1px solid #e2e8f0;
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.btn-cancel {
  padding: 0.5rem 1rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #475569;
  cursor: pointer;
}
.btn-cancel:hover {
  background: #f1f5f9;
}

/* Toast Container */
.toast-container {
  position: fixed;
  bottom: 1.5rem;
  right: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  z-index: 10000;
}
.toast-pill {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1rem;
  border-radius: 0.5rem;
  font-size: 0.8125rem;
  font-weight: 600;
  box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
  animation: slideIn 0.2s ease-out;
}
.toast-success {
  background: #0f172a;
  color: #86efac;
}
.toast-error {
  background: #0f172a;
  color: #fca5a5;
}
.toast-info {
  background: #0f172a;
  color: #93c5fd;
}
@keyframes slideIn {
  from {
    transform: translateY(1rem);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.spin-anim {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4rem 1rem;
  gap: 0.75rem;
  color: #64748b;
  font-size: 0.875rem;
}

/* Transições */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
