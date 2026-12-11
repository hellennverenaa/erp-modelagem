<script setup lang="ts">
import { ref, watch } from 'vue'
import { AlertTriangle, AlertCircle, Check, X, Loader2 } from '@lucide/vue'

export interface BloqueioInfo {
  setorBloqueadorId?: string
  setorBloqueadorNome?: string
  setorOrigemNome?: string
  error?: string
}

const props = defineProps<{
  show: boolean
  bloqueioInfo: BloqueioInfo | null
  loadingBip: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'converterParcial', observacao: string): void
}>()

const observacao = ref('')

watch(
  () => props.show,
  (isOpen) => {
    if (!isOpen) {
      observacao.value = ''
    }
  },
)

function confirmarConversao() {
  const texto = observacao.value.trim()
  if (!texto || props.loadingBip) return
  emit('converterParcial', texto)
}
</script>

<template>
  <Transition name="block-pop">
    <div v-if="show" class="bloqueio-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="modal-bloqueio-titulo">
      <div class="bloqueio-modal-content">
        <div class="bloqueio-modal-header">
          <div class="bloqueio-modal-icon-wrapper">
            <AlertTriangle :size="28" class="bloqueio-alert-icon" aria-hidden="true" />
          </div>
          <div>
            <h2 id="modal-bloqueio-titulo" class="bloqueio-modal-title">Bloqueio de Fechamento Encadeado</h2>
            <span class="bloqueio-modal-desc">Dependência de esteira não concluída (TASK-048)</span>
          </div>
        </div>

        <div class="bloqueio-modal-body">
          <div class="bloqueio-alert-box">
            <AlertCircle :size="20" class="bloqueio-info-icon" aria-hidden="true" />
            <div class="bloqueio-alert-text">
              <p>
                O setor anterior <strong>{{ bloqueioInfo?.setorBloqueadorNome || 'Predecessor' }}</strong> ainda possui trabalho em andamento e não foi finalizado.
              </p>
              <p class="bloqueio-alert-detail">
                Por regra de esteira, o setor de origem <strong>{{ bloqueioInfo?.setorOrigemNome || 'Origem' }}</strong> só pode ser encerrado definitivamente após a conclusão de todos os seus predecessores obrigatórios.
              </p>
            </div>
          </div>

          <p class="bloqueio-question">
            Deseja confirmar este avanço como <strong>Recebimento Parcial</strong>?
          </p>
          <p class="bloqueio-subtext">
            Isso abrirá o setor de destino mantendo a origem em processo, permitindo que a produção continue sem bloqueios.
          </p>

          <div class="bloqueio-obs-group">
            <label for="bloqueio-observacao-parcial" class="bloqueio-obs-label">
              Justificativa do Recebimento Parcial *
            </label>
            <textarea
              id="bloqueio-observacao-parcial"
              v-model="observacao"
              rows="2"
              :disabled="loadingBip"
              class="bloqueio-obs-textarea"
              placeholder="Informe o motivo da conversão para recebimento parcial..."
            />
          </div>
        </div>

        <div class="bloqueio-modal-footer">
          <button
            type="button"
            class="btn-action btn-action--parcial bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
            :disabled="loadingBip || !observacao.trim()"
            @click="confirmarConversao"
          >
            <Loader2 v-if="loadingBip" :size="20" class="spinner" aria-hidden="true" />
            <Check :size="20" v-else aria-hidden="true" />
            <span>Confirmar como Recebimento Parcial</span>
          </button>

          <button
            type="button"
            class="btn-cancelar bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg"
            :disabled="loadingBip"
            @click="emit('close')"
          >
            <X :size="18" aria-hidden="true" />
            <span>Cancelar Operação</span>
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.bloqueio-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  z-index: 10001;
}

.bloqueio-modal-content {
  background: #ffffff;
  border-radius: 1rem;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
  width: 100%;
  max-width: 520px;
  overflow: hidden;
  border: 1px solid #fed7aa;
}

.bloqueio-modal-header {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.25rem 1.5rem;
  background: #fff7ed;
  border-bottom: 1px solid #ffedd5;
}

.bloqueio-modal-icon-wrapper {
  background: #ffedd5;
  color: #ea580c;
  padding: 0.625rem;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bloqueio-alert-icon {
  color: #ea580c;
}

.bloqueio-modal-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #9a3412;
  margin: 0;
}

.bloqueio-modal-desc {
  font-size: 0.8125rem;
  color: #c2410c;
}

.bloqueio-modal-body {
  padding: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.bloqueio-alert-box {
  display: flex;
  gap: 0.75rem;
  padding: 1rem;
  border-radius: 0.5rem;
  background-color: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  font-size: 0.875rem;
  line-height: 1.45;
}

.bloqueio-info-icon {
  flex-shrink: 0;
  color: #dc2626;
  margin-top: 0.125rem;
}

.bloqueio-alert-detail {
  margin-top: 0.5rem;
  font-size: 0.8125rem;
  color: #b91c1c;
}

.bloqueio-question {
  font-size: 0.9375rem;
  font-weight: 600;
  color: #1e293b;
  margin: 0;
}

.bloqueio-subtext {
  font-size: 0.8125rem;
  color: #64748b;
  line-height: 1.4;
  margin: 0;
}

.bloqueio-obs-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.bloqueio-obs-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.bloqueio-obs-textarea {
  width: 100%;
  padding: 0.625rem 0.75rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #f8fafc;
  border: 1.5px solid #cbd5e1;
  border-radius: 0.5rem;
  outline: none;
  resize: vertical;
  transition: all 0.15s ease;
}

.bloqueio-obs-textarea:focus {
  border-color: #2563eb;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}

.bloqueio-obs-textarea:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.bloqueio-modal-footer {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 1.25rem 1.5rem;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
}

.btn-action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  padding: 0.875rem 1.25rem;
  border-radius: 0.5rem;
  font-size: 0.9375rem;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  border: 1px solid #2563eb;
  transition: all 0.15s ease;
}

.btn-action--parcial {
  background: #2563eb;
  color: #ffffff;
}

.btn-action--parcial:hover:not(:disabled) {
  background: #1d4ed8;
  border-color: #1d4ed8;
}

.btn-action:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-cancelar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.625rem 1rem;
  border-radius: 0.5rem;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #334155;
  font-weight: 600;
  font-size: 0.875rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-cancelar:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #0f172a;
}

.spinner {
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.block-pop-enter-active { transition: all 0.25s cubic-bezier(0.32, 0.72, 0, 1); }
.block-pop-leave-active { transition: all 0.18s ease; }
.block-pop-enter-from  { opacity: 0; transform: translateY(-8px) scale(0.96); }
.block-pop-leave-to    { opacity: 0; transform: translateY(-6px) scale(0.97); }
</style>
