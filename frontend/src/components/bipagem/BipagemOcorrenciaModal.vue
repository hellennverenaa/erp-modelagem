<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertTriangle, Check, ChevronDown, ChevronUp, Loader2, Search, Upload, X } from '@lucide/vue'

export interface OcorrenciaFormModel {
  ordemTesteId: string
  setorId: string
  titulo: string
  descricao: string
  tipoOcorrencia: string
  gravidade: string
  interrompeSla: boolean
  pecasAfetadasIds: string[]
}

export interface PecaOcorrenciaOption {
  id: string
  nome: string
  numero?: string | null
  setorCorteLabel?: string | null
}

const props = withDefaults(
  defineProps<{
    show: boolean
    loadingOcorrencia: boolean
    form: OcorrenciaFormModel
    ordemCodigoBarras?: string | null
    setorNome?: string | null
    podeInterromperSla: boolean
    fotoPreview: string | null
    pecasDisponiveis?: PecaOcorrenciaOption[]
    loadingPecas?: boolean
    filtradoPorSetorCorte?: boolean
    errorMessage?: string | null
  }>(),
  {
    ordemCodigoBarras: null,
    setorNome: null,
    pecasDisponiveis: () => [],
    loadingPecas: false,
    filtradoPorSetorCorte: false,
    errorMessage: null,
  },
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit'): void
  (e: 'update:form', value: OcorrenciaFormModel): void
  (e: 'photo-selected', event: Event): void
  (e: 'remove-photo'): void
}>()

const fotoInputRef = ref<HTMLInputElement | null>(null)
const pecasExpandidas = ref(true)
const buscaPeca = ref('')

const isOutroTipoOcorrencia = computed(() => props.form.tipoOcorrencia === 'OUTRO')

const pecasSelecionadasSet = computed(() => new Set(props.form.pecasAfetadasIds || []))

const pecasFiltradas = computed(() => {
  const termo = buscaPeca.value.trim().toLowerCase()
  if (!termo) return props.pecasDisponiveis
  return props.pecasDisponiveis.filter((peca) => {
    const nome = peca.nome.toLowerCase()
    const numero = (peca.numero ?? '').toLowerCase()
    return nome.includes(termo) || numero.includes(termo)
  })
})

function updateField<K extends keyof OcorrenciaFormModel>(key: K, value: OcorrenciaFormModel[K]) {
  emit('update:form', {
    ...props.form,
    [key]: value,
  })
}

function togglePeca(pecaId: string) {
  const atuais = props.form.pecasAfetadasIds || []
  const existe = atuais.includes(pecaId)
  const proximas = existe ? atuais.filter((id) => id !== pecaId) : [...atuais, pecaId]
  updateField('pecasAfetadasIds', proximas)
}

function limparPecasSelecionadas() {
  updateField('pecasAfetadasIds', [])
}

function handleRemovePhoto() {
  if (fotoInputRef.value) fotoInputRef.value.value = ''
  emit('remove-photo')
}
</script>

<template>
  <Transition name="block-pop">
    <div
      v-if="show"
      class="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-ocorrencia-title"
      @click.self="!loadingOcorrencia && emit('close')"
    >
      <div class="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <!-- Cabeçalho limpo com OP e Setor em uma única linha discreta -->
        <div class="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div class="min-w-0">
            <h2 id="modal-ocorrencia-title" class="text-base font-bold tracking-tight text-slate-900">
              Registrar Ocorrência
            </h2>
            <p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>
                OP:
                <strong class="font-semibold text-slate-700">{{ ordemCodigoBarras || '—' }}</strong>
              </span>
              <span aria-hidden="true" class="text-slate-300">•</span>
              <span>
                Setor:
                <strong class="font-semibold text-slate-700">{{ setorNome || '—' }}</strong>
              </span>
            </p>
          </div>
          <button
            type="button"
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            :disabled="loadingOcorrencia"
            aria-label="Fechar modal"
            @click="emit('close')"
          >
            <X :size="18" aria-hidden="true" />
          </button>
        </div>

        <form class="flex min-h-0 flex-1 flex-col" novalidate @submit.prevent="emit('submit')">
          <div class="space-y-3 overflow-y-auto px-5 py-4">
            <div
              v-if="errorMessage"
              role="alert"
              class="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              <AlertTriangle :size="15" class="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{{ errorMessage }}</span>
            </div>
            <!-- Título -->
            <div>
              <label
                :for="isOutroTipoOcorrencia ? 'modal-titulo-outro' : 'modal-titulo'"
                class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                {{ isOutroTipoOcorrencia ? 'Qual ocorrência?' : 'Título' }}
              </label>
              <input
                :id="isOutroTipoOcorrencia ? 'modal-titulo-outro' : 'modal-titulo'"
                :value="form.titulo"
                type="text"
                maxlength="200"
                class="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                :placeholder="
                  isOutroTipoOcorrencia
                    ? 'Descreva resumidamente a ocorrência'
                    : 'Ex: Faca quebrada na máquina'
                "
                required
                @input="updateField('titulo', ($event.target as HTMLInputElement).value)"
              />
            </div>

            <!-- Tipo + Gravidade -->
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  for="modal-tipo"
                  class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Tipo de Ocorrência
                </label>
                <select
                  id="modal-tipo"
                  :value="form.tipoOcorrencia"
                  class="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                  required
                  @change="updateField('tipoOcorrencia', ($event.target as HTMLSelectElement).value)"
                >
                  <option value="GARGALO_MAQUINA">Gargalo de Máquina</option>
                  <option value="FALTA_MATERIAL">Falta de Material</option>
                  <option value="PROBLEMA_QUALIDADE">Problema de Qualidade</option>
                  <option value="BLOQUEIO_PROCESSO">Bloqueio de Processo</option>
                  <option value="ACIDENTE_TRABALHO">Acidente de Trabalho</option>
                  <option value="LIBERACAO_PARCIAL">Liberação parcial</option>
                  <option value="AGUARDANDO_RESPOSTA_SUL">Aguardando resposta do Sul</option>
                  <option value="OUTRO">Outro</option>
                </select>
              </div>

              <div>
                <label
                  for="modal-gravidade"
                  class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Gravidade
                </label>
                <select
                  id="modal-gravidade"
                  :value="form.gravidade"
                  class="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                  required
                  @change="updateField('gravidade', ($event.target as HTMLSelectElement).value)"
                >
                  <option value="BAIXA">Baixa</option>
                  <option value="MEDIA">Média</option>
                  <option value="ALTA">Alta</option>
                  <option value="CRITICA">Crítica</option>
                </select>
              </div>
            </div>

            <!-- Seleção de Peças Afetadas (recolhível e compacta) -->
            <div class="rounded-xl border border-slate-200 bg-slate-50/70">
              <div class="flex items-center justify-between gap-2 px-3 py-2">
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-2 text-left"
                  :aria-expanded="pecasExpandidas"
                  @click="pecasExpandidas = !pecasExpandidas"
                >
                  <span class="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    {{ filtradoPorSetorCorte ? 'Peças do setor afetadas' : 'Peças do modelo (opcional)' }}
                  </span>
                  <span
                    v-if="pecasSelecionadasSet.size > 0"
                    class="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700"
                  >
                    {{ pecasSelecionadasSet.size }}
                  </span>
                </button>

                <div class="flex items-center gap-1.5">
                  <button
                    v-if="pecasSelecionadasSet.size > 0"
                    type="button"
                    class="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-700"
                    @click="limparPecasSelecionadas"
                  >
                    Limpar
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70"
                    aria-label="Alternar lista de peças"
                    @click="pecasExpandidas = !pecasExpandidas"
                  >
                    <ChevronUp v-if="pecasExpandidas" :size="15" aria-hidden="true" />
                    <ChevronDown v-else :size="15" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div v-if="pecasExpandidas" class="border-t border-slate-200/80 px-3 py-2.5">
                <div v-if="loadingPecas" class="flex items-center gap-2 py-1 text-xs text-slate-500">
                  <Loader2 :size="14" class="animate-spin text-blue-600" aria-hidden="true" />
                  <span>Carregando peças...</span>
                </div>

                <template v-else-if="pecasDisponiveis.length > 0">
                  <div v-if="pecasDisponiveis.length > 6" class="relative mb-2">
                    <Search
                      :size="14"
                      class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      v-model="buscaPeca"
                      type="search"
                      placeholder="Buscar peça por nome ou número..."
                      class="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  <div
                    v-if="pecasFiltradas.length > 0"
                    class="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pr-0.5"
                  >
                    <button
                      v-for="peca in pecasFiltradas"
                      :key="peca.id"
                      type="button"
                      class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors"
                      :class="
                        pecasSelecionadasSet.has(peca.id)
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      "
                      :aria-pressed="pecasSelecionadasSet.has(peca.id)"
                      @click="togglePeca(peca.id)"
                    >
                      <Check
                        v-if="pecasSelecionadasSet.has(peca.id)"
                        :size="12"
                        class="shrink-0 text-blue-600"
                        aria-hidden="true"
                      />
                      <span v-if="peca.numero" class="font-mono text-[11px] opacity-75">
                        {{ peca.numero }}
                      </span>
                      <span>{{ peca.nome }}</span>
                    </button>
                  </div>

                  <p v-else class="py-1 text-xs text-slate-500">
                    Nenhuma peça encontrada para "{{ buscaPeca }}".
                  </p>
                </template>

                <p v-else class="py-1 text-xs text-slate-500">
                  {{
                    filtradoPorSetorCorte
                      ? 'Nenhuma peça vinculada a este setor de corte nesta ordem.'
                      : 'Nenhuma peça cadastrada para este modelo.'
                  }}
                </p>
              </div>
            </div>

            <!-- Descrição -->
            <div>
              <label
                for="modal-descricao"
                class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Descrição
              </label>
              <textarea
                id="modal-descricao"
                :value="form.descricao"
                rows="2"
                class="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                placeholder="Descreva o problema ocorrido..."
                required
                @input="updateField('descricao', ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
            </div>

            <!-- SLA + Evidência (compactos) -->
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div
                v-if="podeInterromperSla"
                class="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
              >
                <div class="min-w-0">
                  <span class="block text-xs font-semibold text-slate-700">
                    Pausar relógio (SLA)
                  </span>
                  <span class="block text-[11px] text-slate-500">
                    Interrompe o tempo no setor
                  </span>
                </div>
                <label class="relative inline-flex shrink-0 cursor-pointer items-center" for="modal-sla-toggle">
                  <input
                    id="modal-sla-toggle"
                    type="checkbox"
                    class="peer sr-only"
                    :checked="form.interrompeSla"
                    @change="updateField('interrompeSla', ($event.target as HTMLInputElement).checked)"
                  />
                  <div
                    class="h-5 w-9 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus:ring-2 peer-focus:ring-blue-500/30"
                  ></div>
                </label>
              </div>

              <div :class="podeInterromperSla ? '' : 'sm:col-span-2'">
                <div
                  v-if="!fotoPreview"
                  role="button"
                  tabindex="0"
                  class="flex h-full min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-700"
                  @click="fotoInputRef?.click()"
                  @keydown.enter.prevent="fotoInputRef?.click()"
                >
                  <Upload :size="15" aria-hidden="true" />
                  <span>Anexar foto (evidência)</span>
                  <input
                    ref="fotoInputRef"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    class="hidden"
                    @change="emit('photo-selected', $event)"
                  />
                </div>

                <div
                  v-else
                  class="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                >
                  <div class="flex min-w-0 items-center gap-2">
                    <img
                      :src="fotoPreview"
                      class="h-9 w-9 shrink-0 rounded object-cover border border-slate-200"
                      alt="Pré-visualização da evidência"
                    />
                    <span class="truncate text-xs font-medium text-slate-700">Foto anexada</span>
                  </div>
                  <button
                    type="button"
                    class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                    aria-label="Remover foto"
                    @click="handleRemovePhoto"
                  >
                    <X :size="14" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Rodapé padronizado -->
          <div class="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="loadingOcorrencia"
              @click="emit('close')"
            >
              Cancelar
            </button>
            <button
              type="submit"
              class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="loadingOcorrencia"
            >
              <Loader2 v-if="loadingOcorrencia" :size="16" class="animate-spin" aria-hidden="true" />
              <Check v-else :size="16" aria-hidden="true" />
              <span>{{ loadingOcorrencia ? 'Registrando...' : 'Registrar Ocorrência' }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.block-pop-enter-active {
  transition: all 0.2s cubic-bezier(0.32, 0.72, 0, 1);
}
.block-pop-leave-active {
  transition: all 0.15s ease;
}
.block-pop-enter-from {
  opacity: 0;
  transform: translateY(-6px) scale(0.97);
}
.block-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
