<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import {
  ClipboardCheck,
  X,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Loader2,
  FileText,
  ExternalLink,
  FileDown,
} from '@lucide/vue'
import api from '../../api/axios'
import type { OrdemTeste } from './types'

type ResultadoVeredito = 'APROVADO' | 'APROVADO_CONCESSAO' | 'REPROVADO'

interface SetorRotaOption {
  setorId: string
  nome: string
  ordem: number
}

const props = defineProps<{
  modelValue: boolean
  ordem: OrdemTeste | null
  modeloNome?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [payload: { ordem: OrdemTeste }]
  success: [message: string]
  error: [message: string]
}>()

const resultado = ref<ResultadoVeredito>('APROVADO')
const setorDestinoId = ref('')
const justificativa = ref('')
const submitting = ref(false)
const loadingRota = ref(false)
const loadingDossieMode = ref<'view' | 'download' | null>(null)
const formError = ref('')
const setoresRota = ref<SetorRotaOption[]>([])

const isReprovado = computed(() => resultado.value === 'REPROVADO')

watch(
  () => [props.modelValue, props.ordem?.id] as const,
  async ([isOpen]) => {
    if (isOpen && props.ordem) {
      resultado.value = 'APROVADO'
      setorDestinoId.value = ''
      justificativa.value = ''
      formError.value = ''
      await carregarSetoresDaOrdem(props.ordem)
    } else if (!isOpen) {
      formError.value = ''
      submitting.value = false
      loadingDossieMode.value = null
    }
  },
  { immediate: true }
)

async function carregarSetoresDaOrdem(ordem: OrdemTeste) {
  const mapa = new Map<string, SetorRotaOption>()

  if (Array.isArray(ordem.rotaSnapshot?.etapas) && ordem.rotaSnapshot.etapas.length > 0) {
    for (const etapa of ordem.rotaSnapshot.etapas) {
      if (etapa.setorId && !mapa.has(etapa.setorId)) {
        mapa.set(etapa.setorId, {
          setorId: etapa.setorId,
          nome: etapa.nome || etapa.setorId,
          ordem: Number(etapa.ordem) || 0,
        })
      }
    }
  } else if (Array.isArray(ordem.modelo?.rotas) && ordem.modelo.rotas.length > 0) {
    for (const rota of ordem.modelo.rotas) {
      const sId = rota.setor?.id
      if (sId && !mapa.has(sId)) {
        mapa.set(sId, {
          setorId: sId,
          nome: rota.setor?.nome || sId,
          ordem: Number(rota.ordem) || 0,
        })
      }
    }
  } else if (ordem.modeloId) {
    loadingRota.value = true
    try {
      const { data } = await api.get(`/rotas/${ordem.modeloId}`, {
        params: { plantaId: ordem.plantaId },
      })
      const lista = data?.rota || data?.rotas || data?.modelo?.rotas || data
      if (Array.isArray(lista)) {
        for (const r of lista) {
          const sId = r.setorId || r.setor?.id
          const nome = r.nome || r.setor?.nome || sId
          if (sId && !mapa.has(sId)) {
            mapa.set(sId, {
              setorId: sId,
              nome,
              ordem: Number(r.ordem) || 0,
            })
          }
        }
      }
    } catch {
      // Mantém lista vazia e exibe alerta caso usuário escolha reprovar
    } finally {
      loadingRota.value = false
    }
  }

  setoresRota.value = Array.from(mapa.values()).sort((a, b) => a.ordem - b.ordem)
}

function fechar() {
  if (submitting.value) return
  emit('update:modelValue', false)
}

async function abrirOuBaixarDossie(mode: 'view' | 'download') {
  if (!props.ordem || loadingDossieMode.value) return
  loadingDossieMode.value = mode
  formError.value = ''

  try {
    const response = await api.get(`/dossies/ordem/${props.ordem.id}/pdf`, {
      responseType: 'blob',
    })
    const blob = new Blob([response.data], { type: 'application/pdf' })
    const url = window.URL.createObjectURL(blob)

    if (mode === 'view') {
      window.open(url, '_blank', 'noopener,noreferrer')
      setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
    } else {
      const link = document.createElement('a')
      link.href = url
      link.download = `dossie_${props.ordem.codigoBarras || props.ordem.id}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      emit('success', `Dossiê PDF da ordem ${props.ordem.codigoBarras} baixado.`)
    }
  } catch (err: any) {
    let msg = 'Não foi possível carregar o dossiê PDF da ordem.'
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text()
        const parsed = JSON.parse(text)
        if (parsed?.error) msg = parsed.error
      } catch {
        // Mantém mensagem padrão
      }
    } else if (err?.response?.data?.error) {
      msg = err.response.data.error
    }
    formError.value = msg
    emit('error', msg)
  } finally {
    loadingDossieMode.value = null
  }
}

async function confirmarVeredito() {
  if (!props.ordem || submitting.value) return
  formError.value = ''

  if (isReprovado.value) {
    if (!setorDestinoId.value) {
      formError.value = 'Selecione o setor de origem da falha para abrir o retrabalho cirúrgico.'
      return
    }
    if (justificativa.value.trim().length < 5) {
      formError.value = 'Informe a justificativa do retrabalho (mínimo de 5 caracteres).'
      return
    }
  }

  submitting.value = true
  try {
    const { data } = await api.post(`/lotes/${props.ordem.id}/veredito-final`, {
      resultado: resultado.value,
      justificativa: justificativa.value.trim() || null,
      setorDestinoId: isReprovado.value ? setorDestinoId.value : null,
    })

    const msgSucesso =
      resultado.value === 'REPROVADO'
        ? 'Ordem reprovada e encaminhada para retrabalho cirúrgico.'
        : resultado.value === 'APROVADO_CONCESSAO'
          ? 'Ordem aprovada com concessão e dossiê PDF enfileirado.'
          : 'Ordem aprovada para produção e dossiê PDF enfileirado.'

    emit('saved', { ordem: data.ordem })
    emit('success', msgSucesso)
    emit('update:modelValue', false)
  } catch (err: any) {
    const msg =
      err?.response?.data?.error ||
      err?.response?.data?.detalhes?.[0]?.mensagem ||
      'Não foi possível registrar o veredito final.'
    formError.value = msg
    emit('error', msg)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="modelValue && ordem"
        class="vm-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vm-modal-title"
        @click.self="fechar"
      >
        <div class="vm-panel">
          <div class="vm-header">
            <div class="vm-header-left">
              <div class="vm-icon-wrap" aria-hidden="true">
                <ClipboardCheck :size="20" />
              </div>
              <div>
                <h2 id="vm-modal-title" class="vm-title">Avaliar Liberação Final</h2>
                <p class="vm-subtitle">
                  OP {{ ordem.codigoBarras }} · {{ modeloNome || ordem.modelo?.nome || 'Modelo' }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="vm-close"
              aria-label="Fechar avaliação final"
              :disabled="submitting"
              @click="fechar"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </div>

          <form class="vm-body" @submit.prevent="confirmarVeredito">
            <div class="vm-dossie-card">
              <div class="vm-dossie-info">
                <FileText :size="18" class="vm-dossie-icon" aria-hidden="true" />
                <div>
                  <strong class="vm-dossie-title">Dossiê Técnico da Ordem</strong>
                  <span class="vm-dossie-sub">
                    Revise a linha do tempo, ocorrências e inspeções antes de registrar o veredito.
                  </span>
                </div>
              </div>
              <div class="vm-dossie-actions">
                <button
                  id="btn-ver-dossie-modal"
                  type="button"
                  class="vm-dossie-btn"
                  :disabled="loadingDossieMode !== null || submitting"
                  @click="abrirOuBaixarDossie('view')"
                >
                  <Loader2 v-if="loadingDossieMode === 'view'" :size="14" class="vm-spin" aria-hidden="true" />
                  <ExternalLink v-else :size="14" aria-hidden="true" />
                  <span>{{ loadingDossieMode === 'view' ? 'Abrindo...' : 'Visualizar PDF' }}</span>
                </button>
                <button
                  id="btn-baixar-dossie-modal"
                  type="button"
                  class="vm-dossie-btn vm-dossie-btn--secondary"
                  :disabled="loadingDossieMode !== null || submitting"
                  @click="abrirOuBaixarDossie('download')"
                >
                  <Loader2 v-if="loadingDossieMode === 'download'" :size="14" class="vm-spin" aria-hidden="true" />
                  <FileDown v-else :size="14" aria-hidden="true" />
                  <span>{{ loadingDossieMode === 'download' ? 'Gerando...' : 'Baixar PDF' }}</span>
                </button>
              </div>
            </div>

            <div class="vm-field">
              <span class="vm-label">Decisão do Gerente de Modelagem</span>
              <div class="vm-options" role="radiogroup" aria-label="Decisão do veredito final">
                <label
                  class="vm-option"
                  :class="{ 'vm-option--active': resultado === 'APROVADO' }"
                >
                  <input
                    v-model="resultado"
                    type="radio"
                    name="veredito-resultado"
                    value="APROVADO"
                    class="sr-only"
                  />
                  <CheckCircle2 :size="18" class="vm-option-icon" aria-hidden="true" />
                  <div class="vm-option-text">
                    <strong>Aprovar para Produção</strong>
                    <span>Libera o modelo para produção e gera o dossiê final em PDF.</span>
                  </div>
                </label>

                <label
                  class="vm-option"
                  :class="{ 'vm-option--active': resultado === 'APROVADO_CONCESSAO' }"
                >
                  <input
                    v-model="resultado"
                    type="radio"
                    name="veredito-resultado"
                    value="APROVADO_CONCESSAO"
                    class="sr-only"
                  />
                  <AlertCircle :size="18" class="vm-option-icon" aria-hidden="true" />
                  <div class="vm-option-text">
                    <strong>Aprovar com Concessão</strong>
                    <span>Libera para produção registrando ressalvas e dossiê PDF.</span>
                  </div>
                </label>

                <label
                  class="vm-option"
                  :class="{ 'vm-option--active': resultado === 'REPROVADO' }"
                >
                  <input
                    v-model="resultado"
                    type="radio"
                    name="veredito-resultado"
                    value="REPROVADO"
                    class="sr-only"
                  />
                  <RotateCcw :size="18" class="vm-option-icon" aria-hidden="true" />
                  <div class="vm-option-text">
                    <strong>Reprovar (Retrabalho)</strong>
                    <span>Retorna o fluxo cirurgicamente para o setor de origem da falha.</span>
                  </div>
                </label>
              </div>
            </div>

            <div v-if="isReprovado" class="vm-field">
              <label for="vm-setor-destino" class="vm-label">
                Setor de origem da falha <span class="vm-req">*</span>
              </label>
              <select
                id="vm-setor-destino"
                v-model="setorDestinoId"
                class="vm-select"
                :disabled="loadingRota || submitting"
                required
              >
                <option value="" disabled>
                  {{ loadingRota ? 'Carregando etapas da rota...' : 'Selecione o setor para retrabalho' }}
                </option>
                <option
                  v-for="etapa in setoresRota"
                  :key="etapa.setorId"
                  :value="etapa.setorId"
                >
                  Etapa {{ etapa.ordem }} — {{ etapa.nome }}
                </option>
              </select>
            </div>

            <div class="vm-field">
              <label for="vm-justificativa" class="vm-label">
                {{ isReprovado ? 'Justificativa do retrabalho' : 'Observações do veredito' }}
                <span v-if="isReprovado" class="vm-req">*</span>
              </label>
              <textarea
                id="vm-justificativa"
                v-model="justificativa"
                rows="3"
                class="vm-textarea"
                :disabled="submitting"
                :required="isReprovado"
                :placeholder="
                  isReprovado
                    ? 'Descreva a falha identificada e a instrução para correção no setor...'
                    : 'Observações técnicas ou condições da liberação (opcional)...'
                "
              />
            </div>

            <p v-if="formError" class="vm-error" role="alert">
              {{ formError }}
            </p>

            <div class="vm-footer">
              <button
                type="button"
                class="vm-btn-cancel"
                :disabled="submitting"
                @click="fechar"
              >
                Cancelar
              </button>
              <button
                id="btn-confirmar-veredito"
                type="submit"
                class="vm-btn-submit"
                :disabled="submitting"
              >
                <Loader2 v-if="submitting" :size="15" class="vm-spin" aria-hidden="true" />
                <span>{{ submitting ? 'Registrando...' : 'Confirmar Veredito' }}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.vm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.vm-panel {
  width: 100%;
  max-width: 560px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.75rem;
  box-shadow: 0 20px 45px rgba(15, 23, 42, 0.22);
  overflow: hidden;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

.vm-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.125rem 1.25rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.vm-header-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.vm-icon-wrap {
  width: 2.375rem;
  height: 2.375rem;
  border-radius: 0.5rem;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1d4ed8;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.vm-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: #0f172a;
}

.vm-subtitle {
  margin: 0.15rem 0 0;
  font-size: 0.8125rem;
  color: #64748b;
}

.vm-close {
  background: transparent;
  border: 1px solid transparent;
  color: #64748b;
  border-radius: 0.375rem;
  padding: 0.35rem;
  cursor: pointer;
}
.vm-close:hover:not(:disabled) {
  background: #e2e8f0;
  color: #0f172a;
}

.vm-body {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.vm-field {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.vm-label {
  font-size: 0.8125rem;
  font-weight: 600;
  color: #1e293b;
}

.vm-req {
  color: #1d4ed8;
}

.vm-options {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.vm-option {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.75rem 0.875rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  background: #ffffff;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.vm-option:hover {
  border-color: #93c5fd;
  background: #f8fafc;
}

.vm-option--active {
  border-color: #1d4ed8;
  background: #eff6ff;
}

.vm-option-icon {
  color: #1d4ed8;
  margin-top: 0.125rem;
  flex-shrink: 0;
}

.vm-option-text {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.vm-option-text strong {
  font-size: 0.875rem;
  color: #0f172a;
}

.vm-option-text span {
  font-size: 0.75rem;
  color: #64748b;
}

.vm-select,
.vm-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 0.55rem 0.75rem;
  font-size: 0.875rem;
  font-family: inherit;
  color: #0f172a;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  outline: none;
}

.vm-select:focus,
.vm-textarea:focus {
  border-color: #1d4ed8;
  box-shadow: 0 0 0 3px rgba(29, 78, 216, 0.12);
}

.vm-error {
  margin: 0;
  padding: 0.625rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid #cbd5e1;
  border-left: 3px solid #1e3a8a;
  background: #f1f5f9;
  color: #0f172a;
  font-size: 0.8125rem;
  font-weight: 500;
}

.vm-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.625rem;
  padding-top: 0.5rem;
  border-top: 1px solid #e2e8f0;
}

.vm-btn-cancel {
  padding: 0.5rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #334155;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  cursor: pointer;
}
.vm-btn-cancel:hover:not(:disabled) {
  background: #f8fafc;
}

.vm-btn-submit {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.5rem 1.125rem;
  font-size: 0.875rem;
  font-weight: 700;
  color: #ffffff;
  background: #1d4ed8;
  border: 1px solid #1d4ed8;
  border-radius: 0.5rem;
  cursor: pointer;
}
.vm-btn-submit:hover:not(:disabled) {
  background: #1e40af;
}
.vm-btn-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.vm-spin {
  animation: spin 0.9s linear infinite;
}

.vm-dossie-card {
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

.vm-dossie-info {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  flex: 1;
  min-width: 200px;
}

.vm-dossie-icon {
  color: #1d4ed8;
  margin-top: 0.1rem;
  flex-shrink: 0;
}

.vm-dossie-title {
  display: block;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #0f172a;
}

.vm-dossie-sub {
  display: block;
  font-size: 0.75rem;
  color: #64748b;
  line-height: 1.35;
}

.vm-dossie-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.vm-dossie-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.4rem 0.7rem;
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #1e3a8a;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 0.375rem;
  cursor: pointer;
}

.vm-dossie-btn:hover:not(:disabled) {
  background: #dbeafe;
  border-color: #93c5fd;
}

.vm-dossie-btn--secondary {
  color: #334155;
  background: #ffffff;
  border-color: #cbd5e1;
}

.vm-dossie-btn--secondary:hover:not(:disabled) {
  background: #f1f5f9;
  color: #0f172a;
}

.vm-dossie-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
