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
  type RouteBlock,
} from '../../composables/useRouteBuilder'

defineProps<{
  floatingAvailable: RouteBlock[]
  toggleCorteDublagem: boolean
  toggleApoio: boolean
  toggleSerigrafia: boolean
  toggleVulcanizado: boolean
  toggleCorteCN: boolean
  toggleCorteCouro: boolean
  toggleCorteLaser: boolean
  maquinasAtivas: {
    ponte: boolean
    lectra: boolean
    atom: boolean
    cn: boolean
    couro: boolean
    laser: boolean
  }
}>()

const emit = defineEmits<{
  'update:toggleCorteDublagem': [value: boolean]
  'update:toggleApoio': [value: boolean]
  'update:toggleSerigrafia': [value: boolean]
  'update:toggleVulcanizado': [value: boolean]
  'update:toggleCorteCN': [value: boolean]
  'update:toggleCorteCouro': [value: boolean]
  'update:toggleCorteLaser': [value: boolean]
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

    <!-- Máquinas de Corte Opcionais -->
    <section class="sidebar-section">
      <h2 class="sidebar-section-title">
        <Scissors :size="14" aria-hidden="true" />
        Máquinas do Corte
      </h2>
      <p class="sidebar-hint">
        Os sub-setores são definidos pelos vínculos das peças do modelo.
      </p>

      <div class="toggle-card">
        <div class="toggle-info">
          <Scissors :size="16" style="color: #0f172a" aria-hidden="true" />
          <div>
            <span class="toggle-label">Corte Atom</span>
            <span class="toggle-desc">{{
              maquinasAtivas.atom
                ? 'Há peças vinculadas a Atom'
                : 'Nenhuma peça vinculada a Atom'
            }}</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': maquinasAtivas.atom }"
          type="button"
          disabled
          aria-label="Corte Atom definido pelas peças"
        >
          <ToggleRight v-if="maquinasAtivas.atom" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>

      <div class="toggle-card">
        <div class="toggle-info">
          <Scissors :size="16" style="color: #0f172a" aria-hidden="true" />
          <div>
            <span class="toggle-label">Corte CN</span>
            <span class="toggle-desc">Máquina de Corte Numérico</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleCorteCN }"
          type="button"
          :aria-pressed="toggleCorteCN"
          aria-label="Ativar Corte CN"
          disabled
          @click="emit('update:toggleCorteCN', !toggleCorteCN)"
        >
          <ToggleRight v-if="toggleCorteCN" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>

      <div class="toggle-card">
        <div class="toggle-info">
          <Scissors :size="16" style="color: #0f172a" aria-hidden="true" />
          <div>
            <span class="toggle-label">Corte Couro</span>
            <span class="toggle-desc">Corte manual para couro</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleCorteCouro }"
          type="button"
          :aria-pressed="toggleCorteCouro"
          aria-label="Ativar Corte Couro"
          disabled
          @click="emit('update:toggleCorteCouro', !toggleCorteCouro)"
        >
          <ToggleRight v-if="toggleCorteCouro" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>

      <div class="toggle-card">
        <div class="toggle-info">
          <Scissors :size="16" style="color: #0f172a" aria-hidden="true" />
          <div>
            <span class="toggle-label">Corte Laser</span>
            <span class="toggle-desc">Máquina de Corte a Laser</span>
          </div>
        </div>
        <button
          class="toggle-btn"
          :class="{ 'toggle-btn--on': toggleCorteLaser }"
          type="button"
          :aria-pressed="toggleCorteLaser"
          aria-label="Ativar Corte Laser"
          disabled
          @click="emit('update:toggleCorteLaser', !toggleCorteLaser)"
        >
          <ToggleRight v-if="toggleCorteLaser" :size="32" class="t-icon-on" />
          <ToggleLeft v-else :size="32" class="t-icon-off" />
        </button>
      </div>
    </section>
  </aside>
</template>
