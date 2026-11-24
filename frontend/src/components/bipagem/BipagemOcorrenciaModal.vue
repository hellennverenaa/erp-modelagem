<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Loader2, Upload, X } from '@lucide/vue'

export interface OcorrenciaFormModel {
  ordemTesteId: string
  setorId: string
  titulo: string
  descricao: string
  tipoOcorrencia: string
  gravidade: string
  interrompeSla: boolean
}

const props = defineProps<{
  show: boolean
  loadingOcorrencia: boolean
  form: OcorrenciaFormModel
  ordemCodigoBarras?: string | null
  setorNome?: string | null
  podeInterromperSla: boolean
  fotoPreview: string | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit'): void
  (e: 'photo-selected', event: Event): void
  (e: 'remove-photo'): void
}>()

const fotoInputRef = ref<HTMLInputElement | null>(null)
const isOutroTipoOcorrencia = computed(() => props.form.tipoOcorrencia === 'OUTRO')

function handleRemovePhoto() {
  if (fotoInputRef.value) fotoInputRef.value.value = ''
  emit('remove-photo')
}
</script>

<template>
  <Transition name="block-pop">
    <div v-if="show" class="ocorrencia-modal-overlay" role="dialog" aria-modal="true" @click.self="!loadingOcorrencia && emit('close')">
      <div class="ocorrencia-modal-content">
        <div class="ocorrencia-modal-header">
          <span class="ocorrencia-modal-title">Apontar Gargalo / Ocorrencia</span>
          <span class="ocorrencia-modal-desc">Relate problemas que afetam a fluidez do setor</span>
        </div>

        <form @submit.prevent="emit('submit')" class="ocorrencia-modal-form">
          <div class="form-grid-2" style="margin-bottom: 1rem;">
            <div class="field-group">
              <label class="field-label">Ordem de Produção (OP)</label>
              <input
                type="text"
                class="text-input"
                :value="ordemCodigoBarras || '— Nenhuma OP ativa —'"
                readonly
                style="background-color: #f1f5f9; color: #64748b; cursor: not-allowed;"
              />
            </div>
            <div class="field-group">
              <label class="field-label">Setor Atual</label>
              <input
                type="text"
                class="text-input"
                :value="setorNome || '— Setor não selecionado —'"
                readonly
                style="background-color: #f1f5f9; color: #64748b; cursor: not-allowed;"
              />
            </div>
          </div>

          <div v-if="!isOutroTipoOcorrencia" class="field-group">
            <label for="modal-titulo" class="field-label">Titulo</label>
            <input
              id="modal-titulo"
              v-model="form.titulo"
              type="text"
              class="text-input"
              maxlength="200"
              placeholder="Ex: Faca quebrada na Atom A1"
              required
            />
          </div>
          <div v-else class="field-group">
            <label for="modal-titulo-outro" class="field-label">Qual ocorrência?</label>
            <input
              id="modal-titulo-outro"
              v-model="form.titulo"
              type="text"
              class="text-input"
              maxlength="200"
              placeholder="Descreva resumidamente a ocorrência"
              required
            />
          </div>

          <div class="field-group">
            <label for="modal-descricao" class="field-label">Descricao Detalhada</label>
            <textarea
              id="modal-descricao"
              v-model="form.descricao"
              class="textarea-input"
              placeholder="Descreva detalhadamente o gargalo..."
              rows="3"
              required
            ></textarea>
          </div>

          <div class="form-grid-2">
            <div class="field-group">
              <label for="modal-tipo" class="field-label">Tipo de Ocorrencia</label>
              <div class="select-wrapper">
                <select id="modal-tipo" v-model="form.tipoOcorrencia" class="select-input" required>
                  <option value="GARGALO_MAQUINA">Gargalo de Maquina</option>
                  <option value="FALTA_MATERIAL">Falta de Material</option>
                  <option value="PROBLEMA_QUALIDADE">Problema de Qualidade</option>
                  <option value="BLOQUEIO_PROCESSO">Bloqueio de Processo</option>
                  <option value="ACIDENTE_TRABALHO">Acidente de Trabalho</option>
                  <option value="LIBERACAO_PARCIAL">Liberação parcial</option>
                  <option value="AGUARDANDO_RESPOSTA_SUL">Aguardando resposta do Sul</option>
                  <option value="OUTRO">Outro</option>
                </select>
              </div>
            </div>

            <div class="field-group">
              <label for="modal-gravidade" class="field-label">Gravidade</label>
              <div class="select-wrapper">
                <select id="modal-gravidade" v-model="form.gravidade" class="select-input" required>
                  <option value="BAIXA">Baixa</option>
                  <option value="MEDIA">Media</option>
                  <option value="ALTA">Alta</option>
                  <option value="CRITICA">Critica</option>
                </select>
              </div>
            </div>
          </div>

          <div v-if="podeInterromperSla" class="toggle-row">
            <div class="toggle-info">
              <span class="toggle-title">Interromper SLA (Pausar Relogio)</span>
              <span class="toggle-desc">Pausa sistemicamente o SLA de permanencia neste setor</span>
            </div>
            <label class="switch" for="modal-sla-toggle">
              <input
                id="modal-sla-toggle"
                type="checkbox"
                v-model="form.interrompeSla"
              />
              <span class="slider round"></span>
            </label>
          </div>

          <div class="field-group">
            <span class="field-label">Evidências</span>
            <div v-if="!fotoPreview" class="photo-upload-box" @click="fotoInputRef?.click()">
              <Upload :size="24" class="upload-box-icon" aria-hidden="true" />
              <span class="upload-box-text">Tirar foto do Tablet ou selecionar imagem</span>
              <input
                type="file"
                ref="fotoInputRef"
                accept="image/*"
                capture="environment"
                class="hidden-file-input"
                style="display: none;"
                @change="emit('photo-selected', $event)"
              />
            </div>
            <div v-else class="photo-preview-box">
              <img :src="fotoPreview" class="photo-preview-image" alt="Visualizacao do anexo" />
              <button type="button" class="btn-remove-photo" @click="handleRemovePhoto" aria-label="Remover foto">
                <X :size="16" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div class="modal-action-row">
            <button
              type="button"
              class="btn-modal-cancel"
              @click="emit('close')"
              :disabled="loadingOcorrencia"
            >
              Cancelar
            </button>
            <button
              type="submit"
              class="btn-modal-submit"
              :disabled="loadingOcorrencia"
            >
              <Loader2 v-if="loadingOcorrencia" :size="18" class="spinner" aria-hidden="true" />
              <Check v-else :size="18" aria-hidden="true" />
              <span>{{ loadingOcorrencia ? 'Enviando...' : 'Confirmar Ocorrencia' }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.ocorrencia-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  z-index: 10000;
  overflow-y: auto;
}

.ocorrencia-modal-content {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  width: 100%;
  max-width: 32rem;
  padding: 1.75rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
  max-height: 90vh;
  overflow-y: auto;
}

.ocorrencia-modal-header {
  display: flex;
  flex-direction: column;
}

.ocorrencia-modal-title {
  font-size: 1.125rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.02em;
}

.ocorrencia-modal-desc {
  font-size: 0.75rem;
  color: #64748b;
  margin-top: 0.125rem;
}

.ocorrencia-modal-form {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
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

.select-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.select-input {
  width: 100%;
  padding: 0.625rem 0.875rem;
  font-size: 0.875rem;
  font-family: inherit;
  font-weight: 600;
  color: #0f172a;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
  -webkit-appearance: none;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%2394a3b8' stroke-width='2'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19.5 8.25l-7.5 7.5-7.5-7.5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0.875rem center;
  background-size: 1rem;
}

.select-input:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.text-input,
.textarea-input {
  width: 100%;
  padding: 0.625rem 0.875rem;
  font-size: 0.875rem;
  font-family: inherit;
  font-weight: 600;
  color: #0f172a;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  transition: border-color 0.15s;
}

.textarea-input {
  resize: vertical;
}

.text-input:focus,
.textarea-input:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.form-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
}

.toggle-info {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.toggle-title {
  font-size: 0.8125rem;
  font-weight: 700;
  color: #334155;
}

.toggle-desc {
  font-size: 0.6875rem;
  color: #64748b;
}

.switch {
  position: relative;
  display: inline-block;
  width: 2.75rem;
  height: 1.5rem;
  flex-shrink: 0;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  cursor: pointer;
  inset: 0;
  background-color: #cbd5e1;
  transition: 0.2s;
}

.slider:before {
  position: absolute;
  content: "";
  height: 1.125rem;
  width: 1.125rem;
  left: 0.1875rem;
  bottom: 0.1875rem;
  background-color: white;
  transition: 0.2s;
}

input:checked + .slider {
  background-color: #b91c1c;
}

input:focus + .slider {
  box-shadow: 0 0 1px #b91c1c;
}

input:checked + .slider:before {
  transform: translateX(1.25rem);
}

.slider.round {
  border-radius: 34px;
}

.slider.round:before {
  border-radius: 50%;
}

.photo-upload-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 1.5rem;
  border: 2px dashed #cbd5e1;
  border-radius: 0.5rem;
  background: #f8fafc;
  cursor: pointer;
  text-align: center;
  transition: background-color 0.15s, border-color 0.15s;
}

.photo-upload-box:hover {
  background: #f1f5f9;
  border-color: #94a3b8;
}

.upload-box-icon {
  color: #64748b;
}

.upload-box-text {
  font-size: 0.75rem;
  font-weight: 600;
  color: #475569;
}

.photo-preview-box {
  position: relative;
  width: 100%;
  border-radius: 0.5rem;
  overflow: hidden;
  border: 1.5px solid #e2e8f0;
}

.photo-preview-image {
  width: 100%;
  max-height: 12rem;
  object-fit: cover;
  display: block;
}

.btn-remove-photo {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  width: 1.75rem;
  height: 1.75rem;
  background: rgba(15, 23, 42, 0.75);
  border: none;
  border-radius: 50%;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-remove-photo:hover {
  background: rgba(239, 68, 68, 0.9);
}

.modal-action-row {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.btn-modal-cancel {
  padding: 0.625rem 1.25rem;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #475569;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-modal-cancel:hover:not(:disabled) {
  background: #f8fafc;
}

.btn-modal-submit {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.25rem;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #ffffff;
  background: #b91c1c;
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.1s;
}

.btn-modal-submit:hover:not(:disabled) {
  opacity: 0.9;
  box-shadow: 0 4px 12px rgba(185, 28, 28, 0.2);
}

.btn-modal-submit:active:not(:disabled) {
  transform: scale(0.97);
}

.btn-modal-submit:disabled,
.btn-modal-cancel:disabled {
  opacity: 0.5;
  cursor: not-allowed;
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
