<script setup lang="ts">
import { ref, watch } from 'vue'
import { AlertCircle, Loader2, Plus, X } from '@lucide/vue'

const props = defineProps<{
  show: boolean
  saving: boolean
  etapasSugeridas: string[]
  permissoesSugeridas: string[]
  onCreate: (payload: {
    statusOrigem: string
    statusDestino: string
    acaoNecessaria: string
    permissaoNecessaria?: string | null
    exigeChecklist?: boolean
    bloqueiaSeDivergencia?: boolean
    descricao?: string | null
    ordem?: number
    ativo?: boolean
  }) => Promise<{ ok: boolean; error?: string }>
}>()

const emit = defineEmits<{
  close: []
}>()

const statusOrigem = ref('')
const statusDestino = ref('')
const acaoNecessaria = ref('')
const permissaoNecessaria = ref('')
const exigeChecklist = ref(false)
const bloqueiaSeDivergencia = ref(false)
const ativo = ref(true)
const ordem = ref<number | null>(null)
const descricao = ref('')
const errorMsg = ref('')

watch(
  () => props.show,
  (aberto) => {
    if (!aberto) return
    statusOrigem.value = ''
    statusDestino.value = ''
    acaoNecessaria.value = ''
    permissaoNecessaria.value = ''
    exigeChecklist.value = false
    bloqueiaSeDivergencia.value = false
    ativo.value = true
    ordem.value = null
    descricao.value = ''
    errorMsg.value = ''
  },
)

async function submit() {
  if (props.saving) return
  if (!statusOrigem.value.trim() || !statusDestino.value.trim() || !acaoNecessaria.value.trim()) {
    errorMsg.value = 'Etapa atual, próxima etapa e ação são obrigatórias.'
    return
  }

  errorMsg.value = ''
  const res = await props.onCreate({
    statusOrigem: statusOrigem.value.trim(),
    statusDestino: statusDestino.value.trim(),
    acaoNecessaria: acaoNecessaria.value.trim(),
    permissaoNecessaria: permissaoNecessaria.value.trim() || null,
    exigeChecklist: exigeChecklist.value,
    bloqueiaSeDivergencia: bloqueiaSeDivergencia.value,
    ativo: ativo.value,
    ordem: ordem.value !== null && Number.isFinite(ordem.value) ? ordem.value : undefined,
    descricao: descricao.value.trim() || null,
  })
  if (res.ok) emit('close')
  else errorMsg.value = res.error || 'Erro ao cadastrar regra da esteira.'
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="show"
        class="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="Nova Regra da Esteira"
        @click.self="!saving && emit('close')"
        @keydown.esc="!saving && emit('close')"
      >
        <section class="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <header class="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div class="flex items-center gap-2.5">
              <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Plus :size="18" />
              </div>
              <div>
                <h3 class="text-base font-semibold text-slate-900">Nova Regra da Esteira</h3>
                <p class="text-xs text-slate-500">Defina a transição entre etapas e seus critérios</p>
              </div>
            </div>
            <button
              type="button"
              class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              aria-label="Fechar modal"
              :disabled="saving"
              @click="emit('close')"
            >
              <X :size="18" />
            </button>
          </header>

          <form class="flex flex-col gap-4 p-5" @submit.prevent="submit">
            <div
              v-if="errorMsg"
              role="alert"
              class="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700"
            >
              <AlertCircle :size="16" class="mt-0.5 shrink-0 text-slate-500" />
              <span>{{ errorMsg }}</span>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <label class="text-xs font-semibold text-slate-700" for="nova-regra-origem">
                  Etapa Atual *
                </label>
                <input
                  id="nova-regra-origem"
                  v-model="statusOrigem"
                  list="lista-etapas-esteira"
                  type="text"
                  placeholder="Ex: EM_CORTE"
                  class="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-blue-600"
                  required
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <label class="text-xs font-semibold text-slate-700" for="nova-regra-destino">
                  Próxima Etapa *
                </label>
                <input
                  id="nova-regra-destino"
                  v-model="statusDestino"
                  list="lista-etapas-esteira"
                  type="text"
                  placeholder="Ex: INSPECAO_QUALIDADE"
                  class="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-blue-600"
                  required
                />
              </div>
            </div>

            <datalist id="lista-etapas-esteira">
              <option v-for="etapa in etapasSugeridas" :key="etapa" :value="etapa" />
            </datalist>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <label class="text-xs font-semibold text-slate-700" for="nova-regra-acao">
                  Ação *
                </label>
                <input
                  id="nova-regra-acao"
                  v-model="acaoNecessaria"
                  type="text"
                  placeholder="Ex: CONCLUIR_CORTE"
                  class="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-blue-600"
                  required
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <label class="text-xs font-semibold text-slate-700" for="nova-regra-permissao">
                  Responsável / Permissão
                </label>
                <input
                  id="nova-regra-permissao"
                  v-model="permissaoNecessaria"
                  list="lista-permissoes-esteira"
                  type="text"
                  placeholder="Opcional (Qualquer operador)"
                  class="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-blue-600"
                />
                <datalist id="lista-permissoes-esteira">
                  <option v-for="perm in permissoesSugeridas" :key="perm" :value="perm" />
                </datalist>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-3">
              <div class="flex flex-col gap-1.5">
                <label class="text-xs font-semibold text-slate-700" for="nova-regra-ordem">
                  Ordem
                </label>
                <input
                  id="nova-regra-ordem"
                  v-model.number="ordem"
                  type="number"
                  min="0"
                  max="10000"
                  placeholder="Auto"
                  class="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-blue-600"
                />
              </div>
              <div class="col-span-2 flex flex-col gap-1.5">
                <label class="text-xs font-semibold text-slate-700" for="nova-regra-desc">
                  Descrição
                </label>
                <input
                  id="nova-regra-desc"
                  v-model="descricao"
                  type="text"
                  maxlength="500"
                  placeholder="Resumo operacional (opcional)"
                  class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <input v-model="exigeChecklist" type="checkbox" class="h-4 w-4 rounded border-slate-300 text-blue-600" />
                <span>Exige Checklist</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <input v-model="bloqueiaSeDivergencia" type="checkbox" class="h-4 w-4 rounded border-slate-300 text-blue-600" />
                <span>Bloqueia Divergência</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <input v-model="ativo" type="checkbox" class="h-4 w-4 rounded border-slate-300 text-blue-600" />
                <span>Ativa</span>
              </label>
            </div>

            <footer class="mt-1 flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                :disabled="saving"
                @click="emit('close')"
              >
                Cancelar
              </button>
              <button
                type="submit"
                class="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
                :disabled="saving"
              >
                <Loader2 v-if="saving" :size="15" class="animate-spin" />
                <span>Cadastrar Regra</span>
              </button>
            </footer>
          </form>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
