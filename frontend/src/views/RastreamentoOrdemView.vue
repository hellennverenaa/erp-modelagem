<script setup lang="ts">
import { formatDateOnly } from '../utils/date'
import { useRastreamentoTv } from '../composables/useRastreamentoTv'
import RastreamentoAuditDrawer from '../components/rastreamento/RastreamentoAuditDrawer.vue'
import RastreamentoTrackLane from '../components/rastreamento/RastreamentoTrackLane.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Maximize,
  Pause,
  Play,
  RotateCcw,
  X,
} from '@lucide/vue'

const {
  loading,
  liveStatus,
  isTvMode,
  now,
  selectedAuditNode,
  sortedOrdens,
  tvCurrentIndex,
  tvAutoRotatePaused,
  activeTvOrdem,
  nextTvOrdem,
  prevTvOrdem,
  toggleTvAutoRotate,
  isTrackExpanded,
  toggleTrackExpanded,
  openAuditDrawer,
  closeAuditDrawer,
  fetchOrdensEPosicoes,
  getElapsedTimeInfo,
} = useRastreamentoTv()
</script>

<template>
  <div class="w-full min-h-screen bg-surface-canvas font-sans text-content-primary selection:bg-slate-200 selection:text-slate-900">
    <!-- DRAWER DE AUDITORIA E DIVERGÊNCIAS (SLIDE-OVER REAL) -->
    <RastreamentoAuditDrawer
      :selected-audit-node="selectedAuditNode"
      :get-elapsed-time-info="getElapsedTimeInfo"
      @close="closeAuditDrawer"
    />

    <!-- MODO TV OVERLAY FULLSCREEN (LIGHT MODE) -->
    <div
      v-if="isTvMode"
      class="fixed inset-0 z-40 flex h-screen w-screen flex-col justify-between overflow-hidden bg-surface-canvas px-6 py-5 md:px-10 md:py-6"
      role="dialog"
      aria-modal="true"
    >
      <!-- Cabeçalho TV -->
      <header class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div class="text-left">
          <span class="mb-1 block font-sans text-xs font-semibold uppercase tracking-wider text-emerald-700">
            TORRE TV — CHÃO DE FÁBRICA ISO
          </span>
          <h1 class="font-display text-left text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
            MONITORAMENTO MULTIÓRDENS EM TEMPO REAL
          </h1>
        </div>

        <div class="flex items-center gap-3">
          <div class="flex items-center gap-2 rounded-control border border-slate-200 bg-white px-3 py-1.5 font-sans text-xs font-medium text-slate-600 shadow-card">
            <span
              :class="[
                'h-2 w-2 rounded-full',
                liveStatus === 'CONNECTED' ? 'bg-emerald-600' : 'bg-amber-500',
              ]"
              aria-hidden="true"
            ></span>
            <span>{{ liveStatus === 'CONNECTED' ? 'Tempo real' : 'Reconectando' }}</span>
          </div>

          <div
            v-if="sortedOrdens.length > 1"
            class="flex items-center gap-1 rounded-control border border-slate-200 bg-white p-1 shadow-card"
          >
            <button
              @click="prevTvOrdem"
              class="cursor-pointer rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              type="button"
              aria-label="Modelo anterior"
              title="Modelo anterior"
            >
              <ChevronLeft :size="16" aria-hidden="true" />
            </button>
            <span class="px-2 font-sans text-xs font-semibold text-slate-700 tabular-nums">
              {{ tvCurrentIndex + 1 }} / {{ sortedOrdens.length }}
            </span>
            <button
              @click="nextTvOrdem"
              class="cursor-pointer rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              type="button"
              aria-label="Próximo modelo"
              title="Próximo modelo"
            >
              <ChevronRight :size="16" aria-hidden="true" />
            </button>
            <button
              @click="toggleTvAutoRotate"
              class="cursor-pointer rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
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
            class="cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 text-slate-700 shadow-card transition-colors hover:bg-slate-100 hover:text-slate-900"
            type="button"
            aria-label="Sair do Modo TV"
          >
            <X :size="20" aria-hidden="true" />
          </button>
        </div>
      </header>

      <!-- Conteúdo Central TV: 1 Modelo Enquadrado por Vez -->
      <main class="flex flex-1 min-h-0 items-center justify-center py-4">
        <div v-if="loading" class="flex flex-col items-center justify-center gap-4 py-16">
          <div class="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600"></div>
          <p class="font-sans text-xs font-semibold uppercase tracking-wider text-slate-500">
            Sincronizando fluxo com servidor...
          </p>
        </div>

        <!-- Estado Vazio -->
        <div
          v-else-if="!activeTvOrdem"
          class="mx-auto flex max-w-xl flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 py-20 text-center shadow-card"
        >
          <Layers :size="36" class="mb-3 text-slate-400" aria-hidden="true" />
          <h3 class="font-display text-base font-bold text-slate-800">Nenhum Teste Ativo no Momento</h3>
          <p class="mt-2 font-sans text-sm leading-relaxed text-slate-500">
            Inicie uma nova Ordem de Teste para visualizar o fluxo em tempo real.
          </p>
        </div>

        <!-- Card Único Enquadrado do Modelo Ativo -->
        <div
          v-else
          :key="activeTvOrdem.id"
          class="relative max-h-full w-full max-w-[1680px] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-card xl:p-8"
        >
          <!-- Header OP -->
          <div class="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div class="text-left">
              <span class="block font-sans text-xs font-semibold uppercase tracking-wider text-emerald-700 tabular-nums">
                {{ activeTvOrdem.codigoBarras }}
              </span>
              <h2 class="font-display text-left text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
                {{ activeTvOrdem.modelo?.nome || 'Modelo sem Nome' }}
              </h2>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span
                v-if="activeTvOrdem.possuiCaixaTeste"
                class="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-sans text-xs font-semibold text-amber-800"
              >
                Dual Track (Caixa Teste + Lote)
              </span>
              <span class="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 font-sans text-xs font-semibold text-slate-700">
                {{ activeTvOrdem.status === 'AGUARDANDO_MODELAGEM' ? 'Aguardando Modelagem' : activeTvOrdem.status }}
              </span>
            </div>
          </div>

          <!-- Trilhas Horizontais Paralelas -->
          <div v-if="activeTvOrdem.status === 'AGUARDANDO_MODELAGEM'" class="rounded-xl border border-amber-200 bg-amber-50 p-5">
            <div class="flex items-start gap-3 text-left">
              <AlertTriangle :size="20" class="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
              <div>
                <h3 class="font-sans text-base font-bold text-amber-950">Aguardando configuração da Modelagem</h3>
                <p class="mt-1 font-sans text-sm text-amber-900">
                  O PCP já criou esta ordem. A Modelagem precisa cadastrar as peças, definir Caixa Teste e salvar uma rota válida para {{ activeTvOrdem.planta?.nome || 'a planta' }}.
                </p>
                <p v-if="activeTvOrdem.modelo?.dataCorte" class="mt-2 font-sans text-xs font-semibold text-amber-800 tabular-nums">
                  Previsão de corte do modelo: {{ formatDateOnly(activeTvOrdem.modelo.dataCorte) }}
                </p>
              </div>
            </div>
          </div>

          <div v-else class="space-y-4">
            <RastreamentoTrackLane
              v-if="activeTvOrdem.possuiCaixaTeste"
              title="Trilha 1 — Caixa Teste (Fast Track)"
              variant="amber"
              :nodes="activeTvOrdem.nodesCx"
              :expanded="isTrackExpanded(`${activeTvOrdem.id}:cx`)"
              :is-tv-mode="true"
              :get-elapsed-time-info="getElapsedTimeInfo"
              @toggle-expand="toggleTrackExpanded(`${activeTvOrdem.id}:cx`)"
              @open-audit="node => openAuditDrawer(node, activeTvOrdem!.codigoBarras, activeTvOrdem!.modelo?.nome || 'Modelo')"
            />

            <RastreamentoTrackLane
              :title="`Trilha ${activeTvOrdem.possuiCaixaTeste ? '2' : '1'} — Lote Principal`"
              variant="emerald"
              :nodes="activeTvOrdem.nodesLp"
              :expanded="isTrackExpanded(`${activeTvOrdem.id}:lp`)"
              :is-tv-mode="true"
              :get-elapsed-time-info="getElapsedTimeInfo"
              @toggle-expand="toggleTrackExpanded(`${activeTvOrdem.id}:lp`)"
              @open-audit="node => openAuditDrawer(node, activeTvOrdem!.codigoBarras, activeTvOrdem!.modelo?.nome || 'Modelo')"
            />
          </div>
        </div>
      </main>

      <!-- Rodapé TV -->
      <footer class="flex items-center justify-between border-t border-slate-200 pt-3 font-sans text-xs font-medium text-slate-500 tabular-nums">
        <span>SISTEMA ERP MODELAGEM V5.1 — PAINEL TV CHÃO DE FÁBRICA</span>
        <span>{{ now.toLocaleDateString() }} — {{ now.toLocaleTimeString() }}</span>
      </footer>
    </div>

    <!-- MODO PADRÃO (DASHBOARD LIGHT MODE) -->
    <div v-else class="w-full space-y-4 px-6 py-4">
      <PageHeader
        title="Rastreamento de Produção"
        subtitle="Monitoramento Chão de Fábrica ISO 9001"
        :breadcrumbs="[{ label: 'Acesso Rápido' }, { label: 'TV Rastreamento' }]"
      >
        <template #actions>
          <button
            @click="isTvMode = true"
            class="btn-primary"
            type="button"
          >
            <Maximize :size="14" aria-hidden="true" />
            <span>Modo TV Fullscreen</span>
          </button>

          <button
            @click="fetchOrdensEPosicoes"
            class="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-control border border-slate-200 bg-white text-slate-700 shadow-card transition-colors hover:bg-slate-50"
            title="Recarregar"
            aria-label="Recarregar"
            type="button"
          >
            <RotateCcw :size="16" aria-hidden="true" />
          </button>
        </template>
      </PageHeader>

      <!-- Painel Principal de Raias -->
      <main class="space-y-6">
        <div v-if="loading" class="flex flex-col items-center justify-center gap-4 py-20">
          <div class="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600"></div>
          <p class="font-sans text-xs font-semibold uppercase tracking-wider text-slate-500">
            Carregando raias de produção...
          </p>
        </div>

        <div
          v-else-if="sortedOrdens.length === 0"
          class="mx-auto max-w-xl rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-card"
        >
          <Layers :size="36" class="mx-auto mb-3 text-slate-400" aria-hidden="true" />
          <h3 class="font-display text-base font-bold text-slate-800">Nenhum Teste Ativo no Momento</h3>
          <p class="mt-2 font-sans text-sm text-slate-500">
            Inicie uma nova Ordem de Teste para visualizar o fluxo em tempo real.
          </p>
        </div>

        <!-- Raias das OPs -->
        <div v-else class="space-y-5">
          <div
            v-for="ordem in sortedOrdens"
            :key="ordem.id"
            class="relative rounded-2xl border border-slate-200 bg-white p-6 shadow-card"
          >
            <!-- Identificador OP -->
            <div class="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div class="text-left">
                <span class="block font-sans text-xs font-semibold uppercase tracking-wider text-emerald-700 tabular-nums">
                  {{ ordem.codigoBarras }}
                </span>
                <h2 class="font-display text-left text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                  {{ ordem.modelo?.nome || 'Modelo sem Nome' }}
                </h2>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <span
                  v-if="ordem.possuiCaixaTeste"
                  class="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-sans text-xs font-semibold text-amber-800"
                >
                  Dual Track (Caixa Teste + Lote)
                </span>
                <span class="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 font-sans text-xs font-semibold text-slate-700">
                  {{ ordem.status === 'AGUARDANDO_MODELAGEM' ? 'Aguardando Modelagem' : ordem.status }}
                </span>
              </div>
            </div>

            <!-- Trilhas e Nós -->
            <div v-if="ordem.status === 'AGUARDANDO_MODELAGEM'" class="rounded-xl border border-amber-200 bg-amber-50 p-5">
              <div class="flex items-start gap-3 text-left">
                <AlertTriangle :size="22" class="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                <div>
                  <h3 class="font-sans text-base font-bold text-amber-950">Teste anunciado — aguardando Modelagem</h3>
                  <p class="mt-1 font-sans text-sm text-amber-900">
                    A produção ainda não começou. A Modelagem está pendente de cadastrar as peças, decidir sobre Caixa Teste e gravar a rota desta planta.
                  </p>
                  <p v-if="ordem.modelo?.dataCorte" class="mt-2 font-sans text-xs font-semibold text-amber-800 tabular-nums">
                    Previsão de corte: {{ formatDateOnly(ordem.modelo.dataCorte) }}
                  </p>
                </div>
              </div>
            </div>

            <div v-else class="space-y-4">
              <RastreamentoTrackLane
                v-if="ordem.possuiCaixaTeste"
                title="Trilha 1 — Caixa Teste (Fast Track)"
                variant="amber"
                :nodes="ordem.nodesCx"
                :expanded="isTrackExpanded(`${ordem.id}:cx`)"
                :get-elapsed-time-info="getElapsedTimeInfo"
                @toggle-expand="toggleTrackExpanded(`${ordem.id}:cx`)"
                @open-audit="node => openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
              />

              <RastreamentoTrackLane
                :title="`Trilha ${ordem.possuiCaixaTeste ? '2' : '1'} — Lote Principal`"
                variant="emerald"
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
