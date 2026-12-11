<script setup lang="ts">
import { devError, devWarn } from '../utils/devLog'
import { ref, computed, onMounted, onUnmounted, nextTick, watch, reactive } from 'vue'
import api from '../api/axios'
import { configStore } from '../api/config.store'
import { authStore } from '../api/auth.store'
import { useKioskQueue } from '../composables/useKioskQueue'
import { useBipagemCamera } from '../composables/useBipagemCamera'
import BipagemCameraModal from '../components/bipagem/BipagemCameraModal.vue'
import BipagemOcorrenciaModal, {
  type OcorrenciaFormModel,
  type PecaOcorrenciaOption,
} from '../components/bipagem/BipagemOcorrenciaModal.vue'
import BipagemRfidModal from '../components/bipagem/BipagemRfidModal.vue'
import BipagemBloqueioModal, { type BloqueioInfo } from '../components/bipagem/BipagemBloqueioModal.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import StatusBadge from '../components/ui/StatusBadge.vue'
import {
  Barcode,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Settings,
  Layers,
  Box,
  Camera,
  Lock,
  AlertOctagon,
  AlertCircle,
  WifiOff,
  RefreshCw,
} from '@lucide/vue'

// ─── Interfaces ──────────────────────────────────────────────────────────
interface Setor {
  id: string
  nome: string
}

interface OrdemTeste {
  id: string
  codigoBarras: string
  status: string
  possuiCaixaTeste: boolean | null
  permitirAvancoParcial?: boolean | null
}

interface TicketSetorLookup {
  codigoBarras: string
  ordemTesteId: string
  ordemCodigoBarras: string
  ordemStatus: string
  possuiCaixaTeste: boolean
  permitirAvancoParcial?: boolean
  setorId: string
  setorNome: string
  tipoLote: 'LOTE_PRINCIPAL' | 'CAIXA_TESTE'
}

interface ResumoTicketOrdem {
  id?: string
  codigoBarras?: string
  setorId: string
  setorNomeSnapshot: string
  ordemEtapa: number
  tipoLote?: 'LOTE_PRINCIPAL' | 'CAIXA_TESTE'
}

interface TicketsOrdem {
  rotaCongelada: boolean
  permitirAvancoParcial?: boolean
  tickets: ResumoTicketOrdem[]
}


// ─── 1. Declaração do Estado Reativo (Refs e Reactives - APENAS NO TOPO) ──
const setores = ref<Setor[]>([])
const setoresAdmin = ref<Setor[]>([])
const selecionouSetorId = ref('')
const rotaOrdemId = ref('')
const rotaCongelada = ref(false)
const ticketsDaOrdem = ref<ResumoTicketOrdem[]>([])
const tipoLote = ref<'LOTE_PRINCIPAL' | 'CAIXA_TESTE'>('LOTE_PRINCIPAL')
const codigoLeitura = ref('')
const lotesDisponiveis = ref<OrdemTeste[]>([])
const ordemAtiva = ref<OrdemTeste | null>(null)
const codigoTicketAtivo = ref<string | null>(null)

const acaoPendente = ref<'entrada' | 'saida' | 'ocorrencia' | 'transferencia_parcial' | 'transferencia_final' | null>(null)

// ─── ESTADO DO FLUXO PARCIAL E BLOQUEIO DE PREDECESSORES (TASK-048) ───
const showBloqueioModal = ref(false)
const bloqueioInfo = ref<BloqueioInfo | null>(null)
const ultimoPayloadTransferencia = ref<any>(null)

// ─── ESTADO DO MODO QUIOSQUE RFID (PASSO 8.2) ───
const showRfidModal = ref(false)
const rfidModalRef = ref<InstanceType<typeof BipagemRfidModal> | null>(null)
const rfidCode = ref('')
const rfidError = ref('')
const observacaoParcial = ref('')
const observacaoParcialError = ref('')
let rfidErrorTimeout: any = null

const loadingSetores = ref(false)
const loadingBip = ref(false)
const inputFocusRef = ref<HTMLInputElement | null>(null)

const {
  readerId,
  showCameraModal,
  cameraError,
  abrirCameraModal: iniciarCamera,
  fecharCameraModal,
} = useBipagemCamera({
  readerElementId: 'camera-reader',
  onScanSuccess: (decodedText) => {
    if (showRfidModal.value) {
      rfidCode.value = decodedText
      if (!loadingBip.value) {
        void processarLeituraRfid()
      }
      return
    }
    codigoLeitura.value = decodedText
  },
})

async function pararCamera() {
  await fecharCameraModal()
  if (!showRfidModal.value) {
    forcarFocoInput()
  }
}

const {
  totalPendentes: filaPendenteCount,
  isOnline: kioskOnline,
  isSyncing: kioskSyncing,
  gerarUuidV4,
  enviarComResiliencia,
  sincronizarFilaPendente,
} = useKioskQueue({
  onSyncedItem: () => {
    triggerToast('Operação pendente da fila offline sincronizada com sucesso.', 'success')
    void recarregarLotesAtivos()
  },
  onPermanentError: (_item, errorMessage) => {
    triggerToast(`Item descartado da fila offline: ${errorMessage}`, 'error')
  },
})

const toastMsg = ref('')
const toastType = ref<'success' | 'error' | 'info'>('success')
const showToast = ref(false)
let toastTimeout: any = null

const showOcorrenciaModal = ref(false)
const loadingOcorrencia = ref(false)
const ocorrenciaError = ref('')
const pecasOcorrencia = ref<PecaOcorrenciaOption[]>([])
const loadingPecasOcorrencia = ref(false)
const filtradoPorSetorCorte = ref(false)
let pecasContextoAbortController: AbortController | null = null

const ocorrenciaForm = reactive<OcorrenciaFormModel>({
  ordemTesteId: '',
  setorId: '',
  titulo: '',
  descricao: '',
  tipoOcorrencia: 'GARGALO_MAQUINA',
  gravidade: 'MEDIA',
  interrompeSla: false,
  pecasAfetadasIds: [],
})

const fotoFile = ref<File | null>(null)
const fotoPreview = ref<string | null>(null)

// ─── 2. Computeds ──────────────────────────────────────────────────────────
const user = computed(() => authStore.user.value)
const podeInterromperSla = computed(() => authStore.podeInterromperSla.value)

const isAdmin = computed(() => authStore.hasPermission('ADMINISTRAR_BIPAGEM'))
const podeBipar = computed(() =>
  authStore.hasPermission('EDITAR_TELA_BIPAGEM') || isAdmin.value
)
const setoresSimulacao = computed(() =>
  rotaOrdemId.value && rotaOrdemId.value === ordemAtiva.value?.id
    ? setores.value
    : setoresAdmin.value
)
const setorSelecionado = computed(() =>
  setores.value.find(setor => setor.id === selecionouSetorId.value) ??
  setoresAdmin.value.find(setor => setor.id === selecionouSetorId.value) ??
  null
)
const resumoRota = computed(() => setores.value.map(setor => setor.nome).join(' → '))
const ordemAguardandoModelagem = computed(() => ordemAtiva.value?.status === 'AGUARDANDO_MODELAGEM')
const ordemPermiteAvancoParcial = computed(() => Boolean(ordemAtiva.value?.permitirAvancoParcial))

function getTextoAcaoPendente(acao: 'entrada' | 'saida' | 'ocorrencia' | 'transferencia_parcial' | 'transferencia_final' | null): string {
  if (acao === 'entrada') return 'Entrada'
  if (acao === 'saida') return 'Saída'
  if (acao === 'ocorrencia') return 'Ocorrência'
  if (acao === 'transferencia_parcial') return 'Recebimento Parcial (Origem continua em processo)'
  if (acao === 'transferencia_final') return 'Recebimento Final (Encerramento da origem)'
  return 'Ação'
}

function onEnterBarcode() {
  if (ordemPermiteAvancoParcial.value) {
    processarBipagem('transferencia_parcial')
  } else {
    processarBipagem('entrada')
  }
}

// ─── 3. Funções e Métodos Auxiliares ───────────────────────────────────────
function triggerToast(msg: string, type: 'success' | 'error' | 'info' = 'success') {
  if (toastTimeout) clearTimeout(toastTimeout)
  toastMsg.value = msg
  toastType.value = type
  showToast.value = true
  toastTimeout = setTimeout(() => {
    showToast.value = false
  }, 6000)
}

function forcarFocoInput() {
  nextTick(() => {
    if (inputFocusRef.value) {
      inputFocusRef.value.focus()
    }
  })
}

function forcarFocoRfidInput() {
  rfidCode.value = ''

  nextTick(() => {
    rfidCode.value = ''
    rfidModalRef.value?.focusInput()
  })
}

function tocarSomSucesso() {
  try {
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)()
    const oscillator = audioCtx.createOscillator()
    const gainNode = audioCtx.createGain()
    oscillator.connect(gainNode)
    gainNode.connect(audioCtx.destination)
    oscillator.frequency.setValueAtTime(1200, audioCtx.currentTime)
    gainNode.gain.setValueAtTime(0.08, audioCtx.currentTime)
    oscillator.type = 'sine'
    oscillator.start()
    oscillator.stop(audioCtx.currentTime + 0.12)
  } catch (err) {
    devWarn('Erro ao reproduzir audio nativo:', err)
  }
}

async function carregarPecasContextoOcorrencia(ordemTesteId: string, setorId: string) {
  pecasContextoAbortController?.abort()
  const controller = new AbortController()
  pecasContextoAbortController = controller

  loadingPecasOcorrencia.value = true
  pecasOcorrencia.value = []
  filtradoPorSetorCorte.value = false

  try {
    const { data } = await api.get<{
      filtradoPorSetorCorte?: boolean
      pecas?: PecaOcorrenciaOption[]
    }>('/ocorrencias/pecas-contexto', {
      params: { ordemTesteId, setorId },
      signal: controller.signal,
    })

    if (controller.signal.aborted) return
    filtradoPorSetorCorte.value = Boolean(data?.filtradoPorSetorCorte)
    pecasOcorrencia.value = Array.isArray(data?.pecas) ? data.pecas : []
  } catch (err: any) {
    if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return
    devError('[BipagemView] Erro ao carregar peças do contexto da ocorrência:', err)
    pecasOcorrencia.value = []
  } finally {
    if (!controller.signal.aborted) {
      loadingPecasOcorrencia.value = false
    }
  }
}

function abrirModalOcorrencia() {
  if (!ordemAtiva.value || !selecionouSetorId.value) {
    triggerToast('Leia a ordem e identifique o setor pela rota ou pelo ticket antes de registrar uma ocorrência.', 'error')
    return
  }

  ocorrenciaError.value = ''
  ocorrenciaForm.ordemTesteId = ordemAtiva.value.id
  ocorrenciaForm.setorId = selecionouSetorId.value
  ocorrenciaForm.titulo = ''
  ocorrenciaForm.descricao = ''
  ocorrenciaForm.tipoOcorrencia = 'GARGALO_MAQUINA'
  ocorrenciaForm.gravidade = 'MEDIA'
  ocorrenciaForm.interrompeSla = false
  ocorrenciaForm.pecasAfetadasIds = []
  removerFoto()
  showOcorrenciaModal.value = true

  void carregarPecasContextoOcorrencia(ordemAtiva.value.id, selecionouSetorId.value)
}

function atualizarOcorrenciaForm(novoForm: OcorrenciaFormModel) {
  ocorrenciaError.value = ''
  Object.assign(ocorrenciaForm, novoForm)
}

function fecharModalOcorrencia() {
  pecasContextoAbortController?.abort()
  pecasContextoAbortController = null
  ocorrenciaError.value = ''
  removerFoto()
  showOcorrenciaModal.value = false
}

function aoSelecionarFoto(event: Event) {
  const target = event.target as HTMLInputElement
  if (target.files && target.files[0]) {
    const file = target.files[0]
    if (fotoPreview.value?.startsWith('blob:')) {
      URL.revokeObjectURL(fotoPreview.value)
    }
    fotoFile.value = file
    fotoPreview.value = URL.createObjectURL(file)
  }
}

function removerFoto() {
  if (fotoPreview.value?.startsWith('blob:')) {
    URL.revokeObjectURL(fotoPreview.value)
  }
  fotoFile.value = null
  fotoPreview.value = null
}

async function submeterOcorrencia() {
  if (loadingOcorrencia.value) return

  ocorrenciaError.value = ''
  if (!podeBipar.value) {
    const msg = 'Seu perfil não tem permissão para registrar ocorrências.'
    ocorrenciaError.value = msg
    triggerToast(msg, 'error')
    return
  }

  const ordemTesteId = ordemAtiva.value?.id || ocorrenciaForm.ordemTesteId
  const setorId = selecionouSetorId.value || ocorrenciaForm.setorId
  if (!ordemTesteId || !setorId) {
    const msg = 'Nenhum lote ou setor ativo selecionado para registrar a ocorrência.'
    ocorrenciaError.value = msg
    triggerToast(msg, 'error')
    return
  }

  ocorrenciaForm.ordemTesteId = ordemTesteId
  ocorrenciaForm.setorId = setorId

  const titulo = ocorrenciaForm.titulo.trim()
  const descricao = ocorrenciaForm.descricao.trim()

  if (titulo.length < 3) {
    const msg = 'Informe um título com pelo menos 3 caracteres.'
    ocorrenciaError.value = msg
    triggerToast(msg, 'error')
    return
  }
  if (descricao.length < 5) {
    const msg = 'Informe uma descrição detalhada com pelo menos 5 caracteres.'
    ocorrenciaError.value = msg
    triggerToast(msg, 'error')
    return
  }

  const formData = new FormData()
  formData.append('ordemTesteId', ordemTesteId)
  formData.append('setorId', setorId)
  formData.append('titulo', titulo)
  formData.append('descricao', descricao)
  formData.append('tipoOcorrencia', ocorrenciaForm.tipoOcorrencia)
  formData.append('gravidade', ocorrenciaForm.gravidade)
  formData.append('interrompeSla', String(Boolean(ocorrenciaForm.interrompeSla)))
  formData.append('pecasAfetadasIds', JSON.stringify([...(ocorrenciaForm.pecasAfetadasIds || [])]))
  if (fotoFile.value) {
    formData.append('file', fotoFile.value)
  }

  loadingOcorrencia.value = true
  try {
    await api.post('/ocorrencias', formData)
    triggerToast('Ocorrência registrada com sucesso.', 'success')
    fecharModalOcorrencia()
    codigoTicketAtivo.value = null
    await recarregarLotesAtivos().catch(() => undefined)
  } catch (err: any) {
    const errorData = err?.response?.data
    const mensagem =
      errorData?.detalhes?.[0]?.mensagem ||
      errorData?.error ||
      'Não foi possível registrar a ocorrência. Tente novamente.'
    ocorrenciaError.value = mensagem
    triggerToast(mensagem, 'error')
  } finally {
    loadingOcorrencia.value = false
  }
}

async function processarLeituraRfid() {
  if (loadingBip.value) return

  const cracha = rfidCode.value.trim()
  if (!cracha) return

  const acao = acaoPendente.value
  const observacaoTrim = observacaoParcial.value.trim()
  if (acao === 'transferencia_parcial' && !observacaoTrim) {
    observacaoParcialError.value = 'Informe a justificativa do recebimento parcial.'
    return
  }
  observacaoParcialError.value = ''

  loadingBip.value = true
  try {
    const ordemTesteId = ordemAtiva.value?.id || ocorrenciaForm.ordemTesteId
    const setorId = selecionouSetorId.value
    if (!ordemTesteId || !setorId) {
      triggerToast('Falta contexto de OP ou Setor para finalizar a ação.', 'error')
      fecharRfidModal()
      loadingBip.value = false
      return
    }

    if (acao === 'transferencia_parcial' || acao === 'transferencia_final') {
      const declaracao = acao === 'transferencia_parcial' ? 'PARCIAL' : 'FINAL'
      const chaveIdempotencia = gerarUuidV4()

      const payload: any = {
        codigoTicket: codigoTicketAtivo.value,
        setorDestinoId: setorId,
        tipoLote: tipoLote.value,
        declaracao,
        chaveIdempotencia,
        codigoCrachao: cracha,
        ...(declaracao === 'PARCIAL' ? { observacao: observacaoTrim } : {}),
      }
      ultimoPayloadTransferencia.value = { ...payload }

      const envio = await enviarComResiliencia({
        endpoint: '/rastreamentos/transferencias',
        payload,
        idempotencyKey: chaveIdempotencia,
      })

      const declaracaoTexto = declaracao === 'PARCIAL' ? 'Parcial' : 'Final'
      const opNome = ordemAtiva.value?.codigoBarras || 'OP'

      if (envio.status === 'queued') {
        triggerToast(
          `Conexão instável: Transferência ${declaracaoTexto} de ${opNome} salva na fila segura do quiosque.`,
          'info'
        )
      } else {
        triggerToast(`Transferência ${declaracaoTexto} registrada com sucesso para ${opNome}.`, 'success')
        tocarSomSucesso()
        await recarregarLotesAtivos()
      }

      codigoLeitura.value = ''
      ordemAtiva.value = null
      codigoTicketAtivo.value = null
      fecharRfidModal()

    } else {
      const endpoint = acao === 'entrada'
        ? '/rastreamentos/bipar-entrada'
        : '/rastreamentos/bipar-saida'
      const chaveIdempotencia = gerarUuidV4()

      const payload: any = {
        ordemTesteId,
        setorId,
        tipoLote: tipoLote.value,
        codigoCrachao: cracha,
        chaveIdempotencia,
        ...(codigoTicketAtivo.value ? { codigoTicket: codigoTicketAtivo.value } : {}),
      }

      const envio = await enviarComResiliencia({
        endpoint,
        payload,
        idempotencyKey: chaveIdempotencia,
      })

      const acaoTexto = acao === 'entrada' ? 'Entrada' : 'Saída'
      const opNome = ordemAtiva.value?.codigoBarras || 'OP'

      if (envio.status === 'queued') {
        triggerToast(
          `Conexão instável: Bipagem de ${acaoTexto} de ${opNome} salva na fila segura do quiosque.`,
          'info'
        )
      } else {
        triggerToast(`Bipagem de ${acaoTexto} registrada com sucesso para ${opNome}.`, 'success')
        tocarSomSucesso()
        await recarregarLotesAtivos()
      }

      codigoLeitura.value = ''
      ordemAtiva.value = null
      codigoTicketAtivo.value = null
      fecharRfidModal()
    }
  } catch (err: any) {
    devError('RFID Bipagem Error:', err?.response?.data || err?.message || err)
    const status = err?.response?.status
    const errorData = err?.response?.data
    
    if (status === 409 && errorData?.code === 'PREDECESSORES_ABERTOS') {
      fecharRfidModal()
      bloqueioInfo.value = {
        setorBloqueadorId: errorData?.setorBloqueadorId,
        setorBloqueadorNome: errorData?.setorBloqueadorNome || 'Predecessor',
        setorOrigemNome: errorData?.setorOrigemNome || 'Setor Anterior',
        error: errorData?.error || 'Existem setores anteriores que ainda não foram concluídos.',
      }
      showBloqueioModal.value = true
      return
    }

    if (status === 403 || status === 404) {
      rfidError.value = errorData?.error || 'Acesso negado ou crachá não encontrado.'
      if (rfidErrorTimeout) clearTimeout(rfidErrorTimeout)
      rfidErrorTimeout = setTimeout(() => {
        rfidError.value = ''
        rfidCode.value = ''
        forcarFocoRfidInput()
      }, 3000)
    } else {
      fecharRfidModal()
      if (status === 400) {
        triggerToast(`Falha na Bipagem/Ocorrência: ${errorData?.error || 'Dados inválidos'}`, 'error')
      } else if (status === 409) {
        triggerToast(errorData?.error || 'A bipagem desta OP já está ativa ou foi concluída.', 'error')
      } else {
        triggerToast('Erro de comunicação com o servidor.', 'error')
      }
    }
  } finally {
    loadingBip.value = false
  }
}

async function converterParaParcial(observacao?: string) {
  if (loadingBip.value) return

  if (!ultimoPayloadTransferencia.value) {
    fecharBloqueioModal()
    return
  }

  const observacaoTrim = (observacao ?? observacaoParcial.value).trim()
  if (!observacaoTrim) {
    triggerToast('Informe a justificativa do recebimento parcial.', 'error')
    return
  }

  loadingBip.value = true
  try {
    const chaveIdempotencia = gerarUuidV4()
    const payload = {
      ...ultimoPayloadTransferencia.value,
      declaracao: 'PARCIAL',
      observacao: observacaoTrim,
      chaveIdempotencia,
    }

    const envio = await enviarComResiliencia({
      endpoint: '/rastreamentos/transferencias',
      payload,
      idempotencyKey: chaveIdempotencia,
    })

    if (envio.status === 'queued') {
      triggerToast('Sem conexão: conversão para Recebimento Parcial salva na fila do quiosque.', 'info')
    } else {
      triggerToast('Transferência convertida e registrada como Recebimento Parcial com sucesso!', 'success')
      tocarSomSucesso()
      await recarregarLotesAtivos()
    }

    codigoLeitura.value = ''
    ordemAtiva.value = null
    codigoTicketAtivo.value = null
    fecharBloqueioModal()
  } catch (err: any) {
    devError('Erro ao converter para parcial:', err)
    triggerToast(err?.response?.data?.error || 'Erro ao converter para recebimento parcial.', 'error')
  } finally {
    loadingBip.value = false
  }
}

function fecharBloqueioModal() {
  showBloqueioModal.value = false
  bloqueioInfo.value = null
  ultimoPayloadTransferencia.value = null
  observacaoParcial.value = ''
  observacaoParcialError.value = ''
  forcarFocoInput()
}

function fecharRfidModal() {
  showRfidModal.value = false
  rfidCode.value = ''
  rfidError.value = ''
  observacaoParcial.value = ''
  observacaoParcialError.value = ''
  if (rfidErrorTimeout) clearTimeout(rfidErrorTimeout)
  forcarFocoInput()
}

async function carregarRotaDaOrdem(lote: OrdemTeste) {
  if (rotaOrdemId.value === lote.id && rotaCongelada.value) return
  try {
    loadingSetores.value = true
    const { data } = await api.get<TicketsOrdem>(`/lotes/${encodeURIComponent(lote.id)}/tickets-setor`)
    rotaOrdemId.value = lote.id
    rotaCongelada.value = Boolean(data.rotaCongelada)
    ticketsDaOrdem.value = data.tickets || []

    if (typeof data.permitirAvancoParcial === 'boolean') {
      lote.permitirAvancoParcial = data.permitirAvancoParcial
      if (ordemAtiva.value?.id === lote.id) {
        ordemAtiva.value.permitirAvancoParcial = data.permitirAvancoParcial
      }
    }

    if (data.rotaCongelada) {
      const setoresPorId = new Map<string, Setor>()
      for (const ticket of data.tickets) {
        if (!setoresPorId.has(ticket.setorId)) {
          setoresPorId.set(ticket.setorId, {
            id: ticket.setorId,
            nome: ticket.setorNomeSnapshot,
          })
        }
      }
      setores.value = [...setoresPorId.values()]
      if (isAdmin.value && (!selecionouSetorId.value || !setores.value.some(s => s.id === selecionouSetorId.value))) {
        if (setores.value.length > 0) {
          selecionouSetorId.value = setores.value[0].id
        }
      }
    } else {
      setores.value = isAdmin.value ? setoresAdmin.value : []
    }
  } catch (err: any) {
    devError('[BipagemView] Erro ao carregar rota da ordem:', err)
  } finally {
    loadingSetores.value = false
  }
}

async function processarBipagem(acao: 'entrada' | 'saida' | 'transferencia_parcial' | 'transferencia_final') {
  const codigo = codigoLeitura.value.trim().toUpperCase()

  if (!codigo) {
    triggerToast('Insira ou bipe o código da ordem ou do ticket de setor.', 'error')
    forcarFocoInput()
    return
  }

  let loteEncontrado = lotesDisponiveis.value.find(
    l => l.codigoBarras.toUpperCase() === codigo || l.id.toUpperCase() === codigo
  )
  let ticketLido: TicketSetorLookup | null = null

  if (!loteEncontrado) {
    try {
      const { data } = await api.get<{ ticket: TicketSetorLookup }>(
        `/lotes/tickets-setor/codigo/${encodeURIComponent(codigo)}`
      )
      ticketLido = data.ticket

      loteEncontrado = {
        id: ticketLido.ordemTesteId,
        codigoBarras: ticketLido.ordemCodigoBarras,
        status: ticketLido.ordemStatus,
        possuiCaixaTeste: ticketLido.possuiCaixaTeste,
        permitirAvancoParcial: ticketLido.permitirAvancoParcial ?? false,
      }
    } catch (err: any) {
      triggerToast(err?.response?.data?.error || `Ticket ou ordem com código "${codigo}" não localizado.`, 'error')
      forcarFocoInput()
      return
    }
  }

  ordemAtiva.value = loteEncontrado

  if (loteEncontrado.status === 'AGUARDANDO_MODELAGEM') {
    selecionouSetorId.value = ''
    codigoTicketAtivo.value = null
    acaoPendente.value = null
    showRfidModal.value = false
    triggerToast('Esta ordem está aguardando a Modelagem configurar peças, Caixa Teste e rota. Nenhuma operação foi iniciada.', 'info')
    forcarFocoInput()
    return
  }

  if (rotaOrdemId.value !== loteEncontrado.id || !rotaCongelada.value) {
    await carregarRotaDaOrdem(loteEncontrado)
  }

  if (!rotaCongelada.value || setores.value.length === 0) {
    selecionouSetorId.value = ''
    codigoTicketAtivo.value = null
    triggerToast('Esta ordem não possui uma rota congelada disponível para bipagem.', 'error')
    forcarFocoInput()
    return
  }

  if (ticketLido) {
    if (!setores.value.some(setor => setor.id === ticketLido?.setorId)) {
      selecionouSetorId.value = ''
      codigoTicketAtivo.value = null
      triggerToast('O setor deste ticket não pertence à rota congelada da ordem.', 'error')
      forcarFocoInput()
      return
    }

    selecionouSetorId.value = ticketLido.setorId
    tipoLote.value = ticketLido.tipoLote
    codigoTicketAtivo.value = ticketLido.codigoBarras
  } else {
    tipoLote.value = 'LOTE_PRINCIPAL'

    if (isAdmin.value) {
      if (!setores.value.some(setor => setor.id === selecionouSetorId.value)) {
        selecionouSetorId.value = ''
        triggerToast('Rota carregada. Selecione um setor no controle administrativo e confirme a ordem novamente.', 'info')
        forcarFocoInput()
        return
      }
    } else {
      const setorLotacaoId = user.value?.setorId
      if (setorLotacaoId && setores.value.some(setor => setor.id === setorLotacaoId)) {
        selecionouSetorId.value = setorLotacaoId
      } else {
        selecionouSetorId.value = ''
        triggerToast('Rota carregada. Leia o ticket do setor para identificar onde registrar a bipagem.', 'info')
        forcarFocoInput()
        return
      }
    }

    const ticketCorrespondente = ticketsDaOrdem.value.find(
      t => t.setorId === selecionouSetorId.value && (!t.tipoLote || t.tipoLote === tipoLote.value)
    )
    codigoTicketAtivo.value = ticketCorrespondente?.codigoBarras ?? null
  }

  // Intermediário: Aproxime o crachá para registrar Entrada / Saída / Handoff
  acaoPendente.value = acao
  rfidCode.value = ''
  rfidError.value = ''
  observacaoParcial.value = ''
  observacaoParcialError.value = ''
  showRfidModal.value = true
  forcarFocoRfidInput()
}

// ─── 4. Watchers & Lifecycle Hooks (DECLARADOS POR ÚLTIMO) ─────────────────
let codigoLookupDebounceTimer: ReturnType<typeof setTimeout> | null = null
let codigoLookupAbortController: AbortController | null = null

watch(codigoLeitura, (novoCodigo) => {
  if (codigoLookupDebounceTimer) {
    clearTimeout(codigoLookupDebounceTimer)
    codigoLookupDebounceTimer = null
  }
  codigoLookupAbortController?.abort()
  codigoLookupAbortController = null

  codigoTicketAtivo.value = null
  const codigo = novoCodigo.trim().toUpperCase()
  if (!codigo) {
    ordemAtiva.value = null
    rotaOrdemId.value = ''
    rotaCongelada.value = false
    ticketsDaOrdem.value = []
    setores.value = isAdmin.value ? setoresAdmin.value : []
    selecionouSetorId.value = ''
    tipoLote.value = 'LOTE_PRINCIPAL'
    return
  }

  codigoLookupDebounceTimer = setTimeout(async () => {
    codigoLookupDebounceTimer = null

    const loteEncontrado = lotesDisponiveis.value.find(
      l => l.codigoBarras.toUpperCase() === codigo || l.id.toUpperCase() === codigo
    )

    if (loteEncontrado) {
      ordemAtiva.value = loteEncontrado
      await carregarRotaDaOrdem(loteEncontrado)
      return
    }

    if (
      codigo.startsWith('LP-') ||
      codigo.startsWith('CX-') ||
      codigo.startsWith('TKT-') ||
      codigo.length >= 8
    ) {
      const controller = new AbortController()
      codigoLookupAbortController = controller
      try {
        const { data } = await api.get<{ ticket: TicketSetorLookup }>(
          `/lotes/tickets-setor/codigo/${encodeURIComponent(codigo)}`,
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        const ticketLido = data.ticket
        if (ticketLido) {
          const lotePorTicket: OrdemTeste = {
            id: ticketLido.ordemTesteId,
            codigoBarras: ticketLido.ordemCodigoBarras,
            status: ticketLido.ordemStatus,
            possuiCaixaTeste: ticketLido.possuiCaixaTeste,
            permitirAvancoParcial: ticketLido.permitirAvancoParcial ?? false,
          }
          ordemAtiva.value = lotePorTicket
          tipoLote.value = ticketLido.tipoLote
          selecionouSetorId.value = ticketLido.setorId
          codigoTicketAtivo.value = ticketLido.codigoBarras
          await carregarRotaDaOrdem(lotePorTicket)
        }
      } catch (err: any) {
        if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
          return
        }
        // Ignora silenciosamente enquanto o usuário digita
      } finally {
        if (codigoLookupAbortController === controller) {
          codigoLookupAbortController = null
        }
      }
    } else {
      ordemAtiva.value = null
      rotaOrdemId.value = ''
      rotaCongelada.value = false
      ticketsDaOrdem.value = []
      setores.value = isAdmin.value ? setoresAdmin.value : []
      selecionouSetorId.value = ''
      tipoLote.value = 'LOTE_PRINCIPAL'
    }
  }, 400)
}, { immediate: true })

async function recarregarLotesAtivos() {
  const resLotes = await api.get('/lotes', { params: { ativosOnly: 'true', compact: 'true', page: 1, limit: 100 } })
  lotesDisponiveis.value = Array.isArray(resLotes.data) ? resLotes.data : (resLotes.data?.data || [])
}

onMounted(async () => {
  loadingSetores.value = true
  try {
    const carregamentoSetores = isAdmin.value
      ? configStore.getSetores().then((setoresCarregados) => {
          setoresAdmin.value = setoresCarregados
          setores.value = setoresAdmin.value
        })
      : Promise.resolve()

    await Promise.all([recarregarLotesAtivos(), carregamentoSetores])
  } catch (err: any) {
    devError('[BipagemView] Erro ao carregar dados iniciais:', err)
    triggerToast('Nao foi possivel carregar os dados iniciais.', 'error')
  } finally {
    loadingSetores.value = false
    forcarFocoInput()
  }
})

onUnmounted(() => {
  if (codigoLookupDebounceTimer) {
    clearTimeout(codigoLookupDebounceTimer)
    codigoLookupDebounceTimer = null
  }
  codigoLookupAbortController?.abort()
  codigoLookupAbortController = null
  pecasContextoAbortController?.abort()
  pecasContextoAbortController = null
  if (rfidErrorTimeout) clearTimeout(rfidErrorTimeout)
  if (toastTimeout) clearTimeout(toastTimeout)
})

</script>

<template>
  <div class="page-container min-h-[calc(100vh-4rem)] flex flex-col">
    <PageHeader
      title="Bipagem Operacional"
      subtitle="Chão de fábrica — Registro de rastreamento de produção"
      :breadcrumbs="[{ label: 'Produção' }, { label: 'Bipagem Operacional' }]"
    >
      <template v-if="ordemAtiva" #badges>
        <StatusBadge
          :status="ordemPermiteAvancoParcial ? 'PARCIAL' : 'TOTAL'"
          size="sm"
          dot
        />
      </template>
      <template v-if="isAdmin" #actions>
        <div class="w-full sm:w-64 flex flex-col gap-1">
          <label for="select-god-setor" class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Simular como Setor
          </label>
          <select
            id="select-god-setor"
            v-model="selecionouSetorId"
            class="god-select w-full h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg shadow-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60 disabled:cursor-not-allowed"
            :disabled="loadingSetores || loadingBip || codigoTicketAtivo !== null"
          >
            <option value="">Simular setor...</option>
            <option v-for="setor in setoresSimulacao" :key="setor.id" :value="setor.id">
              {{ setor.nome }}
            </option>
          </select>
        </div>
      </template>
    </PageHeader>

    <!-- ══ TOAST NOTIFICATION ═══════════════════════════════════════════ -->
    <Transition name="toast-slide">
      <div v-if="showToast" class="bp-toast" :class="`bp-toast--${toastType}`" role="alert">
        <AlertTriangle v-if="toastType === 'error'" :size="20" class="toast-icon" aria-hidden="true" />
        <AlertCircle v-else-if="toastType === 'info'" :size="20" class="toast-icon text-amber-600" aria-hidden="true" />
        <CheckCircle2 v-else :size="20" class="toast-icon" aria-hidden="true" />
        <span class="toast-text">{{ toastMsg }}</span>
      </div>
    </Transition>

    <!-- ══ MODAL DE CÂMERA SCANNER ═══════════════════════════════════════ -->
    <BipagemCameraModal
      :show="showCameraModal"
      :reader-id="readerId"
      :camera-error="cameraError"
      @close="pararCamera"
    />

    <div class="bp-root flex-1 flex items-center justify-center w-full py-6 font-sans text-content-primary">
      <div class="w-full max-w-xl mx-auto px-4 sm:px-6 space-y-4 my-auto">
        <!-- ══ FAIXA DE FILA OFFLINE / RESILIÊNCIA DO QUIOSQUE ═══════════════ -->
        <div v-if="!kioskOnline || filaPendenteCount > 0" class="kiosk-queue-banner w-full" role="status" aria-live="polite">
          <div class="kiosk-queue-info">
            <WifiOff :size="18" class="kiosk-queue-icon" aria-hidden="true" />
            <div>
              <strong>{{ !kioskOnline ? 'Modo Offline Ativo no Quiosque' : 'Sincronização Pendente no Quiosque' }}</strong>
              <span>
                {{ filaPendenteCount }} {{ filaPendenteCount === 1 ? 'bipagem na fila segura' : 'bipagens na fila segura' }} com Idempotency-Key.
              </span>
            </div>
          </div>
          <button
            v-if="filaPendenteCount > 0 && kioskOnline"
            type="button"
            class="kiosk-queue-btn"
            :disabled="kioskSyncing"
            @click="sincronizarFilaPendente"
          >
            <RefreshCw :size="15" :class="{ spinner: kioskSyncing }" aria-hidden="true" />
            <span>{{ kioskSyncing ? 'Sincronizando...' : 'Sincronizar Agora' }}</span>
          </button>
        </div>

        <!-- ══ CARD CONTAINER ════════════════════════════════════════════════ -->
        <main class="bp-card w-full my-auto bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <header v-if="ordemAtiva" class="bp-card-header flex items-center justify-between gap-4 px-6 py-4 sm:px-8 sm:py-5 bg-slate-50 border-b border-slate-200">
        <div class="bp-header-info">
          <Barcode :size="20" class="header-icon" aria-hidden="true" />
          <div>
            <p class="bp-card-title">Ordem {{ ordemAtiva.codigoBarras }}</p>
            <p class="bp-card-desc">Fluxo ativo selecionado para leitura</p>
          </div>
        </div>
        <div class="bp-header-badge">
          <StatusBadge
            :status="ordemPermiteAvancoParcial ? 'PARCIAL' : 'TOTAL'"
            size="sm"
            dot
          />
        </div>
      </header>

      <form @submit.prevent class="bp-form p-6 sm:p-8">
        <fieldset :disabled="!podeBipar" class="border-0 p-0 m-0 min-w-0 space-y-5">
        <!-- ── CONTEXTO DO SETOR ── -->
        <div class="field-group">
          <div class="label-row-security">
            <span class="field-label">Setor Operacional</span>
            <span v-if="!isAdmin" class="security-badge-locked">
              <Lock :size="10" aria-hidden="true" />
              Definido pela rota ou ticket
            </span>
          </div>
          <div class="select-wrapper">
            <Settings :size="16" class="select-icon" aria-hidden="true" />
            <div class="select-input select-input--disabled min-h-[44px] flex items-center" role="status" aria-live="polite">
              <template v-if="loadingSetores">Carregando rota da ordem...</template>
              <template v-else>{{ setorSelecionado?.nome || (ordemAtiva ? 'Leia o ticket do setor' : 'Aguardando ordem ou ticket') }}</template>
            </div>
          </div>
          <span v-if="ordemAtiva && rotaCongelada && resumoRota" class="field-hint mt-1.5 block text-xs text-slate-500 leading-relaxed">
            Rota desta ordem: {{ resumoRota }}
          </span>
          <span v-else-if="ordemAtiva && !loadingSetores && !rotaCongelada" class="field-hint-security">
            Esta ordem não possui uma rota congelada; a bipagem não pode inferir setores.
          </span>
        </div>

        <!-- ── TIPO DE LOTE SELECTOR ── -->
        <div class="field-group">
          <span class="field-label">Tipo de Lote</span>
          <div class="tabs-selector min-h-[44px]">
            <button
              type="button"
              class="tab-btn"
              :class="{ 'tab-btn--active': tipoLote === 'LOTE_PRINCIPAL' }"
              @click="tipoLote = 'LOTE_PRINCIPAL'"
              :disabled="loadingBip || codigoTicketAtivo !== null"
            >
              <Layers :size="16" aria-hidden="true" />
              <span>Lote Principal</span>
            </button>
            <button
              type="button"
              class="tab-btn"
              :class="{ 'tab-btn--active': tipoLote === 'CAIXA_TESTE' }"
              @click="tipoLote = 'CAIXA_TESTE'"
              :disabled="loadingBip || codigoTicketAtivo !== null"
            >
              <Box :size="16" aria-hidden="true" />
              <span>Caixa Teste</span>
            </button>
          </div>
          <span v-if="codigoTicketAtivo" class="field-hint text-brand-primary mt-2 block text-xs font-medium leading-relaxed">
            O ticket identificou automaticamente o setor e o fluxo {{ tipoLote === 'CAIXA_TESTE' ? 'Caixa Teste' : 'Lote Principal' }}.
          </span>
        </div>

        <!-- ── BARCODE INPUT & CAMERA ACTION ── -->
        <div class="field-group">
          <label for="input-barcode" class="field-label">Código de Barras (Ticket ou Ordem de Teste)</label>
          <div class="input-action-row flex items-center gap-3 w-full">
            <div class="barcode-input-wrapper relative flex items-center flex-1">
              <Barcode :size="20" class="barcode-input-icon absolute left-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
              <input
                id="input-barcode"
                ref="inputFocusRef"
                v-model="codigoLeitura"
                type="text"
                class="barcode-input w-full h-[3.25rem] pl-11 pr-4 text-base font-mono font-semibold tracking-wide text-slate-900 bg-slate-50 border-2 border-slate-200 rounded-xl outline-none transition-all focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:text-slate-400"
                placeholder="Aguardando bipagem..."
                autocomplete="off"
                :disabled="loadingBip"
                @keydown.enter.prevent="onEnterBarcode"
              />
            </div>
            <button
              type="button"
              class="btn-camera h-[3.25rem] w-[3.25rem] shrink-0 flex items-center justify-center rounded-xl bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition-colors"
              @click="iniciarCamera"
              :disabled="loadingBip"
              title="Ler código com a câmera traseira"
              aria-label="Escanear com a câmera"
            >
              <Camera :size="20" aria-hidden="true" />
            </button>
          </div>
          <span class="field-hint mt-2 block text-xs text-slate-500 leading-relaxed">
            Foque este campo e utilize o leitor físico ou clique no ícone da câmera para escanear
          </span>
          <div v-if="ordemAguardandoModelagem" class="pending-modeling-notice" role="status">
            <AlertTriangle :size="18" aria-hidden="true" />
            <div>
              <strong>Ordem aguardando Modelagem</strong>
              <p>Faltam a configuração das peças, a decisão sobre Caixa Teste e a rota de produção. A bipagem ficará disponível após essa etapa.</p>
            </div>
          </div>
        </div>

        <!-- ── TOUCH TARGET BUTTONS ── -->
        <div v-if="ordemPermiteAvancoParcial" class="action-section-parcial">
          <div class="fluxo-mode-banner fluxo-mode-banner--parcial">
            <Layers :size="20" class="fluxo-icon" aria-hidden="true" />
            <div>
              <strong>Modo de Avanço Parcial Ativo (TASK-048)</strong>
              <p>Transferência declaratória no setor de destino. Declare se a origem ainda continua produzindo.</p>
            </div>
          </div>

          <div class="action-grid grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <button
              type="button"
              class="btn-action btn-action--parcial min-h-[3.5rem] py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
              :disabled="loadingBip || loadingSetores || ordemAguardandoModelagem"
              @click="processarBipagem('transferencia_parcial')"
            >
              <Loader2 v-if="loadingBip && acaoPendente === 'transferencia_parcial'" :size="20" class="spinner" aria-hidden="true" />
              <ArrowRight v-else :size="20" aria-hidden="true" />
              <div class="btn-action-text">
                <span class="btn-action-title">Recebimento Parcial</span>
                <span class="btn-action-sub">Ainda há material na origem</span>
              </div>
            </button>

            <button
              type="button"
              class="btn-action btn-action--final min-h-[3.5rem] py-3 px-4 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg"
              :disabled="loadingBip || loadingSetores || ordemAguardandoModelagem"
              @click="processarBipagem('transferencia_final')"
            >
              <Loader2 v-if="loadingBip && acaoPendente === 'transferencia_final'" :size="20" class="spinner" aria-hidden="true" />
              <CheckCircle2 v-else :size="20" aria-hidden="true" />
              <div class="btn-action-text">
                <span class="btn-action-title">Recebimento Final</span>
                <span class="btn-action-sub">Não haverá mais envio da origem</span>
              </div>
            </button>
          </div>
        </div>

        <div v-else class="action-section-total">
          <div v-if="ordemAtiva" class="fluxo-mode-banner fluxo-mode-banner--total">
            <Box :size="20" class="fluxo-icon" aria-hidden="true" />
            <div>
              <strong>Modo Fluxo Total (Em Bloco)</strong>
              <p>O lote avança integralmente apenas após 100% de conclusão do setor.</p>
            </div>
          </div>

          <div class="action-grid grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <button
              type="button"
              class="btn-action btn-action--entrada h-12 py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
              :disabled="loadingBip || loadingSetores || ordemAguardandoModelagem"
              @click="processarBipagem('entrada')"
            >
              <Loader2 v-if="loadingBip && acaoPendente === 'entrada'" :size="20" class="spinner" aria-hidden="true" />
              <ArrowRight v-else :size="20" aria-hidden="true" />
              <span>Registrar Entrada</span>
            </button>

            <button
              type="button"
              class="btn-action btn-action--saida h-12 py-3 px-4 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg"
              :disabled="loadingBip || loadingSetores || ordemAguardandoModelagem"
              @click="processarBipagem('saida')"
            >
              <Loader2 v-if="loadingBip && acaoPendente === 'saida'" :size="20" class="spinner" aria-hidden="true" />
              <ArrowLeft v-else :size="20" aria-hidden="true" />
              <span>Registrar Saída</span>
            </button>
          </div>
        </div>

        <div class="pt-4 border-t border-slate-100">
          <button
            type="button"
            class="btn-ocorrencia h-12 py-3 px-4 w-full rounded-lg"
            :disabled="!ordemAtiva || !selecionouSetorId || ordemAguardandoModelagem || loadingBip || loadingSetores"
            @click="abrirModalOcorrencia"
          >
            <AlertOctagon :size="18" class="ocorrencia-icon" aria-hidden="true" />
            <span>Reportar Ocorrência</span>
          </button>
        </div>
        </fieldset>
      </form>
        </main>
      </div>
    </div>

    <!-- ══ MODAL DE OCORRÊNCIA ═══════════════════════════════════════════ -->
    <BipagemOcorrenciaModal
      :show="showOcorrenciaModal"
      :loading-ocorrencia="loadingOcorrencia"
      :form="ocorrenciaForm"
      :ordem-codigo-barras="ordemAtiva?.codigoBarras"
      :setor-nome="setores.find(s => s.id === selecionouSetorId)?.nome"
      :pode-interromper-sla="podeInterromperSla"
      :foto-preview="fotoPreview"
      :pecas-disponiveis="pecasOcorrencia"
      :loading-pecas="loadingPecasOcorrencia"
      :filtrado-por-setor-corte="filtradoPorSetorCorte"
      :error-message="ocorrenciaError"
      @update:form="atualizarOcorrenciaForm"
      @close="fecharModalOcorrencia"
      @submit="submeterOcorrencia"
      @photo-selected="aoSelecionarFoto"
      @remove-photo="removerFoto"
    />

    <!-- ══ MODAL RFID QUIOSQUE - PASSO 8.2 (Tema Light) ══════════════════ -->
    <BipagemRfidModal
      ref="rfidModalRef"
      :show="showRfidModal"
      :ordem-codigo-barras="ordemAtiva?.codigoBarras"
      :acao-pendente="acaoPendente"
      v-model:rfid-code="rfidCode"
      v-model:observacao-parcial="observacaoParcial"
      :observacao-error="observacaoParcialError"
      :rfid-error="rfidError"
      :loading-bip="loadingBip"
      :texto-acao-pendente="getTextoAcaoPendente(acaoPendente)"
      @confirmar="processarLeituraRfid"
      @fechar="fecharRfidModal"
      @abrir-camera="iniciarCamera"
    />

    <!-- ══ MODAL DE BLOQUEIO DE PREDECESSORES (TASK-048) ═══════════════════ -->
    <BipagemBloqueioModal
      :show="showBloqueioModal"
      :bloqueio-info="bloqueioInfo"
      :loading-bip="loadingBip"
      @close="fecharBloqueioModal"
      @converter-parcial="converterParaParcial"
    />
  </div>
</template>

<style scoped>
/* ═══════════════════════════════════════════════════════
   ROOT LAYOUT & CARDS
═══════════════════════════════════════════════════════ */
.god-select {
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s;
}

.bp-header-info {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.header-icon {
  color: #2563eb;
  flex-shrink: 0;
}

.bp-card-title {
  font-size: 1.125rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.02em;
  margin: 0 0 0.125rem;
}

.bp-card-desc {
  font-size: 0.75rem;
  color: #64748b;
  margin: 0;
}

/* ═══════════════════════════════════════════════════════
   FIELD GROUPS & INPUTS
═══════════════════════════════════════════════════════ */
.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.label-row-security {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.field-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.security-badge-locked {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  background: #f1f5f9;
  color: #475569;
  border: 1px solid #e2e8f0;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.025em;
  text-transform: uppercase;
}

.field-hint {
  font-size: 0.6875rem;
  color: #94a3b8;
  line-height: 1.3;
}

.field-hint-security {
  font-size: 0.6875rem;
  color: #94a3b8;
  line-height: 1.3;
  margin-top: 0.125rem;
}

/* Dropdown input */
.select-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.select-icon {
  position: absolute;
  left: 0.875rem;
  color: #94a3b8;
  pointer-events: none;
}

.select-input {
  width: 100%;
  padding: 0.625rem 0.875rem 0.625rem 2.5rem;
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
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}

.select-input--disabled {
  background-color: #f8fafc !important;
  color: #94a3b8 !important;
  cursor: not-allowed !important;
  background-image: none !important;
  border-color: #e2e8f0 !important;
}

/* Tabs */
.tabs-selector {
  display: flex;
  background: #f1f5f9;
  padding: 0.25rem;
  border-radius: 0.5rem;
  gap: 0.25rem;
}

.tab-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.5rem;
  font-size: 0.8125rem;
  font-weight: 700;
  font-family: inherit;
  color: #64748b;
  background: transparent;
  border: none;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab-btn:hover:not(:disabled) {
  color: #0f172a;
}

.tab-btn--active {
  background: #ffffff;
  color: #2563eb;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}

.tab-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* ═══════════════════════════════════════════════════════
   ACTION BUTTONS E RESPONSIVIDADE ULTRA (PASSO 8.2)
═══════════════════════════════════════════════════════ */
.btn-camera:active:not(:disabled) {
  transform: scale(0.97);
}

.btn-camera:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  font-size: 0.9375rem;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: background-color 0.15s, border-color 0.15s, opacity 0.15s, transform 0.1s cubic-bezier(0.32, 0.72, 0, 1);
  will-change: transform;
}

.btn-action:active:not(:disabled) {
  transform: scale(0.97);
}

.btn-action:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-action--entrada {
  background: #2563eb;
  border: 1px solid #2563eb;
  color: #ffffff;
}

.btn-action--entrada:hover:not(:disabled) {
  background: #1d4ed8;
  border-color: #1d4ed8;
}

.btn-action--saida {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  color: #334155;
}

.btn-action--saida:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
}

.btn-action--parcial {
  background: #2563eb;
  border: 1px solid #2563eb;
  color: #ffffff;
}

.btn-action--parcial:hover:not(:disabled) {
  background: #1d4ed8;
  border-color: #1d4ed8;
}

.btn-action--final {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  color: #334155;
}

.btn-action--final:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
}

.btn-action-text {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
}

.btn-action-title {
  font-size: 0.9375rem;
  font-weight: 700;
  line-height: 1.2;
}

.btn-action-sub {
  font-size: 0.75rem;
  font-weight: 400;
  opacity: 0.85;
}

/* ── Estilos de Fluxo Total / Parcial (TASK-048) ── */
.bp-header-badge {
  display: flex;
  align-items: center;
  margin-left: auto;
}

.flow-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.75rem;
  border-radius: 9999px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.flow-badge--parcial {
  background-color: #ecfdf5;
  color: #065f46;
  border: 1px solid #a7f3d0;
}

.flow-badge--total {
  background-color: #f1f5f9;
  color: #334155;
  border: 1px solid #cbd5e1;
}

.action-section-parcial,
.action-section-total {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.fluxo-mode-banner {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: 0.625rem;
  font-size: 0.8125rem;
  line-height: 1.4;
}

.fluxo-mode-banner--parcial {
  background-color: #ecfdf5;
  border: 1px solid #6ee7b7;
  color: #065f46;
}

.fluxo-mode-banner--total {
  background-color: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1d4ed8;
}

.fluxo-icon {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

.spinner {
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* ═══════════════════════════════════════════════════════
   TOASTS FEEDBACK
═══════════════════════════════════════════════════════ */
.bp-toast {
  position: fixed;
  bottom: 2rem;
  right: 2rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 1.25rem;
  border-radius: 0.75rem;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.1);
  z-index: 10100;
  max-width: 24rem;
  border-width: 1px;
  border-style: solid;
}

.bp-toast--success {
  background: #f0fdf4;
  border-color: #bbf7d0;
  color: #166534;
}

.bp-toast--error {
  background: #fef2f2;
  border-color: #fecaca;
  color: #b91c1c;
}

.bp-toast--info {
  background: #fffbe6;
  border-color: #ffe58f;
  color: #d46b08;
}

.toast-text {
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.4;
}

/* Toast Transition */
.toast-slide-enter-active,
.toast-slide-leave-active {
  transition: all 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}
.toast-slide-enter-from {
  opacity: 0;
  transform: translateY(20px) scale(0.95);
}
.toast-slide-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.98);
}

/* ═══════════════════════════════════════════════════════
   OCORRÊNCIA TRIGGER
   ═══════════════════════════════════════════════════════ */
.btn-ocorrencia {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 700;
  font-family: inherit;
  color: #b91c1c;
  background: #fef2f2;
  border: 1.5px solid #fecaca;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-ocorrencia:hover:not(:disabled) {
  background: #fee2e2;
  border-color: #fca5a5;
  box-shadow: 0 4px 12px rgba(239, 68, 68, 0.08);
}

.btn-ocorrencia:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-ocorrencia:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  background: #f1f5f9;
  border-color: #cbd5e1;
  color: #94a3b8;
}

.ocorrencia-icon {
  color: #dc2626;
  flex-shrink: 0;
}

.pending-modeling-notice {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  margin-top: 0.75rem;
  padding: 0.75rem;
  border: 1px solid #fed7aa;
  border-radius: 0.65rem;
  background: #fff7ed;
  color: #9a3412;
}
.pending-modeling-notice strong { display: block; font-size: 0.78rem; }
.pending-modeling-notice p { margin: 0.2rem 0 0; color: #9a3412; font-size: 0.72rem; line-height: 1.45; }

.kiosk-queue-banner {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.875rem;
  padding: 0.75rem 1rem;
  border-radius: 0.75rem;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
  margin-bottom: 0.75rem;
}

.kiosk-queue-info {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  font-size: 0.75rem;
  line-height: 1.4;
}

.kiosk-queue-info strong {
  display: block;
  font-size: 0.8125rem;
  font-weight: 700;
}

.kiosk-queue-icon {
  flex-shrink: 0;
  margin-top: 0.125rem;
  color: #d97706;
}

.kiosk-queue-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.45rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid #f59e0b;
  background: #ffffff;
  color: #92400e;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  flex-shrink: 0;
}

.kiosk-queue-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
