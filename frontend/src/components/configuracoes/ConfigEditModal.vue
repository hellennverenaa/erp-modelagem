<script setup lang="ts">
import { AlertCircle, Save, Sliders, X } from '@lucide/vue'
import type { ConfiguracaoSistemaItem } from '../../api/configuracoes-sistema.service'

defineProps<{
  show: boolean
  editingConfig: ConfiguracaoSistemaItem | null
  editValor: any
  editJustificativa: string
  editError: string
  saving: boolean
}>()

const emit = defineEmits<{
  (e: 'update:editValor', value: any): void
  (e: 'update:editJustificativa', value: string): void
  (e: 'close'): void
  (e: 'save'): void
}>()
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="show && editingConfig"
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        @click.self="emit('close')"
      >
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-header-icon">
              <Sliders :size="20" />
            </div>
            <div>
              <h3 class="modal-title">Editar Parâmetro</h3>
              <p class="modal-subtitle">{{ editingConfig.chave }}</p>
            </div>
            <button type="button" class="btn-close" @click="emit('close')" aria-label="Fechar modal">
              <X :size="18" />
            </button>
          </div>

          <div class="modal-body">
            <p class="config-modal-desc">{{ editingConfig.descricao }}</p>

            <div v-if="editError" class="alert-box alert-error">
              <AlertCircle :size="16" />
              <span>{{ editError }}</span>
            </div>

            <div class="form-group">
              <label class="form-label" for="input-edit-valor">Novo Valor</label>
              <div v-if="editingConfig.tipo === 'boolean'" class="radio-toggle-group">
                <label class="radio-chip" :class="{ selected: editValor === true }">
                  <input
                    type="radio"
                    :checked="editValor === true"
                    @change="emit('update:editValor', true)"
                  />
                  <span>ATIVADO / SIM</span>
                </label>
                <label class="radio-chip" :class="{ selected: editValor === false }">
                  <input
                    type="radio"
                    :checked="editValor === false"
                    @change="emit('update:editValor', false)"
                  />
                  <span>DESATIVADO / NÃO</span>
                </label>
              </div>

              <input
                v-else-if="editingConfig.tipo === 'number'"
                id="input-edit-valor"
                :value="editValor"
                @input="emit('update:editValor', Number(($event.target as HTMLInputElement).value))"
                type="number"
                class="form-input"
                placeholder="Informe o valor numérico"
              />

              <input
                v-else
                id="input-edit-valor"
                :value="editValor"
                @input="emit('update:editValor', ($event.target as HTMLInputElement).value)"
                type="text"
                class="form-input"
                placeholder="Informe o novo valor"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="textarea-justificativa">
                Justificativa Operacional <span class="required-asterisk">*</span>
              </label>
              <textarea
                id="textarea-justificativa"
                :value="editJustificativa"
                @input="emit('update:editJustificativa', ($event.target as HTMLTextAreaElement).value)"
                rows="3"
                class="form-textarea"
                placeholder="Explique o motivo operacional desta alteração para registro de auditoria..."
                required
              ></textarea>
              <span class="form-hint">Obrigatório para rastreabilidade de conformidade industrial e ISO 9001.</span>
            </div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn-cancel" @click="emit('close')">Cancelar</button>
            <button
              type="button"
              class="btn-primary"
              :disabled="saving"
              @click="emit('save')"
            >
              <Save :size="16" />
              <span>{{ saving ? 'Salvando...' : 'Salvar Alteração' }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 1rem;
}
.modal-card {
  background: #ffffff;
  border-radius: 0.75rem;
  max-width: 32rem;
  width: 100%;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.2);
  display: flex;
  flex-direction: column;
}
.modal-header {
  padding: 1.25rem;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.modal-header-icon {
  width: 2.25rem;
  height: 2.25rem;
  background: #eff6ff;
  color: #2563eb;
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
}
.modal-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.modal-subtitle {
  font-size: 0.75rem;
  font-family: monospace;
  color: #64748b;
  margin: 0.125rem 0 0;
}
.btn-close {
  margin-left: auto;
  border: none;
  background: transparent;
  color: #94a3b8;
  cursor: pointer;
  padding: 0.25rem;
  border-radius: 0.25rem;
}
.btn-close:hover {
  color: #334155;
  background: #f1f5f9;
}
.modal-body {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.config-modal-desc {
  font-size: 0.8125rem;
  color: #64748b;
  margin: 0;
}
.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}
.form-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #334155;
}
.required-asterisk {
  color: #dc2626;
}
.form-input,
.form-textarea {
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  color: #0f172a;
  outline: none;
  transition: border-color 0.2s;
}
.form-input:focus,
.form-textarea:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
}
.form-hint {
  font-size: 0.6875rem;
  color: #64748b;
}
.radio-toggle-group {
  display: flex;
  gap: 0.5rem;
}
.radio-chip {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  transition: all 0.2s;
}
.radio-chip.selected {
  background: #eff6ff;
  border-color: #3b82f6;
  color: #1e40af;
}
.radio-chip input {
  display: none;
}
.alert-box {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 0.875rem;
  border-radius: 0.375rem;
  font-size: 0.8125rem;
}
.alert-error {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
}
.modal-footer {
  padding: 1rem 1.25rem;
  border-top: 1px solid #e2e8f0;
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.btn-cancel {
  padding: 0.5rem 1rem;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #475569;
  cursor: pointer;
}
.btn-cancel:hover {
  background: #f1f5f9;
}
.btn-primary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  background: #1d4ed8;
  color: #ffffff;
  border: none;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}
.btn-primary:hover:not(:disabled) {
  background: #1e40af;
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
