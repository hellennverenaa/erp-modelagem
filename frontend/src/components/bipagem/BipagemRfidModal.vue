<script setup lang="ts">
import { ref } from 'vue'
import { AlertOctagon, Barcode, Camera, Loader2, Lock, X } from '@lucide/vue'

type AcaoPendente = 'entrada' | 'saida' | 'ocorrencia' | 'transferencia_parcial' | 'transferencia_final' | null

defineProps<{
  show: boolean
  ordemCodigoBarras?: string | null
  acaoPendente: AcaoPendente
  rfidCode: string
  rfidError: string
  loadingBip: boolean
  textoAcaoPendente: string
  observacaoParcial?: string
  observacaoError?: string
}>()

const emit = defineEmits<{
  (e: 'update:rfidCode', value: string): void
  (e: 'update:observacaoParcial', value: string): void
  (e: 'confirmar'): void
  (e: 'fechar'): void
  (e: 'abrirCamera'): void
}>()

const rfidInputRef = ref<HTMLInputElement | null>(null)

function focusInput() {
  if (rfidInputRef.value) {
    rfidInputRef.value.value = ''
    rfidInputRef.value.focus()
  }
}

defineExpose({ focusInput })
</script>

<template>
  <Transition name="modal-fade">
    <div
      v-if="show"
      class="bp-rfid-overlay"
      @click="focusInput"
    >
      <div class="bp-rfid-card" @click.stop>
        <div class="bp-rfid-header">
          <h3 class="bp-rfid-title">Autenticação de Operador</h3>
          <p class="bp-rfid-subtitle">
            OP: <strong>{{ ordemCodigoBarras || '—' }}</strong>
          </p>
        </div>

        <div class="bp-rfid-body">
          <Transition name="toast-slide">
            <div v-if="rfidError" class="bp-rfid-error-inline">
              <AlertOctagon :size="18" class="bp-rfid-error-inline-icon" aria-hidden="true" />
              <div>
                <p class="bp-rfid-error-msg">{{ rfidError }}</p>
                <p class="bp-rfid-error-hint">Aguarde 3 segundos para tentar novamente...</p>
              </div>
            </div>
          </Transition>

          <div class="bp-rfid-icon-ring" :class="{ 'bp-rfid-icon-ring--loading': loadingBip }">
            <Loader2 v-if="loadingBip" :size="36" class="bp-rfid-spinner" />
            <Lock v-else :size="36" class="bp-rfid-lock-icon" />
          </div>

          <p class="bp-rfid-instruction">
            Aproxime o crachá para confirmar
            <strong>{{ textoAcaoPendente }}</strong>
          </p>

          <div
            v-if="acaoPendente === 'transferencia_parcial'"
            class="field-group"
            style="width: 100%; max-width: 360px;"
          >
            <label for="rfid-observacao-parcial" class="field-label">
              Justificativa do Recebimento Parcial *
            </label>
            <textarea
              id="rfid-observacao-parcial"
              rows="2"
              :value="observacaoParcial ?? ''"
              :disabled="loadingBip"
              class="parcial-textarea"
              placeholder="Descreva o que foi recebido parcialmente e o que permanece na origem..."
              @input="emit('update:observacaoParcial', ($event.target as HTMLTextAreaElement).value)"
            />
            <p v-if="observacaoError" class="parcial-error-text" role="alert">
              {{ observacaoError }}
            </p>
          </div>

          <div class="field-group" style="width: 100%; max-width: 360px;">
            <label for="rfid-barcode-input" class="field-label">Ou bipe / digite o código do crachá:</label>
            <div class="input-action-row">
              <div class="barcode-input-wrapper">
                <Barcode :size="20" class="barcode-input-icon" aria-hidden="true" />
                <input
                  id="rfid-barcode-input"
                  ref="rfidInputRef"
                  type="text"
                  :value="rfidCode"
                  @input="emit('update:rfidCode', ($event.target as HTMLInputElement).value)"
                  class="barcode-input"
                  placeholder="Crachá / RFID..."
                  autocomplete="off"
                  :disabled="loadingBip"
                  @keyup.enter="!loadingBip && emit('confirmar')"
                  @keyup.esc="!loadingBip && emit('fechar')"
                />
              </div>
              <button
                type="button"
                class="btn-camera"
                @click="emit('abrirCamera')"
                :disabled="loadingBip"
                title="Ler código com a câmera"
                aria-label="Escanear com a câmera"
              >
                <Camera :size="20" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div class="bp-rfid-footer">
          <button
            type="button"
            class="btn-action btn-action--saida"
            style="max-width: 200px;"
            @click="emit('fechar')"
            :disabled="loadingBip"
          >
            <X :size="18" />
            <span>Cancelar</span>
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.bp-rfid-overlay {
  position: fixed;
  inset: 0;
  z-index: 10050;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.bp-rfid-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  box-shadow: 0 20px 60px -10px rgba(0, 0, 0, 0.2);
  width: 100%;
  max-width: 480px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bp-rfid-header {
  padding: 1.5rem;
  text-align: center;
  border-bottom: 1px solid #f1f5f9;
  background: #f8fafc;
}

.bp-rfid-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0 0 0.25rem;
}

.bp-rfid-subtitle {
  font-size: 0.875rem;
  color: #64748b;
  margin: 0;
}

.bp-rfid-body {
  padding: 2rem 1.5rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.25rem;
  position: relative;
}

.bp-rfid-error-inline {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  width: 100%;
  background: #fff1f2;
  border: 1px solid #fca5a5;
  border-radius: 0.5rem;
  padding: 0.75rem 1rem;
  color: #991b1b;
}

.bp-rfid-error-inline-icon {
  color: #dc2626;
  flex-shrink: 0;
  margin-top: 2px;
}

.bp-rfid-error-msg {
  font-size: 0.875rem;
  font-weight: 700;
  margin: 0;
  color: #991b1b;
}

.bp-rfid-error-hint {
  font-size: 0.75rem;
  color: #b91c1c;
  margin: 0.125rem 0 0;
}

.bp-rfid-icon-ring {
  width: 5rem;
  height: 5rem;
  border-radius: 50%;
  background: #f1f5f9;
  border: 3px solid #cbd5e1;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.3s;
}

.bp-rfid-icon-ring--loading {
  border-color: #2563eb;
  animation: rfid-pulse 1.5s ease-in-out infinite;
}

@keyframes rfid-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.2); }
  50%       { box-shadow: 0 0 0 10px rgba(37, 99, 235, 0); }
}

.bp-rfid-lock-icon {
  color: #64748b;
}

.bp-rfid-spinner {
  color: #2563eb;
  animation: spin 1s linear infinite;
}

.bp-rfid-instruction {
  font-size: 0.9375rem;
  color: #334155;
  text-align: center;
  margin: 0;
}

.bp-rfid-footer {
  padding: 1rem 1.5rem;
  border-top: 1px solid #f1f5f9;
  background: #f8fafc;
  display: flex;
  justify-content: center;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.field-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.input-action-row {
  display: flex;
  gap: 0.75rem;
  width: 100%;
}

.barcode-input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
}

.barcode-input-icon {
  position: absolute;
  left: 1.25rem;
  color: #94a3b8;
  pointer-events: none;
}

.barcode-input {
  width: 100%;
  padding: 1.125rem 1.25rem 1.125rem 3.5rem;
  font-size: 1.5rem;
  font-family: monospace;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #0f172a;
  background: #f8fafc;
  border: 2px solid #e2e8f0;
  border-radius: 0.75rem;
  outline: none;
  transition: all 0.15s ease;
}

.barcode-input::placeholder {
  color: #cbd5e1;
  font-family: inherit;
  font-weight: 500;
  font-size: 1.25rem;
  letter-spacing: 0;
}

.barcode-input:focus {
  border-color: #2563eb;
  background: #ffffff;
  box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12);
}

.barcode-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.parcial-textarea {
  width: 100%;
  padding: 0.625rem 0.75rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #f8fafc;
  border: 1.5px solid #cbd5e1;
  border-radius: 0.625rem;
  outline: none;
  resize: vertical;
  transition: all 0.15s ease;
}

.parcial-textarea:focus {
  border-color: #2563eb;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}

.parcial-textarea:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.parcial-error-text {
  margin: 0.125rem 0 0;
  font-size: 0.75rem;
  font-weight: 600;
  color: #dc2626;
}

.btn-camera {
  width: 3.5rem;
  height: 3.5rem;
  background: #f1f5f9;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #475569;
  cursor: pointer;
  flex-shrink: 0;
  transition: all 0.15s ease;
}

.btn-camera:hover:not(:disabled) {
  background: #e2e8f0;
  color: #0f172a;
}

.btn-action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  padding: 0.875rem 1.25rem;
  border-radius: 0.75rem;
  font-size: 0.9375rem;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  width: 100%;
  border: none;
  transition: all 0.15s ease;
}

.btn-action--saida {
  background: #fef2f2;
  color: #b91c1c;
  border: 1.5px solid #fecaca;
}

.btn-action--saida:hover:not(:disabled) {
  background: #fee2e2;
}

.btn-action:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
  transform: scale(0.96);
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
</style>
