<script setup lang="ts">
import {
  X,
  ClipboardCheck,
  Activity,
  Printer,
  Settings,
  FileText,
  ExternalLink,
  FileDown,
  Loader2,
  ChevronRight,
} from '@lucide/vue'
import StatusBadge from '../ui/StatusBadge.vue'
import { formatDate } from '../../utils/date'
import type { OrdemTeste } from './types'

const props = defineProps<{
  modelValue: boolean
  ordem: OrdemTeste | null
  modeloNome?: string
  modeloReferencia?: string
  canAvaliarVeredito: boolean
  canPrintOrdens: boolean
  canConfigureOrdem: boolean
  podeBaixarDossie: boolean
  downloadingDossie?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  avaliar: [ordem: OrdemTeste]
  acompanhar: [ordem: OrdemTeste]
  etiquetas: [ordem: OrdemTeste]
  configurar: [ordem: OrdemTeste]
  visualizarDossie: [ordem: OrdemTeste]
  baixarDossie: [ordem: OrdemTeste]
}>()

function fechar() {
  emit('update:modelValue', false)
}

function acionar(evento: 'avaliar' | 'acompanhar' | 'etiquetas' | 'configurar') {
  if (!props.ordem) return
  fechar()
  if (evento === 'avaliar') emit('avaliar', props.ordem)
  else if (evento === 'acompanhar') emit('acompanhar', props.ordem)
  else if (evento === 'etiquetas') emit('etiquetas', props.ordem)
  else if (evento === 'configurar') emit('configurar', props.ordem)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="modelValue && ordem"
        class="hub-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hub-modal-title"
        @click.self="fechar"
      >
        <div class="hub-panel">
          <div class="hub-header">
            <div class="hub-header-info">
              <div class="hub-code-row">
                <span class="hub-code">{{ ordem.codigoBarras }}</span>
                <StatusBadge :status="ordem.status" size="xs" />
              </div>
              <h2 id="hub-modal-title" class="hub-title">
                {{ modeloNome || ordem.modelo?.nome || 'Ordem de Teste' }}
              </h2>
              <p class="hub-meta">
                <span v-if="modeloReferencia">Ref: {{ modeloReferencia }} · </span>
                <span>Criada em {{ formatDate(ordem.createdAt) }}</span>
              </p>
            </div>
            <button
              type="button"
              class="hub-close"
              aria-label="Fechar detalhes da ordem"
              @click="fechar"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </div>

          <div class="hub-body">
            <button
              v-if="ordem.status === 'AGUARDANDO_RESULTADO_FINAL' && canAvaliarVeredito"
              type="button"
              class="hub-action hub-action--primary"
              @click="acionar('avaliar')"
            >
              <div class="hub-action-icon hub-action-icon--primary" aria-hidden="true">
                <ClipboardCheck :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Avaliar Liberação Final</strong>
                <span>Visualizar dossiê técnico e registrar veredito da Modelagem</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <div v-if="podeBaixarDossie" class="hub-dossie-row">
              <div class="hub-dossie-label">
                <FileText :size="17" class="hub-dossie-icon" aria-hidden="true" />
                <div>
                  <strong>Dossiê Técnico (PDF)</strong>
                  <span>Relatório completo de etapas, ocorrências e qualidade</span>
                </div>
              </div>
              <div class="hub-dossie-btns">
                <button
                  type="button"
                  class="hub-mini-btn"
                  :disabled="downloadingDossie"
                  @click="emit('visualizarDossie', ordem)"
                >
                  <Loader2 v-if="downloadingDossie" :size="13" class="hub-spin" aria-hidden="true" />
                  <ExternalLink v-else :size="13" aria-hidden="true" />
                  <span>Visualizar</span>
                </button>
                <button
                  type="button"
                  class="hub-mini-btn hub-mini-btn--solid"
                  :disabled="downloadingDossie"
                  @click="emit('baixarDossie', ordem)"
                >
                  <Loader2 v-if="downloadingDossie" :size="13" class="hub-spin" aria-hidden="true" />
                  <FileDown v-else :size="13" aria-hidden="true" />
                  <span>Baixar</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              class="hub-action"
              @click="acionar('acompanhar')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Activity :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Acompanhar Produção</strong>
                <span>Timeline de setores e rastreamento detalhado das trilhas</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <button
              v-if="canPrintOrdens"
              type="button"
              class="hub-action"
              @click="acionar('etiquetas')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Printer :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Etiquetas da Ordem</strong>
                <span>Imprimir código de barras do lote e tickets por setor</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <button
              v-if="canConfigureOrdem"
              type="button"
              class="hub-action"
              @click="acionar('configurar')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Settings :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Configuração da Ordem</strong>
                <span>Ajustar SLAs por setor, avanço parcial e remanejamento</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.hub-backdrop {
  position: fixed;
  inset: 0;
  z-index: 55;
  background: rgba(15, 23, 42, 0.5);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.hub-panel {
  width: 100%;
  max-width: 520px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.75rem;
  box-shadow: 0 20px 45px rgba(15, 23, 42, 0.2);
  overflow: hidden;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

.hub-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.125rem 1.25rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.hub-header-info {
  min-width: 0;
  flex: 1;
}

.hub-code-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-bottom: 0.375rem;
}

.hub-code {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 0.75rem;
  font-weight: 700;
  color: #1e3a8a;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  padding: 0.15rem 0.5rem;
  border-radius: 0.25rem;
}

.hub-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.3;
}

.hub-meta {
  margin: 0.25rem 0 0;
  font-size: 0.75rem;
  color: #64748b;
}

.hub-close {
  background: transparent;
  border: 1px solid transparent;
  color: #64748b;
  border-radius: 0.375rem;
  padding: 0.35rem;
  cursor: pointer;
  flex-shrink: 0;
}
.hub-close:hover {
  background: #e2e8f0;
  color: #0f172a;
}

.hub-body {
  padding: 1rem 1.25rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.hub-action {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 0.875rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  transition: border-color 0.15s, background-color 0.15s;
}

.hub-action:hover {
  border-color: #93c5fd;
  background: #f8fafc;
}

.hub-action--primary {
  border-color: #93c5fd;
  background: #eff6ff;
}
.hub-action--primary:hover {
  border-color: #1d4ed8;
  background: #dbeafe;
}

.hub-action-icon {
  width: 2.125rem;
  height: 2.125rem;
  border-radius: 0.375rem;
  background: #f1f5f9;
  color: #334155;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.hub-action-icon--primary {
  background: #1d4ed8;
  color: #ffffff;
}

.hub-action-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.hub-action-text strong {
  font-size: 0.875rem;
  font-weight: 700;
  color: #0f172a;
}

.hub-action-text span {
  font-size: 0.75rem;
  color: #64748b;
}

.hub-action-arrow {
  color: #94a3b8;
  flex-shrink: 0;
}

.hub-dossie-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding: 0.75rem 0.875rem;
  border: 1px solid #bfdbfe;
  border-radius: 0.5rem;
  background: #f8fafc;
}

.hub-dossie-label {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  flex: 1;
  min-width: 180px;
}

.hub-dossie-icon {
  color: #1d4ed8;
  margin-top: 0.15rem;
  flex-shrink: 0;
}

.hub-dossie-label strong {
  display: block;
  font-size: 0.8125rem;
  color: #0f172a;
}

.hub-dossie-label span {
  display: block;
  font-size: 0.72rem;
  color: #64748b;
}

.hub-dossie-btns {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.hub-mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.375rem 0.625rem;
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #334155;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  cursor: pointer;
}
.hub-mini-btn:hover:not(:disabled) {
  background: #f1f5f9;
  color: #0f172a;
}

.hub-mini-btn--solid {
  color: #1e3a8a;
  background: #eff6ff;
  border-color: #bfdbfe;
}
.hub-mini-btn--solid:hover:not(:disabled) {
  background: #dbeafe;
  border-color: #93c5fd;
}

.hub-mini-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.hub-spin {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
