<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Loader2,
  Route,
  Scissors,
  Search,
  Upload,
  X,
} from '@lucide/vue'
import api, { isTransientApiFailure } from '../../api/axios'
import { authStore } from '../../api/auth.store'
import type { Planta } from '../../api/config.store'
import type { Marca, MaquinaOpcao } from '../../composables/useGestaoModelos'
import { gerarUuidV4 } from '../../composables/useKioskQueue'

export interface FichaTecnicaAlerta {
  tipo: string
  mensagem: string
  detalhes?: Record<string, unknown>
}

export interface FichaTecnicaPecaPreview {
  catalogoPecaId: string
  numero: string
  codigoPecaErp: string
  nome: string
  descricao: string | null
  camadas: string | null
  componenteOrigem: string | null
  setorCorteOpcaoId: string
  setorCorteOpcaoValor: string
  setorCorteOpcaoLabel: string
}

export interface FichaTecnicaRotaEtapaPreview {
  setorId: string
  setorNome: string
  setorTipo: string | null
  ordem: number
  slaAlvoMin: number
  obrigatorio: boolean
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
  bipagemApenasSaida: boolean
  origemProcesso: string
}

export interface FichaTecnicaPreviewResult {
  modelo: {
    codigoProduto: string
    referencia: string | null
    nome: string
    cor: string | null
    existenteId: string | null
  }
  marca: { id: string; nome: string } | null
  pecas: FichaTecnicaPecaPreview[]
  rotaSugerida: FichaTecnicaRotaEtapaPreview[]
  incluirPreFabricado: boolean
  incluirVulcanizado: boolean
  alertas: FichaTecnicaAlerta[]
}

export interface FichaTecnicaImportResult {
  operacao: 'CRIADO' | 'ATUALIZADO'
  modelo: {
    id: string
    codigoProduto: string
    nome: string
    marcaId: string
    marcaNome: string
  }
  plantaId: string
  totalPecas: number
  totalEtapasRota: number
  rotaVersao: number
  alertas: FichaTecnicaAlerta[]
}

const props = defineProps<{
  modelValue: boolean
  marcas: Marca[]
  maquinasCorte: MaquinaOpcao[]
  plantas: Planta[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  imported: [result: FichaTecnicaImportResult]
  error: [message: string]
}>()

const step = ref<1 | 2>(1)
const selectedFile = ref<File | null>(null)
const isDragging = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)

const loadingPreview = ref(false)
const loadingImport = ref(false)
const errorBanner = ref('')

const preview = ref<FichaTecnicaPreviewResult | null>(null)
const selectedPlantaId = ref('')
const selectedMarcaId = ref('')
const incluirPreFabricado = ref(false)
const incluirVulcanizado = ref(false)
const pecasEditable = ref<FichaTecnicaPecaPreview[]>([])
const rotaEditable = ref<FichaTecnicaRotaEtapaPreview[]>([])

const showPecasEditor = ref(false)
const showRotaEditor = ref(false)
const searchPeca = ref('')
const bulkSetorCorteId = ref('')

let previewAbortController: AbortController | null = null
let pendingIdempotencyKey: string | null = null

const isAdminAutomacao = computed(() => authStore.isAdminAutomacao.value)
const showPlantaSelector = computed(() => isAdminAutomacao.value && props.plantas.length > 1)
const activePlantaId = computed(
  () => selectedPlantaId.value || authStore.user.value?.plantaId || props.plantas[0]?.id || '',
)

const marcaIdentificada = computed(() => Boolean(preview.value?.marca?.id))

const resumoSetoresCorte = computed(() => {
  const counts = new Map<string, number>()
  for (const peca of pecasEditable.value) {
    const label = peca.setorCorteOpcaoLabel || 'Sem setor'
    counts.set(label, (counts.get(label) || 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
})

const filteredPecasEditable = computed(() => {
  const q = searchPeca.value.trim().toLowerCase()
  if (!q) return pecasEditable.value
  return pecasEditable.value.filter(
    (p) =>
      p.nome.toLowerCase().includes(q) ||
      p.numero.toLowerCase().includes(q) ||
      p.codigoPecaErp.toLowerCase().includes(q),
  )
})

const canConfirm = computed(() => {
  if (!preview.value || loadingPreview.value || loadingImport.value) return false
  if (!selectedMarcaId.value) return false
  if (pecasEditable.value.length === 0 || rotaEditable.value.length === 0) return false
  return true
})

function resetState() {
  previewAbortController?.abort()
  previewAbortController = null
  pendingIdempotencyKey = null
  step.value = 1
  selectedFile.value = null
  isDragging.value = false
  loadingPreview.value = false
  loadingImport.value = false
  errorBanner.value = ''
  preview.value = null
  selectedMarcaId.value = ''
  incluirPreFabricado.value = false
  incluirVulcanizado.value = false
  pecasEditable.value = []
  rotaEditable.value = []
  showPecasEditor.value = false
  showRotaEditor.value = false
  searchPeca.value = ''
  bulkSetorCorteId.value = ''
  selectedPlantaId.value = authStore.user.value?.plantaId || props.plantas[0]?.id || ''
}

watch(
  () => props.modelValue,
  (isOpen) => {
    if (isOpen) {
      resetState()
    } else {
      previewAbortController?.abort()
    }
  },
)

onUnmounted(() => {
  previewAbortController?.abort()
})

function closeModal() {
  if (loadingImport.value) return
  emit('update:modelValue', false)
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.modelValue && !loadingImport.value) {
    closeModal()
  }
}

watch(
  () => props.modelValue,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) window.addEventListener('keydown', handleKeydown)
    else window.removeEventListener('keydown', handleKeydown)
  },
)

function formatSlaTotal(min: number): string {
  const safe = Math.max(1, Math.min(10080, Math.round(min || 1)))
  const h = Math.floor(safe / 60)
  const m = safe % 60
  if (h > 0 && m > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (h > 0) return `${h}h`
  return `${m}m`
}

function getHoras(min: number): number {
  return Math.floor(Math.max(1, min) / 60)
}

function getMinutos(min: number): number {
  return Math.max(1, min) % 60
}

function updateEtapaSla(index: number, horasRaw: string, minutosRaw: string) {
  const etapa = rotaEditable.value[index]
  if (!etapa) return
  const h = Math.max(0, Math.min(168, Number(horasRaw) || 0))
  const m = Math.max(0, Math.min(59, Number(minutosRaw) || 0))
  const total = Math.max(1, Math.min(10080, h * 60 + m))
  etapa.slaAlvoMin = total
}

function selecionarSubsetorPecaPorId(catalogoPecaId: string, opcaoId: string) {
  const peca = pecasEditable.value.find((p) => p.catalogoPecaId === catalogoPecaId)
  const opcao = props.maquinasCorte.find((m) => m.id === opcaoId)
  if (!peca || !opcao) return
  peca.setorCorteOpcaoId = opcao.id
  peca.setorCorteOpcaoValor = opcao.valor
  peca.setorCorteOpcaoLabel = opcao.label
}

function aplicarSetorCorteATodas() {
  const opcao = props.maquinasCorte.find((m) => m.id === bulkSetorCorteId.value)
  if (!opcao) return
  for (const peca of pecasEditable.value) {
    peca.setorCorteOpcaoId = opcao.id
    peca.setorCorteOpcaoValor = opcao.valor
    peca.setorCorteOpcaoLabel = opcao.label
  }
}

function buildOverridesMap(): Record<string, string> {
  const map: Record<string, string> = {}
  for (const p of pecasEditable.value) {
    if (p.catalogoPecaId && p.setorCorteOpcaoId) {
      map[p.catalogoPecaId] = p.setorCorteOpcaoId
    }
  }
  return map
}

function buildSlasMap(): Record<string, number> {
  const map: Record<string, number> = {}
  for (const r of rotaEditable.value) {
    if (r.setorId && r.slaAlvoMin > 0) {
      map[r.setorId] = r.slaAlvoMin
    }
  }
  return map
}

async function requestPreview(file: File, preserveEdits = false) {
  previewAbortController?.abort()
  const controller = new AbortController()
  previewAbortController = controller

  loadingPreview.value = true
  errorBanner.value = ''

  try {
    const formData = new FormData()
    formData.append('arquivo', file)
    if (activePlantaId.value) {
      formData.append('plantaId', activePlantaId.value)
    }
    if (preserveEdits) {
      if (selectedMarcaId.value) formData.append('marcaId', selectedMarcaId.value)
      formData.append('incluirPreFabricado', String(incluirPreFabricado.value))
      formData.append('incluirVulcanizado', String(incluirVulcanizado.value))
      const overrides = buildOverridesMap()
      if (Object.keys(overrides).length > 0) {
        formData.append('pecasOverrides', JSON.stringify(overrides))
      }
      const slas = buildSlasMap()
      if (Object.keys(slas).length > 0) {
        formData.append('slasPorSetor', JSON.stringify(slas))
      }
    }

    const { data } = await api.post<FichaTecnicaPreviewResult>(
      '/admin/modelos/importar-ficha-tecnica/preview',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: controller.signal,
      },
    )

    preview.value = data
    incluirPreFabricado.value = data.incluirPreFabricado
    incluirVulcanizado.value = data.incluirVulcanizado
    if (!preserveEdits || !selectedMarcaId.value) {
      selectedMarcaId.value = data.marca?.id || ''
    }
    pecasEditable.value = data.pecas.map((p) => ({ ...p }))
    rotaEditable.value = data.rotaSugerida.map((r) => ({ ...r }))
    step.value = 2
  } catch (err: any) {
    if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
      return
    }
    const msg =
      err?.response?.data?.error ||
      'Não foi possível analisar o arquivo CTORE002. Verifique se o CSV está completo.'
    errorBanner.value = msg
  } finally {
    if (previewAbortController === controller) {
      loadingPreview.value = false
    }
  }
}

function processFile(file: File | null | undefined) {
  if (!file) return
  if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
    errorBanner.value = 'Selecione um arquivo CSV válido exportado pelo relatório CTORE002.'
    return
  }
  selectedFile.value = file
  pendingIdempotencyKey = null
  showPecasEditor.value = false
  showRotaEditor.value = false
  searchPeca.value = ''
  bulkSetorCorteId.value = ''
  void requestPreview(file, false)
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  processFile(file)
  input.value = ''
}

function handleDrop(event: DragEvent) {
  isDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  processFile(file)
}

function togglePreFabricado() {
  if (!selectedFile.value || loadingPreview.value || loadingImport.value) return
  incluirPreFabricado.value = !incluirPreFabricado.value
  void requestPreview(selectedFile.value, true)
}

function toggleVulcanizado() {
  if (!selectedFile.value || loadingPreview.value || loadingImport.value) return
  incluirVulcanizado.value = !incluirVulcanizado.value
  void requestPreview(selectedFile.value, true)
}

async function handleConfirmImport() {
  if (!preview.value || loadingImport.value) return

  if (!selectedMarcaId.value) {
    errorBanner.value = 'Selecione a marca do modelo antes de confirmar a importação.'
    return
  }

  loadingImport.value = true
  errorBanner.value = ''
  if (!pendingIdempotencyKey) {
    pendingIdempotencyKey = gerarUuidV4()
  }

  try {
    const payload = {
      ...(activePlantaId.value ? { plantaId: activePlantaId.value } : {}),
      marcaId: selectedMarcaId.value,
      modelo: {
        codigoProduto: preview.value.modelo.codigoProduto,
        nome: preview.value.modelo.nome,
        referencia: preview.value.modelo.referencia,
        cor: preview.value.modelo.cor,
      },
      pecas: pecasEditable.value.map((p) => ({
        catalogoPecaId: p.catalogoPecaId,
        setorCorteOpcaoId: p.setorCorteOpcaoId,
        descricao: p.descricao,
      })),
      rota: rotaEditable.value.map((r, idx) => ({
        setorId: r.setorId,
        ordem: r.ordem || idx + 1,
        slaAlvoMin: Math.max(1, Math.min(10080, Math.round(r.slaAlvoMin || 1))),
        obrigatorio: r.obrigatorio,
        tipoExecucao: r.tipoExecucao,
        bipagemApenasSaida: r.bipagemApenasSaida,
      })),
      incluirPreFabricado: incluirPreFabricado.value,
      incluirVulcanizado: incluirVulcanizado.value,
    }

    const { data } = await api.post<FichaTecnicaImportResult>(
      '/admin/modelos/importar-ficha-tecnica',
      payload,
      {
        headers: {
          'Idempotency-Key': pendingIdempotencyKey,
        },
      },
    )

    pendingIdempotencyKey = null
    emit('imported', data)
    emit('update:modelValue', false)
  } catch (err: any) {
    if (!isTransientApiFailure(err)) {
      pendingIdempotencyKey = null
    }
    const msg =
      err?.response?.data?.error || 'Erro ao importar ficha técnica. Tente novamente.'
    errorBanner.value = msg
    emit('error', msg)
  } finally {
    loadingImport.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="ft-modal">
      <div
        v-if="modelValue"
        class="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ft-modal-title"
        @click.self="closeModal"
      >
        <div
          class="ft-panel bg-white border border-slate-200 rounded-2xl shadow-2xl max-h-[90vh] w-full max-w-2xl flex flex-col overflow-hidden"
        >
          <!-- Cabeçalho branco limpo (idêntico ao ModeloWizardModal.vue) -->
          <div class="bg-white border-b border-slate-100 px-6 py-5 flex items-center justify-between shrink-0">
            <div class="flex items-center gap-3">
              <div
                class="w-10 h-10 rounded-xl bg-brand-primary text-white flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <FileSpreadsheet :size="18" />
              </div>
              <div>
                <h2 id="ft-modal-title" class="text-lg font-bold text-slate-900 leading-tight">
                  Importar Ficha Técnica
                </h2>
                <p class="text-xs font-medium text-slate-500 mt-0.5">
                  <span class="font-bold text-slate-900">Passo {{ step }} de 2</span>
                  — {{ step === 1 ? 'Arquivo do ERP' : 'Conferência rápida' }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="w-8 h-8 flex items-center justify-center border border-slate-200 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50"
              :disabled="loadingImport"
              aria-label="Fechar modal de importação"
              @click="closeModal"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>

          <!-- Corpo central com scroll suave -->
          <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 space-y-5">
            <div
              v-if="errorBanner"
              class="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
              role="alert"
            >
              <AlertTriangle :size="16" class="shrink-0 mt-0.5" aria-hidden="true" />
              <span>{{ errorBanner }}</span>
            </div>

            <!-- PASSO 1: ARQUIVO DO ERP -->
            <template v-if="step === 1">
              <div v-if="showPlantaSelector" class="space-y-1.5">
                <label for="ft-planta-select" class="block text-xs font-bold text-slate-700">
                  Planta de Destino
                </label>
                <select
                  id="ft-planta-select"
                  v-model="selectedPlantaId"
                  class="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                >
                  <option v-for="planta in plantas" :key="planta.id" :value="planta.id">
                    {{ planta.nome }}{{ planta.cidade ? ` — ${planta.cidade}` : '' }}
                  </option>
                </select>
              </div>

              <div
                class="border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors"
                :class="
                  isDragging
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-300 hover:border-blue-600 hover:bg-blue-50/40'
                "
                @dragover.prevent="isDragging = true"
                @dragleave.prevent="isDragging = false"
                @drop.prevent="handleDrop"
                @click="fileInputRef?.click()"
              >
                <input
                  ref="fileInputRef"
                  type="file"
                  accept=".csv,text/csv"
                  class="sr-only"
                  aria-label="Selecionar arquivo RPT-CTORE002 CSV"
                  @change="handleFileChange"
                />
                <div
                  class="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto mb-3"
                  aria-hidden="true"
                >
                  <Loader2 v-if="loadingPreview" :size="24" class="animate-spin text-slate-900" />
                  <Upload v-else :size="24" />
                </div>
                <p class="text-sm font-bold text-slate-900">
                  {{
                    loadingPreview
                      ? 'Analisando ficha técnica CTORE002...'
                      : 'Arraste o arquivo RPT-CTORE002-*.csv ou clique para selecionar'
                  }}
                </p>
                <p class="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
                  Envie o arquivo exportado diretamente do ERP — não é necessário editar ou formatar a planilha.
                </p>
                <span
                  class="inline-block mt-3 text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md"
                >
                  Formato suportado: CSV
                </span>
              </div>
            </template>

            <!-- PASSO 2: CONFERÊNCIA RÁPIDA (4 BLOCOS LIMPOS) -->
            <template v-else-if="preview">
              <div
                v-if="preview.alertas.length > 0"
                class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
                role="status"
              >
                <AlertTriangle :size="16" class="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                <ul class="space-y-1 list-disc list-inside">
                  <li v-for="(alerta, i) in preview.alertas" :key="i">{{ alerta.mensagem }}</li>
                </ul>
              </div>

              <!-- a) Identificação do Modelo -->
              <section class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span
                      class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/70 font-mono text-xs font-bold shrink-0"
                    >
                      {{ preview.modelo.codigoProduto }}
                    </span>
                    <h3 class="text-sm font-bold text-slate-900 truncate">
                      {{ preview.modelo.nome }}
                    </h3>
                  </div>
                  <span
                    class="px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0"
                    :class="
                      preview.modelo.existenteId
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    "
                  >
                    {{ preview.modelo.existenteId ? 'Atualizar Existente' : 'Novo Modelo' }}
                  </span>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <span class="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Marca
                    </span>
                    <span
                      v-if="marcaIdentificada"
                      class="block text-sm font-semibold text-slate-900 mt-0.5"
                    >
                      {{ preview.marca?.nome }}
                    </span>
                    <select
                      v-else
                      v-model="selectedMarcaId"
                      class="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm text-slate-900 bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                      :class="!selectedMarcaId ? 'border-amber-400 bg-amber-50/40' : 'border-slate-200'"
                      aria-label="Marca do modelo"
                    >
                      <option value="" disabled>Selecione a marca...</option>
                      <option v-for="m in marcas" :key="m.id" :value="m.id">{{ m.nome }}</option>
                    </select>
                  </div>

                  <div v-if="preview.modelo.referencia">
                    <span class="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Referência
                    </span>
                    <span class="block text-sm font-semibold font-mono text-slate-800 mt-0.5">
                      {{ preview.modelo.referencia }}
                    </span>
                  </div>

                  <div v-if="preview.modelo.cor">
                    <span class="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Cor
                    </span>
                    <span class="block text-sm font-semibold text-slate-800 mt-0.5">
                      {{ preview.modelo.cor }}
                    </span>
                  </div>
                </div>
              </section>

              <!-- b) Duas perguntas simples com switch/toggle claro -->
              <section class="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="incluirPreFabricado"
                  :disabled="loadingPreview || loadingImport"
                  class="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/70 transition-colors disabled:opacity-60"
                  @click="togglePreFabricado"
                >
                  <div>
                    <span class="block text-sm font-semibold text-slate-900">
                      A sola é fabricada aqui? (Pré-Fabricado)
                    </span>
                    <span class="block text-xs text-slate-500 mt-0.5">
                      Adiciona a etapa de Pré-Fabricado antes da Montagem
                    </span>
                  </div>
                  <span
                    class="relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors"
                    :class="incluirPreFabricado ? 'bg-brand-primary' : 'bg-slate-200'"
                    aria-hidden="true"
                  >
                    <span
                      class="pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform"
                      :class="incluirPreFabricado ? 'translate-x-5' : 'translate-x-0'"
                    />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  :aria-checked="incluirVulcanizado"
                  :disabled="loadingPreview || loadingImport"
                  class="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/70 transition-colors disabled:opacity-60"
                  @click="toggleVulcanizado"
                >
                  <div>
                    <span class="block text-sm font-semibold text-slate-900">
                      Este modelo possui vira? (Vulcanizado)
                    </span>
                    <span class="block text-xs text-slate-500 mt-0.5">
                      Adiciona a etapa de Vulcanizado em paralelo à Montagem
                    </span>
                  </div>
                  <span
                    class="relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors"
                    :class="incluirVulcanizado ? 'bg-brand-primary' : 'bg-slate-200'"
                    aria-hidden="true"
                  >
                    <span
                      class="pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform"
                      :class="incluirVulcanizado ? 'translate-x-5' : 'translate-x-0'"
                    />
                  </span>
                </button>
              </section>

              <!-- c) Bloco de Peças do Corte (RECOLHIDO por padrão) -->
              <section class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Scissors :size="16" class="text-slate-600 shrink-0" aria-hidden="true" />
                    <span>
                      {{ pecasEditable.length }}
                      {{
                        pecasEditable.length === 1
                          ? 'peça encontrada automaticamente'
                          : 'peças encontradas automaticamente'
                      }}
                    </span>
                  </div>
                </div>

                <div v-if="pecasEditable.length === 0" class="text-xs text-slate-500 py-1">
                  Nenhuma peça válida vinculada ao catálogo oficial foi encontrada nas linhas de Corte.
                </div>

                <template v-else>
                  <div class="flex flex-wrap gap-1.5">
                    <span
                      v-for="item in resumoSetoresCorte"
                      :key="item.label"
                      class="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      {{ item.label }}: <strong class="text-slate-900">{{ item.count }}</strong>
                    </span>
                  </div>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors"
                    :aria-expanded="showPecasEditor"
                    @click="showPecasEditor = !showPecasEditor"
                  >
                    <ChevronDown
                      v-if="showPecasEditor"
                      :size="14"
                      aria-hidden="true"
                    />
                    <ChevronRight v-else :size="14" aria-hidden="true" />
                    <span>Revisar ou alterar corte das peças (opcional)</span>
                  </button>

                  <div v-if="showPecasEditor" class="pt-3 border-t border-slate-100 space-y-3">
                    <!-- Aplicar mesmo setor para todas -->
                    <div class="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2">
                      <label class="block text-xs font-bold text-slate-700">
                        Aplicar mesmo setor de corte para todas as peças
                      </label>
                      <div class="flex flex-col sm:flex-row gap-2">
                        <select
                          v-model="bulkSetorCorteId"
                          class="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                          aria-label="Setor de corte para aplicar a todas as peças"
                        >
                          <option value="" disabled>Escolha um setor de corte...</option>
                          <option v-for="op in maquinasCorte" :key="op.id" :value="op.id">
                            {{ op.label }}
                          </option>
                        </select>
                        <button
                          type="button"
                          :disabled="!bulkSetorCorteId"
                          class="px-3 py-1.5 rounded-lg bg-brand-primary hover:bg-brand-primary-hover text-white text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                          @click="aplicarSetorCorteATodas"
                        >
                          Aplicar a todas
                        </button>
                      </div>
                    </div>

                    <!-- Busca simples -->
                    <div class="relative">
                      <Search
                        :size="14"
                        class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        v-model="searchPeca"
                        type="search"
                        placeholder="Buscar por nome ou número da peça..."
                        class="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                      />
                    </div>

                    <!-- Lista compacta com 1 select por peça -->
                    <div class="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      <div
                        v-if="filteredPecasEditable.length === 0"
                        class="px-3 py-4 text-center text-xs text-slate-500"
                      >
                        Nenhuma peça encontrada para "{{ searchPeca }}".
                      </div>
                      <div
                        v-for="peca in filteredPecasEditable"
                        :key="peca.catalogoPecaId"
                        class="px-3 py-2 flex items-center justify-between gap-3 bg-white"
                      >
                        <div class="flex items-center gap-2 min-w-0">
                          <span
                            class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/70 font-mono text-[11px] font-bold shrink-0"
                          >
                            {{ peca.numero }}
                          </span>
                          <div class="min-w-0">
                            <span class="block text-xs font-semibold text-slate-900 truncate">
                              {{ peca.nome }}
                            </span>
                            <span class="block text-[11px] text-slate-400">
                              ERP {{ peca.codigoPecaErp }}
                              <template v-if="peca.camadas"> · {{ peca.camadas }}</template>
                            </span>
                          </div>
                        </div>

                        <select
                          :value="peca.setorCorteOpcaoId"
                          :aria-label="`Setor de corte para ${peca.nome}`"
                          class="w-40 shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                          @change="
                            selecionarSubsetorPecaPorId(
                              peca.catalogoPecaId,
                              ($event.target as HTMLSelectElement).value,
                            )
                          "
                        >
                          <option v-for="op in maquinasCorte" :key="op.id" :value="op.id">
                            {{ op.label }}
                          </option>
                        </select>
                      </div>
                    </div>
                  </div>
                </template>
              </section>

              <!-- d) Bloco da Rota de Produção (RECOLHIDO por padrão) -->
              <section class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Route :size="16" class="text-slate-600 shrink-0" aria-hidden="true" />
                    <span>Rota de Produção ({{ rotaEditable.length }} etapas)</span>
                  </div>
                  <span
                    v-if="loadingPreview"
                    class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500"
                  >
                    <Loader2 :size="12" class="animate-spin" aria-hidden="true" />
                    Atualizando...
                  </span>
                </div>

                <div v-if="rotaEditable.length === 0" class="text-xs text-slate-500 py-1">
                  Nenhuma etapa de rota pôde ser gerada para a planta selecionada.
                </div>

                <template v-else>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <template v-for="(etapa, idx) in rotaEditable" :key="`${etapa.setorId}-${idx}`">
                      <span
                        class="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800"
                      >
                        {{ etapa.setorNome }}
                      </span>
                      <ChevronRight
                        v-if="idx < rotaEditable.length - 1"
                        :size="13"
                        class="text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                    </template>
                  </div>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors"
                    :aria-expanded="showRotaEditor"
                    @click="showRotaEditor = !showRotaEditor"
                  >
                    <ChevronDown
                      v-if="showRotaEditor"
                      :size="14"
                      aria-hidden="true"
                    />
                    <ChevronRight v-else :size="14" aria-hidden="true" />
                    <span>Ajustar tempos por setor (opcional)</span>
                  </button>

                  <div
                    v-if="showRotaEditor"
                    class="pt-3 border-t border-slate-100 divide-y divide-slate-100"
                  >
                    <div
                      v-for="(etapa, idx) in rotaEditable"
                      :key="`edit-${etapa.setorId}-${idx}`"
                      class="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="text-xs font-mono font-bold text-slate-400 shrink-0">
                          #{{ etapa.ordem }}
                        </span>
                        <span class="text-xs font-semibold text-slate-900 truncate">
                          {{ etapa.setorNome }}
                        </span>
                      </div>

                      <div class="flex items-center gap-1.5 shrink-0 text-xs text-slate-600">
                        <Clock :size="13" class="text-slate-400" aria-hidden="true" />
                        <label class="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max="168"
                            class="w-12 rounded-md border border-slate-200 px-1.5 py-1 text-center text-xs font-semibold text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                            :value="getHoras(etapa.slaAlvoMin)"
                            :aria-label="`Horas de SLA para ${etapa.setorNome}`"
                            @input="
                              updateEtapaSla(
                                idx,
                                ($event.target as HTMLInputElement).value,
                                String(getMinutos(etapa.slaAlvoMin)),
                              )
                            "
                          />
                          <span>h</span>
                        </label>
                        <label class="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max="59"
                            class="w-12 rounded-md border border-slate-200 px-1.5 py-1 text-center text-xs font-semibold text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                            :value="getMinutos(etapa.slaAlvoMin)"
                            :aria-label="`Minutos de SLA para ${etapa.setorNome}`"
                            @input="
                              updateEtapaSla(
                                idx,
                                String(getHoras(etapa.slaAlvoMin)),
                                ($event.target as HTMLInputElement).value,
                              )
                            "
                          />
                          <span>m</span>
                        </label>
                        <span class="w-14 text-right font-mono text-[11px] font-semibold text-slate-500">
                          {{ formatSlaTotal(etapa.slaAlvoMin) }}
                        </span>
                      </div>
                    </div>
                  </div>
                </template>
              </section>
            </template>
          </div>

          <!-- Rodapé fixo -->
          <div class="bg-white border-t border-slate-100 px-6 py-4 flex items-center justify-between gap-3 shrink-0">
            <button
              v-if="step === 1"
              type="button"
              class="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-2.5 rounded-xl transition-colors disabled:opacity-50"
              :disabled="loadingImport"
              @click="closeModal"
            >
              Cancelar
            </button>
            <button
              v-else
              type="button"
              class="inline-flex items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-2.5 rounded-xl transition-colors disabled:opacity-50"
              :disabled="loadingImport || loadingPreview"
              @click="step = 1"
            >
              <ArrowLeft :size="15" aria-hidden="true" />
              <span>Trocar arquivo</span>
            </button>

            <div v-if="step === 2" class="flex items-center gap-2.5">
              <button
                type="button"
                class="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-2.5 rounded-xl transition-colors disabled:opacity-50"
                :disabled="loadingImport"
                @click="closeModal"
              >
                Cancelar
              </button>
              <button
                id="btn-confirmar-importacao-ctore002"
                type="button"
                class="bg-brand-primary hover:bg-brand-primary-hover text-white font-bold text-sm px-5 py-2.5 rounded-xl inline-flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                :disabled="!canConfirm"
                @click="handleConfirmImport"
              >
                <Loader2 v-if="loadingImport" :size="15" class="animate-spin" aria-hidden="true" />
                <CheckCircle2 v-else :size="15" aria-hidden="true" />
                <span>{{ loadingImport ? 'Importando...' : 'Confirmar e Importar' }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ft-modal-enter-active,
.ft-modal-leave-active {
  transition: opacity 0.2s ease;
}

.ft-modal-enter-active .ft-panel,
.ft-modal-leave-active .ft-panel {
  transition: transform 0.25s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.2s ease;
}

.ft-modal-enter-from,
.ft-modal-leave-to {
  opacity: 0;
}

.ft-modal-enter-from .ft-panel,
.ft-modal-leave-to .ft-panel {
  transform: translateY(1rem) scale(0.98);
  opacity: 0;
}
</style>
