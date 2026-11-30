<script setup lang="ts">
import {
  AlertTriangle,
  CheckCheck,
  ListOrdered,
  Loader2,
  RotateCcw,
  Save,
} from '@lucide/vue'
import {
  useRouteBuilder,
  type AutoEnableMaquinas,
  type RotaSalvaPayload,
} from '../composables/useRouteBuilder'
import RouteTransitionRulesPanel from './rotas/RouteTransitionRulesPanel.vue'
import RouteTimelinePreview from './rotas/RouteTimelinePreview.vue'

const props = defineProps<{
  modeloId?: string
  isWizardMode?: boolean
  plantaId?: string
  autoEnableMaquinas?: AutoEnableMaquinas
}>()

const emit = defineEmits<{
  (e: 'rota-salva', payload: RotaSalvaPayload): void
}>()

const {
  podeSalvarRota,
  plantas,
  selectedPlantaId,
  plantaEfetivaId,
  plantaSelecionadaNome,
  floatingAvailable,
  zoneAntesApoio,
  zoneJuntoApoio,
  zoneEntreApoioCostura,
  zoneJuntoCostura,
  zoneEntreCosturaMontagem,
  zoneJuntoMontagem,
  zonePosMontagem,
  toggleSerigrafia,
  toggleVulcanizado,
  toggleCorteCN,
  toggleCorteCouro,
  toggleCorteLaser,
  fixedStartDescription,
  maquinasAtivas,
  selectedModeloId,
  modelos,
  loadingModelos,
  activeModeloId,
  isDragging,
  toastMsg,
  toastType,
  showToastBanner,
  saveSuccess,
  fullTimeline,
  getSlaConfigForBlock,
  updateSlaValor,
  updateSlaUnidade,
  aoAdicionarItem,
  removerSetor,
  resetarRota,
  resetDraft,
  salvarRota,
} = useRouteBuilder(props, (payload) => emit('rota-salva', payload))

defineExpose({
  salvarRota,
  resetDraft,
})
</script>

<template>
  <div class="rb-root">
    <!-- ══ TOAST NOTIFICATION ═══════════════════════════════════════════ -->
    <Transition name="toast-slide">
      <div v-if="showToastBanner" class="rb-toast" :class="`rb-toast--${toastType}`" role="alert">
        <AlertTriangle v-if="toastType === 'error'" :size="18" class="toast-icon" aria-hidden="true" />
        <CheckCheck v-else :size="18" class="toast-icon" aria-hidden="true" />
        <span class="toast-text">{{ toastMsg }}</span>
      </div>
    </Transition>

    <!-- ══ PAGE HEADER ══════════════════════════════════════════════════ -->
    <header v-if="!isWizardMode" class="rb-header">
      <div class="rb-header-left">
        <div class="rb-header-icon" aria-hidden="true">
          <ListOrdered :size="20" />
        </div>
        <div>
          <h1 class="rb-title">Construtor de Rota de Modelo</h1>
          <p class="rb-subtitle">
            Defina a sequência produtiva arrastando os setores flutuantes e ativando os condicionais.
          </p>
        </div>
      </div>
      <div class="rb-header-actions">
        <button
          v-if="podeSalvarRota"
          class="btn-reset"
          type="button"
          title="Redefinir Rota"
          @click="resetarRota()"
        >
          <RotateCcw :size="16" aria-hidden="true" />
          <span>Redefinir</span>
        </button>
        <button
          v-if="podeSalvarRota"
          class="btn-save"
          :class="{ 'btn-save--success': saveSuccess }"
          type="button"
          @click="salvarRota"
        >
          <Save :size="16" aria-hidden="true" />
          <span>{{ saveSuccess ? 'Rota Salva!' : 'Salvar Rota' }}</span>
        </button>
      </div>
    </header>

    <!-- Seleção do Modelo (Apenas quando fora do Wizard) -->
    <div
      v-if="!props.isWizardMode && !props.modeloId"
      class="rb-model-selector-card"
      style="
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 0.75rem;
        padding: 1.25rem;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        margin-bottom: 0.5rem;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
      "
    >
      <label for="modelo-select" class="field-label" style="font-weight: 800; color: #475569">
        Modelo de Referência *
      </label>
      <div style="display: flex; align-items: center; gap: 0.75rem">
        <select
          id="modelo-select"
          v-model="selectedModeloId"
          class="field-input"
          style="flex: 1; padding: 0.625rem 0.875rem"
          :disabled="loadingModelos"
        >
          <option value="">-- Selecione o Modelo para Carregar/Editar a Rota --</option>
          <option v-for="m in modelos" :key="m.id" :value="m.id">
            {{ m.nome }} (Código: {{ m.codigoProduto }})
          </option>
        </select>
        <span
          v-if="loadingModelos"
          style="
            display: flex;
            align-items: center;
            font-size: 0.75rem;
            color: #64748b;
            white-space: nowrap;
          "
        >
          <Loader2 class="animate-spin" :size="16" style="margin-right: 0.25rem" />
          Buscando...
        </span>
      </div>
      <label for="planta-select" class="field-label" style="font-weight: 800; color: #475569">
        Planta da Rota *
      </label>
      <select
        id="planta-select"
        v-model="selectedPlantaId"
        class="field-input"
        style="padding: 0.625rem 0.875rem"
      >
        <option value="">-- Selecione a planta --</option>
        <option v-for="planta in plantas" :key="planta.id" :value="planta.id">
          {{ planta.nome }}
        </option>
      </select>
    </div>

    <!-- ══ BLOCKED OVERLAY ══════════════════════════════════════════════ -->
    <div
      v-if="(!activeModeloId || !plantaEfetivaId) && !props.isWizardMode"
      class="rb-blocked-overlay"
      style="
        background: #f1f5f9;
        border: 1.5px dashed #cbd5e1;
        border-radius: 0.75rem;
        padding: 4rem;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        margin-top: 1rem;
      "
    >
      <AlertTriangle :size="32" style="color: #64748b" />
      <span style="font-size: 0.9375rem; font-weight: 700; color: #0f172a">
        Aguardando Seleção de Modelo
      </span>
      <span style="font-size: 0.8125rem; color: #64748b">
        Selecione o modelo e a planta para habilitar o Construtor de Rota de Produção.
      </span>
    </div>

    <!-- ══ MAIN LAYOUT: left panel + right timeline ═════════════════════ -->
    <div v-else class="rb-layout">
      <RouteTransitionRulesPanel
        :floating-available="floatingAvailable"
        v-model:toggle-serigrafia="toggleSerigrafia"
        v-model:toggle-vulcanizado="toggleVulcanizado"
        v-model:toggle-corte-c-n="toggleCorteCN"
        v-model:toggle-corte-couro="toggleCorteCouro"
        v-model:toggle-corte-laser="toggleCorteLaser"
        :maquinas-ativas="maquinasAtivas"
        @drag-start="isDragging = true"
        @drag-end="isDragging = false"
      />

      <RouteTimelinePreview
        :full-timeline="fullTimeline"
        :planta-selecionada-nome="plantaSelecionadaNome"
        :fixed-start-description="fixedStartDescription"
        :toggle-serigrafia="toggleSerigrafia"
        :toggle-vulcanizado="toggleVulcanizado"
        :is-dragging="isDragging"
        :maquinas-ativas="maquinasAtivas"
        :zone-antes-apoio="zoneAntesApoio"
        :zone-junto-apoio="zoneJuntoApoio"
        :zone-entre-apoio-costura="zoneEntreApoioCostura"
        :zone-junto-costura="zoneJuntoCostura"
        :zone-entre-costura-montagem="zoneEntreCosturaMontagem"
        :zone-junto-montagem="zoneJuntoMontagem"
        :zone-pos-montagem="zonePosMontagem"
        :get-sla-config-for-block="getSlaConfigForBlock"
        @drag-start="isDragging = true"
        @drag-end="isDragging = false"
        @add-item="aoAdicionarItem"
        @remove-sector="removerSetor"
        @update-sla-valor="updateSlaValor"
        @update-sla-unidade="updateSlaUnidade"
      />
    </div>
  </div>
</template>

<style>
.rb-root {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  width: 100%;
  min-width: 0;
  position: relative;
}

.rb-toast {
  position: fixed;
  bottom: 2rem;
  right: 2rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 1.25rem;
  border-radius: 0.75rem;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.1);
  z-index: 9999;
  max-width: 24rem;
  border-width: 1px;
  border-style: solid;
}

.rb-toast--success {
  background: #f0fdf4;
  border-color: #bbf7d0;
  color: #166534;
}

.rb-toast--error {
  background: #fef2f2;
  border-color: #fecaca;
  color: #b91c1c;
}

.toast-icon {
  flex-shrink: 0;
}

.toast-text {
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.4;
}

.toast-slide-enter-active,
.toast-slide-leave-active {
  transition: all 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}
.toast-slide-enter-from {
  opacity: 0;
  transform: translateY(20px) scale(0.95);
}
.toast-slide-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.98);
}

.rb-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.rb-header-left {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.rb-header-icon {
  width: 2.5rem;
  height: 2.5rem;
  background: linear-gradient(135deg, #0f172a, #1e40af);
  color: #ffffff;
  border-radius: 0.625rem;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(30, 64, 175, 0.2);
}

.rb-title {
  font-size: 1.375rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.03em;
  margin: 0 0 0.125rem;
}

.rb-subtitle {
  font-size: 0.8125rem;
  color: #475569;
  margin: 0;
}

.rb-header-actions {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}

.btn-reset {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.125rem;
  font-size: 0.8125rem;
  font-weight: 700;
  font-family: inherit;
  color: #475569;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.625rem;
  cursor: pointer;
  transition: all 0.15s;
}

.btn-reset:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #0f172a;
}

.btn-save {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.25rem;
  font-size: 0.875rem;
  font-weight: 700;
  font-family: inherit;
  color: #ffffff;
  background: linear-gradient(135deg, #0f172a, #1e40af);
  border: none;
  border-radius: 0.625rem;
  cursor: pointer;
  transition:
    opacity 0.15s,
    transform 0.1s cubic-bezier(0.32, 0.72, 0, 1),
    box-shadow 0.15s;
  will-change: transform;
}

.btn-save:hover {
  opacity: 0.9;
  box-shadow: 0 6px 20px rgba(30, 64, 175, 0.3);
  transform: translateY(-1px);
}
.btn-save:active {
  transform: scale(0.97);
}
.btn-save:focus-visible {
  outline: 3px solid #1e40af;
  outline-offset: 2px;
}
.btn-save--success {
  background: linear-gradient(135deg, #166534, #15803d) !important;
}

.rb-layout {
  display: grid;
  grid-template-columns: minmax(0, 20rem) minmax(0, 1fr);
  gap: 1.5rem;
  align-items: start;
  min-width: 0;
  width: 100%;
}

@media (max-width: 1024px) {
  .rb-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (min-width: 1920px) {
  .rb-layout {
    grid-template-columns: minmax(0, 24rem) minmax(0, 1fr);
    gap: 2rem;
  }
  .rb-title {
    font-size: 1.75rem;
  }
}

@media (min-width: 2560px) {
  .rb-layout {
    grid-template-columns: minmax(0, 30rem) minmax(0, 1fr);
    gap: 2.5rem;
  }
  .rb-title {
    font-size: 2.25rem;
  }
}

.rb-sidebar {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  position: sticky;
  top: 1.5rem;
  min-width: 0;
}

.sidebar-section {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
}

.sidebar-section-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.6875rem;
  font-weight: 800;
  color: #475569;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  margin: 0;
}

.sidebar-hint {
  font-size: 0.75rem;
  color: #64748b;
  margin: 0;
  line-height: 1.5;
}

.palette-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 4rem;
  justify-content: center;
  border-radius: 0.5rem;
  transition: all 0.15s;
}

.palette-list--empty {
  border: 1.5px dashed #cbd5e1;
  background: #f8fafc;
}

.palette-empty-msg {
  font-size: 0.75rem;
  color: #94a3b8;
  text-align: center;
  padding: 1.25rem;
}

.palette-block {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.875rem;
  border: 1.5px solid;
  border-radius: 0.5rem;
  background: #ffffff;
  cursor: default;
  transition:
    box-shadow 0.15s,
    transform 0.1s;
}

.palette-block:hover {
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
  transform: translateY(-1px);
}

.drag-handle {
  cursor: grab;
  color: #94a3b8;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  border-radius: 0.25rem;
  padding: 0.125rem;
  transition: color 0.15s;
}

.drag-handle:hover {
  color: #475569;
}
.drag-handle:active {
  cursor: grabbing;
}
.drag-handle-icon {
  pointer-events: none;
}
.block-icon {
  flex-shrink: 0;
}

.block-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.block-label {
  font-size: 0.875rem;
  font-weight: 700;
  color: #0f172a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.block-desc {
  font-size: 0.6875rem;
  color: #64748b;
  line-height: 1.4;
}

.toggle-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  transition: border-color 0.15s;
}

.toggle-info {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  min-width: 0;
}

.toggle-label {
  display: block;
  font-size: 0.875rem;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.2;
}

.toggle-desc {
  display: block;
  font-size: 0.6875rem;
  color: #64748b;
}

.toggle-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
  display: flex;
  align-items: center;
  border-radius: 0.25rem;
  flex-shrink: 0;
  transition: opacity 0.15s;
}

.toggle-btn:focus-visible {
  outline: 2px solid #1e40af;
  outline-offset: 2px;
}
.t-icon-on {
  color: #1e40af;
}
.t-icon-off {
  color: #94a3b8;
}

.field-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.field-input {
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}

.field-input:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.rb-timeline-area {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
  width: 100%;
}

.timeline-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  min-width: 0;
}

.timeline-label-text {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  font-size: 0.6875rem;
  font-weight: 800;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.timeline-count {
  min-width: 0;
  max-width: 100%;
  font-size: 0.75rem;
  font-weight: 700;
  color: #64748b;
  background: #f1f5f9;
  padding: 0.25rem 0.625rem;
  border-radius: 2rem;
  border: 1px solid #e2e8f0;
}

.timeline-track {
  display: flex;
  flex-direction: column;
  position: relative;
  min-width: 0;
  width: 100%;
}

.tl-item {
  display: flex;
  flex-direction: column;
  position: relative;
  min-width: 0;
  width: 100%;
}

.tl-connector {
  width: 2px;
  height: 1.25rem;
  background: linear-gradient(to bottom, #e2e8f0, #cbd5e1);
  margin-left: 1.375rem;
  flex-shrink: 0;
}

.tl-block {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
  flex-wrap: wrap;
  padding: 0.875rem 1rem;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.625rem;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
  transition: all 0.15s;
  position: relative;
  user-select: none;
}

.tl-block--fixo {
  border-color: #e2e8f0;
}

.tl-block--flutuante {
  border-style: dashed;
  border-color: #ddd6fe;
  background: #faf5ff;
  flex: 1;
}

.tl-block--flutuante:hover {
  box-shadow: 0 4px 16px rgba(124, 58, 237, 0.1);
  border-color: #a78bfa;
}

.tl-block--condicional {
  border-color: #fed7aa;
  background: #fff7ed;
}

.tl-block--end {
  border-color: #bbf7d0;
  background: #f0fdf4;
}

.tl-block--parallel {
  border-style: dashed;
}

.tl-drag-handle {
  position: absolute;
  left: -2rem;
}

.tl-block-left {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-width: 0;
  flex: 1 1 12rem;
}

.tl-block-icon {
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.tl-block-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.tl-block-name {
  font-size: 0.9375rem;
  font-weight: 700;
  color: #0f172a;
  letter-spacing: -0.01em;
}

.tl-block-sub {
  font-size: 0.75rem;
  color: #64748b;
  line-height: 1.4;
}

.tl-block-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.25rem;
  min-width: 0;
  flex-shrink: 1;
}

.flex-row-layout {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}

.btn-remove-sector {
  background: transparent;
  border: 1px solid #cbd5e1;
  color: #64748b;
  border-radius: 0.375rem;
  padding: 0.3125rem;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-remove-sector:hover {
  background: #fef2f2;
  border-color: #fecaca;
  color: #ef4444;
}

.btn-remove-sector:focus-visible {
  outline: 2px solid #ef4444;
  outline-offset: 1px;
}

.tl-dropzone-container {
  display: flex;
  flex-direction: column;
}

.intercalated-drop-area {
  display: flex;
  flex-direction: column;
  transition: all 0.2s ease;
}

.intercalated-drop-area--empty {
  min-height: 0;
}

.intercalated-drop-area--visible {
  border: 1.5px dashed #cbd5e1;
  background: #f8fafc;
  border-radius: 0.625rem;
  min-height: 4rem;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0.375rem 0;
  padding: 0.5rem;
}

.intercalated-placeholder {
  font-size: 0.6875rem;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  text-align: center;
}

.tl-intercalated-item {
  display: flex;
  flex-direction: column;
}

.tl-parallel-wrapper {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  align-items: stretch;
  gap: 0.75rem;
  width: 100%;
  min-width: 0;
}

.tl-parallel-wrapper--active {
  position: relative;
}

.tl-block--parallel .tl-drag-handle {
  position: static;
  left: auto;
  flex: 0 0 auto;
  margin-right: -0.5rem;
}

.parallel-drop-area {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  transition: all 0.2s ease;
  min-width: 0;
  width: 100%;
}

.parallel-drop-area--active {
  width: 100%;
}

.parallel-drop-area--visible {
  border: 1.5px dashed #cbd5e1;
  background: #f8fafc;
  border-radius: 0.625rem;
  min-height: 4.25rem;
  min-width: 0;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.5rem;
}

.parallel-drop-area--visible::after {
  content: 'Solte para paralelo';
  font-size: 0.6875rem;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.375rem;
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.badge--fixo {
  background: #f1f5f9;
  color: #475569;
  border: 1px solid #e2e8f0;
}

.badge--end {
  background: #f0fdf4;
  color: #166534;
  border-color: #bbf7d0;
}

.badge--flutuante {
  background: #f5f3ff;
  color: #7c3aed;
  border: 1px solid #ddd6fe;
}

.badge--condicional {
  background: #fff7ed;
  color: #c2410c;
  border: 1px solid #fed7aa;
}

.badge--parallel {
  background: #fff7ed;
  color: #ea580c;
  border: 1px solid #fdba74;
}

.drag-ghost {
  opacity: 0.4;
  border: 2px dashed #818cf8 !important;
  background: #eef2ff !important;
}

.drag-active {
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.15) !important;
  transform: rotate(1.5deg) !important;
  border-color: #818cf8 !important;
  z-index: 100;
}

.route-summary {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 1rem;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
}

.summary-title {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.6875rem;
  font-weight: 800;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 0.75rem;
}

.summary-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  align-items: center;
}

.summary-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0.625rem;
  border-radius: 2rem;
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
}

.summary-chip--fixo {
  background: #f1f5f9;
  color: #334155;
  border: 1px solid #e2e8f0;
}

.summary-chip--flutuante {
  background: #f5f3ff;
  color: #6d28d9;
  border: 1px solid #ddd6fe;
}

.summary-chip--condicional {
  background: #fff7ed;
  color: #c2410c;
  border: 1px solid #fed7aa;
}

.chip-num {
  width: 1.125rem;
  height: 1.125rem;
  background: rgba(0, 0, 0, 0.1);
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.625rem;
  font-weight: 800;
}

.chip-parallel-indicator {
  font-size: 0.625rem;
  color: #ea580c;
  font-weight: 700;
  text-transform: uppercase;
  margin-left: 0.25rem;
}

.block-pop-enter-active {
  transition: all 0.25s cubic-bezier(0.32, 0.72, 0, 1);
}
.block-pop-leave-active {
  transition: all 0.18s ease;
}
.block-pop-enter-from {
  opacity: 0;
  transform: translateY(-8px) scale(0.96);
}
.block-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.97);
}

@media (min-width: 1920px) {
  .tl-block-name {
    font-size: 1.0625rem;
  }
  .tl-block-sub {
    font-size: 0.875rem;
  }
  .block-label {
    font-size: 1rem;
  }
  .toggle-label {
    font-size: 1rem;
  }
  .field-input {
    font-size: 1rem;
  }
}

@media (min-width: 2560px) {
  .tl-block-name {
    font-size: 1.375rem;
  }
  .tl-block-sub {
    font-size: 1.0625rem;
  }
  .tl-block-icon {
    width: 3rem;
    height: 3rem;
  }
  .block-label {
    font-size: 1.25rem;
  }
  .tl-block {
    padding: 1.25rem 1.5rem;
  }
  .badge {
    font-size: 0.875rem;
    padding: 0.375rem 0.75rem;
  }
}
</style>
