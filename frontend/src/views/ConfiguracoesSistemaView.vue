<script setup lang="ts">
import {
  Settings,
  Sliders,
  Building2,
  Workflow,
  Tag,
  ShieldCheck,
  Activity,
  RefreshCw,
  Plus,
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
import { useConfiguracoesSistema } from '../composables/useConfiguracoesSistema'
import ConfigEditModal from '../components/configuracoes/ConfigEditModal.vue'
import ConfigNovaOpcaoModal from '../components/configuracoes/ConfigNovaOpcaoModal.vue'
import ConfigHistoricoTab from '../components/configuracoes/ConfigHistoricoTab.vue'
import BrandManagerModal from '../components/BrandManagerModal.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import FilterBar from '../components/ui/FilterBar.vue'
import StatusBadge from '../components/ui/StatusBadge.vue'

const {
  activeTab,
  loading,
  saving,
  toasts,
  categorias,
  marcas,
  plantas,
  setores,
  showBrandManagerModal,
  setoresVisiveis,
  isAdminAutomacao,
  plantaFiltroSetores,
  slaDrafts,
  savingSetorSlaId,
  searchFluxo,
  searchHistorico,
  selectedCategoriaSlug,
  showEditModal,
  editingConfig,
  editValor,
  editJustificativa,
  editError,
  showNovaOpcaoModal,
  novaOpcaoValor,
  novaOpcaoLabel,
  novaOpcaoOrdem,
  novaOpcaoError,
  podeEditar,
  configsGerais,
  configsSlasQualidade,
  transicoesFiltradas,
  categoriaAtiva,
  historicoFiltrado,
  carregarTodosDados,
  formatarValorVisual,
  formatarSlaMinutos,
  updateSlaDraft,
  getSlaDraftTotal,
  salvarSlaSetor,
  abrirModalEdicao,
  fecharModalEdicao,
  salvarEdicaoConfiguracao,
  toggleConfiguracaoBooleana,
  toggleStatusPlanta,
  toggleStatusSetor,
  toggleFlagTransicao,
  toggleStatusOpcao,
  abrirModalNovaOpcao,
  fecharModalNovaOpcao,
  salvarNovaOpcao,
  recarregarMarcas,
} = useConfiguracoesSistema()
</script>

<template>
  <div class="config-root">
    <!-- Header Principal -->
    <PageHeader
      title="Configurações do Sistema"
      subtitle="Gestão unificada de parâmetros industriais, regras da esteira, plantas, SLAs e catálogos auxiliares."
      :icon="Settings"
      :breadcrumbs="[{ label: 'Administração' }, { label: 'Configurações' }]"
    >
      <template #actions>
        <button
          type="button"
          class="btn-refresh"
          :disabled="loading"
          @click="carregarTodosDados"
          title="Recarregar configurações"
        >
          <RefreshCw :size="16" :class="{ 'spin-anim': loading }" aria-hidden="true" />
          <span>{{ loading ? 'Sincronizando...' : 'Recarregar' }}</span>
        </button>
      </template>
    </PageHeader>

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
                        class="cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-60"
                        :disabled="!podeEditar"
                        @click="toggleStatusPlanta(p)"
                      >
                        <StatusBadge :status="p.ativo ? 'ATIVA' : 'INATIVA'" size="xs" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Coluna 2: Setores -->
          <div class="panel-section">
            <div class="section-title-wrap" style="justify-content: space-between; flex-wrap: wrap; gap: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <Workflow :size="18" />
                <h3>Setores da Linha de Produção ({{ setoresVisiveis.length }})</h3>
              </div>
              <select
                v-if="isAdminAutomacao && plantas.length > 1"
                v-model="plantaFiltroSetores"
                aria-label="Filtrar setores por planta"
                class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
              >
                <option value="">Todas as plantas</option>
                <option v-for="p in plantas" :key="p.id" :value="p.id">{{ p.nome }}</option>
              </select>
            </div>
            <div class="table-container">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width: 60px;">Ordem</th>
                    <th>Setor</th>
                    <th>Tipo</th>
                    <th>SLA Padrão (h / min)</th>
                    <th style="width: 80px; text-align: center;">Condicional</th>
                    <th style="width: 90px; text-align: center;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="s in setoresVisiveis" :key="s.id">
                    <td class="font-mono text-center font-bold text-slate-700">#{{ s.ordemFluxo }}</td>
                    <td class="font-medium text-slate-800">{{ s.nome }}</td>
                    <td>
                      <span class="sub-pill">{{ s.tipoOpcaoLabel || s.tipoOpcaoValor || '-' }}</span>
                    </td>
                    <td>
                      <div class="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          max="168"
                          class="w-12 rounded border border-slate-300 px-1.5 py-1 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums"
                          :value="slaDrafts[s.id]?.horas ?? 8"
                          :disabled="!podeEditar || savingSetorSlaId === s.id"
                          :aria-label="`Horas SLA padrão de ${s.nome}`"
                          @input="updateSlaDraft(s.id, 'horas', ($event.target as HTMLInputElement).value)"
                        />
                        <span class="text-xs text-slate-500">h</span>
                        <input
                          type="number"
                          min="0"
                          max="59"
                          class="w-12 rounded border border-slate-300 px-1.5 py-1 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums"
                          :value="slaDrafts[s.id]?.minutos ?? 0"
                          :disabled="!podeEditar || savingSetorSlaId === s.id"
                          :aria-label="`Minutos SLA padrão de ${s.nome}`"
                          @input="updateSlaDraft(s.id, 'minutos', ($event.target as HTMLInputElement).value)"
                        />
                        <span class="text-xs text-slate-500">m</span>
                        <span class="ml-1 font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                          ({{ formatarSlaMinutos(s.slaPadraoMin) }})
                        </span>
                        <button
                          v-if="podeEditar && getSlaDraftTotal(s.id) !== (s.slaPadraoMin || 480)"
                          type="button"
                          class="ml-1 rounded bg-brand-primary px-2 py-1 text-[11px] font-bold text-white hover:bg-brand-primary-hover disabled:opacity-50"
                          :disabled="savingSetorSlaId === s.id"
                          @click="salvarSlaSetor(s)"
                        >
                          {{ savingSetorSlaId === s.id ? '...' : 'Salvar' }}
                        </button>
                      </div>
                    </td>
                    <td style="text-align: center;">
                      <span v-if="s.isCondicional" class="badge-tag-amber">Condicional</span>
                      <span v-else class="text-slate-400 text-xs">Padrão</span>
                    </td>
                    <td style="text-align: center;">
                      <button
                        type="button"
                        class="cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-60"
                        :disabled="!podeEditar"
                        @click="toggleStatusSetor(s)"
                      >
                        <StatusBadge :status="s.ativo ? 'ATIVO' : 'INATIVO'" size="xs" />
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
        <FilterBar
          v-model="searchFluxo"
          class="mb-3"
          placeholder="Buscar por status de origem, destino ou ação..."
          aria-label="Filtrar transições"
          :results-label="`${transicoesFiltradas.length} regras cadastradas`"
        />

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
                    class="cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-60"
                    :disabled="!podeEditar"
                    @click="toggleFlagTransicao(t, 'ativo')"
                  >
                    <StatusBadge :status="t.ativo ? 'ATIVA' : 'INATIVA'" size="xs" />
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
                    class="cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-60"
                    :disabled="!podeEditar"
                    @click="toggleStatusOpcao(op)"
                  >
                    <StatusBadge :status="op.ativo ? 'ATIVO' : 'INATIVO'" size="xs" />
                  </button>
                </td>
              </tr>
              <tr v-if="!categoriaAtiva.opcoes || categoriaAtiva.opcoes.length === 0">
                <td colspan="4" class="empty-cell">Nenhuma opção cadastrada nesta categoria.</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Seção de Marcas (conectada à API + BrandManagerModal) -->
        <div class="panel-section mt-6">
          <div class="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div>
              <div class="flex items-center gap-2">
                <Tag :size="16" class="text-slate-700" aria-hidden="true" />
                <h3 class="text-base font-bold text-slate-900">Marcas</h3>
                <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                  {{ marcas.length }} {{ marcas.length === 1 ? 'cadastrada' : 'cadastradas' }}
                </span>
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                Gerencie marcas para modelos e importações CTORE002 (marcas novas detectadas também são cadastradas automaticamente).
              </p>
            </div>
            <button
              type="button"
              class="btn-primary"
              :disabled="!podeEditar"
              @click="showBrandManagerModal = true"
            >
              <Plus :size="16" aria-hidden="true" />
              <span>Gerenciar Marcas</span>
            </button>
          </div>

          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Nome da Marca</th>
                  <th style="width: 110px; text-align: center;">Status</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="marca in marcas" :key="marca.id">
                  <td class="font-medium text-slate-900">{{ marca.nome }}</td>
                  <td style="text-align: center;">
                    <StatusBadge :status="marca.ativo ? 'ATIVA' : 'INATIVA'" size="xs" />
                  </td>
                </tr>
                <tr v-if="marcas.length === 0">
                  <td colspan="2" class="empty-cell">Nenhuma marca cadastrada no sistema.</td>
                </tr>
              </tbody>
            </table>
          </div>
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
      <ConfigHistoricoTab
        v-else-if="activeTab === 'historico'"
        v-model:search-historico="searchHistorico"
        :historico-filtrado="historicoFiltrado"
      />
    </main>

    <!-- ─── Modal de Edição de Configuração ────────────────────────────── -->
    <ConfigEditModal
      :show="showEditModal"
      :editing-config="editingConfig"
      v-model:edit-valor="editValor"
      v-model:edit-justificativa="editJustificativa"
      :edit-error="editError"
      :saving="saving"
      @close="fecharModalEdicao"
      @save="salvarEdicaoConfiguracao"
    />

    <!-- ─── Modal Nova Opção de Catálogo ───────────────────────────────── -->
    <ConfigNovaOpcaoModal
      :show="showNovaOpcaoModal"
      :categoria-ativa="categoriaAtiva"
      v-model:valor="novaOpcaoValor"
      v-model:label="novaOpcaoLabel"
      v-model:ordem="novaOpcaoOrdem"
      :error="novaOpcaoError"
      :saving="saving"
      @close="fecharModalNovaOpcao"
      @save="salvarNovaOpcao"
    />

    <BrandManagerModal
      v-if="showBrandManagerModal"
      @close="showBrandManagerModal = false"
      @created="recarregarMarcas"
      @updated="recarregarMarcas"
    />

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
  gap: 1rem;
  width: 100%;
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
  background: #1d4ed8;
  color: #ffffff;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 6px -1px rgba(29, 78, 216, 0.2);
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
  background: #1d4ed8;
  border-color: #1d4ed8;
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
