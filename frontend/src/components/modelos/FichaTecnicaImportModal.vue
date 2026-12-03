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
import type { Marca } from '../../composables/useGestaoModelos'
import { gerarUuidV4 } from '../../composables/useKioskQueue'
import {
  converterSlaParaMinutos,
  formatarValorSlaParaUnidade,
  inferirUnidadeSla,
  type SlaUnidade,
} from '../../utils/sla'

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
  setorCorteOpcaoId: string | null
  setorCorteOpcaoValor: string | null
  setorCorteOpcaoLabel: string | null
}

export interface FichaTecnicaRotaEtapaPreview {
  setorId: string | null
  setorNome: string
  setorTipo: string | null
  ordem: number
  slaAlvoMin: number
  obrigatorio: boolean
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
  bipagemApenasSaida: boolean
  origemProcesso: string
  pendenteModelagem?: boolean
}

export interface FichaTecnicaModeloExistenteResumo {
  id: string
  codigoProduto: string
  nome: string
  marcaId: string
  marcaNome: string | null
  status: string
  ativo: boolean
}

export interface FichaTecnicaPreviewResult {
  modelo: {
    codigoProduto: string
    referencia: string | null
    nome: string
    cor: string | null
    existenteId: string | null
  }
  modeloJaExiste?: boolean
  modeloExistente?: FichaTecnicaModeloExistenteResumo | null
  marca: { id: string; nome: string } | null
  marcaInferidaNome?: string | null
  marcaSeraCriadaAutomaticamente?: boolean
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
  marcaCriadaAutomaticamente?: boolean
  slasConfiguradosNaImportacao?: boolean
  plantaId: string
  totalPecas: number
  totalEtapasRota: number
  rotaVersao: number
  alertas: FichaTecnicaAlerta[]
}

const props = defineProps<{
  modelValue: boolean
  marcas: Marca[]
  plantas: Planta[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  imported: [result: FichaTecnicaImportResult]
  'use-existing-model': [modeloId: string]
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
const unidadesPorGrupo = ref<Record<string, SlaUnidade>>({})

const showPecasEditor = ref(false)
const showRotaEditor = ref(false)
const searchPeca = ref('')
const CORTE_AUTOMATICO_SLA_KEY = 'CORTE_AUTOMATICO'

interface RotaEtapaAgrupada {
  key: string
  ordem: number
  label: string
  sublabel: string | null
  setorIds: string[]
  slaAlvoMin: number
  isParallel: boolean
  isPendenteModelagem: boolean
}

let previewAbortController: AbortController | null = null
let pendingIdempotencyKey: string | null = null

const isAdminAutomacao = computed(() => authStore.isAdminAutomacao.value)
const showPlantaSelector = computed(() => isAdminAutomacao.value && props.plantas.length > 1)
const activePlantaId = computed(
  () => selectedPlantaId.value || authStore.user.value?.plantaId || props.plantas[0]?.id || '',
)

const marcaSeraCriadaAutomaticamente = computed(() =>
  Boolean(preview.value?.marcaSeraCriadaAutomaticamente && preview.value?.marcaInferidaNome),
)
const marcaIdentificada = computed(
  () => Boolean(preview.value?.marca?.id) || marcaSeraCriadaAutomaticamente.value,
)

const modeloJaExiste = computed(() =>
  Boolean(preview.value?.modeloJaExiste || preview.value?.modelo?.existenteId),
)

const modeloExistenteId = computed(
  () => preview.value?.modeloExistente?.id || preview.value?.modelo?.existenteId || '',
)

const alertasVisiveis = computed(() =>
  (preview.value?.alertas || []).filter((a) => a.tipo !== 'MODELO_JA_CADASTRADO'),
)

const rotaAgrupada = computed<RotaEtapaAgrupada[]>(() => {
  const etapasOrdenadas = [...rotaEditable.value].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
  const groups = new Map<number, FichaTecnicaRotaEtapaPreview[]>()

  for (const etapa of etapasOrdenadas) {
    const ordem = etapa.ordem ?? 0
    const bucket = groups.get(ordem)
    if (bucket) {
      bucket.push(etapa)
    } else {
      groups.set(ordem, [etapa])
    }
  }

  return Array.from(groups.entries()).map(([ordem, etapas]) => {
    const primeira = etapas[0]
    const isPendenteModelagem = etapas.some(
      (e) => e.pendenteModelagem || e.setorTipo === 'CORTE_AUTOMATICO_PENDENTE' || !e.setorId,
    )
    if (isPendenteModelagem) {
      return {
        key: `ordem-${ordem}`,
        ordem,
        label: 'Corte Automático',
        sublabel: 'Máquinas de corte definidas pela Modelagem',
        setorIds: [CORTE_AUTOMATICO_SLA_KEY],
        slaAlvoMin: primeira?.slaAlvoMin || 0,
        isParallel: false,
        isPendenteModelagem: true,
      }
    }
    return {
      key: `ordem-${ordem}`,
      ordem,
      label: etapas.map((e) => e.setorNome).join(' · '),
      sublabel: etapas.length > 1 ? 'Em paralelo' : null,
      setorIds: etapas.map((e) => e.setorId).filter((id): id is string => Boolean(id)),
      slaAlvoMin: primeira?.slaAlvoMin || 0,
      isParallel: etapas.some((e) => e.tipoExecucao === 'PARALELO'),
      isPendenteModelagem: false,
    }
  })
})

watch(
  rotaAgrupada,
  (grupos) => {
    const next: Record<string, SlaUnidade> = { ...unidadesPorGrupo.value }
    for (const grupo of grupos) {
      if (!next[grupo.key]) {
        next[grupo.key] = inferirUnidadeSla(grupo.slaAlvoMin).unidade
      }
    }
    unidadesPorGrupo.value = next
  },
  { immediate: true },
)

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

const canConfirmNew = computed(() => {
  if (!preview.value || modeloJaExiste.value || loadingPreview.value || loadingImport.value) {
    return false
  }
  if (!selectedMarcaId.value && !marcaSeraCriadaAutomaticamente.value) return false
  if (pecasEditable.value.length === 0 || rotaEditable.value.length === 0) return false
  return true
})

const canUpdateExisting = computed(() => {
  if (!preview.value || !modeloJaExiste.value || loadingPreview.value || loadingImport.value) {
    return false
  }
  return rotaEditable.value.length > 0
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
  unidadesPorGrupo.value = {}
  showPecasEditor.value = false
  showRotaEditor.value = false
  searchPeca.value = ''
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

function getUnidadeGrupo(grupo: RotaEtapaAgrupada): SlaUnidade {
  return unidadesPorGrupo.value[grupo.key] ?? inferirUnidadeSla(grupo.slaAlvoMin).unidade
}

function getValorExibidoGrupo(grupo: RotaEtapaAgrupada): number {
  const unidade = getUnidadeGrupo(grupo)
  return formatarValorSlaParaUnidade(grupo.slaAlvoMin, unidade)
}

function updateGroupSla(setorIds: string[], valorRaw: number | string, unidade: SlaUnidade) {
  const parsed = Number(valorRaw)
  if (!Number.isFinite(parsed) || parsed <= 0) return
  const slaMin = converterSlaParaMinutos(parsed, unidade)
  const isCorteAutomatico = setorIds.includes(CORTE_AUTOMATICO_SLA_KEY)
  for (const etapa of rotaEditable.value) {
    const isPendente =
      etapa.pendenteModelagem || etapa.setorTipo === 'CORTE_AUTOMATICO_PENDENTE' || !etapa.setorId
    if ((isCorteAutomatico && isPendente) || (etapa.setorId && setorIds.includes(etapa.setorId))) {
      etapa.slaAlvoMin = slaMin
    }
  }
}

function onChangeUnidadeGrupo(grupo: RotaEtapaAgrupada, novaUnidade: SlaUnidade) {
  unidadesPorGrupo.value = { ...unidadesPorGrupo.value, [grupo.key]: novaUnidade }
  const novoValor = formatarValorSlaParaUnidade(grupo.slaAlvoMin, novaUnidade)
  updateGroupSla(grupo.setorIds, novoValor, novaUnidade)
}

function buildSlasMap(): Record<string, number> {
  const map: Record<string, number> = {}
  for (const r of rotaEditable.value) {
    const isPendente =
      r.pendenteModelagem || r.setorTipo === 'CORTE_AUTOMATICO_PENDENTE' || !r.setorId
    if (isPendente && r.slaAlvoMin > 0) {
      map[CORTE_AUTOMATICO_SLA_KEY] = r.slaAlvoMin
    } else if (r.setorId && !r.pendenteModelagem && r.slaAlvoMin > 0) {
      map[r.setorId] = r.slaAlvoMin
    }
  }
  return map
}

async function requestPreview(file: File, preserveEdits = false) {
  previewAbortController?.abort()
  const controller = new AbortController()
  previewAbortController = controller
  const previousSlas = preserveEdits ? buildSlasMap() : {}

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
      if (Object.keys(previousSlas).length > 0) {
        formData.append('slasPorSetor', JSON.stringify(previousSlas))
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
    rotaEditable.value = data.rotaSugerida.map((r) => {
      const isPendente =
        r.pendenteModelagem || r.setorTipo === 'CORTE_AUTOMATICO_PENDENTE' || !r.setorId
      const slaPreservado = isPendente
        ? previousSlas[CORTE_AUTOMATICO_SLA_KEY]
        : r.setorId
          ? previousSlas[r.setorId]
          : undefined
      return {
        ...r,
        slaAlvoMin: slaPreservado ?? r.slaAlvoMin,
      }
    })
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

function handleUseExistingModel() {
  if (!modeloExistenteId.value || loadingImport.value) return
  emit('use-existing-model', modeloExistenteId.value)
  emit('update:modelValue', false)
}

async function handleConfirmImport(modoAtualizacao?: 'ATUALIZAR_PERMITIDOS') {
  if (!preview.value || loadingImport.value) return
  if (modeloJaExiste.value && modoAtualizacao !== 'ATUALIZAR_PERMITIDOS') return

  if (!selectedMarcaId.value && !marcaSeraCriadaAutomaticamente.value && !modeloJaExiste.value) {
    errorBanner.value = 'Selecione a marca do modelo antes de confirmar a importação.'
    return
  }

  loadingImport.value = true
  errorBanner.value = ''
  if (!pendingIdempotencyKey) {
    pendingIdempotencyKey = gerarUuidV4()
  }

  try {
    const slasPorSetor = buildSlasMap()
    const payload = {
      ...(activePlantaId.value ? { plantaId: activePlantaId.value } : {}),
      ...(selectedMarcaId.value
        ? { marcaId: selectedMarcaId.value }
        : preview.value.marcaInferidaNome
          ? { marcaInferidaNome: preview.value.marcaInferidaNome }
          : {}),
      ...(modoAtualizacao ? { modoAtualizacao } : {}),
      ...(Object.keys(slasPorSetor).length > 0 ? { slasPorSetor } : {}),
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
      rota: rotaEditable.value
        .filter((r) => Boolean(r.setorId) && !r.pendenteModelagem)
        .map((r, idx) => ({
          setorId: r.setorId!,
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
          class="ft-panel bg-white border border-slate-200 rounded-xl shadow-2xl max-h-[90vh] w-full max-w-2xl flex flex-col overflow-hidden"
        >
          <!-- Cabeçalho sóbrio -->
          <div class="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between shrink-0">
            <div class="flex items-center gap-3">
              <div
                class="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <FileSpreadsheet :size="18" />
              </div>
              <div>
                <h2 id="ft-modal-title" class="text-base font-bold text-slate-900 leading-tight">
                  Importar Ficha Técnica
                </h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  <span class="font-semibold text-slate-800">Passo {{ step }} de 2</span>
                  — {{ step === 1 ? 'Arquivo do ERP' : 'Conferência rápida' }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="w-8 h-8 flex items-center justify-center border border-slate-200 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
              :disabled="loadingImport"
              aria-label="Fechar modal de importação"
              @click="closeModal"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>

          <!-- Corpo central -->
          <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 space-y-4">
            <div
              v-if="errorBanner"
              class="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
              role="alert"
            >
              <AlertTriangle :size="16" class="shrink-0 mt-0.5" aria-hidden="true" />
              <span>{{ errorBanner }}</span>
            </div>

            <!-- PASSO 1: ARQUIVO DO ERP -->
            <template v-if="step === 1">
              <div v-if="showPlantaSelector" class="space-y-1.5">
                <label for="ft-planta-select" class="block text-xs font-semibold text-slate-700">
                  Planta de Destino
                </label>
                <select
                  id="ft-planta-select"
                  v-model="selectedPlantaId"
                  class="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                >
                  <option v-for="planta in plantas" :key="planta.id" :value="planta.id">
                    {{ planta.nome }}{{ planta.cidade ? ` — ${planta.cidade}` : '' }}
                  </option>
                </select>
              </div>

              <div
                class="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors"
                :class="
                  isDragging
                    ? 'border-slate-500 bg-slate-50'
                    : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50/70'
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
                  class="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center mx-auto mb-3"
                  aria-hidden="true"
                >
                  <Loader2 v-if="loadingPreview" :size="22" class="animate-spin text-slate-800" />
                  <Upload v-else :size="22" />
                </div>
                <p class="text-sm font-semibold text-slate-900">
                  {{
                    loadingPreview
                      ? 'Analisando ficha técnica CTORE002...'
                      : 'Arraste o arquivo RPT-CTORE002-*.csv ou clique para selecionar'
                  }}
                </p>
                <p class="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
                  Envie o arquivo exportado diretamente do ERP — não é necessário editar ou formatar a planilha.
                </p>
                <span class="block mt-3 text-[11px] font-medium text-slate-500">
                  Formato suportado: CSV
                </span>
              </div>
            </template>

            <!-- PASSO 2: CONFERÊNCIA RÁPIDA -->
            <template v-else-if="preview">
              <!-- Trava para modelo já existente -->
              <div
                v-if="modeloJaExiste"
                class="rounded-lg border border-slate-300 bg-slate-50 p-4 space-y-3"
                role="alert"
              >
                <div class="flex items-start gap-2.5 text-xs text-slate-800">
                  <AlertTriangle :size="16" class="shrink-0 mt-0.5 text-slate-700" aria-hidden="true" />
                  <p class="font-semibold leading-relaxed">
                    Este modelo já está cadastrado no sistema. Não é possível importar a mesma ficha novamente.
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    id="btn-usar-modelo-existente"
                    type="button"
                    class="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-3.5 py-2 rounded-lg transition-colors disabled:opacity-50"
                    :disabled="!modeloExistenteId || loadingImport"
                    @click="handleUseExistingModel"
                  >
                    Usar modelo já cadastrado
                  </button>
                  <button
                    id="btn-atualizar-permitidos-modelo"
                    type="button"
                    class="bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold text-xs px-3.5 py-2 rounded-lg transition-colors disabled:opacity-50"
                    :disabled="!canUpdateExisting"
                    @click="handleConfirmImport('ATUALIZAR_PERMITIDOS')"
                  >
                    {{
                      loadingImport
                        ? 'Atualizando...'
                        : 'Atualizar apenas Pré-Fabricado / Vulcanizado / Tempos'
                    }}
                  </button>
                </div>
              </div>

              <div
                v-if="alertasVisiveis.length > 0"
                class="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700"
                role="status"
              >
                <AlertTriangle :size="15" class="shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
                <ul class="space-y-1 list-disc list-inside">
                  <li v-for="(alerta, i) in alertasVisiveis" :key="i">{{ alerta.mensagem }}</li>
                </ul>
              </div>

              <!-- a) Identificação do Modelo -->
              <section class="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span
                      class="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-mono text-xs font-semibold shrink-0"
                    >
                      {{ preview.modelo.codigoProduto }}
                    </span>
                    <h3 class="text-sm font-bold text-slate-900 truncate">
                      {{ preview.modelo.nome }}
                    </h3>
                  </div>
                  <span class="text-xs font-medium text-slate-500 shrink-0">
                    {{ modeloJaExiste ? 'Modelo já cadastrado' : 'Novo modelo' }}
                  </span>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <span class="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Marca
                    </span>
                    <div
                      v-if="marcaIdentificada"
                      class="mt-0.5 space-y-0.5"
                    >
                      <span class="block text-sm font-semibold text-slate-900">
                        {{ preview.marca?.nome || preview.marcaInferidaNome }}
                      </span>
                      <span
                        v-if="marcaSeraCriadaAutomaticamente"
                        class="block text-xs text-slate-500"
                      >
                        Nova marca — será cadastrada automaticamente
                      </span>
                    </div>
                    <select
                      v-else
                      v-model="selectedMarcaId"
                      class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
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

              <!-- b) Duas perguntas simples -->
              <section class="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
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
                    class="relative inline-flex h-5 w-10 shrink-0 rounded-full border-2 border-transparent transition-colors"
                    :class="incluirPreFabricado ? 'bg-slate-900' : 'bg-slate-200'"
                    aria-hidden="true"
                  >
                    <span
                      class="pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transition-transform"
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
                    class="relative inline-flex h-5 w-10 shrink-0 rounded-full border-2 border-transparent transition-colors"
                    :class="incluirVulcanizado ? 'bg-slate-900' : 'bg-slate-200'"
                    aria-hidden="true"
                  >
                    <span
                      class="pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transition-transform"
                      :class="incluirVulcanizado ? 'translate-x-5' : 'translate-x-0'"
                    />
                  </span>
                </button>
              </section>

              <!-- c) Bloco de Peças do Corte (RECOLHIDO por padrão) -->
              <section class="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Scissors :size="16" class="text-slate-600 shrink-0" aria-hidden="true" />
                    <span>
                      {{ pecasEditable.length }}
                      {{
                        pecasEditable.length === 1
                          ? 'peça identificada e vinculada ao catálogo oficial'
                          : 'peças identificadas e vinculadas ao catálogo oficial'
                      }}
                    </span>
                  </div>
                </div>

                <div v-if="pecasEditable.length === 0" class="text-xs text-slate-500 py-1">
                  Nenhuma peça válida vinculada ao catálogo oficial foi encontrada nas linhas de Corte.
                </div>

                <template v-else>
                  <p class="text-xs text-slate-500 leading-relaxed">
                    A definição da máquina de corte por peça será feita pela Modelagem na aba Modelagem · Pendências.
                  </p>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
                    :aria-expanded="showPecasEditor"
                    @click="showPecasEditor = !showPecasEditor"
                  >
                    <ChevronDown
                      v-if="showPecasEditor"
                      :size="14"
                      aria-hidden="true"
                    />
                    <ChevronRight v-else :size="14" aria-hidden="true" />
                    <span>Ver peças encontradas (opcional)</span>
                  </button>

                  <div v-if="showPecasEditor" class="pt-3 border-t border-slate-100 space-y-3">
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
                        class="px-3 py-2 flex items-center gap-2 bg-white min-w-0"
                      >
                        <span
                          class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono text-[11px] font-semibold shrink-0"
                        >
                          {{ peca.numero }}
                        </span>
                        <div class="min-w-0 flex-1">
                          <span class="block text-xs font-semibold text-slate-900 truncate">
                            {{ peca.nome }}
                          </span>
                          <span class="block text-[11px] text-slate-500">
                            ERP {{ peca.codigoPecaErp }}
                            <template v-if="peca.camadas"> · {{ peca.camadas }}</template>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </template>
              </section>

              <!-- d) Bloco da Rota de Produção (RECOLHIDO por padrão) -->
              <section class="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Route :size="16" class="text-slate-600 shrink-0" aria-hidden="true" />
                    <span>Rota de Produção ({{ rotaAgrupada.length }} etapas)</span>
                  </div>
                  <span
                    v-if="loadingPreview"
                    class="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500"
                  >
                    <Loader2 :size="12" class="animate-spin" aria-hidden="true" />
                    Atualizando...
                  </span>
                </div>

                <div v-if="rotaAgrupada.length === 0" class="text-xs text-slate-500 py-1">
                  Nenhuma etapa de rota pôde ser gerada para a planta selecionada.
                </div>

                <template v-else>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <template v-for="(grupo, idx) in rotaAgrupada" :key="grupo.key">
                      <span
                        class="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
                      >
                        <span>{{ grupo.label }}</span>
                        <span v-if="grupo.sublabel" class="text-[11px] font-normal text-slate-500">
                          ({{ grupo.sublabel }})
                        </span>
                      </span>
                      <ChevronRight
                        v-if="idx < rotaAgrupada.length - 1"
                        :size="13"
                        class="text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                    </template>
                  </div>

                  <p class="text-xs text-slate-500 leading-relaxed">
                    Máquinas de corte definidas pela Modelagem ao vincular as peças.
                  </p>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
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
                      v-for="(grupo, idx) in rotaAgrupada"
                      :key="`edit-${grupo.key}`"
                      class="py-2.5 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="text-xs font-mono font-semibold text-slate-400 shrink-0">
                          #{{ idx + 1 }}
                        </span>
                        <div class="min-w-0">
                          <span class="text-xs font-semibold text-slate-900">
                            {{ grupo.label }}
                          </span>
                          <span
                            v-if="grupo.sublabel"
                            class="ml-1.5 text-[11px] font-normal text-slate-500"
                          >
                            ({{ grupo.sublabel }})
                          </span>
                        </div>
                      </div>

                      <div class="flex items-center gap-1.5 shrink-0 text-xs text-slate-600">
                        <Clock :size="13" class="text-slate-400" aria-hidden="true" />
                        <input
                          type="number"
                          min="1"
                          :max="getUnidadeGrupo(grupo) === 'h' ? 168 : 10080"
                          step="1"
                          inputmode="numeric"
                          class="w-16 rounded border border-slate-200 px-1.5 py-1 text-center text-xs font-semibold text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                          :value="getValorExibidoGrupo(grupo)"
                          :aria-label="`SLA para ${grupo.label}`"
                          @input="
                            updateGroupSla(
                              grupo.setorIds,
                              ($event.target as HTMLInputElement).value,
                              getUnidadeGrupo(grupo),
                            )
                          "
                        />
                        <select
                          :value="getUnidadeGrupo(grupo)"
                          class="rounded border border-slate-200 bg-white px-1.5 py-1 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none"
                          :aria-label="`Unidade de SLA para ${grupo.label}`"
                          @change="
                            onChangeUnidadeGrupo(
                              grupo,
                              ($event.target as HTMLSelectElement).value as SlaUnidade,
                            )
                          "
                        >
                          <option value="h">h</option>
                          <option value="min">min</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </template>
              </section>
            </template>
          </div>

          <!-- Rodapé fixo -->
          <div class="bg-white border-t border-slate-200 px-6 py-4 flex items-center justify-between gap-3 shrink-0">
            <button
              v-if="step === 1"
              type="button"
              class="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
              :disabled="loadingImport"
              @click="closeModal"
            >
              Cancelar
            </button>
            <button
              v-else
              type="button"
              class="inline-flex items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
              :disabled="loadingImport || loadingPreview"
              @click="step = 1"
            >
              <ArrowLeft :size="15" aria-hidden="true" />
              <span>Trocar arquivo</span>
            </button>

            <div v-if="step === 2" class="flex items-center gap-2.5">
              <button
                type="button"
                class="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
                :disabled="loadingImport"
                @click="closeModal"
              >
                Cancelar
              </button>
              <button
                v-if="!modeloJaExiste"
                id="btn-confirmar-importacao-ctore002"
                type="button"
                class="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm px-5 py-2 rounded-lg inline-flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                :disabled="!canConfirmNew"
                @click="handleConfirmImport()"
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
