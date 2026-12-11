<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import {
  Archive,
  ChevronRight,
  Pencil,
  RotateCcw,
  Scissors,
  Workflow,
  X,
} from '@lucide/vue'
import { formatDate } from '../../utils/date'
import type { Modelo } from '../../composables/useGestaoModelos'

const props = defineProps<{
  modelValue: boolean
  modelo: Modelo | null
  podeEditarCatalogo: boolean
  podeAcessarRotas: boolean
  busy?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  'editar-pecas': [modelo: Modelo]
  'abrir-rota': [modelo: Modelo]
  'editar-dados': [modelo: Modelo]
  'toggle-ativo': [modelo: Modelo]
}>()

const statusLabel = computed(() => {
  if (!props.modelo) return ''
  if (props.modelo.ativo === false) return 'Inativo'
  const map: Record<string, string> = {
    CADASTRADO: 'Cadastrado',
    EM_TESTE: 'Em Teste',
    LIBERADO: 'Liberado',
    NAO_LIBERADO: 'Não Liberado',
  }
  return map[props.modelo.status] ?? props.modelo.status
})

const pecasCountLabel = computed(() => {
  const total =
    typeof props.modelo?.pecasCount === 'number'
      ? props.modelo.pecasCount
      : (props.modelo?.pecas?.length ?? 0)
  if (total === 0) return 'Sem peças vinculadas'
  return `${total} peça${total !== 1 ? 's' : ''}`
})

const isInativo = computed(() => props.modelo?.ativo === false)
const hasAnyAction = computed(() => props.podeEditarCatalogo || props.podeAcessarRotas)

function fechar() {
  emit('update:modelValue', false)
}

function acionar(evento: 'editar-pecas' | 'abrir-rota' | 'editar-dados' | 'toggle-ativo') {
  if (!props.modelo || props.busy) return
  if (isInativo.value && (evento === 'editar-pecas' || evento === 'abrir-rota')) return
  const target = props.modelo
  fechar()
  if (evento === 'editar-pecas') emit('editar-pecas', target)
  else if (evento === 'abrir-rota') emit('abrir-rota', target)
  else if (evento === 'editar-dados') emit('editar-dados', target)
  else if (evento === 'toggle-ativo') emit('toggle-ativo', target)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.modelValue) {
    event.preventDefault()
    fechar()
  }
}

watch(
  () => props.modelValue,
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
        v-if="modelValue && modelo"
        class="hub-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modelo-hub-title"
        @click.self="fechar"
      >
        <div class="hub-panel">
          <div class="hub-header">
            <div class="hub-header-info">
              <div class="hub-code-row">
                <span class="hub-code">{{ modelo.codigoProduto }}</span>
                <span class="hub-status-pill">{{ statusLabel }}</span>
              </div>
              <h2 id="modelo-hub-title" class="hub-title">
                {{ modelo.nome }}
              </h2>
              <p class="hub-meta">
                <span>{{ modelo.marca?.nome ?? 'Sem marca' }} · </span>
                <span>{{ pecasCountLabel }} · </span>
                <span>Cadastrado em {{ formatDate(modelo.createdAt) }}</span>
              </p>
            </div>
            <button
              type="button"
              class="hub-close"
              aria-label="Fechar ações do modelo"
              @click="fechar"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </div>

          <div class="hub-body">
            <button
              v-if="podeEditarCatalogo"
              type="button"
              class="hub-action"
              :disabled="busy || isInativo"
              @click="acionar('editar-pecas')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Scissors :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Editar Peças</strong>
                <span>{{ isInativo ? 'Reative o modelo para editar peças' : 'Vincular peças do catálogo e definir setores de corte' }}</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <button
              v-if="podeAcessarRotas"
              type="button"
              class="hub-action"
              :disabled="busy || isInativo"
              @click="acionar('abrir-rota')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Workflow :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Abrir Construtor de Rota</strong>
                <span>{{ isInativo ? 'Reative o modelo para editar a rota' : 'Configurar fluxo de setores e SLAs deste modelo' }}</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <button
              v-if="podeEditarCatalogo"
              type="button"
              class="hub-action"
              :disabled="busy"
              @click="acionar('editar-dados')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Pencil :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>Editar Dados do Modelo</strong>
                <span>Alterar marca, código do produto, nome ou data de corte</span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <button
              v-if="podeEditarCatalogo"
              type="button"
              class="hub-action hub-action--subtle-danger"
              :disabled="busy"
              @click="acionar('toggle-ativo')"
            >
              <div class="hub-action-icon" aria-hidden="true">
                <Archive v-if="modelo.ativo !== false" :size="18" />
                <RotateCcw v-else :size="18" />
              </div>
              <div class="hub-action-text">
                <strong>{{ modelo.ativo !== false ? 'Inativar Modelo' : 'Reativar Modelo' }}</strong>
                <span>
                  {{ modelo.ativo !== false
                    ? 'Ocultar modelo da seleção para novas ordens de teste'
                    : 'Tornar este modelo disponível novamente no catálogo' }}
                </span>
              </div>
              <ChevronRight :size="16" class="hub-action-arrow" aria-hidden="true" />
            </button>

            <p v-if="!hasAnyAction" class="hub-readonly-note">
              Você possui acesso somente de visualização para este modelo.
            </p>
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
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  box-shadow: 0 20px 45px rgba(15, 23, 42, 0.18);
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
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 0.75rem;
  font-weight: 600;
  color: #334155;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  padding: 0.15rem 0.5rem;
  border-radius: 0.375rem;
  font-variant-numeric: tabular-nums;
}

.hub-status-pill {
  font-size: 0.72rem;
  font-weight: 600;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 0.15rem 0.5rem;
  border-radius: 0.375rem;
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
  transition: background-color 0.15s, color 0.15s;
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

.hub-action:hover:not(:disabled) {
  border-color: #93c5fd;
  background: #f8fafc;
}

.hub-action:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.hub-action--subtle-danger:hover:not(:disabled) {
  border-color: #cbd5e1;
  background: #f8fafc;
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

.hub-action-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.hub-action-text strong {
  font-size: 0.875rem;
  font-weight: 600;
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

.hub-readonly-note {
  margin: 0;
  padding: 0.75rem;
  border-radius: 0.5rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 0.8125rem;
  color: #64748b;
  text-align: center;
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
