<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, Building2, Layers, Loader2, Tag, X } from '@lucide/vue'
import type {
  ConfigOpcaoItem,
  MarcaItem,
  PlantaItem,
  SetorItem,
} from '../../api/configuracoes-sistema.service'
import { initSlaDraft, type UnidadeSla } from '../../composables/useConfiguracoesSistema'
import BrandColorPicker from '../common/BrandColorPicker.vue'

export type ItemActionTarget =
  | { kind: 'planta'; item: PlantaItem }
  | { kind: 'setor'; item: SetorItem }
  | { kind: 'marca'; item: MarcaItem }
  | { kind: 'opcao'; item: ConfigOpcaoItem }

const props = defineProps<{
  target: ItemActionTarget | null
  podeEditar: boolean
  busy: boolean
  onSavePlanta: (
    planta: PlantaItem,
    payload: Partial<Pick<PlantaItem, 'nome' | 'cidade' | 'estado' | 'ativo'>>,
  ) => Promise<{ ok: boolean; error?: string }>
  onSaveSetor: (
    setor: SetorItem,
    payload: Partial<Pick<SetorItem, 'nome' | 'isCondicional' | 'ativo' | 'slaPadraoMin'>>,
  ) => Promise<{ ok: boolean; error?: string }>
  onSaveMarca: (
    marca: MarcaItem,
    payload: { nome?: string; corHex?: string | null; ativo?: boolean },
  ) => Promise<{ ok: boolean; error?: string }>
  onDeleteMarca: (marca: MarcaItem) => Promise<{ ok: boolean; error?: string }>
  onSaveOpcao: (
    opcao: ConfigOpcaoItem,
    payload: { label?: string; ativo?: boolean; ordem?: number },
  ) => Promise<{ ok: boolean; error?: string }>
  onDeleteOpcao: (opcao: ConfigOpcaoItem) => Promise<{ ok: boolean; error?: string }>
}>()

const emit = defineEmits<{
  close: []
}>()

const errorMsg = ref('')
const confirmMode = ref<'none' | 'inativar' | 'excluir'>('none')

const plantaNome = ref('')
const plantaCidade = ref('')
const plantaEstado = ref('')

const setorNome = ref('')
const setorCondicional = ref(false)
const setorSlaValor = ref(8)
const setorSlaUnidade = ref<UnidadeSla>('h')

const marcaNome = ref('')
const marcaCorHex = ref<string | null>(null)

const opcaoLabel = ref('')
const opcaoOrdem = ref(0)

watch(
  () => props.target,
  (t) => {
    errorMsg.value = ''
    confirmMode.value = 'none'
    if (!t) return
    if (t.kind === 'planta') {
      plantaNome.value = t.item.nome
      plantaCidade.value = t.item.cidade ?? ''
      plantaEstado.value = t.item.estado ?? ''
    } else if (t.kind === 'setor') {
      setorNome.value = t.item.nome
      setorCondicional.value = t.item.isCondicional
      const draft = initSlaDraft(t.item.slaPadraoMin)
      setorSlaValor.value = draft.valor
      setorSlaUnidade.value = draft.unidade
    } else if (t.kind === 'marca') {
      marcaNome.value = t.item.nome
      marcaCorHex.value = t.item.corHex ?? null
    } else if (t.kind === 'opcao') {
      opcaoLabel.value = t.item.label
      opcaoOrdem.value = t.item.ordem
    }
  },
  { immediate: true },
)

const modalTitle = computed(() => {
  if (!props.target) return ''
  if (props.target.kind === 'planta') return 'Gerenciar Planta Fabril'
  if (props.target.kind === 'setor') return 'Gerenciar Setor'
  if (props.target.kind === 'marca') return 'Gerenciar Marca'
  return 'Gerenciar Opção do Catálogo'
})

const isAtivo = computed(() => props.target?.item.ativo ?? true)
const canDelete = computed(() => props.target?.kind === 'marca' || props.target?.kind === 'opcao')

function trocarUnidadeSla(novaUnidade: UnidadeSla) {
  if (setorSlaUnidade.value === novaUnidade) return
  const convertido =
    novaUnidade === 'min'
      ? Math.min(10080, Math.max(1, Math.round(setorSlaValor.value * 60)))
      : Math.min(168, Math.max(1, Math.round(setorSlaValor.value / 60)))
  setorSlaValor.value = convertido
  setorSlaUnidade.value = novaUnidade
}

async function salvarAlteracoes() {
  if (!props.target || props.busy || !props.podeEditar) return
  errorMsg.value = ''

  if (props.target.kind === 'planta') {
    const nome = plantaNome.value.trim()
    if (!nome) {
      errorMsg.value = 'Informe o nome da planta.'
      return
    }
    const res = await props.onSavePlanta(props.target.item, {
      nome,
      cidade: plantaCidade.value.trim() || undefined,
      estado: plantaEstado.value.trim().toUpperCase() || undefined,
    })
    if (res.ok) emit('close')
    else errorMsg.value = res.error || 'Erro ao salvar planta.'
    return
  }

  if (props.target.kind === 'setor') {
    const nome = setorNome.value.trim()
    if (!nome) {
      errorMsg.value = 'Informe o nome do setor.'
      return
    }
    const totalMin =
      setorSlaUnidade.value === 'h'
        ? Math.round(setorSlaValor.value * 60)
        : Math.round(setorSlaValor.value)
    if (totalMin < 1 || totalMin > 10080) {
      errorMsg.value = 'O tempo padrão deve ficar entre 1 minuto e 168 horas (10080 min).'
      return
    }
    const res = await props.onSaveSetor(props.target.item, {
      nome,
      isCondicional: setorCondicional.value,
      slaPadraoMin: totalMin,
    })
    if (res.ok) emit('close')
    else errorMsg.value = res.error || 'Erro ao salvar setor.'
    return
  }

  if (props.target.kind === 'marca') {
    const nome = marcaNome.value.trim()
    if (!nome) {
      errorMsg.value = 'Informe o nome da marca.'
      return
    }
    const res = await props.onSaveMarca(props.target.item, {
      nome,
      corHex: marcaCorHex.value,
    })
    if (res.ok) emit('close')
    else errorMsg.value = res.error || 'Erro ao salvar marca.'
    return
  }

  if (props.target.kind === 'opcao') {
    const label = opcaoLabel.value.trim()
    if (!label) {
      errorMsg.value = 'Informe o nome de exibição.'
      return
    }
    const res = await props.onSaveOpcao(props.target.item, {
      label,
      ordem: Number(opcaoOrdem.value) || 0,
    })
    if (res.ok) emit('close')
    else errorMsg.value = res.error || 'Erro ao salvar opção.'
  }
}

async function executarToggleStatus(novoStatus: boolean) {
  if (!props.target || props.busy || !props.podeEditar) return
  errorMsg.value = ''

  let res: { ok: boolean; error?: string }
  if (props.target.kind === 'planta') {
    res = await props.onSavePlanta(props.target.item, { ativo: novoStatus })
  } else if (props.target.kind === 'setor') {
    res = await props.onSaveSetor(props.target.item, { ativo: novoStatus })
  } else if (props.target.kind === 'marca') {
    res = await props.onSaveMarca(props.target.item, { ativo: novoStatus })
  } else {
    res = await props.onSaveOpcao(props.target.item, { ativo: novoStatus })
  }

  if (res.ok) emit('close')
  else {
    confirmMode.value = 'none'
    errorMsg.value = res.error || 'Falha ao atualizar status.'
  }
}

function clicarToggleStatus() {
  if (!props.target || props.busy || !props.podeEditar) return
  if (props.target.item.ativo) {
    confirmMode.value = 'inativar'
  } else {
    void executarToggleStatus(true)
  }
}

async function executarExclusao() {
  if (!props.target || props.busy || !props.podeEditar) return
  errorMsg.value = ''
  let res: { ok: boolean; error?: string } = { ok: false }
  if (props.target.kind === 'marca') {
    res = await props.onDeleteMarca(props.target.item)
  } else if (props.target.kind === 'opcao') {
    res = await props.onDeleteOpcao(props.target.item)
  }

  if (res.ok) emit('close')
  else {
    confirmMode.value = 'none'
    errorMsg.value = res.error || 'Não foi possível excluir o registro.'
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="target"
        class="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        :aria-label="modalTitle"
        @click.self="!busy && emit('close')"
        @keydown.esc="!busy && emit('close')"
      >
        <section class="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <header class="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div class="flex items-center gap-2.5">
              <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Building2 v-if="target.kind === 'planta'" :size="18" />
                <Layers v-else-if="target.kind === 'setor'" :size="18" />
                <Tag v-else :size="18" />
              </div>
              <div>
                <h3 class="text-base font-semibold text-slate-900">{{ modalTitle }}</h3>
                <p class="text-xs text-slate-500">
                  Status atual: {{ isAtivo ? 'Ativo' : 'Inativo' }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              aria-label="Fechar modal"
              :disabled="busy"
              @click="emit('close')"
            >
              <X :size="18" />
            </button>
          </header>

          <div class="flex flex-col gap-4 p-5">
            <div
              v-if="errorMsg"
              role="alert"
              class="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700"
            >
              <AlertCircle :size="16" class="mt-0.5 shrink-0 text-slate-500" />
              <span>{{ errorMsg }}</span>
            </div>

            <!-- Confirmação inline de Inativação / Exclusão -->
            <div
              v-if="confirmMode !== 'none'"
              class="rounded-lg border border-slate-200 bg-slate-50 p-4"
              role="region"
              aria-label="Confirmação da ação"
            >
              <p class="text-sm font-semibold text-slate-900">
                {{
                  confirmMode === 'excluir'
                    ? 'Confirmar exclusão permanente?'
                    : 'Confirmar inativação?'
                }}
              </p>
              <p class="mt-1 text-xs leading-relaxed text-slate-600">
                {{
                  confirmMode === 'excluir'
                    ? 'O registro será removido definitivamente se não possuir vínculos ativos.'
                    : 'O item ficará oculto para novos cadastros até ser reativado.'
                }}
              </p>
              <div class="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  class="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  :disabled="busy"
                  @click="confirmMode = 'none'"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                  :disabled="busy"
                  @click="confirmMode === 'excluir' ? executarExclusao() : executarToggleStatus(false)"
                >
                  <Loader2 v-if="busy" :size="14" class="animate-spin" />
                  <span>{{ confirmMode === 'excluir' ? 'Confirmar exclusão' : 'Confirmar inativação' }}</span>
                </button>
              </div>
            </div>

            <!-- Campos específicos por tipo -->
            <template v-else>
              <template v-if="target.kind === 'planta'">
                <div class="flex flex-col gap-1.5">
                  <label class="text-xs font-semibold text-slate-700" for="modal-planta-nome">
                    Nome da Planta
                  </label>
                  <input
                    id="modal-planta-nome"
                    v-model="plantaNome"
                    type="text"
                    class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </div>
                <div class="grid grid-cols-3 gap-3">
                  <div class="col-span-2 flex flex-col gap-1.5">
                    <label class="text-xs font-semibold text-slate-700" for="modal-planta-cidade">
                      Cidade
                    </label>
                    <input
                      id="modal-planta-cidade"
                      v-model="plantaCidade"
                      type="text"
                      class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                      :disabled="!podeEditar || busy"
                    />
                  </div>
                  <div class="flex flex-col gap-1.5">
                    <label class="text-xs font-semibold text-slate-700" for="modal-planta-uf">
                      UF
                    </label>
                    <input
                      id="modal-planta-uf"
                      v-model="plantaEstado"
                      type="text"
                      maxlength="2"
                      class="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase text-slate-900 outline-none focus:border-blue-600"
                      :disabled="!podeEditar || busy"
                    />
                  </div>
                </div>
              </template>

              <template v-else-if="target.kind === 'setor'">
                <div class="flex flex-col gap-1.5">
                  <label class="text-xs font-semibold text-slate-700" for="modal-setor-nome">
                    Nome do Setor
                  </label>
                  <input
                    id="modal-setor-nome"
                    v-model="setorNome"
                    type="text"
                    class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </div>
                <div class="grid grid-cols-2 gap-3">
                  <div class="flex flex-col gap-1.5">
                    <label class="text-xs font-semibold text-slate-700" for="modal-setor-sla">
                      Tempo Padrão
                    </label>
                    <div class="flex items-center gap-1.5">
                      <input
                        id="modal-setor-sla"
                        v-model.number="setorSlaValor"
                        type="number"
                        min="1"
                        :max="setorSlaUnidade === 'h' ? 168 : 10080"
                        class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 outline-none focus:border-blue-600"
                        :disabled="!podeEditar || busy"
                      />
                      <select
                        :value="setorSlaUnidade"
                        aria-label="Unidade do tempo padrão"
                        class="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-700 outline-none focus:border-blue-600"
                        :disabled="!podeEditar || busy"
                        @change="trocarUnidadeSla(($event.target as HTMLSelectElement).value as UnidadeSla)"
                      >
                        <option value="h">h</option>
                        <option value="min">min</option>
                      </select>
                    </div>
                  </div>
                  <div class="flex flex-col gap-1.5">
                    <label class="text-xs font-semibold text-slate-700" for="modal-setor-regra">
                      Regra na Rota
                    </label>
                    <select
                      id="modal-setor-regra"
                      v-model="setorCondicional"
                      class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                      :disabled="!podeEditar || busy"
                    >
                      <option :value="false">Obrigatório</option>
                      <option :value="true">Condicional</option>
                    </select>
                  </div>
                </div>
              </template>

              <template v-else-if="target.kind === 'marca'">
                <div class="flex flex-col gap-1.5">
                  <label class="text-xs font-semibold text-slate-700" for="modal-marca-nome">
                    Nome da Marca
                  </label>
                  <input
                    id="modal-marca-nome"
                    v-model="marcaNome"
                    type="text"
                    maxlength="100"
                    class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </div>
                <div class="flex flex-col gap-1.5">
                  <span class="text-xs font-semibold text-slate-700">Cor no Dashboard</span>
                  <BrandColorPicker
                    v-model="marcaCorHex"
                    :disabled="!podeEditar || busy"
                    id-prefix="modal-marca-cor"
                  />
                </div>
              </template>

              <template v-else-if="target.kind === 'opcao'">
                <div class="flex flex-col gap-1.5">
                  <span class="text-xs font-semibold text-slate-700">Código Interno</span>
                  <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
                    {{ target.item.valor }}
                  </div>
                </div>
                <div class="grid grid-cols-3 gap-3">
                  <div class="col-span-2 flex flex-col gap-1.5">
                    <label class="text-xs font-semibold text-slate-700" for="modal-opcao-label">
                      Nome de Exibição
                    </label>
                    <input
                      id="modal-opcao-label"
                      v-model="opcaoLabel"
                      type="text"
                      class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                      :disabled="!podeEditar || busy"
                    />
                  </div>
                  <div class="flex flex-col gap-1.5">
                    <label class="text-xs font-semibold text-slate-700" for="modal-opcao-ordem">
                      Ordem
                    </label>
                    <input
                      id="modal-opcao-ordem"
                      v-model.number="opcaoOrdem"
                      type="number"
                      class="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 outline-none focus:border-blue-600"
                      :disabled="!podeEditar || busy"
                    />
                  </div>
                </div>
              </template>
            </template>
          </div>

          <footer
            v-if="confirmMode === 'none'"
            class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5"
          >
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                :disabled="!podeEditar || busy"
                @click="clicarToggleStatus"
              >
                {{ isAtivo ? 'Inativar' : 'Ativar' }}
              </button>
              <button
                v-if="canDelete"
                type="button"
                class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                :disabled="!podeEditar || busy"
                @click="confirmMode = 'excluir'"
              >
                Excluir
              </button>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                :disabled="busy"
                @click="emit('close')"
              >
                Cancelar
              </button>
              <button
                type="button"
                class="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
                :disabled="!podeEditar || busy"
                @click="salvarAlteracoes"
              >
                <Loader2 v-if="busy" :size="15" class="animate-spin" />
                <span>Salvar alterações</span>
              </button>
            </div>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
