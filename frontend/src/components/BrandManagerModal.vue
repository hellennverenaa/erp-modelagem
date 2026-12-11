<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Loader2, Plus, RefreshCw, X } from '@lucide/vue'
import api from '../api/axios'
import { configStore } from '../api/config.store'
import ConfirmModal from './common/ConfirmModal.vue'
import BrandColorPicker from './common/BrandColorPicker.vue'

interface Marca {
  id: string
  nome: string
  corHex?: string | null
  ativo: boolean
}

const emit = defineEmits<{
  close: []
  created: [marca: Marca]
  updated: [marca: Marca]
  deleted: [marcaId: string]
}>()

const marcas = ref<Marca[]>([])
const nome = ref('')
const corHex = ref<string | null>(null)
const loading = ref(true)
const saving = ref(false)
const updatingId = ref<string | null>(null)
const editingId = ref<string | null>(null)
const editingNome = ref('')
const editingCorHex = ref<string | null>(null)
const errorMessage = ref('')
const marcaParaExcluir = ref<Marca | null>(null)

async function carregarMarcas() {
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await api.get<Marca[]>('/admin/marcas/gerenciamento')
    marcas.value = Array.isArray(data) ? data : []
  } catch (error: any) {
    const status = error?.response?.status
    errorMessage.value = status === 403
      ? 'Somente administradores podem gerenciar marcas.'
      : error?.response?.data?.error || 'Não foi possível carregar as marcas. Verifique a conexão com o servidor.'
  } finally {
    loading.value = false
  }
}

function upsertMarcaLocal(marca: Marca) {
  const existe = marcas.value.some((item) => item.id === marca.id)
  const lista = existe
    ? marcas.value.map((item) => (item.id === marca.id ? marca : item))
    : [...marcas.value, marca]
  marcas.value = lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}

async function cadastrarMarca() {
  const nomeNormalizado = nome.value.trim().replace(/\s+/g, ' ')
  if (!nomeNormalizado || saving.value) return

  saving.value = true
  errorMessage.value = ''
  try {
    const { data } = await api.post<Marca>('/admin/marcas', {
      nome: nomeNormalizado,
      corHex: corHex.value,
    })
    nome.value = ''
    corHex.value = null
    upsertMarcaLocal(data)
    configStore.invalidateMarcas()
    emit('created', data)
  } catch (error: any) {
    errorMessage.value = error?.response?.data?.error || 'Não foi possível cadastrar a marca.'
  } finally {
    saving.value = false
  }
}

async function alternarStatus(marca: Marca) {
  if (updatingId.value) return

  updatingId.value = marca.id
  errorMessage.value = ''
  try {
    const { data } = await api.patch<Marca>(`/admin/marcas/${marca.id}`, { ativo: !marca.ativo })
    upsertMarcaLocal(data)
    configStore.invalidateMarcas()
    emit('updated', data)
  } catch (error: any) {
    errorMessage.value = error?.response?.data?.error || 'Não foi possível atualizar o status da marca.'
  } finally {
    updatingId.value = null
  }
}

function iniciarEdicao(marca: Marca) {
  editingId.value = marca.id
  editingNome.value = marca.nome
  editingCorHex.value = marca.corHex ?? null
  errorMessage.value = ''
}

function cancelarEdicao() {
  editingId.value = null
  editingNome.value = ''
  editingCorHex.value = null
}

async function salvarNome(marca: Marca) {
  const nomeNormalizado = editingNome.value.trim().replace(/\s+/g, ' ')
  if (!nomeNormalizado || updatingId.value) return

  updatingId.value = marca.id
  errorMessage.value = ''
  try {
    const { data } = await api.patch<Marca>(`/admin/marcas/${marca.id}`, {
      nome: nomeNormalizado,
      corHex: editingCorHex.value,
    })
    cancelarEdicao()
    upsertMarcaLocal(data)
    configStore.invalidateMarcas()
    emit('updated', data)
  } catch (error: any) {
    errorMessage.value = error?.response?.data?.error || 'Não foi possível renomear a marca.'
  } finally {
    updatingId.value = null
  }
}

function solicitarExclusaoMarca(marca: Marca) {
  if (updatingId.value) return
  marcaParaExcluir.value = marca
}

function cancelarExclusaoMarca() {
  if (updatingId.value) return
  marcaParaExcluir.value = null
}

async function confirmarExclusaoMarca() {
  const marca = marcaParaExcluir.value
  if (!marca || updatingId.value) return

  updatingId.value = marca.id
  errorMessage.value = ''
  try {
    await api.delete(`/admin/marcas/${marca.id}`)
    configStore.invalidateMarcas()
    marcas.value = marcas.value.filter((item) => item.id !== marca.id)
    emit('deleted', marca.id)
  } catch (error: any) {
    errorMessage.value =
      error?.response?.data?.error ||
      error?.response?.data?.message ||
      error?.message ||
      'Não foi possível excluir a marca.'
  } finally {
    updatingId.value = null
    marcaParaExcluir.value = null
  }
}

onMounted(carregarMarcas)
</script>

<template>
  <Teleport to="body">
    <div class="brand-backdrop" role="presentation" @click.self="emit('close')" @keydown.esc="emit('close')">
      <section
        class="brand-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="brand-manager-title"
      >
        <header class="brand-header">
          <h2 id="brand-manager-title">Gerenciar marcas</h2>
          <button type="button" class="brand-close" aria-label="Fechar" @click="emit('close')">
            <X :size="18" />
          </button>
        </header>

        <div class="brand-content">
          <form class="brand-form" @submit.prevent="cadastrarMarca">
            <label for="brand-name">Nome da marca</label>
            <div class="brand-form-row">
              <input
                id="brand-name"
                v-model="nome"
                type="text"
                maxlength="100"
                autocomplete="organization"
                placeholder="Ex.: Marca Exemplo"
                :disabled="saving"
              />
              <button type="submit" class="brand-primary" :disabled="saving || !nome.trim()">
                <Loader2 v-if="saving" :size="15" class="brand-spin" />
                <Plus v-else :size="15" />
                <span>{{ saving ? 'Salvando...' : 'Cadastrar' }}</span>
              </button>
            </div>
            <div class="brand-color-row">
              <span class="brand-color-label">Cor no dashboard</span>
              <BrandColorPicker v-model="corHex" :disabled="saving" id-prefix="brand-create-color" />
            </div>
          </form>

          <p v-if="errorMessage" class="brand-error" role="alert">{{ errorMessage }}</p>

          <div class="brand-list-heading">
            <h3>Marcas cadastradas</h3>
            <button type="button" class="brand-refresh" :disabled="loading" @click="carregarMarcas">
              <RefreshCw :size="14" :class="{ 'brand-spin': loading }" />
              <span>Atualizar</span>
            </button>
          </div>

          <div v-if="loading" class="brand-state" role="status">Carregando marcas...</div>
          <div v-else-if="marcas.length === 0" class="brand-state">
            Nenhuma marca cadastrada. Cadastre a primeira acima.
          </div>
          <ul v-else class="brand-list">
            <li v-for="marca in marcas" :key="marca.id" class="brand-row">
              <template v-if="editingId === marca.id">
                <div class="brand-edit-stack">
                  <div class="brand-edit-top">
                    <input
                      v-model="editingNome"
                      class="brand-edit-input"
                      type="text"
                      maxlength="100"
                      :aria-label="`Novo nome para ${marca.nome}`"
                    />
                    <button
                      type="button"
                      class="brand-toggle"
                      :disabled="updatingId !== null || !editingNome.trim()"
                      @click="salvarNome(marca)"
                    >
                      {{ updatingId === marca.id ? 'Salvando...' : 'Salvar' }}
                    </button>
                    <button type="button" class="brand-text-button" :disabled="updatingId !== null" @click="cancelarEdicao">
                      Cancelar
                    </button>
                  </div>
                  <BrandColorPicker
                    v-model="editingCorHex"
                    :disabled="updatingId !== null"
                    :id-prefix="`brand-edit-color-${marca.id}`"
                  />
                </div>
              </template>
              <template v-else>
                <span
                  class="brand-color-dot"
                  :style="{ backgroundColor: marca.corHex || '#64748b' }"
                  :title="marca.corHex ? `Cor: ${marca.corHex}` : 'Cor padrão (#64748b)'"
                  aria-hidden="true"
                />
                <span class="brand-name">{{ marca.nome }}</span>
                <span class="brand-status" :class="marca.ativo ? 'is-active' : 'is-inactive'">
                  {{ marca.ativo ? 'Ativa' : 'Inativa' }}
                </span>
                <button type="button" class="brand-text-button" :disabled="updatingId !== null" @click="iniciarEdicao(marca)">
                  Renomear
                </button>
                <button
                  type="button"
                  class="brand-toggle"
                  :disabled="updatingId !== null"
                  @click="alternarStatus(marca)"
                >
                  <Loader2 v-if="updatingId === marca.id" :size="14" class="brand-spin" />
                  <span v-else>{{ marca.ativo ? 'Inativar' : 'Ativar' }}</span>
                </button>
                <button
                  type="button"
                  class="brand-toggle brand-delete"
                  :disabled="updatingId !== null"
                  @click="solicitarExclusaoMarca(marca)"
                >
                  Excluir
                </button>
              </template>
            </li>
          </ul>
        </div>

        <footer class="brand-footer">
          <button type="button" class="brand-secondary" @click="emit('close')">Concluir</button>
        </footer>
      </section>
    </div>

    <ConfirmModal
      :show="marcaParaExcluir !== null"
      title="Excluir marca"
      :message="marcaParaExcluir ? `Deseja excluir a marca &quot;${marcaParaExcluir.nome}&quot;? Esta ação não pode ser desfeita.` : ''"
      confirm-label="Excluir"
      variant="danger"
      :loading="updatingId !== null && updatingId === marcaParaExcluir?.id"
      @cancel="cancelarExclusaoMarca"
      @confirm="confirmarExclusaoMarca"
    />
  </Teleport>
</template>

<style scoped>
.brand-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgba(15, 23, 42, 0.62);
  backdrop-filter: blur(3px);
}

.brand-panel {
  width: min(100%, 34rem);
  max-height: min(90vh, 46rem);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  box-shadow: 0 20px 40px rgba(15, 23, 42, 0.16);
  color: #1e293b;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
}

.brand-header,
.brand-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #f1f5f9;
}

.brand-header h2 { margin: 0; font-size: 1.05rem; font-weight: 700; }
.brand-close { display: grid; place-items: center; width: 2rem; height: 2rem; border: 1px solid #e2e8f0; border-radius: 0.4rem; background: #fff; color: #475569; cursor: pointer; }
.brand-content { display: flex; flex-direction: column; gap: 1rem; padding: 1.25rem; overflow-y: auto; }
.brand-form { display: flex; flex-direction: column; gap: 0.4rem; }
.brand-form label { font-size: 0.78rem; font-weight: 700; color: #334155; }
.brand-form-row { display: flex; gap: 0.5rem; }
.brand-form input { min-width: 0; flex: 1; padding: 0.625rem 0.75rem; border: 1px solid #cbd5e1; border-radius: 0.45rem; color: #1e293b; font: inherit; font-size: 0.85rem; }
.brand-form input:focus { outline: 2px solid rgba(37, 99, 235, 0.18); border-color: #2563eb; }
.brand-primary { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.625rem 0.8rem; border: 1px solid #2563eb; border-radius: 0.45rem; background: #2563eb; color: #fff; font: inherit; font-size: 0.8rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background 0.15s, border-color 0.15s; }
.brand-primary:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; }
.brand-secondary { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.55rem 1rem; border: 1px solid #cbd5e1; border-radius: 0.45rem; background: #fff; color: #334155; font: inherit; font-size: 0.8rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background 0.15s, border-color 0.15s; }
.brand-secondary:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; color: #0f172a; }
.brand-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.brand-error { margin: 0; padding: 0.65rem 0.75rem; border: 1px solid #fecaca; border-radius: 0.45rem; background: #fef2f2; color: #b91c1c; font-size: 0.8rem; }
.brand-list-heading { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding-top: 0.25rem; }
.brand-list-heading h3 { margin: 0; font-size: 0.85rem; font-weight: 800; }
.brand-refresh { display: inline-flex; align-items: center; gap: 0.35rem; border: 0; background: transparent; color: #475569; font: inherit; font-size: 0.75rem; cursor: pointer; }
.brand-refresh:disabled { opacity: 0.5; cursor: not-allowed; }
.brand-state { padding: 1.25rem; border: 1px dashed #cbd5e1; border-radius: 0.5rem; color: #64748b; font-size: 0.8rem; text-align: center; }
.brand-list { display: flex; flex-direction: column; gap: 0.5rem; margin: 0; padding: 0; list-style: none; }
.brand-row { display: flex; align-items: center; gap: 0.65rem; padding: 0.65rem 0.75rem; border: 1px solid #e2e8f0; border-radius: 0.5rem; }
.brand-name { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 0.85rem; font-weight: 650; }
.brand-color-dot { width: 0.65rem; height: 0.65rem; border-radius: 999px; border: 1px solid rgba(15, 23, 42, 0.15); flex-shrink: 0; }
.brand-color-row { display: flex; flex-direction: column; gap: 0.35rem; margin-top: 0.25rem; }
.brand-color-label { font-size: 0.75rem; font-weight: 600; color: #475569; }
.brand-edit-stack { display: flex; flex-direction: column; gap: 0.5rem; width: 100%; }
.brand-edit-top { display: flex; align-items: center; gap: 0.5rem; width: 100%; }
.brand-edit-input { min-width: 0; flex: 1; padding: 0.4rem 0.5rem; border: 1px solid #cbd5e1; border-radius: 0.4rem; color: #0f172a; font: inherit; font-size: 0.82rem; }
.brand-text-button { padding: 0.25rem 0.15rem; border: 0; background: transparent; color: #475569; font: inherit; font-size: 0.72rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
.brand-text-button:hover { color: #0f172a; text-decoration: underline; }
.brand-text-button:disabled { opacity: 0.5; cursor: wait; }
.brand-status { padding: 0.18rem 0.5rem; border: 1px solid #e2e8f0; border-radius: 999px; font-size: 0.68rem; font-weight: 600; }
.brand-status.is-active { background: #f8fafc; color: #334155; }
.brand-status.is-inactive { background: #f1f5f9; color: #64748b; }
.brand-toggle { min-width: 4.2rem; padding: 0.35rem 0.5rem; border: 1px solid #e2e8f0; border-radius: 0.4rem; background: #fff; color: #475569; font: inherit; font-size: 0.72rem; font-weight: 600; cursor: pointer; transition: background 0.15s, border-color 0.15s, color 0.15s; }
.brand-toggle:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; color: #1e293b; }
.brand-delete:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; color: #0f172a; }
.brand-toggle:disabled { opacity: 0.55; cursor: wait; }
.brand-footer { justify-content: flex-end; border-top: 1px solid #f1f5f9; border-bottom: 0; }
.brand-secondary { padding-inline: 1rem; }
.brand-spin { animation: brand-spin 0.9s linear infinite; }
@keyframes brand-spin { to { transform: rotate(360deg); } }

@media (max-width: 520px) {
  .brand-form-row { flex-direction: column; }
  .brand-primary { width: 100%; }
  .brand-row { flex-wrap: wrap; }
  .brand-name { flex-basis: calc(100% - 5rem); }
}
</style>
