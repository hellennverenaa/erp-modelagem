<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { AlertCircle, ChevronDown, Loader2, Pencil, Tag, X } from '@lucide/vue'
import type { Marca, ModeloFormState } from '../../composables/useGestaoModelos'

const props = defineProps<{
  show: boolean
  loading: boolean
  podeEditarCatalogo: boolean
  marcas: Marca[]
  form: ModeloFormState
  formErrors: Record<string, string>
}>()

const emit = defineEmits<{
  close: []
  openBrandManager: []
  sanitizeCodigo: [event: Event]
  'update:form': [value: ModeloFormState]
  submit: []
}>()

function updateFormField<K extends keyof ModeloFormState>(field: K, value: ModeloFormState[K]) {
  emit('update:form', { ...props.form, [field]: value })
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.show && !props.loading) {
    event.preventDefault()
    emit('close')
  }
}

watch(
  () => props.show,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="edit-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title-edit-modelo"
        @click.self="!loading && emit('close')"
      >
        <div class="edit-panel">
          <div class="edit-header">
            <div class="edit-header-left">
              <div class="edit-icon-wrap" aria-hidden="true">
                <Pencil :size="16" />
              </div>
              <div>
                <h2 id="modal-title-edit-modelo" class="edit-title">Editar Dados do Modelo</h2>
                <p class="edit-subtitle">Atualize identificação, marca ou previsão de corte</p>
              </div>
            </div>
            <button
              type="button"
              class="edit-close"
              :disabled="loading"
              aria-label="Fechar modal"
              @click="emit('close')"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>

          <form class="edit-body" @submit.prevent="emit('submit')">
            <div class="form-field">
              <div class="form-label-row">
                <label for="edit-sel-marca" class="form-label">
                  Marca <span class="required-star" aria-hidden="true">*</span>
                </label>
                <button
                  v-if="podeEditarCatalogo"
                  type="button"
                  class="brand-manage-link"
                  @click="emit('openBrandManager')"
                >
                  <Tag :size="13" aria-hidden="true" />
                  <span>Gerenciar marcas</span>
                </button>
              </div>
              <div class="select-wrap">
                <select
                  id="edit-sel-marca"
                  :value="form.marcaId"
                  class="form-select"
                  :class="{ 'form-select--error': formErrors.marcaId }"
                  :disabled="loading"
                  @change="updateFormField('marcaId', ($event.target as HTMLSelectElement).value)"
                >
                  <option value="" disabled>
                    {{ marcas.length ? 'Selecione uma marca...' : 'Nenhuma marca ativa cadastrada' }}
                  </option>
                  <option v-for="m in marcas" :key="m.id" :value="m.id">{{ m.nome }}</option>
                </select>
                <ChevronDown :size="14" class="select-chevron" aria-hidden="true" />
              </div>
              <span v-if="formErrors.marcaId" class="form-error" role="alert">
                <AlertCircle :size="12" aria-hidden="true" />
                {{ formErrors.marcaId }}
              </span>
            </div>

            <div class="form-field">
              <label for="edit-inp-codigo" class="form-label">
                Código do Produto <span class="required-star" aria-hidden="true">*</span>
              </label>
              <input
                id="edit-inp-codigo"
                :value="form.codigoProduto"
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                class="form-input"
                :class="{ 'form-input--error': formErrors.codigoProduto }"
                placeholder="Ex: 502698"
                maxlength="50"
                :disabled="loading"
                @input="emit('sanitizeCodigo', $event)"
              />
              <span v-if="formErrors.codigoProduto" class="form-error" role="alert">
                <AlertCircle :size="12" aria-hidden="true" />
                {{ formErrors.codigoProduto }}
              </span>
            </div>

            <div class="form-field">
              <label for="edit-inp-nome" class="form-label">
                Nome do Modelo <span class="required-star" aria-hidden="true">*</span>
              </label>
              <input
                id="edit-inp-nome"
                :value="form.nome"
                type="text"
                class="form-input"
                :class="{ 'form-input--error': formErrors.nome }"
                placeholder="Ex: AIR MAX EXCELLENCE"
                maxlength="150"
                :disabled="loading"
                @input="updateFormField('nome', ($event.target as HTMLInputElement).value)"
              />
              <span v-if="formErrors.nome" class="form-error" role="alert">
                <AlertCircle :size="12" aria-hidden="true" />
                {{ formErrors.nome }}
              </span>
            </div>

            <div class="form-field">
              <label for="edit-inp-datacorte" class="form-label">
                Data de Corte (Previsão) <span class="optional-tag">opcional</span>
              </label>
              <input
                id="edit-inp-datacorte"
                :value="form.dataCorte"
                type="date"
                class="form-input"
                :disabled="loading"
                @input="updateFormField('dataCorte', ($event.target as HTMLInputElement).value)"
              />
            </div>

            <div class="edit-footer">
              <button
                type="button"
                class="btn-outline"
                :disabled="loading"
                @click="emit('close')"
              >
                Cancelar
              </button>
              <button
                type="submit"
                class="btn-primary"
                :disabled="loading"
              >
                <Loader2 v-if="loading" :size="15" class="spin-anim" aria-hidden="true" />
                <span>{{ loading ? 'Salvando...' : 'Salvar Alterações' }}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.edit-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(15, 23, 42, 0.5);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.edit-panel {
  width: 100%;
  max-width: 480px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  box-shadow: 0 20px 45px rgba(15, 23, 42, 0.18);
  overflow: hidden;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

.edit-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.125rem 1.25rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.edit-header-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.edit-icon-wrap {
  width: 2.125rem;
  height: 2.125rem;
  border-radius: 0.5rem;
  background: #2563eb;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.edit-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 700;
  color: #0f172a;
}

.edit-subtitle {
  margin: 0.1rem 0 0;
  font-size: 0.75rem;
  color: #64748b;
}

.edit-close {
  background: transparent;
  border: 1px solid #e2e8f0;
  color: #64748b;
  border-radius: 0.375rem;
  width: 2rem;
  height: 2rem;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.edit-close:hover:not(:disabled) {
  background: #e2e8f0;
  color: #0f172a;
}

.edit-body {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.form-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.form-label {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #334155;
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.brand-manage-link {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border: 0;
  background: transparent;
  color: #2563eb;
  font: inherit;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
}
.brand-manage-link:hover {
  color: #1d4ed8;
  text-decoration: underline;
}

.required-star {
  color: #dc2626;
}

.optional-tag {
  font-size: 0.6875rem;
  font-weight: 500;
  color: #64748b;
  background: #f1f5f9;
  padding: 0.05rem 0.375rem;
  border-radius: 0.25rem;
}

.select-wrap {
  position: relative;
}

.form-select,
.form-input {
  width: 100%;
  padding: 0.5625rem 0.875rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  box-sizing: border-box;
}
.form-select {
  padding-right: 2.25rem;
  appearance: none;
  cursor: pointer;
}
.form-select:focus,
.form-input:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.16);
}
.form-select--error,
.form-input--error {
  border-color: #dc2626;
}

.select-chevron {
  position: absolute;
  right: 0.75rem;
  top: 50%;
  transform: translateY(-50%);
  color: #94a3b8;
  pointer-events: none;
}

.form-error {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: #dc2626;
}

.edit-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.625rem;
  padding-top: 0.5rem;
  border-top: 1px solid #f1f5f9;
}

.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5625rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  color: #475569;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  cursor: pointer;
}
.btn-outline:hover:not(:disabled) {
  background: #f8fafc;
}
.btn-outline:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5625rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  font-family: inherit;
  color: #ffffff;
  background: #2563eb;
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
}
.btn-primary:hover:not(:disabled) {
  background: #1d4ed8;
}
.btn-primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.spin-anim {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.16s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
