<script setup lang="ts">
import { ref, watch } from 'vue'
import { AlertCircle, Loader2, Workflow, X } from '@lucide/vue'
import type { TransicaoFluxoItem } from '../../api/configuracoes-sistema.service'
import {
  formatarIdentificadorFluxo,
  formatarPermissaoFluxo,
} from '../../composables/useConfiguracoesSistema'

const props = defineProps<{
  transicao: TransicaoFluxoItem | null
  podeEditar: boolean
  busy: boolean
  onSave: (
    transicao: TransicaoFluxoItem,
    payload: Partial<
      Pick<TransicaoFluxoItem, 'ativo' | 'exigeChecklist' | 'bloqueiaSeDivergencia' | 'descricao' | 'ordem'>
    >,
  ) => Promise<{ ok: boolean; error?: string }>
  onDelete: (transicao: TransicaoFluxoItem) => Promise<{ ok: boolean; error?: string }>
}>()

const emit = defineEmits<{
  close: []
}>()

const exigeChecklist = ref(false)
const bloqueiaSeDivergencia = ref(false)
const ativo = ref(true)
const ordem = ref(0)
const descricao = ref('')
const errorMsg = ref('')
const confirmandoExclusao = ref(false)

watch(
  () => props.transicao,
  (t) => {
    errorMsg.value = ''
    confirmandoExclusao.value = false
    if (!t) return
    exigeChecklist.value = t.exigeChecklist
    bloqueiaSeDivergencia.value = t.bloqueiaSeDivergencia
    ativo.value = t.ativo
    ordem.value = t.ordem
    descricao.value = t.descricao ?? ''
  },
  { immediate: true },
)

async function salvar() {
  if (!props.transicao || props.busy || !props.podeEditar) return
  errorMsg.value = ''
  const res = await props.onSave(props.transicao, {
    exigeChecklist: exigeChecklist.value,
    bloqueiaSeDivergencia: bloqueiaSeDivergencia.value,
    ativo: ativo.value,
    ordem: Number(ordem.value) || 0,
    descricao: descricao.value.trim() || null,
  })
  if (res.ok) emit('close')
  else errorMsg.value = res.error || 'Erro ao salvar regra da esteira.'
}

async function confirmarExclusao() {
  if (!props.transicao || props.busy || !props.podeEditar) return
  errorMsg.value = ''
  const res = await props.onDelete(props.transicao)
  if (res.ok) emit('close')
  else {
    confirmandoExclusao.value = false
    errorMsg.value = res.error || 'Não foi possível excluir a regra da esteira.'
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="transicao"
        class="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="Gerenciar Regra da Esteira"
        @click.self="!busy && emit('close')"
        @keydown.esc="!busy && emit('close')"
      >
        <section class="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <header class="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div class="flex items-center gap-2.5">
              <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Workflow :size="18" />
              </div>
              <div>
                <h3 class="text-base font-semibold text-slate-900">Gerenciar Regra da Esteira</h3>
                <p class="text-xs text-slate-500">
                  {{ formatarIdentificadorFluxo(transicao.statusOrigem) }} →
                  {{ formatarIdentificadorFluxo(transicao.statusDestino) }}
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

            <div class="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div>
                <span class="block text-slate-500">Ação</span>
                <span class="font-semibold text-slate-900">
                  {{ formatarIdentificadorFluxo(transicao.acaoNecessaria) }}
                </span>
              </div>
              <div>
                <span class="block text-slate-500">Responsável</span>
                <span class="font-semibold text-slate-900">
                  {{ formatarPermissaoFluxo(transicao.permissaoNecessaria) }}
                </span>
              </div>
            </div>

            <div
              v-if="confirmandoExclusao"
              class="rounded-lg border border-slate-200 bg-slate-50 p-4"
              role="region"
              aria-label="Confirmar exclusão da regra"
            >
              <p class="text-sm font-semibold text-slate-900">Excluir esta regra da esteira?</p>
              <p class="mt-1 text-xs text-slate-600">
                A transição será removida permanentemente do banco de dados.
              </p>
              <div class="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  class="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  :disabled="busy"
                  @click="confirmandoExclusao = false"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                  :disabled="busy"
                  @click="confirmarExclusao"
                >
                  <Loader2 v-if="busy" :size="14" class="animate-spin" />
                  <span>Confirmar exclusão</span>
                </button>
              </div>
            </div>

            <template v-else>
              <div class="flex flex-col gap-2.5">
                <label class="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 hover:bg-slate-50">
                  <div>
                    <span class="block text-sm font-medium text-slate-900">Exige Checklist</span>
                    <span class="text-xs text-slate-500">Exige checklist concluído antes de avançar</span>
                  </div>
                  <input
                    v-model="exigeChecklist"
                    type="checkbox"
                    class="h-4 w-4 rounded border-slate-300 text-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </label>

                <label class="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 hover:bg-slate-50">
                  <div>
                    <span class="block text-sm font-medium text-slate-900">Bloqueia Divergência</span>
                    <span class="text-xs text-slate-500">Impede avanço enquanto houver divergências abertas</span>
                  </div>
                  <input
                    v-model="bloqueiaSeDivergencia"
                    type="checkbox"
                    class="h-4 w-4 rounded border-slate-300 text-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </label>

                <label class="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 hover:bg-slate-50">
                  <div>
                    <span class="block text-sm font-medium text-slate-900">Regra Ativa</span>
                    <span class="text-xs text-slate-500">Habilita ou desabilita esta transição na esteira</span>
                  </div>
                  <input
                    v-model="ativo"
                    type="checkbox"
                    class="h-4 w-4 rounded border-slate-300 text-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </label>
              </div>

              <div class="grid grid-cols-3 gap-3">
                <div class="flex flex-col gap-1.5">
                  <label class="text-xs font-semibold text-slate-700" for="regra-ordem">Ordem</label>
                  <input
                    id="regra-ordem"
                    v-model.number="ordem"
                    type="number"
                    min="0"
                    max="10000"
                    class="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </div>
                <div class="col-span-2 flex flex-col gap-1.5">
                  <label class="text-xs font-semibold text-slate-700" for="regra-desc">Descrição</label>
                  <input
                    id="regra-desc"
                    v-model="descricao"
                    type="text"
                    maxlength="500"
                    placeholder="Opcional"
                    class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                    :disabled="!podeEditar || busy"
                  />
                </div>
              </div>
            </template>
          </div>

          <footer
            v-if="!confirmandoExclusao"
            class="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5"
          >
            <button
              v-if="podeEditar"
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              :disabled="busy"
              @click="confirmandoExclusao = true"
            >
              Excluir regra
            </button>
            <span v-else />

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
                @click="salvar"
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
