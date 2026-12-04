<script setup lang="ts">
import {
  Settings,
  Sliders,
  Building2,
  Workflow,
  Tag,
  RefreshCw,
  Plus,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Loader2
} from '@lucide/vue'
import {
  MARCAS_CATALOGO_SLUG,
  type UnidadeSla,
  useConfiguracoesSistema,
} from '../composables/useConfiguracoesSistema'
import ConfigEditModal from '../components/configuracoes/ConfigEditModal.vue'
import ConfigNovaOpcaoModal from '../components/configuracoes/ConfigNovaOpcaoModal.vue'
import BrandManagerModal from '../components/BrandManagerModal.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import FilterBar from '../components/ui/FilterBar.vue'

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
  mutatingPlantaId,
  mutatingSetorId,
  mutatingTransicaoId,
  mutatingOpcaoId,
  mutatingMarcaId,
  searchFluxo,
  selectedCategoriaSlug,
  isMarcasTab,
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
  opcoesCategoriaAtiva,
  carregarTodosDados,
  apresentarConfiguracao,
  formatarIdentificadorFluxo,
  formatarPermissaoFluxo,
  updateSlaDraftValor,
  updateSlaDraftUnidade,
  getSlaDraftTotal,
  salvarSlaSetor,
  abrirModalEdicao,
  fecharModalEdicao,
  salvarEdicaoConfiguracao,
  toggleStatusPlanta,
  toggleStatusSetor,
  toggleFlagTransicao,
  toggleStatusOpcao,
  excluirOpcao,
  abrirModalNovaOpcao,
  fecharModalNovaOpcao,
  salvarNovaOpcao,
  toggleStatusMarca,
  excluirMarca,
  recarregarMarcas,
} = useConfiguracoesSistema()
</script>

<template>
  <div class="config-root">
    <!-- Header Principal -->
    <PageHeader
      title="Configurações do Sistema"
      subtitle="Plantas, setores, parâmetros operacionais, catálogos e regras da esteira."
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

    <!-- Barra de Navegação por Abas (4 Abas Claras) -->
    <nav class="config-tabs-nav" role="tablist" aria-label="Abas de Configuração">
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'plantas_setores'"
        :class="['tab-btn', { active: activeTab === 'plantas_setores' }]"
        @click="activeTab = 'plantas_setores'"
      >
        <Building2 :size="16" aria-hidden="true" />
        <span>Plantas e Setores</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'parametros'"
        :class="['tab-btn', { active: activeTab === 'parametros' }]"
        @click="activeTab = 'parametros'"
      >
        <Sliders :size="16" aria-hidden="true" />
        <span>Parâmetros</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'catalogos'"
        :class="['tab-btn', { active: activeTab === 'catalogos' }]"
        @click="activeTab = 'catalogos'"
      >
        <Tag :size="16" aria-hidden="true" />
        <span>Catálogos e Marcas</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'regras_fluxo'"
        :class="['tab-btn', { active: activeTab === 'regras_fluxo' }]"
        @click="activeTab = 'regras_fluxo'"
      >
        <Workflow :size="16" aria-hidden="true" />
        <span>Regras da Esteira</span>
      </button>
    </nav>

    <!-- Conteúdo Principal -->
    <main class="config-content">
      <!-- ─── ABA 1: Plantas e Setores (Empilhado 100% Largura) ─────────── -->
      <section v-if="activeTab === 'plantas_setores'" class="tab-pane">
        <div class="pane-header">
          <h2 class="pane-title">Plantas e Setores</h2>
          <div class="stats-pills">
            <span class="stat-pill"><strong>{{ plantas.length }}</strong> Plantas</span>
            <span class="stat-pill"><strong>{{ setores.length }}</strong> Setores</span>
          </div>
        </div>

        <div v-if="loading" class="loading-state">
          <Loader2 :size="28" class="spin-anim" />
          <span>Carregando plantas e setores...</span>
        </div>

        <div v-else class="stacked-panels">
          <!-- Bloco Superior: Plantas Fabris -->
          <div class="panel-section">
            <div class="section-title-wrap">
              <Building2 :size="18" aria-hidden="true" />
              <h3>Plantas Fabris</h3>
            </div>
            <div class="table-container">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Nome da Planta</th>
                    <th>Localidade</th>
                    <th style="width: 110px; text-align: center;">Status</th>
                    <th style="width: 130px; text-align: right;">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in plantas" :key="p.id">
                    <td class="font-semibold text-slate-900">{{ p.nome }}</td>
                    <td class="text-slate-500">{{ p.cidade ? `${p.cidade}/${p.estado || ''}` : '-' }}</td>
                    <td style="text-align: center;">
                      <span class="neutral-badge" :class="{ 'is-muted': !p.ativo }">
                        {{ p.ativo ? 'Ativa' : 'Inativa' }}
                      </span>
                    </td>
                    <td style="text-align: right;">
                      <button
                        type="button"
                        class="btn-action-neutral"
                        :disabled="!podeEditar || mutatingPlantaId === p.id"
                        @click="toggleStatusPlanta(p)"
                      >
                        {{ mutatingPlantaId === p.id ? 'Salvando...' : (p.ativo ? 'Inativar' : 'Ativar') }}
                      </button>
                    </td>
                  </tr>
                  <tr v-if="plantas.length === 0">
                    <td colspan="4" class="empty-cell">Nenhuma planta cadastrada no sistema.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Bloco Inferior: Setores da Linha de Produção (5 colunas limpas) -->
          <div class="panel-section">
            <div class="section-title-wrap" style="justify-content: space-between; flex-wrap: wrap; gap: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <Workflow :size="18" aria-hidden="true" />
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
                    <th style="width: 72px; text-align: center;">Ordem</th>
                    <th>Setor</th>
                    <th style="width: 140px;">Regra</th>
                    <th style="width: 240px;">Tempo Padrão</th>
                    <th style="width: 170px; text-align: right;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="s in setoresVisiveis" :key="s.id">
                    <td class="font-mono text-center font-semibold text-slate-700 whitespace-nowrap">#{{ s.ordemFluxo }}</td>
                    <td class="font-medium text-slate-900 whitespace-nowrap">{{ s.nome }}</td>
                    <td class="whitespace-nowrap">
                      <span class="text-xs font-medium text-slate-600">
                        {{ s.isCondicional ? 'Condicional' : 'Obrigatório' }}
                      </span>
                    </td>
                    <td class="whitespace-nowrap">
                      <div class="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          :max="slaDrafts[s.id]?.unidade === 'h' ? 168 : 10080"
                          class="w-16 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums"
                          :value="slaDrafts[s.id]?.valor ?? 8"
                          :disabled="!podeEditar || savingSetorSlaId === s.id"
                          :aria-label="`Tempo padrão de ${s.nome}`"
                          @input="updateSlaDraftValor(s.id, ($event.target as HTMLInputElement).value)"
                        />
                        <select
                          class="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-medium text-slate-700"
                          :value="slaDrafts[s.id]?.unidade ?? 'h'"
                          :disabled="!podeEditar || savingSetorSlaId === s.id"
                          :aria-label="`Unidade do tempo padrão de ${s.nome}`"
                          @change="updateSlaDraftUnidade(s.id, ($event.target as HTMLSelectElement).value as UnidadeSla)"
                        >
                          <option value="h">h</option>
                          <option value="min">min</option>
                        </select>
                        <button
                          v-if="podeEditar && getSlaDraftTotal(s.id) !== (s.slaPadraoMin || 480)"
                          type="button"
                          class="btn-save-inline"
                          :disabled="savingSetorSlaId === s.id"
                          @click="salvarSlaSetor(s)"
                        >
                          {{ savingSetorSlaId === s.id ? '...' : 'Salvar' }}
                        </button>
                      </div>
                    </td>
                    <td class="whitespace-nowrap" style="text-align: right;">
                      <div class="inline-flex items-center justify-end gap-2">
                        <span class="text-xs" :class="s.ativo ? 'text-slate-700 font-medium' : 'text-slate-400'">
                          {{ s.ativo ? 'Ativo' : 'Inativo' }}
                        </span>
                        <button
                          type="button"
                          class="btn-action-neutral"
                          :disabled="!podeEditar || mutatingSetorId === s.id"
                          @click="toggleStatusSetor(s)"
                        >
                          {{ mutatingSetorId === s.id ? 'Salvando...' : (s.ativo ? 'Inativar' : 'Ativar') }}
                        </button>
                      </div>
                    </td>
                  </tr>
                  <tr v-if="setoresVisiveis.length === 0">
                    <td colspan="5" class="empty-cell">Nenhum setor encontrado.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- ─── ABA 2: Parâmetros (Lista Vertical Limpa) ──────────────────── -->
      <section v-else-if="activeTab === 'parametros'" class="tab-pane">
        <div class="pane-header">
          <h2 class="pane-title">Parâmetros do Sistema</h2>
        </div>

        <div v-if="loading" class="loading-state">
          <Loader2 :size="28" class="spin-anim" />
          <span>Carregando parâmetros...</span>
        </div>

        <div v-else class="params-stack">
          <div class="params-section">
            <h3 class="params-section-title">Produção e Etiquetas</h3>
            <div class="params-list">
              <div
                v-for="config in configsGerais"
                :key="config.id"
                class="param-row"
                :class="{ 'param-row-disabled': !config.ativo }"
              >
                <div class="param-info">
                  <div class="param-title">{{ apresentarConfiguracao(config).titulo }}</div>
                  <p class="param-desc">{{ apresentarConfiguracao(config).descricao }}</p>
                </div>
                <div class="param-actions">
                  <span class="param-value">{{ apresentarConfiguracao(config).valorFormatado }}</span>
                  <button
                    type="button"
                    class="btn-action-neutral"
                    :disabled="!podeEditar || !config.editavel"
                    @click="abrirModalEdicao(config)"
                  >
                    Alterar
                  </button>
                </div>
              </div>
              <div v-if="configsGerais.length === 0" class="param-empty">
                Nenhum parâmetro de produção e etiquetas cadastrado.
              </div>
            </div>
          </div>

          <div class="params-section">
            <h3 class="params-section-title">Prazos e Qualidade</h3>
            <div class="params-list">
              <div
                v-for="config in configsSlasQualidade"
                :key="config.id"
                class="param-row"
                :class="{ 'param-row-disabled': !config.ativo }"
              >
                <div class="param-info">
                  <div class="param-title">{{ apresentarConfiguracao(config).titulo }}</div>
                  <p class="param-desc">{{ apresentarConfiguracao(config).descricao }}</p>
                </div>
                <div class="param-actions">
                  <span class="param-value">{{ apresentarConfiguracao(config).valorFormatado }}</span>
                  <button
                    type="button"
                    class="btn-action-neutral"
                    :disabled="!podeEditar || !config.editavel"
                    @click="abrirModalEdicao(config)"
                  >
                    Alterar
                  </button>
                </div>
              </div>
              <div v-if="configsSlasQualidade.length === 0" class="param-empty">
                Nenhum parâmetro de prazos e qualidade cadastrado.
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ─── ABA 3: Catálogos e Marcas ────────────────────────────────── -->
      <section v-else-if="activeTab === 'catalogos'" class="tab-pane">
        <div class="pane-header">
          <h2 class="pane-title">Catálogos e Marcas</h2>
          <button
            v-if="isMarcasTab"
            type="button"
            class="btn-primary"
            :disabled="!podeEditar"
            @click="showBrandManagerModal = true"
          >
            <Plus :size="16" aria-hidden="true" />
            <span>Gerenciar Marcas</span>
          </button>
          <button
            v-else-if="categoriaAtiva"
            type="button"
            class="btn-primary"
            :disabled="!podeEditar"
            @click="abrirModalNovaOpcao"
          >
            <Plus :size="16" aria-hidden="true" />
            <span>Nova Opção</span>
          </button>
        </div>

        <!-- Seletor de Categoria (Sub-abas exclusivas) -->
        <div class="category-tabs-bar" role="tablist" aria-label="Categorias dos catálogos auxiliares">
          <button
            v-for="cat in categorias"
            :key="cat.id"
            type="button"
            role="tab"
            :aria-selected="selectedCategoriaSlug === cat.slug"
            :class="['cat-tab-btn', { active: selectedCategoriaSlug === cat.slug }]"
            @click="selectedCategoriaSlug = cat.slug"
          >
            <Tag :size="14" aria-hidden="true" />
            <span>{{ cat.nomeExibicao }}</span>
            <span class="cat-count">({{ cat.opcoes?.length || 0 }})</span>
          </button>

          <button
            type="button"
            role="tab"
            :aria-selected="isMarcasTab"
            :class="['cat-tab-btn', { active: isMarcasTab }]"
            @click="selectedCategoriaSlug = MARCAS_CATALOGO_SLUG"
          >
            <Tag :size="14" aria-hidden="true" />
            <span>Marcas</span>
            <span class="cat-count">({{ marcas.length }})</span>
          </button>
        </div>

        <!-- Sub-aba dedicada de Marcas -->
        <div v-if="isMarcasTab" class="panel-section mt-4">
          <div class="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div class="flex items-center gap-2">
              <Tag :size="16" class="text-slate-600" aria-hidden="true" />
              <h3 class="text-base font-semibold text-slate-800 m-0">Marcas Cadastradas</h3>
              <span class="neutral-badge">
                {{ marcas.length }} {{ marcas.length === 1 ? 'cadastrada' : 'cadastradas' }}
              </span>
            </div>
          </div>

          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Nome da Marca</th>
                  <th style="width: 110px; text-align: center;">Status</th>
                  <th style="width: 180px; text-align: right;">Ações</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="marca in marcas" :key="marca.id">
                  <td class="font-medium text-slate-900">{{ marca.nome }}</td>
                  <td style="text-align: center;">
                    <span class="neutral-badge" :class="{ 'is-muted': !marca.ativo }">
                      {{ marca.ativo ? 'Ativa' : 'Inativa' }}
                    </span>
                  </td>
                  <td style="text-align: right;">
                    <div class="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        class="btn-action-neutral"
                        :disabled="!podeEditar || mutatingMarcaId === marca.id"
                        @click="toggleStatusMarca(marca)"
                      >
                        {{ mutatingMarcaId === marca.id ? 'Salvando...' : (marca.ativo ? 'Inativar' : 'Ativar') }}
                      </button>
                      <button
                        type="button"
                        class="btn-action-neutral btn-action-delete"
                        :disabled="!podeEditar || mutatingMarcaId === marca.id"
                        @click="excluirMarca(marca)"
                      >
                        Excluir
                      </button>
                    </div>
                  </td>
                </tr>
                <tr v-if="marcas.length === 0">
                  <td colspan="3" class="empty-cell">Nenhuma marca cadastrada no sistema.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Tabela de Opções da Categoria Selecionada -->
        <div v-else-if="categoriaAtiva" :key="categoriaAtiva.slug" class="panel-section mt-4">
          <div class="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div>
              <h3 class="text-base font-semibold text-slate-800 m-0">{{ categoriaAtiva.nomeExibicao }}</h3>
              <p v-if="categoriaAtiva.descricao" class="text-xs text-slate-500 mt-0.5 mb-0">
                {{ categoriaAtiva.descricao }}
              </p>
            </div>
            <span class="neutral-badge">
              {{ opcoesCategoriaAtiva.length }} {{ opcoesCategoriaAtiva.length === 1 ? 'opção' : 'opções' }}
            </span>
          </div>

          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 60px;">Ordem</th>
                  <th>Código Interno</th>
                  <th>Nome de Exibição</th>
                  <th style="width: 100px; text-align: center;">Status</th>
                  <th style="width: 180px; text-align: right;">Ações</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="op in opcoesCategoriaAtiva" :key="op.id">
                  <td class="font-mono text-center font-bold text-slate-700">#{{ op.ordem }}</td>
                  <td class="font-mono font-medium text-slate-900">{{ op.valor }}</td>
                  <td class="font-medium text-slate-700">{{ op.label }}</td>
                  <td style="text-align: center;">
                    <span class="neutral-badge" :class="{ 'is-muted': !op.ativo }">
                      {{ op.ativo ? 'Ativo' : 'Inativo' }}
                    </span>
                  </td>
                  <td style="text-align: right;">
                    <div class="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        class="btn-action-neutral"
                        :disabled="!podeEditar || mutatingOpcaoId === op.id"
                        @click="toggleStatusOpcao(op)"
                      >
                        {{ mutatingOpcaoId === op.id ? 'Salvando...' : (op.ativo ? 'Inativar' : 'Ativar') }}
                      </button>
                      <button
                        type="button"
                        class="btn-action-neutral btn-action-delete"
                        :disabled="!podeEditar || mutatingOpcaoId === op.id"
                        @click="excluirOpcao(op)"
                      >
                        Excluir
                      </button>
                    </div>
                  </td>
                </tr>
                <tr v-if="opcoesCategoriaAtiva.length === 0">
                  <td colspan="5" class="empty-cell">Nenhuma opção cadastrada nesta categoria.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- ─── ABA 4: Regras da Esteira ──────────────────────────────────── -->
      <section v-else-if="activeTab === 'regras_fluxo'" class="tab-pane">
        <div class="pane-header">
          <h2 class="pane-title">Regras da Esteira</h2>
        </div>

        <!-- Barra de Busca -->
        <FilterBar
          v-model="searchFluxo"
          class="mb-3"
          placeholder="Buscar por etapa, ação ou responsável..."
          aria-label="Filtrar regras da esteira"
          :results-label="`${transicoesFiltradas.length} regras cadastradas`"
        />

        <!-- Tabela de Transições -->
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 64px; text-align: center;">Ordem</th>
                <th>Etapa Atual</th>
                <th>Ação na Esteira</th>
                <th>Próxima Etapa</th>
                <th>Quem Pode Executar</th>
                <th style="text-align: center;">Exige Checklist</th>
                <th style="text-align: center;">Bloqueia Divergência</th>
                <th style="text-align: center; width: 100px;">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in transicoesFiltradas" :key="t.id">
                <td class="font-mono text-center font-semibold text-slate-700">#{{ t.ordem }}</td>
                <td class="text-slate-700 font-medium whitespace-nowrap">
                  {{ formatarIdentificadorFluxo(t.statusOrigem) }}
                </td>
                <td class="font-medium text-slate-900">
                  <div class="action-tag">{{ formatarIdentificadorFluxo(t.acaoNecessaria) }}</div>
                  <p v-if="t.descricao" class="text-xs text-slate-500 mt-0.5 mb-0">{{ t.descricao }}</p>
                </td>
                <td class="text-slate-900 font-medium whitespace-nowrap">
                  {{ formatarIdentificadorFluxo(t.statusDestino) }}
                </td>
                <td class="text-xs font-medium text-slate-700 whitespace-nowrap">
                  {{ formatarPermissaoFluxo(t.permissaoNecessaria) }}
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="flag-label-btn"
                    :class="{ active: t.exigeChecklist }"
                    :aria-pressed="t.exigeChecklist"
                    :disabled="!podeEditar || mutatingTransicaoId === t.id"
                    @click="toggleFlagTransicao(t, 'exigeChecklist')"
                  >
                    {{ t.exigeChecklist ? 'Exige: Sim' : 'Exige: Não' }}
                  </button>
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="flag-label-btn"
                    :class="{ active: t.bloqueiaSeDivergencia }"
                    :aria-pressed="t.bloqueiaSeDivergencia"
                    :disabled="!podeEditar || mutatingTransicaoId === t.id"
                    @click="toggleFlagTransicao(t, 'bloqueiaSeDivergencia')"
                  >
                    {{ t.bloqueiaSeDivergencia ? 'Bloqueia: Sim' : 'Bloqueia: Não' }}
                  </button>
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    class="btn-action-neutral"
                    :disabled="!podeEditar || mutatingTransicaoId === t.id"
                    @click="toggleFlagTransicao(t, 'ativo')"
                  >
                    {{ t.ativo ? 'Ativa' : 'Inativa' }}
                  </button>
                </td>
              </tr>
              <tr v-if="transicoesFiltradas.length === 0">
                <td colspan="8" class="empty-cell">Nenhuma regra da esteira encontrada.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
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
      @deleted="recarregarMarcas"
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

/* Botões Globais */
.btn-refresh {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  color: #475569;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-refresh:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #1e293b;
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
  transition: background 0.15s;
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
  border: 1px solid #e2e8f0;
  color: #475569;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-primary-outline:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #1e293b;
}

/* Tabs Nav */
.config-tabs-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}
.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.875rem;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 0.875rem;
  font-weight: 600;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
  white-space: nowrap;
}
.tab-btn:hover {
  color: #1e293b;
  background: #f8fafc;
  border-color: #cbd5e1;
}
.tab-btn.active {
  color: #1d4ed8;
  background: #eff6ff;
  border-color: #bfdbfe;
}

/* Pane Header */
.pane-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  gap: 1rem;
}
.pane-title {
  font-size: 1.0625rem;
  font-weight: 700;
  color: #1e293b;
  margin: 0;
}
.stats-pills {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.stat-pill {
  font-size: 0.75rem;
  color: #475569;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 9999px;
  padding: 0.25rem 0.625rem;
}

/* Lista Limpa (Parâmetros) */
.params-stack {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
.params-section {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  overflow: hidden;
}
.params-section-title {
  margin: 0;
  padding: 0.875rem 1.25rem;
  font-size: 0.875rem;
  font-weight: 700;
  color: #1e293b;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}
.params-list {
  display: flex;
  flex-direction: column;
}
.param-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #f1f5f9;
  transition: background 0.15s;
}
.param-row:last-child {
  border-bottom: none;
}
.param-row:hover {
  background: #f8fafc;
}
.param-row-disabled {
  opacity: 0.6;
}
.param-info {
  flex: 1;
  min-width: 0;
}
.param-title {
  font-size: 0.9375rem;
  font-weight: 600;
  color: #0f172a;
  margin-bottom: 0.25rem;
}
.param-desc {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0;
  line-height: 1.4;
}
.param-actions {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-shrink: 0;
}
.param-value {
  font-size: 0.875rem;
  font-weight: 600;
  color: #0f172a;
  white-space: nowrap;
}
.param-empty {
  padding: 1.5rem 1.25rem;
  text-align: center;
  font-size: 0.8125rem;
  color: #94a3b8;
}
@media (max-width: 640px) {
  .param-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.75rem;
  }
  .param-actions {
    width: 100%;
    justify-content: space-between;
  }
}

/* Plantas e Setores (Empilhado 100%) */
.stacked-panels {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  width: 100%;
}
.panel-section {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 1rem;
  width: 100%;
}
.section-title-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  color: #1e293b;
  font-weight: 700;
}
.section-title-wrap h3 {
  margin: 0;
  font-size: 0.9375rem;
}
.btn-save-inline {
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: #ffffff;
  background: #2563eb;
  border: none;
  border-radius: 0.375rem;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.btn-save-inline:hover:not(:disabled) {
  background: #1d4ed8;
}
.btn-save-inline:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Tabelas */
.table-container {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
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
.neutral-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.15rem 0.55rem;
  font-size: 0.6875rem;
  font-weight: 600;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 9999px;
  white-space: nowrap;
}
.neutral-badge.is-muted {
  color: #64748b;
  background: #f1f5f9;
  border-color: #e2e8f0;
}
.btn-action-neutral {
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: #475569;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.375rem;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.btn-action-neutral:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #0f172a;
}
.btn-action-neutral:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.btn-action-delete:hover:not(:disabled) {
  color: #b91c1c;
  border-color: #fecaca;
  background: #fef2f2;
}
.sub-pill {
  font-size: 0.75rem;
  font-weight: 600;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 0.125rem 0.5rem;
  border-radius: 0.25rem;
}
.empty-cell {
  text-align: center;
  color: #94a3b8;
  padding: 2rem !important;
}

/* Regras da Esteira */
.action-tag {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #0f172a;
}
.flag-label-btn {
  padding: 0.25rem 0.625rem;
  border-radius: 0.375rem;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #64748b;
  font-size: 0.75rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s;
}
.flag-label-btn:hover:not(:disabled) {
  border-color: #cbd5e1;
  color: #334155;
}
.flag-label-btn.active {
  background: #f1f5f9;
  border-color: #cbd5e1;
  color: #0f172a;
}
.flag-label-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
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
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.cat-tab-btn:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #1e293b;
}
.cat-tab-btn.active {
  background: #eff6ff;
  border-color: #bfdbfe;
  color: #1d4ed8;
}
.cat-count {
  font-size: 0.6875rem;
  opacity: 0.8;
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
  background: #ffffff;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.08);
  animation: slideIn 0.2s ease-out;
}
.toast-success {
  border: 1px solid #bbf7d0;
  color: #166534;
}
.toast-error {
  border: 1px solid #fecaca;
  color: #991b1b;
}
.toast-info {
  border: 1px solid #bfdbfe;
  color: #1d4ed8;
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
