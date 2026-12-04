<script setup lang="ts">
import { AlertCircle, Plus, X } from '@lucide/vue'
import type { ConfigCategoriaItem } from '../../api/configuracoes-sistema.service'

defineProps<{
  show: boolean
  categoriaAtiva: ConfigCategoriaItem | null
  valor: string
  label: string
  ordem: number | null
  error: string
  saving: boolean
}>()

const emit = defineEmits<{
  (e: 'update:valor', value: string): void
  (e: 'update:label', value: string): void
  (e: 'update:ordem', value: number | null): void
  (e: 'close'): void
  (e: 'save'): void
}>()
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="show && categoriaAtiva"
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        @click.self="emit('close')"
      >
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-header-icon">
              <Plus :size="20" />
            </div>
            <div>
              <h3 class="modal-title">Nova Opção no Catálogo</h3>
              <p class="modal-subtitle">Categoria: {{ categoriaAtiva.nomeExibicao }}</p>
            </div>
            <button type="button" class="btn-close" @click="emit('close')" aria-label="Fechar modal">
              <X :size="18" />
            </button>
          </div>

          <div class="modal-body">
            <div v-if="error" class="alert-box alert-error">
              <AlertCircle :size="16" />
              <span>{{ error }}</span>
            </div>

            <div class="form-group">
              <label class="form-label" for="nova-opcao-valor">Código / Valor Interno *</label>
              <input
                id="nova-opcao-valor"
                :value="valor"
                @input="emit('update:valor', ($event.target as HTMLInputElement).value)"
                type="text"
                class="form-input font-mono uppercase"
                placeholder="Ex: NOVO_SUBTIPO"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="nova-opcao-label">Rótulo de Exibição (Label) *</label>
              <input
                id="nova-opcao-label"
                :value="label"
                @input="emit('update:label', ($event.target as HTMLInputElement).value)"
                type="text"
                class="form-input"
                placeholder="Ex: Novo Subtipo Operacional"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="nova-opcao-ordem">Ordem de Exibição</label>
              <input
                id="nova-opcao-ordem"
                :value="ordem ?? ''"
                @input="
                  emit(
                    'update:ordem',
                    ($event.target as HTMLInputElement).value === ''
                      ? null
                      : Number(($event.target as HTMLInputElement).value)
                  )
                "
                type="number"
                class="form-input"
                placeholder="Ex: 10 (opcional)"
              />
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
              <Plus :size="16" />
              <span>{{ saving ? 'Cadastrando...' : 'Cadastrar Opção' }}</span>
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
.form-input {
  border: 1px solid #cbd5e1;
  border-radius: 0.375rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  color: #0f172a;
  outline: none;
  transition: border-color 0.2s;
}
.form-input:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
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
  background: #2563eb;
  color: #ffffff;
  border: none;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-primary:hover:not(:disabled) {
  background: #1d4ed8;
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
