<script setup lang="ts">
import { useRouter } from 'vue-router'
import { formatDateOnly } from '../utils/date'
import {
  formatPermanencia,
  formatPrazoSetor,
  formatTimestampFormatado,
  useRastreamentoTv,
} from '../composables/useRastreamentoTv'
import RastreamentoAuditDrawer from '../components/rastreamento/RastreamentoAuditDrawer.vue'
import {
  ArrowLeft,
  RotateCcw,
  Layers,
  Maximize,
  X,
  Wifi,
  WifiOff,
  Box,
  PackageCheck,
  Clock,
  Check,
  AlertTriangle,
  Eye,
} from '@lucide/vue'

const router = useRouter()

const {
  loading,
  liveStatus,
  isTvMode,
  now,
  selectedAuditNode,
  sortedOrdens,
  setNodeRef,
  setSvgLineRef,
  openAuditDrawer,
  closeAuditDrawer,
  fetchOrdensEPosicoes,
  getElapsedTimeInfo,
} = useRastreamentoTv()
</script>

<template>
  <div class="w-full min-h-screen bg-zinc-50 text-zinc-900 font-sf-rounded tracking-tight selection:bg-zinc-200 selection:text-zinc-900">
    <!-- DRAWER DE AUDITORIA E DIVERGÊNCIAS (SLIDE-OVER REAL) -->
    <RastreamentoAuditDrawer
      :selected-audit-node="selectedAuditNode"
      :get-elapsed-time-info="getElapsedTimeInfo"
      @close="closeAuditDrawer"
    />

    <!-- MODO TV OVERLAY FULLSCREEN (LIGHT MODE) -->
    <div
      v-if="isTvMode"
      class="fixed inset-0 z-40 bg-zinc-50/95 backdrop-blur-2xl flex flex-col w-full min-h-screen overflow-hidden p-6 md:p-10 justify-between border-4 border-zinc-200"
      role="dialog"
      aria-modal="true"
    >
      <!-- Cabeçalho TV -->
      <div class="flex justify-between items-center pb-6 border-b border-zinc-200">
        <div class="text-left">
          <span class="text-xs font-mono font-black text-emerald-700 tracking-widest uppercase block mb-1">
            TORRE TV — CHÃO DE FÁBRICA ISO
          </span>
          <h1 class="text-2xl md:text-3xl font-extrabold tracking-tighter text-zinc-900 uppercase text-left">
            MONITORAMENTO MULTIÓRDENS EM TEMPO REAL
          </h1>
        </div>

        <div class="flex items-center gap-4">
          <div
            :class="[
              'px-4 py-1.5 rounded-full border text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-2 shadow-xs',
              liveStatus === 'CONNECTED'
                ? 'bg-emerald-100/80 border-emerald-300 text-emerald-800'
                : 'bg-zinc-100 border-zinc-300 text-zinc-600'
            ]"
          >
            <Wifi v-if="liveStatus === 'CONNECTED'" :size="14" class="animate-pulse text-emerald-600" />
            <WifiOff v-else :size="14" />
            <span>{{ liveStatus === 'CONNECTED' ? 'SYNC: LIVE' : 'SYNC: OFF' }}</span>
          </div>

          <button
            @click="isTvMode = false"
            class="p-2.5 bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-800 rounded-xl cursor-pointer transition-all shadow-xs"
            type="button"
            aria-label="Sair do Modo TV"
          >
            <X :size="20" />
          </button>
        </div>
      </div>

      <!-- Conteúdo Central TV Multiórdens -->
      <main class="flex-1 my-6 overflow-y-auto space-y-8 pr-2">
        <div v-if="loading" class="flex flex-col items-center justify-center py-24 gap-4">
          <div class="w-10 h-10 border-4 border-zinc-200 border-t-emerald-600 rounded-full animate-spin"></div>
          <p class="text-zinc-500 font-mono text-xs uppercase tracking-widest">
            Sincronizando fluxo com servidor...
          </p>
        </div>

        <!-- Estado Vazio -->
        <div
          v-else-if="sortedOrdens.length === 0"
          class="flex flex-col items-center justify-center py-24 text-center border border-dashed border-zinc-300 bg-white/60 backdrop-blur-md rounded-3xl p-8 max-w-xl mx-auto shadow-sm"
        >
          <Layers :size="36" class="text-zinc-400 mb-3" />
          <h3 class="text-base font-bold text-zinc-800 uppercase tracking-tight">Nenhum Teste Ativo no Momento</h3>
          <p class="text-xs text-zinc-500 mt-2 font-mono leading-relaxed">
            Nenhum teste ativo no momento. Inicie uma nova Ordem de Teste para visualizar o fluxo em tempo real.
          </p>
        </div>

        <!-- Swimlanes por OP (Glassmorphism Claro) -->
        <div
          v-else
          v-for="ordem in sortedOrdens"
          :key="ordem.id"
          class="op-swimlane bg-white/70 backdrop-blur-md border border-zinc-200/60 rounded-3xl p-6 shadow-sm hover:shadow-md transition-shadow relative"
        >
          <!-- Header OP -->
          <div class="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-zinc-200/80">
            <div class="text-left">
              <span class="text-xs font-mono font-bold text-emerald-700 uppercase tracking-wider block">
                {{ ordem.codigoBarras }}
              </span>
              <h2 class="text-2xl md:text-3xl font-extrabold tracking-tighter text-zinc-900 uppercase text-left">
                {{ ordem.modelo?.nome || 'Modelo sem Nome' }}
              </h2>
            </div>

            <div class="flex items-center gap-2">
              <span v-if="ordem.possuiCaixaTeste" class="px-3 py-1 rounded-full bg-amber-100/80 border border-amber-300/60 text-amber-800 text-[10px] font-mono font-bold uppercase shadow-xs">
                Dual Track (Caixa Teste + Lote)
              </span>
              <span class="px-3 py-1 rounded-full bg-zinc-100 border border-zinc-300 text-[10px] font-mono font-bold text-zinc-700 uppercase shadow-xs">
                {{ ordem.status === 'AGUARDANDO_MODELAGEM' ? 'Aguardando Modelagem' : ordem.status }}
              </span>
            </div>
          </div>

          <!-- Trilhas Horizontais Paralelas -->
          <div v-if="ordem.status === 'AGUARDANDO_MODELAGEM'" class="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <div class="flex items-start gap-3 text-left">
              <AlertTriangle :size="20" class="mt-0.5 text-amber-600" />
              <div>
                <h3 class="font-bold text-amber-950">Aguardando configuração da Modelagem</h3>
                <p class="mt-1 text-sm text-amber-900">O PCP já criou esta ordem. A Modelagem precisa cadastrar as peças, definir Caixa Teste e salvar uma rota válida para {{ ordem.planta?.nome || 'a planta' }}.</p>
                <p v-if="ordem.modelo?.dataCorte" class="mt-2 text-xs font-semibold text-amber-800">Previsão de corte do modelo: {{ formatDateOnly(ordem.modelo.dataCorte) }}</p>
              </div>
            </div>
          </div>
          <div v-else class="space-y-6 relative">
            <!-- Trilha 1: Caixa Teste (Fast Track) -->
            <div v-if="ordem.possuiCaixaTeste" class="bg-amber-50/40 border border-amber-300/40 rounded-2xl p-5 relative">
              <div class="flex items-center gap-2 text-amber-800 text-xs font-mono font-bold uppercase tracking-wider mb-4">
                <Box :size="14" />
                <span>Trilha 1 — Caixa Teste (Fast Track)</span>
              </div>

              <!-- Curva SVG da Trilha CX -->
              <svg class="absolute inset-0 pointer-events-none w-full h-full">
                <path
                  v-if="ordem.svgPathCx"
                  :ref="el => setSvgLineRef(el, `cx-${ordem.id}`)"
                  :d="ordem.svgPathCx"
                  fill="none"
                  stroke="#fbbf24"
                  stroke-width="2"
                  stroke-dasharray="4 4"
                />
              </svg>

              <div class="flex flex-wrap gap-4 items-center relative z-10">
                <div
                  v-for="node in ordem.nodesCx"
                  :key="node.key"
                  :ref="el => setNodeRef(el, node.key)"
                  :class="[
                    'dynamic-node-card min-w-[170px] rounded-xl p-4 transition-all duration-300 relative group',
                    node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                      ? 'bg-zinc-100/50 border border-zinc-200 text-zinc-500 opacity-80 shadow-xs'
                      : 'bg-white border border-zinc-300 text-zinc-900 shadow-md ring-2 ring-amber-400/20'
                  ]"
                >
                  <!-- Olhinho Expansível de Auditoria -->
                  <button
                    @click="openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
                    class="absolute top-2.5 right-2.5 p-1 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                    title="Ver Detalhes de Auditoria"
                    type="button"
                  >
                    <Eye :size="14" />
                  </button>

                  <!-- Header do Nó com Status Visual -->
                  <div class="flex items-center justify-between gap-2 mb-1.5 pr-5">
                    <span
                      :class="[
                        'text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full',
                        node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                          ? 'bg-zinc-200/80 text-zinc-600'
                          : 'bg-amber-100 text-amber-800 font-extrabold'
                      ]"
                    >
                      Etapa {{ node.ordem }}
                    </span>

                    <span
                      v-if="node.status !== 'CONCLUIDO' && !node.dataSaida && getElapsedTimeInfo(node).isOverdue"
                      class="bg-red-600 text-white text-[10px] px-2.5 py-1 rounded font-black uppercase tracking-wider flex items-center gap-1 shadow-sm animate-pulse"
                    >
                      <AlertTriangle :size="12" class="text-white shrink-0" />
                      <span>ATRASADO</span>
                    </span>

                    <div v-else-if="node.status !== 'CONCLUIDO' && !node.dataSaida" class="relative flex h-2 w-2">
                      <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                      <span class="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                    </div>
                  </div>

                  <!-- Nome do Setor -->
                  <h4 class="text-xs font-extrabold text-zinc-900 uppercase tracking-tight text-left flex items-center justify-between gap-1">
                    <span>{{ node.nome }}</span>
                    <Check v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" :size="14" class="text-emerald-600 font-bold shrink-0" />
                  </h4>

                  <!-- Temporizador SLA / Duração Consolidada -->
                  <div class="mt-3 pt-2.5 border-t border-zinc-200/60 flex flex-col gap-1">
                    <div v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" class="text-[10px] font-mono text-zinc-500 font-medium space-y-1">
                      <div>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</div>
                      <div>{{ formatTimestampFormatado(node.dataSaida, 'Saída') }}</div>
                      <div class="font-bold text-zinc-700 pt-0.5 border-t border-zinc-200/40">
                        {{ formatPermanencia(node.tempoPermanenciaMin) }}
                      </div>
                    </div>

                    <div v-else class="flex flex-col gap-1">
                      <div class="flex items-center justify-between gap-1 text-[11px]">
                        <span class="text-zinc-500 font-mono text-[10px]">Tempo Ativo:</span>
                        <div
                          :class="[
                            'font-mono font-extrabold flex items-center gap-1',
                            getElapsedTimeInfo(node).isOverdue
                              ? 'text-red-600 font-black animate-pulse'
                              : 'text-amber-700'
                          ]"
                        >
                          <AlertTriangle v-if="getElapsedTimeInfo(node).isOverdue" :size="12" class="text-red-600 shrink-0" />
                          <Clock v-else :size="12" class="text-amber-600 shrink-0" />
                          <span>{{ getElapsedTimeInfo(node).text }}</span>
                        </div>
                      </div>

                      <div v-if="node.slaAlvoMin" class="text-[9px] font-mono text-zinc-400 flex justify-between">
                        <span>Prazo Limite:</span>
                        <span class="font-bold text-zinc-600">{{ formatPrazoSetor(node.slaAlvoMin) }}</span>
                      </div>

                      <div class="text-[10px] font-mono text-zinc-500 flex justify-between mt-1 pt-1 border-t border-zinc-100">
                        <span>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Trilha 2: Lote Principal -->
            <div class="bg-emerald-50/40 border border-emerald-300/40 rounded-2xl p-5 relative">
              <div class="flex items-center gap-2 text-emerald-800 text-xs font-mono font-bold uppercase tracking-wider mb-4">
                <PackageCheck :size="14" />
                <span>Trilha {{ ordem.possuiCaixaTeste ? '2' : '1' }} — Lote Principal</span>
              </div>

              <!-- Curva SVG da Trilha LP -->
              <svg class="absolute inset-0 pointer-events-none w-full h-full">
                <path
                  v-if="ordem.svgPathLp"
                  :ref="el => setSvgLineRef(el, `lp-${ordem.id}`)"
                  :d="ordem.svgPathLp"
                  fill="none"
                  stroke="#34d399"
                  stroke-width="2"
                  stroke-dasharray="4 4"
                />
              </svg>

              <div class="flex flex-wrap gap-4 items-center relative z-10">
                <div
                  v-for="node in ordem.nodesLp"
                  :key="node.key"
                  :ref="el => setNodeRef(el, node.key)"
                  :class="[
                    'dynamic-node-card min-w-[170px] rounded-xl p-4 transition-all duration-300 relative group',
                    node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                      ? 'bg-zinc-100/50 border border-zinc-200 text-zinc-500 opacity-80 shadow-xs'
                      : 'bg-white border border-zinc-300 text-zinc-900 shadow-md ring-2 ring-emerald-400/20'
                  ]"
                >
                  <!-- Olhinho Expansível de Auditoria -->
                  <button
                    @click="openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
                    class="absolute top-2.5 right-2.5 p-1 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                    title="Ver Detalhes de Auditoria"
                    type="button"
                  >
                    <Eye :size="14" />
                  </button>

                  <!-- Header do Nó com Status Visual -->
                  <div class="flex items-center justify-between gap-2 mb-1.5 pr-5">
                    <span
                      :class="[
                        'text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full',
                        node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                          ? 'bg-zinc-200/80 text-zinc-600'
                          : 'bg-emerald-100 text-emerald-800 font-extrabold'
                      ]"
                    >
                      Etapa {{ node.ordem }}
                    </span>

                    <span
                      v-if="node.status !== 'CONCLUIDO' && !node.dataSaida && getElapsedTimeInfo(node).isOverdue"
                      class="bg-red-600 text-white text-[10px] px-2.5 py-1 rounded font-black uppercase tracking-wider flex items-center gap-1 shadow-sm animate-pulse"
                    >
                      <AlertTriangle :size="12" class="text-white shrink-0" />
                      <span>ATRASADO</span>
                    </span>

                    <div v-else-if="node.status !== 'CONCLUIDO' && !node.dataSaida" class="relative flex h-2 w-2">
                      <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </div>
                  </div>

                  <!-- Nome do Setor -->
                  <h4 class="text-xs font-extrabold text-zinc-900 uppercase tracking-tight text-left flex items-center justify-between gap-1">
                    <span>{{ node.nome }}</span>
                    <Check v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" :size="14" class="text-emerald-600 font-bold shrink-0" />
                  </h4>

                  <!-- Temporizador SLA / Duração Consolidada -->
                  <div class="mt-3 pt-2.5 border-t border-zinc-200/60 flex flex-col gap-1">
                    <div v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" class="text-[10px] font-mono text-zinc-500 font-medium space-y-1">
                      <div>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</div>
                      <div>{{ formatTimestampFormatado(node.dataSaida, 'Saída') }}</div>
                      <div class="font-bold text-zinc-700 pt-0.5 border-t border-zinc-200/40">
                        {{ formatPermanencia(node.tempoPermanenciaMin) }}
                      </div>
                    </div>

                    <div v-else class="flex flex-col gap-1">
                      <div class="flex items-center justify-between gap-1 text-[11px]">
                        <span class="text-zinc-500 font-mono text-[10px]">Tempo Ativo:</span>
                        <div
                          :class="[
                            'font-mono font-extrabold flex items-center gap-1',
                            getElapsedTimeInfo(node).isOverdue
                              ? 'text-red-600 font-black animate-pulse'
                              : 'text-emerald-700'
                          ]"
                        >
                          <AlertTriangle v-if="getElapsedTimeInfo(node).isOverdue" :size="12" class="text-red-600 shrink-0" />
                          <Clock v-else :size="12" class="text-emerald-600 shrink-0" />
                          <span>{{ getElapsedTimeInfo(node).text }}</span>
                        </div>
                      </div>

                      <div v-if="node.slaAlvoMin" class="text-[9px] font-mono text-zinc-400 flex justify-between">
                        <span>Prazo Limite:</span>
                        <span class="font-bold text-zinc-600">{{ formatPrazoSetor(node.slaAlvoMin) }}</span>
                      </div>

                      <div class="text-[10px] font-mono text-zinc-500 flex justify-between mt-1 pt-1 border-t border-zinc-100">
                        <span>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <!-- Rodapé TV -->
      <div class="pt-4 border-t border-zinc-200 flex justify-between items-center text-xs font-mono text-zinc-500">
        <span>SISTEMA ERP MODELAGEM V5.1 — PAINEL TV CHÃO DE FÁBRICA</span>
        <span>{{ now.toLocaleDateString() }} — {{ now.toLocaleTimeString() }}</span>
      </div>
    </div>

    <!-- MODO PADRÃO (DASHBOARD LIGHT MODE) -->
    <div v-else class="mx-auto w-full max-w-[1780px] space-y-5 px-4 py-4 sm:px-6 sm:py-5">
      <!-- Header Claro -->
      <header class="flex flex-col gap-5 border-b border-zinc-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex min-w-0 items-center gap-3">
          <button
            @click="router.back()"
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 shadow-sm transition-colors hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
            type="button"
            aria-label="Voltar"
            title="Voltar"
          >
            <ArrowLeft :size="18" />
          </button>
          <div class="min-w-0">
            <h1 class="text-2xl font-bold tracking-tight text-zinc-900">
              Rastreamento de Produção
            </h1>
            <p class="mt-0.5 text-sm text-zinc-500">
              Monitoramento Chão de Fábrica ISO 9001
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2 self-end sm:self-auto">
          <button
            @click="isTvMode = true"
            class="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-mono font-bold uppercase tracking-wider rounded-xl transition-all flex items-center gap-2 cursor-pointer shadow-xs"
            type="button"
          >
            <Maximize :size="14" /> Modo TV Fullscreen
          </button>

          <button
            @click="fetchOrdensEPosicoes"
            class="p-2 bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-700 rounded-xl transition-colors cursor-pointer shadow-xs"
            title="Recarregar"
            type="button"
          >
            <RotateCcw :size="16" />
          </button>
        </div>
      </header>

      <!-- Painel Principal de Raias -->
      <main class="space-y-8">
        <div v-if="loading" class="flex flex-col items-center justify-center py-20 gap-4">
          <div class="w-10 h-10 border-4 border-zinc-200 border-t-emerald-600 rounded-full animate-spin"></div>
          <p class="text-zinc-500 font-mono text-xs uppercase tracking-widest">Carregando raias de produção...</p>
        </div>

        <div
          v-else-if="sortedOrdens.length === 0"
          class="p-12 border border-dashed border-zinc-300 bg-white/60 backdrop-blur-md rounded-3xl text-center max-w-xl mx-auto shadow-sm"
        >
          <Layers :size="36" class="text-zinc-400 mx-auto mb-3" />
          <h3 class="text-base font-bold text-zinc-800 uppercase tracking-tight">Nenhum Teste Ativo no Momento</h3>
          <p class="text-xs text-zinc-500 mt-2 font-mono">
            Nenhum teste ativo no momento. Inicie uma nova Ordem de Teste para visualizar o fluxo em tempo real.
          </p>
        </div>

        <!-- Raias das OPs -->
        <div v-else class="space-y-6">
          <div
            v-for="ordem in sortedOrdens"
            :key="ordem.id"
            class="bg-white/70 backdrop-blur-md border border-zinc-200/60 rounded-3xl p-6 shadow-sm hover:shadow-md transition-shadow relative"
          >
            <!-- Identificador OP -->
            <div class="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-zinc-200/80">
              <div class="text-left">
                <span class="text-xs font-mono font-bold text-emerald-700 uppercase tracking-wider block">
                  {{ ordem.codigoBarras }}
                </span>
                <h2 class="text-2xl md:text-3xl font-extrabold tracking-tighter text-zinc-900 uppercase text-left">
                  {{ ordem.modelo?.nome || 'Modelo sem Nome' }}
                </h2>
              </div>

              <div class="flex items-center gap-2">
                <span v-if="ordem.possuiCaixaTeste" class="px-3 py-1 rounded-full bg-amber-100/80 border border-amber-300/60 text-amber-800 text-[10px] font-mono font-bold uppercase shadow-xs">
                  Dual Track (Caixa Teste + Lote)
                </span>
                <span class="px-3 py-1 rounded-full bg-zinc-100 border border-zinc-300 text-[10px] font-mono font-bold text-zinc-700 uppercase shadow-xs">
                  {{ ordem.status === 'AGUARDANDO_MODELAGEM' ? 'Aguardando Modelagem' : ordem.status }}
                </span>
              </div>
            </div>

            <!-- Trilhas e Nós que Surgem sob Bipagem -->
            <div v-if="ordem.status === 'AGUARDANDO_MODELAGEM'" class="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <div class="flex items-start gap-3 text-left">
                <AlertTriangle :size="22" class="mt-0.5 text-amber-600" />
                <div>
                  <h3 class="text-lg font-bold text-amber-950">Teste anunciado — aguardando Modelagem</h3>
                  <p class="mt-1 text-sm text-amber-900">A produção ainda não começou. A Modelagem está pendente de cadastrar as peças, decidir sobre Caixa Teste e gravar a rota desta planta.</p>
                  <p v-if="ordem.modelo?.dataCorte" class="mt-2 text-xs font-semibold text-amber-800">Previsão de corte: {{ formatDateOnly(ordem.modelo.dataCorte) }}</p>
                </div>
              </div>
            </div>
            <div v-else class="space-y-6 relative">
              <!-- Trilha Superior: Caixa Teste -->
              <div v-if="ordem.possuiCaixaTeste" class="bg-amber-50/40 border border-amber-300/40 rounded-2xl p-5 relative">
                <div class="flex items-center gap-2 text-amber-800 text-xs font-mono font-bold uppercase tracking-wider mb-4">
                  <Box :size="14" />
                  <span>Trilha 1 — Caixa Teste (Fast Track)</span>
                </div>

                <!-- SVG Curve -->
                <svg class="absolute inset-0 pointer-events-none w-full h-full">
                  <path
                    v-if="ordem.svgPathCx"
                    :ref="el => setSvgLineRef(el, `cx-main-${ordem.id}`)"
                    :d="ordem.svgPathCx"
                    fill="none"
                    stroke="#fbbf24"
                    stroke-width="2"
                    stroke-dasharray="4 4"
                  />
                </svg>

                <div class="flex flex-wrap gap-4 items-center relative z-10">
                  <div
                    v-for="node in ordem.nodesCx"
                    :key="node.key"
                    :ref="el => setNodeRef(el, node.key)"
                    :class="[
                      'dynamic-node-card min-w-[170px] rounded-xl p-4 transition-all duration-300 relative group',
                      node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                        ? 'bg-zinc-100/50 border border-zinc-200 text-zinc-500 opacity-80 shadow-xs'
                        : 'bg-white border border-zinc-300 text-zinc-900 shadow-md ring-2 ring-amber-400/20'
                    ]"
                  >
                    <!-- Olhinho Expansível de Auditoria -->
                    <button
                      @click="openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
                      class="absolute top-2.5 right-2.5 p-1 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                      title="Ver Detalhes de Auditoria"
                      type="button"
                    >
                      <Eye :size="14" />
                    </button>

                    <!-- Header do Nó com Status Visual -->
                    <div class="flex items-center justify-between gap-2 mb-1.5 pr-5">
                      <span
                        :class="[
                          'text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full',
                          node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                            ? 'bg-zinc-200/80 text-zinc-600'
                            : 'bg-amber-100 text-amber-800 font-extrabold'
                        ]"
                      >
                        Etapa {{ node.ordem }}
                      </span>

                      <span
                        v-if="node.status !== 'CONCLUIDO' && !node.dataSaida && getElapsedTimeInfo(node).isOverdue"
                        class="bg-red-600 text-white text-[10px] px-2.5 py-1 rounded font-black uppercase tracking-wider flex items-center gap-1 shadow-sm animate-pulse"
                      >
                        <AlertTriangle :size="12" class="text-white shrink-0" />
                        <span>ATRASADO</span>
                      </span>

                      <div v-else-if="node.status !== 'CONCLUIDO' && !node.dataSaida" class="relative flex h-2 w-2">
                        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span class="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                      </div>
                    </div>

                    <!-- Nome do Setor -->
                    <h4 class="text-xs font-extrabold text-zinc-900 uppercase tracking-tight text-left flex items-center justify-between gap-1">
                      <span>{{ node.nome }}</span>
                      <Check v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" :size="14" class="text-emerald-600 font-bold shrink-0" />
                    </h4>

                    <!-- Temporizador SLA / Duração Consolidada -->
                    <div class="mt-3 pt-2.5 border-t border-zinc-200/60 flex flex-col gap-1">
                      <div v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" class="text-[10px] font-mono text-zinc-500 font-medium space-y-1">
                        <div>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</div>
                        <div>{{ formatTimestampFormatado(node.dataSaida, 'Saída') }}</div>
                        <div class="font-bold text-zinc-700 pt-0.5 border-t border-zinc-200/40">
                          {{ formatPermanencia(node.tempoPermanenciaMin) }}
                        </div>
                      </div>

                      <div v-else class="flex flex-col gap-1">
                        <div class="flex items-center justify-between gap-1 text-[11px]">
                          <span class="text-zinc-500 font-mono text-[10px]">Tempo Ativo:</span>
                          <div
                            :class="[
                              'font-mono font-extrabold flex items-center gap-1',
                              getElapsedTimeInfo(node).isOverdue
                                ? 'text-red-600 font-black animate-pulse'
                                : 'text-amber-700'
                            ]"
                          >
                            <AlertTriangle v-if="getElapsedTimeInfo(node).isOverdue" :size="12" class="text-red-600 shrink-0" />
                            <Clock v-else :size="12" class="text-amber-600 shrink-0" />
                            <span>{{ getElapsedTimeInfo(node).text }}</span>
                          </div>
                        </div>

                        <div v-if="node.slaAlvoMin" class="text-[9px] font-mono text-zinc-400 flex justify-between">
                          <span>Prazo Limite:</span>
                          <span class="font-bold text-zinc-600">{{ formatPrazoSetor(node.slaAlvoMin) }}</span>
                        </div>

                        <div class="text-[10px] font-mono text-zinc-500 flex justify-between mt-1 pt-1 border-t border-zinc-100">
                          <span>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Trilha 2: Lote Principal -->
              <div class="bg-emerald-50/40 border border-emerald-300/40 rounded-2xl p-5 relative">
                <div class="flex items-center gap-2 text-emerald-800 text-xs font-mono font-bold uppercase tracking-wider mb-4">
                  <PackageCheck :size="14" />
                  <span>Trilha {{ ordem.possuiCaixaTeste ? '2' : '1' }} — Lote Principal</span>
                </div>

                <!-- SVG Curve -->
                <svg class="absolute inset-0 pointer-events-none w-full h-full">
                  <path
                    v-if="ordem.svgPathLp"
                    :ref="el => setSvgLineRef(el, `lp-main-${ordem.id}`)"
                    :d="ordem.svgPathLp"
                    fill="none"
                    stroke="#34d399"
                    stroke-width="2"
                    stroke-dasharray="4 4"
                  />
                </svg>

                <div class="flex flex-wrap gap-4 items-center relative z-10">
                  <div
                    v-for="node in ordem.nodesLp"
                    :key="node.key"
                    :ref="el => setNodeRef(el, node.key)"
                    :class="[
                      'dynamic-node-card min-w-[170px] rounded-xl p-4 transition-all duration-300 relative group',
                      node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                        ? 'bg-zinc-100/50 border border-zinc-200 text-zinc-500 opacity-80 shadow-xs'
                        : 'bg-white border border-zinc-300 text-zinc-900 shadow-md ring-2 ring-emerald-400/20'
                    ]"
                  >
                    <!-- Olhinho Expansível de Auditoria -->
                    <button
                      @click="openAuditDrawer(node, ordem.codigoBarras, ordem.modelo?.nome || 'Modelo')"
                      class="absolute top-2.5 right-2.5 p-1 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                      title="Ver Detalhes de Auditoria"
                      type="button"
                    >
                      <Eye :size="14" />
                    </button>

                    <!-- Header do Nó com Status Visual -->
                    <div class="flex items-center justify-between gap-2 mb-1.5 pr-5">
                      <span
                        :class="[
                          'text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full',
                          node.status === 'CONCLUIDO' || Boolean(node.dataSaida)
                            ? 'bg-zinc-200/80 text-zinc-600'
                            : 'bg-emerald-100 text-emerald-800 font-extrabold'
                        ]"
                      >
                        Etapa {{ node.ordem }}
                      </span>

                      <span
                        v-if="node.status !== 'CONCLUIDO' && !node.dataSaida && getElapsedTimeInfo(node).isOverdue"
                        class="bg-red-600 text-white text-[10px] px-2.5 py-1 rounded font-black uppercase tracking-wider flex items-center gap-1 shadow-sm animate-pulse"
                      >
                        <AlertTriangle :size="12" class="text-white shrink-0" />
                        <span>ATRASADO</span>
                      </span>

                      <div v-else-if="node.status !== 'CONCLUIDO' && !node.dataSaida" class="relative flex h-2 w-2">
                        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                      </div>
                    </div>

                    <!-- Nome do Setor -->
                    <h4 class="text-xs font-extrabold text-zinc-900 uppercase tracking-tight text-left flex items-center justify-between gap-1">
                      <span>{{ node.nome }}</span>
                      <Check v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" :size="14" class="text-emerald-600 font-bold shrink-0" />
                    </h4>

                    <!-- Temporizador SLA / Duração Consolidada -->
                    <div class="mt-3 pt-2.5 border-t border-zinc-200/60 flex flex-col gap-1">
                      <div v-if="node.status === 'CONCLUIDO' || Boolean(node.dataSaida)" class="text-[10px] font-mono text-zinc-500 font-medium space-y-1">
                        <div>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</div>
                        <div>{{ formatTimestampFormatado(node.dataSaida, 'Saída') }}</div>
                        <div class="font-bold text-zinc-700 pt-0.5 border-t border-zinc-200/40">
                          {{ formatPermanencia(node.tempoPermanenciaMin) }}
                        </div>
                      </div>

                      <div v-else class="flex flex-col gap-1">
                        <div class="flex items-center justify-between gap-1 text-[11px]">
                          <span class="text-zinc-500 font-mono text-[10px]">Tempo Ativo:</span>
                          <div
                            :class="[
                              'font-mono font-extrabold flex items-center gap-1',
                              getElapsedTimeInfo(node).isOverdue
                                ? 'text-red-600 font-black animate-pulse'
                                : 'text-emerald-700'
                            ]"
                          >
                            <AlertTriangle v-if="getElapsedTimeInfo(node).isOverdue" :size="12" class="text-red-600 shrink-0" />
                            <Clock v-else :size="12" class="text-emerald-600 shrink-0" />
                            <span>{{ getElapsedTimeInfo(node).text }}</span>
                          </div>
                        </div>

                        <div v-if="node.slaAlvoMin" class="text-[9px] font-mono text-zinc-400 flex justify-between">
                          <span>Prazo Limite:</span>
                          <span class="font-bold text-zinc-600">{{ formatPrazoSetor(node.slaAlvoMin) }}</span>
                        </div>

                        <div class="text-[10px] font-mono text-zinc-500 flex justify-between mt-1 pt-1 border-t border-zinc-100">
                          <span>{{ formatTimestampFormatado(node.dataEntrada, 'Entrada') }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.font-sf-rounded {
  font-family: 'Nunito', 'Geist', 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
</style>
