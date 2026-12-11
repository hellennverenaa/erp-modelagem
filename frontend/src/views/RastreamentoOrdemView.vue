<script setup lang="ts">
import { formatDateOnly } from '../utils/date'
import { getIndustrialOrdemStatusMeta, useRastreamentoTv } from '../composables/useRastreamentoTv'
import RastreamentoAuditDrawer from '../components/rastreamento/RastreamentoAuditDrawer.vue'
import RastreamentoTrackLane from '../components/rastreamento/RastreamentoTrackLane.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Maximize,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Search,
  X,
} from '@lucide/vue'

const {
  loading,
  liveStatus,
  isTvMode,
  now,
  selectedAuditNode,
  sortedOrdens,
  searchQuery,
  selectedFilterOrdemId,
  hasActiveFilter,
  filteredOrdens,
  tvCurrentIndex,
  tvAutoRotatePaused,
  activeTvOrdem,
  nextTvOrdem,
  prevTvOrdem,
  toggleTvAutoRotate,
  clearFilters,
  isTrackExpanded,
  toggleTrackExpanded,
  openAuditDrawer,
  closeAuditDrawer,
  fetchOrdensEPosicoes,
  getElapsedTimeInfo,
} = useRastreamentoTv()
</script>

<template>
  <div class="min-h-screen w-full bg-[#edf1f7] font-rastreamento text-content-primary selection:bg-blue-700 selection:text-white">
    <!-- DRAWER DE AUDITORIA E DIVERGÊNCIAS (SLIDE-OVER REAL) -->
    <RastreamentoAuditDrawer
      :selected-audit-node="selectedAuditNode"
      :get-elapsed-time-info="getElapsedTimeInfo"
      @close="closeAuditDrawer"
    />

    <!-- MODO TV OVERLAY FULLSCREEN -->
    <div
      v-if="isTvMode"
      class="fixed inset-0 z-40 flex h-screen w-screen flex-col justify-between overflow-hidden bg-[#edf1f7] px-6 py-5 md:px-10 md:py-6"
      role="dialog"
      aria-modal="true"
    >
      <!-- Cabeçalho TV -->
      <header class="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white px-6 py-4 text-slate-900 shadow-card">
        <div class="flex items-center gap-3.5 text-left">
          <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200/70 bg-brand-primary-light text-brand-primary">
            <Monitor :size="20" aria-hidden="true" />
          </span>
          <div>
            <h1 class="font-rastreamento text-left text-xl font-bold tracking-[-0.025em] text-slate-900 md:text-2xl">
              Monitoramento Multiordens em Tempo Real
            </h1>
            <p class="mt-0.5 font-rastreamento text-xs font-medium text-slate-500">
              Torre TV · Chão de Fábrica ISO 9001
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <div v-if="sortedOrdens.length > 0" class="relative w-52 lg:w-64">
            <Search
              :size="14"
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              v-model="searchQuery"
              type="search"
              placeholder="Filtrar modelo ou OP..."
              aria-label="Filtrar modelo ou OP"
              class="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-8 pl-8 font-rastreamento text-xs text-slate-800 placeholder:text-slate-400 transition-colors focus:border-brand-primary focus:bg-white focus:outline-none"
            />
            <button
              v-if="searchQuery"
              type="button"
              aria-label="Limpar busca"
              class="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              @click="searchQuery = ''"
            >
              <X :size="12" aria-hidden="true" />
            </button>
          </div>

          <select
            v-if="sortedOrdens.length > 1"
            v-model="selectedFilterOrdemId"
            aria-label="Selecionar modelo"
            class="max-w-[220px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-rastreamento text-xs font-medium text-slate-700 transition-colors focus:border-brand-primary focus:bg-white focus:outline-none"
          >
            <option value="">Todos os modelos ({{ sortedOrdens.length }})</option>
            <option v-for="ordem in sortedOrdens" :key="ordem.id" :value="ordem.id">
              {{ ordem.modelo?.nome || 'Modelo sem Nome' }} — {{ ordem.codigoBarras }}
            </option>
          </select>

          <div class="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-rastreamento text-xs font-medium text-slate-700">
            <span
              :class="[
                'h-2 w-2 rounded-[3px]',
                liveStatus === 'CONNECTED' ? 'bg-brand-primary' : 'bg-amber-500',
              ]"
              aria-hidden="true"
            ></span>
            <span>{{ liveStatus === 'CONNECTED' ? 'Tempo real' : 'Reconectando' }}</span>
          </div>

          <div
            v-if="filteredOrdens.length > 1"
            class="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1"
          >
            <button
              @click="prevTvOrdem"
              class="cursor-pointer rounded-md p-1.5 text-slate-600 transition-all duration-150 hover:bg-white hover:text-slate-900 hover:shadow-xs active:scale-[0.97]"
              type="button"
              aria-label="Modelo anterior"
              title="Modelo anterior"
            >
              <ChevronLeft :size="16" aria-hidden="true" />
            </button>
            <span class="px-2 font-rastreamento text-xs font-semibold text-slate-800 tabular-nums">
              {{ tvCurrentIndex + 1 }} / {{ filteredOrdens.length }}
            </span>
            <button
              @click="nextTvOrdem"
              class="cursor-pointer rounded-md p-1.5 text-slate-600 transition-all duration-150 hover:bg-white hover:text-slate-900 hover:shadow-xs active:scale-[0.97]"
              type="button"
              aria-label="Próximo modelo"
              title="Próximo modelo"
            >
              <ChevronRight :size="16" aria-hidden="true" />
            </button>
            <span class="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true"></span>
            <button
              @click="toggleTvAutoRotate"
              class="cursor-pointer rounded-md p-1.5 text-slate-600 transition-all duration-150 hover:bg-white hover:text-slate-900 hover:shadow-xs active:scale-[0.97]"
              type="button"
              :aria-label="tvAutoRotatePaused ? 'Retomar rotação automática' : 'Pausar rotação automática'"
              :title="tvAutoRotatePaused ? 'Retomar rotação automática' : 'Pausar rotação automática'"
            >
              <Play v-if="tvAutoRotatePaused" :size="15" aria-hidden="true" />
              <Pause v-else :size="15" aria-hidden="true" />
            </button>
          </div>

          <button
            @click="isTvMode = false"
            class="cursor-pointer rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-xs transition-all duration-150 hover:bg-slate-100 hover:text-slate-900 active:scale-[0.97]"
            type="button"
            aria-label="Sair do Modo TV"
          >
            <X :size="20" aria-hidden="true" />
          </button>
        </div>
      </header>

      <!-- Conteúdo Central TV: 1 Modelo Enquadrado por Vez -->
      <main class="flex min-h-0 flex-1 items-center justify-center py-4">
        <div v-if="loading" class="flex flex-col items-center justify-center gap-4 py-16">
          <div class="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-brand-primary"></div>
          <p class="font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-500">
            Sincronizando fluxo com servidor...
          </p>
        </div>

        <!-- Estado Vazio (sem ordens ou sem resultado no filtro) -->
        <div
          v-else-if="!activeTvOrdem"
          class="mx-auto flex max-w-xl flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 py-20 text-center shadow-card"
        >
          <Search v-if="hasActiveFilter && sortedOrdens.length > 0" :size="36" class="mb-3 text-slate-400" aria-hidden="true" />
          <Layers v-else :size="36" class="mb-3 text-slate-400" aria-hidden="true" />
          <h3 class="font-rastreamento text-base font-bold text-slate-800">
            {{ hasActiveFilter && sortedOrdens.length > 0 ? 'Nenhum modelo encontrado para o filtro' : 'Nenhum Teste Ativo no Momento' }}
          </h3>
          <p class="mt-2 font-rastreamento text-sm leading-relaxed text-slate-500">
            {{
              hasActiveFilter && sortedOrdens.length > 0
                ? 'Ajuste a busca ou limpe o filtro para voltar a visualizar todos os modelos ativos.'
                : 'Inicie uma nova Ordem de Teste para visualizar o fluxo em tempo real.'
            }}
          </p>
          <button
            v-if="hasActiveFilter && sortedOrdens.length > 0"
            type="button"
            class="btn-secondary mt-5 active:scale-[0.97]"
            @click="clearFilters"
          >
            Limpar filtro
          </button>
        </div>

        <!-- Card Único Enquadrado do Modelo Ativo -->
        <Transition v-else name="tv-slide" mode="out-in">
          <div
            :key="activeTvOrdem.id"
            class="relative max-h-full w-full max-w-[1680px] overflow-y-auto rounded-2xl border border-slate-300/80 bg-white p-6 shadow-card xl:p-8"
          >
            <!-- Header OP -->
            <div class="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div class="text-left">
                <span class="block font-rastreamento text-xs font-semibold uppercase tracking-wider text-brand-primary tabular-nums">
                  {{ activeTvOrdem.codigoBarras }}
                </span>
                <h2 class="font-rastreamento text-left text-2xl font-bold leading-snug tracking-[-0.02em] text-slate-900 md:text-3xl">
                  {{ activeTvOrdem.modelo?.nome || 'Modelo sem Nome' }}
                </h2>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <span
                  v-if="activeTvOrdem.possuiCaixaTeste"
                  class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-rastreamento text-[11px] font-semibold uppercase tracking-wider text-slate-700"
                >
                  Dual Track (Caixa Teste + Lote)
                </span>
                <span
                  :class="[
                    'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-rastreamento text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap',
                    getIndustrialOrdemStatusMeta(activeTvOrdem.status).plateClass,
                  ]"
                >
                  <span
                    :class="['h-2 w-2 shrink-0 rounded-[3px]', getIndustrialOrdemStatusMeta(activeTvOrdem.status).indicatorClass]"
                    aria-hidden="true"
                  ></span>
                  <span>{{ getIndustrialOrdemStatusMeta(activeTvOrdem.status).label }}</span>
                </span>
              </div>
            </div>

            <!-- Trilhas Horizontais Paralelas -->
            <div v-if="activeTvOrdem.status === 'AGUARDANDO_MODELAGEM'" class="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div class="flex items-start gap-3 text-left">
                <AlertTriangle :size="20" class="mt-0.5 shrink-0 text-slate-600" aria-hidden="true" />
                <div>
                  <h3 class="font-rastreamento text-base font-bold text-slate-900">Aguardando configuração da Modelagem</h3>
                  <p class="mt-1 font-rastreamento text-sm text-slate-600">
                    O PCP já criou esta ordem. A Modelagem precisa cadastrar as peças, definir Caixa Teste e salvar uma rota válida para {{ activeTvOrdem.planta?.nome || 'a planta' }}.
                  </p>
                  <p v-if="activeTvOrdem.modelo?.dataCorte" class="mt-2 font-rastreamento text-xs font-semibold text-slate-700 tabular-nums">
                    Previsão de corte do modelo: {{ formatDateOnly(activeTvOrdem.modelo.dataCorte) }}
                  </p>
                </div>
              </div>
            </div>

            <div v-else class="space-y-4">
              <RastreamentoTrackLane
                v-if="activeTvOrdem.possuiCaixaTeste"
                title="Trilha 1 — Caixa Teste"
                variant="fast-track"
                :nodes="activeTvOrdem.nodesCx"
                :expanded="isTrackExpanded(`${activeTvOrdem.id}:cx`)"
                :is-tv-mode="true"
                :get-elapsed-time-info="getElapsedTimeInfo"
                @toggle-expand="toggleTrackExpanded(`${activeTvOrdem.id}:cx`)"
                @open-audit="node => openAuditDrawer(node, activeTvOrdem!.codigoBarras, activeTvOrdem!.modelo?.nome || 'Modelo')"
              />

              <RastreamentoTrackLane
                :title="`Trilha ${activeTvOrdem.possuiCaixaTeste ? '2' : '1'} — Lote Principal`"
                variant="primary"
                :nodes="activeTvOrdem.nodesLp"
                :expanded="isTrackExpanded(`${activeTvOrdem.id}:lp`)"
                :is-tv-mode="true"
                :get-elapsed-time-info="getElapsedTimeInfo"
                @toggle-expand="toggleTrackExpanded(`${activeTvOrdem.id}:lp`)"
                @open-audit="node => openAuditDrawer(node, activeTvOrdem!.codigoBarras, activeTvOrdem!.modelo?.nome || 'Modelo')"
              />
            </div>
          </div>
        </Transition>
      </main>

      <!-- Rodapé TV -->
      <footer class="flex items-center justify-between border-t border-slate-200 pt-3 font-rastreamento text-xs font-medium text-slate-500 tabular-nums">
        <span>SISTEMA ERP MODELAGEM V5.1 — PAINEL TV CHÃO DE FÁBRICA</span>
        <span>{{ now.toLocaleDateString() }} — {{ now.toLocaleTimeString() }}</span>
      </footer>
    </div>

    <!-- MODO PADRÃO (DASHBOARD) -->
    <div v-else class="w-full space-y-4 px-6 py-4">
      <PageHeader
        title="Rastreamento de Produção"
        subtitle="Monitoramento Chão de Fábrica ISO 9001"
        :breadcrumbs="[{ label: 'Acesso Rápido' }, { label: 'TV Rastreamento' }]"
      >
        <template #actions>
          <button
            @click="isTvMode = true"
            class="btn-primary active:scale-[0.97]"
            type="button"
          >
            <Maximize :size="14" aria-hidden="true" />
            <span>Modo TV Fullscreen</span>
          </button>

          <button
            @click="fetchOrdensEPosicoes"
            class="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-control border border-slate-200 bg-white text-slate-700 shadow-card transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
            title="Recarregar"
            aria-label="Recarregar"
            type="button"
          >
            <RotateCcw :size="16" aria-hidden="true" />
          </button>
        </template>
      </PageHeader>

      <!-- Barra de Filtro Rápido (Modo Padrão) -->
      <section
        v-if="!loading && sortedOrdens.length > 0"
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-card"
      >
        <div class="flex flex-1 flex-wrap items-center gap-3">
          <div class="relative w-full sm:w-72">
            <Search
              :size="15"
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              v-model="searchQuery"
              type="search"
              placeholder="Filtrar por modelo, OP ou referência..."
              aria-label="Filtrar por modelo, OP ou referência"
              class="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 font-rastreamento text-xs text-slate-800 placeholder:text-slate-400 transition-colors focus:border-brand-primary focus:bg-white focus:outline-none"
            />
            <button
              v-if="searchQuery"
              type="button"
              aria-label="Limpar busca"
              class="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              @click="searchQuery = ''"
            >
              <X :size="13" aria-hidden="true" />
            </button>
          </div>

          <select
            v-if="sortedOrdens.length > 1"
            v-model="selectedFilterOrdemId"
            aria-label="Selecionar modelo"
            class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-rastreamento text-xs font-medium text-slate-700 transition-colors focus:border-brand-primary focus:bg-white focus:outline-none sm:w-auto sm:max-w-xs"
          >
            <option value="">Todos os modelos ({{ sortedOrdens.length }})</option>
            <option v-for="ordem in sortedOrdens" :key="ordem.id" :value="ordem.id">
              {{ ordem.modelo?.nome || 'Modelo sem Nome' }} — {{ ordem.codigoBarras }}
            </option>
          </select>
        </div>

        <div class="flex items-center gap-3">
          <span class="font-rastreamento text-xs font-medium text-slate-500 tabular-nums">
            Exibindo {{ filteredOrdens.length }} de {{ sortedOrdens.length }}
            {{ sortedOrdens.length === 1 ? 'ordem' : 'ordens' }}
          </span>
          <button
            v-if="hasActiveFilter"
            type="button"
            class="btn-secondary h-8 px-3 text-xs active:scale-[0.97]"
            @click="clearFilters"
          >
            Limpar filtro
          </button>
        </div>
      </section>

      <!-- Painel Principal de Raias -->
      <main class="space-y-6">
        <div v-if="loading" class="flex flex-col items-center justify-center gap-4 py-20">
          <div class="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-brand-primary"></div>
          <p class="font-rastreamento text-xs font-semibold uppercase tracking-wider text-slate-500">
            Carregando raias de produção...
          </p>
        </div>

        <div
          v-else-if="sortedOrdens.length === 0"
          class="mx-auto max-w-xl rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-card"
        >
          <Layers :size="36" class="mx-auto mb-3 text-slate-400" aria-hidden="true" />
          <h3 class="font-rastreamento text-base font-bold text-slate-800">Nenhum Teste Ativo no Momento</h3>
          <p class="mt-2 font-rastreamento text-sm text-slate-500">
            Inicie uma nova Ordem de Teste para visualizar o fluxo em tempo real.
          </p>
        </div>

        <div
          v-else-if="filteredOrdens.length === 0"
          class="mx-auto max-w-xl rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-card"
        >
          <Search :size="36" class="mx-auto mb-3 text-slate-400" aria-hidden="true" />
          <h3 class="font-rastreamento text-base font-bold text-slate-800">Nenhum modelo encontrado para o filtro</h3>
          <p class="mt-2 font-rastreamento text-sm text-slate-500">
            Ajuste o texto buscado ou limpe o filtro para exibir todas as ordens ativas.
          </p>
          <button
            type="button"
            class="btn-secondary mt-5 active:scale-[0.97]"
            @click="clearFilters"
          >
            Limpar filtro
          </button>
        </div>

        <!-- Raias das OPs -->
        <div v-else class="space-y-5">
          <div
            v-for="ordem in filteredOrdens"
            :key="ordem.id"
            class="relative rounded-2xl border border-slate-300/80 bg-white p-6 shadow-card"
          >
            <!-- Identificador OP -->
            <div class="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div class="text-left">
                <span class="block font-rastreamento text-xs font-semibold uppercase tracking-wider text-brand-primary tabular-nums">
                  {{ ordem.codigoBarras }}
                </span>
                <h2 class="font-rastreamento text-left text-xl font-bold leading-snug tracking-[-0.02em] text-slate-900 md:text-2xl">
                  {{ ordem.modelo?.nome || 'Modelo sem Nome' }}
                </h2>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <span
                  v-if="ordem.possuiCaixaTeste"
                  class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-rastreamento text-[11px] font-semibold uppercase tracking-wider text-slate-700"
                >
                  Dual Track (Caixa Teste + Lote)
                </span>
                <span
                  :class="[
                    'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-rastreamento text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap',
                    getIndustrialOrdemStatusMeta(ordem.status).plateClass,
                  ]"
                >
                  <span
                    :class="['h-2 w-2 shrink-0 rounded-[3px]', getIndustrialOrdemStatusMeta(ordem.status).indicatorClass]"
                    aria-hidden="true"
                  ></span>
                  <span>{{ getIndustrialOrdemStatusMeta(ordem.status).label }}</span>
                </span>
              </div>
            </div>

            <!-- Trilhas e Nós -->
            <div v-if="ordem.status === 'AGUARDANDO_MODELAGEM'" class="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div class="flex items-start gap-3 text-left">
                <AlertTriangle :size="22" class="mt-0.5 shrink-0 text-slate-600" aria-hidden="true" />
                <div>
                  <h3 class="font-rastreamento text-base font-bold text-slate-900">Teste anunciado — aguardando Modelagem</h3>
                  <p class="mt-1 font-rastreamento text-sm text-slate-600">
                    A produção ainda não começou. A Modelagem está pendente de cadastrar as peças, decidir sobre Caixa Teste e gravar a rota desta planta.
                  </p>
                  <p v-if="ordem.modelo?.dataCorte" class="mt-2 font-rastreamento text-xs font-semibold text-slate-700 tabular-nums">
                    Previsão de corte: {{ formatDateOnly(ordem.modelo.dataCorte) }}
                  </p>
                </div>
              </div>
            </div>

            <div v-else class="space-y-4">
              <RastreamentoTrackLane
                v-if="ordem.possuiCaixaTeste"
                title="Trilha 1 — Caixa Teste"
                variant="fast-track"
                :nodes="ordem.nodesCx"
                :expanded="isTrackExpanded(`${ordem.id}:cx`)"
                :get-elapsed-time-info="getElapsedTimeInfo"
                @toggle-expand="toggleTrackExpanded(`${ordem.id}:cx`)"
                @open-audit="node => openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
              />

              <RastreamentoTrackLane
                :title="`Trilha ${ordem.possuiCaixaTeste ? '2' : '1'} — Lote Principal`"
                variant="primary"
                :nodes="ordem.nodesLp"
                :expanded="isTrackExpanded(`${ordem.id}:lp`)"
                :get-elapsed-time-info="getElapsedTimeInfo"
                @toggle-expand="toggleTrackExpanded(`${ordem.id}:lp`)"
                @open-audit="node => openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.tv-slide-enter-active,
.tv-slide-leave-active {
  transition: opacity 220ms cubic-bezier(0.23, 1, 0.32, 1), transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}

.tv-slide-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.tv-slide-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
