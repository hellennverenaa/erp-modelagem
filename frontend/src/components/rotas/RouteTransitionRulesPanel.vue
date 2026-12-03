<script setup lang="ts">
import draggable from 'vuedraggable'
import {
  Flame,
  GripVertical,
  Layers,
  Scissors,
  Settings2,
  ToggleLeft,
  ToggleRight,
  Wrench,
} from '@lucide/vue'
import {
  getBlockBg,
  getBlockBorder,
  type MaquinaCorteAtivaItem,
  type RouteBlock,
} from '../../composables/useRouteBuilder'

defineProps<{
  floatingAvailable: RouteBlock[]
  toggleCorteDublagem: boolean
  toggleApoio: boolean
  toggleSerigrafia: boolean
  toggleVulcanizado: boolean
  maquinasAtivasLista: MaquinaCorteAtivaItem[]
}>()

const emit = defineEmits<{
  'update:toggleCorteDublagem': [value: boolean]
  'update:toggleApoio': [value: boolean]
  'update:toggleSerigrafia': [value: boolean]
  'update:toggleVulcanizado': [value: boolean]
  'drag-start': []
  'drag-end': []
}>()
</script>

<template>
  <aside class="rb-sidebar">
    <!-- Area 1: Available Sectors (Estoque) -->
    <section class="sidebar-section">
      <h2 class="sidebar-section-title">
        <GripVertical :size="14" aria-hidden="true" />
        Setores Disponíveis
      </h2>
      <p class="sidebar-hint">
        Arraste os blocos abaixo para qualquer uma das dropzones destacadas na Linha do Tempo.
      </p>

      <draggable
        :list="floatingAvailable"
        group="sectors"
        item-key="id"
        handle=".drag-handle"
        ghost-class="drag-ghost"
        drag-class="drag-active"
        class="palette-list"
        :class="{ 'palette-list--empty': floatingAvailable.length === 0 }"
        @start="emit('drag-start')"
        @end="emit('drag-end')"
      >
        <template #item="{ element }">
          <div
            class="palette-block"
            :style="{ borderColor: getBlockBorder(element), background: getBlockBg(element) }"
          >
            <span class="drag-handle" title="Arraste para a rota">
              <GripVertical :size="16" class="drag-handle-icon" aria-hidden="true" />
            </span>
            <component
              :is="element.icon"
              :size="18"
              class="block-icon"
              :style="{ color: element.color }"
              aria-hidden="true"
            />
            <div class="block-meta">
              <span class="block-label">{{ element.label }}</span>
              <span class="block-desc">{{ element.description }}</span>
            </div>
          </div>
        </template>
        <template #footer>
          <div v-if="floatingAvailable.length === 0" class="palette-empty-msg">
            <span>Nenhum setor disponível no estoque</span>
          </div>
        </template>
      </draggable>
    </section>

    <!-- Conditionals Toggles -->
    <section class="sidebar-section">
      <h2 class="sidebar-section-title">
        <Settings2 :size="14" aria-hidden="true" />
        Setores Condicionais
      </h2>

      <div class="toggle-card">
        <div class="toggle-info">
          <Layers :size="16" style="color: #0284c7" aria-hidden="true" />
          <div>
            <span class="toggle-label">Corte Dublagem</span>
            <span class="toggle-desc">Antes das máquinas de corte</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleCorteDublagem }"
          type="button"
          :aria-pressed="toggleCorteDublagem"
          aria-label="Ativar Corte Dublagem"
          @click="emit('update:toggleCorteDublagem', !toggleCorteDublagem)"
        >
          <ToggleRight v-if="toggleCorteDublagem" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>

      <div class="toggle-card">
        <div class="toggle-info">
          <Wrench :size="16" style="color: #0f172a" aria-hidden="true" />
          <div>
            <span class="toggle-label">Apoio</span>
            <span class="toggle-desc">Suporte ao corte (PREN/FUSE)</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleApoio }"
          type="button"
          :aria-pressed="toggleApoio"
          aria-label="Ativar Apoio"
          @click="emit('update:toggleApoio', !toggleApoio)"
        >
          <ToggleRight v-if="toggleApoio" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>

      <div class="toggle-card">
        <div class="toggle-info">
          <Flame :size="16" style="color: #dc2626" aria-hidden="true" />
          <div>
            <span class="toggle-label">Serigrafia</span>
            <span class="toggle-desc">Após Corte Automático</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleSerigrafia }"
          type="button"
          :aria-pressed="toggleSerigrafia"
          aria-label="Ativar Serigrafia"
          @click="emit('update:toggleSerigrafia', !toggleSerigrafia)"
        >
          <ToggleRight v-if="toggleSerigrafia" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>

      <div class="toggle-card">
        <div class="toggle-info">
          <Flame :size="16" style="color: #ea580c" aria-hidden="true" />
          <div>
            <span class="toggle-label">Vulcanizado</span>
            <span class="toggle-desc">Paralelo com Montagem</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleVulcanizado }"
          type="button"
          :aria-pressed="toggleVulcanizado"
          aria-label="Ativar Vulcanizado"
          @click="emit('update:toggleVulcanizado', !toggleVulcanizado)"
        >
          <ToggleRight v-if="toggleVulcanizado" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>
    </section>

    <!-- Máquinas de Corte Ativas (informativo) -->
    <section class="sidebar-section">
      <h2 class="sidebar-section-title">
        <Scissors :size="14" aria-hidden="true" />
        Máquinas do Corte
      </h2>
      <p class="sidebar-hint">
        Sub-setores ativos automaticamente pelas peças vinculadas ao modelo.
      </p>

      <ul
        v-if="maquinasAtivasLista.length > 0"
        class="flex flex-col gap-1.5 m-0 p-0 list-none"
        aria-label="Máquinas de corte ativas pelas peças do modelo"
      >
        <li
          v-for="maquina in maquinasAtivasLista"
          :key="maquina.tipoValor"
          class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50/80 text-xs"
        >
          <span class="flex items-center gap-2 font-semibold text-slate-800">
            <Scissors :size="13" class="text-slate-500 shrink-0" aria-hidden="true" />
            Corte {{ maquina.label }}
          </span>
          <span
            v-if="maquina.pecasCount > 0"
            class="text-[11px] font-medium text-slate-600 tabular-nums"
          >
            {{ maquina.pecasCount }} {{ maquina.pecasCount === 1 ? 'peça' : 'peças' }}
          </span>
          <span v-else class="text-[11px] font-medium text-slate-500">Ativo</span>
        </li>
      </ul>
      <p v-else class="text-xs text-slate-400 m-0 py-1">
        Nenhuma máquina ativa pelas peças do modelo.
      </p>
    </section>
  </aside>
</template>
