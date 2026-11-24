<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch, reactive } from 'vue'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import { useKioskQueue } from '../composables/useKioskQueue'
import { useBipagemCamera } from '../composables/useBipagemCamera'
import BipagemCameraModal from '../components/bipagem/BipagemCameraModal.vue'
import BipagemOcorrenciaModal from '../components/bipagem/BipagemOcorrenciaModal.vue'
import BipagemRfidModal from '../components/bipagem/BipagemRfidModal.vue'
import BipagemBloqueioModal, { type BloqueioInfo } from '../components/bipagem/BipagemBloqueioModal.vue'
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
    codigoLeitura.value = decodedText
  },
})

async function pararCamera() {
  await fecharCameraModal()
  forcarFocoInput()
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

const ocorrenciaForm = reactive({
  ordemTesteId: '',
  setorId: '',
  titulo: '',
  descricao: '',
  tipoOcorrencia: 'GARGALO_MAQUINA',
  gravidade: 'MEDIA',
  interrompeSla: false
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
    console.warn('Erro ao reproduzir audio nativo:', err)
  }
}

function abrirModalOcorrencia() {
  if (!ordemAtiva.value || !selecionouSetorId.value) {
    triggerToast('Leia a ordem e identifique o setor pela rota ou pelo ticket antes de registrar uma ocorrência.', 'error')
    return
  }

  ocorrenciaForm.ordemTesteId = ordemAtiva.value.id
  if (selecionouSetorId.value) {
    ocorrenciaForm.setorId = selecionouSetorId.value
  }

  ocorrenciaForm.titulo = ''
  ocorrenciaForm.descricao = ''
  ocorrenciaForm.tipoOcorrencia = 'GARGALO_MAQUINA'
  ocorrenciaForm.gravidade = 'MEDIA'
  ocorrenciaForm.interrompeSla = false
  fotoFile.value = null
  fotoPreview.value = null
  showOcorrenciaModal.value = true
}

function fecharModalOcorrencia() {
  showOcorrenciaModal.value = false
}

function aoSelecionarFoto(event: Event) {
  const target = event.target as HTMLInputElement
  if (target.files && target.files[0]) {
    const file = target.files[0]
    fotoFile.value = file
    fotoPreview.value = URL.createObjectURL(file)
  }
}

function removerFoto() {
  fotoFile.value = null
  fotoPreview.value = null
}

async function submeterOcorrencia() {
  if (!podeBipar.value) return
  if (!ordemAtiva.value) {
    triggerToast('Nenhum lote ativo selecionado.', 'error')
    return
  }

  ocorrenciaForm.ordemTesteId = ordemAtiva.value.id
  ocorrenciaForm.setorId = selecionouSetorId.value

  if (!ocorrenciaForm.titulo.trim()) {
    triggerToast('Informe o titulo da ocorrencia.', 'error')
    return
  }
  if (!ocorrenciaForm.descricao.trim()) {
    triggerToast('Informe a descricao detalhada.', 'error')
    return
  }

  // Interceptado para o fluxo RFID - Passo 8.3
  acaoPendente.value = 'ocorrencia'
  rfidCode.value = ''
  rfidError.value = ''
  showRfidModal.value = true
  forcarFocoRfidInput()
}

async function processarLeituraRfid() {
  const cracha = rfidCode.value.trim()
  if (!cracha) return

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

    const acao = acaoPendente.value

    if (acao === 'ocorrencia') {
      const resOcorrencia = await api.post('/ocorrencias', {
        ordemTesteId: ocorrenciaForm.ordemTesteId,
        setorId: selecionouSetorId.value,
        titulo: ocorrenciaForm.titulo.trim(),
        descricao: ocorrenciaForm.descricao.trim(),
        tipoOcorrencia: ocorrenciaForm.tipoOcorrencia,
        gravidade: ocorrenciaForm.gravidade,
        interrompeSla: ocorrenciaForm.interrompeSla,
        codigoCrachao: cracha
      })

      const ocorrenciaId = resOcorrencia.data.id

      if (fotoFile.value && ocorrenciaId) {
        const formData = new FormData()
        formData.append('file', fotoFile.value)
        await api.post(`/ocorrencias/${ocorrenciaId}/anexos`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        })
      }

      triggerToast('Ocorrência registrada com sucesso.', 'success')
      showOcorrenciaModal.value = false
      codigoTicketAtivo.value = null
      fecharRfidModal()
      
      await recarregarLotesAtivos()

    } else if (acao === 'transferencia_parcial' || acao === 'transferencia_final') {
      const declaracao = acao === 'transferencia_parcial' ? 'PARCIAL' : 'FINAL'
      const chaveIdempotencia = gerarUuidV4()

      const payload: any = {
        codigoTicket: codigoTicketAtivo.value,
        setorDestinoId: setorId,
        tipoLote: tipoLote.value,
        declaracao,
        chaveIdempotencia,
        codigoCrachao: cracha,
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
    console.error('RFID Bipagem Error:', err?.response?.data || err?.message || err)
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

async function converterParaParcial() {
  if (!ultimoPayloadTransferencia.value) {
    fecharBloqueioModal()
    return
  }

  loadingBip.value = true
  try {
    const chaveIdempotencia = gerarUuidV4()
    const payload = {
      ...ultimoPayloadTransferencia.value,
      declaracao: 'PARCIAL',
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
    console.error('Erro ao converter para parcial:', err)
    triggerToast(err?.response?.data?.error || 'Erro ao converter para recebimento parcial.', 'error')
  } finally {
    loadingBip.value = false
  }
}

function fecharBloqueioModal() {
  showBloqueioModal.value = false
  bloqueioInfo.value = null
  ultimoPayloadTransferencia.value = null
  forcarFocoInput()
}

function fecharRfidModal() {
  showRfidModal.value = false
  rfidCode.value = ''
  rfidError.value = ''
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
    console.error('[BipagemView] Erro ao carregar rota da ordem:', err)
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
  showRfidModal.value = true
  forcarFocoRfidInput()
}

// ─── 4. Watchers & Lifecycle Hooks (DECLARADOS POR ÚLTIMO) ─────────────────
watch(codigoLeitura, async (novoCodigo) => {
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

  let loteEncontrado = lotesDisponiveis.value.find(
    l => l.codigoBarras.toUpperCase() === codigo || l.id.toUpperCase() === codigo
  )

  if (loteEncontrado) {
    ordemAtiva.value = loteEncontrado
    await carregarRotaDaOrdem(loteEncontrado)
  } else if (codigo.startsWith('TKT-') || codigo.length >= 8) {
    try {
      const { data } = await api.get<{ ticket: TicketSetorLookup }>(
        `/lotes/tickets-setor/codigo/${encodeURIComponent(codigo)}`
      )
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
    } catch {
      // Ignora silenciosamente enquanto o usuário digita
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
}, { immediate: true })

async function recarregarLotesAtivos() {
  const resLotes = await api.get('/lotes', { params: { ativosOnly: 'true', page: 1, limit: 100 } })
  lotesDisponiveis.value = Array.isArray(resLotes.data) ? resLotes.data : (resLotes.data?.data || [])
}

onMounted(async () => {
  loadingSetores.value = true
  try {
    await recarregarLotesAtivos()

    if (isAdmin.value) {
      const resSetores = await api.get('/admin/setores')
      setoresAdmin.value = resSetores.data
      setores.value = setoresAdmin.value
    }
  } catch (err: any) {
    console.error('[BipagemView] Erro ao carregar dados iniciais:', err)
    triggerToast('Nao foi possivel carregar os dados iniciais.', 'error')
  } finally {
    loadingSetores.value = false
    forcarFocoInput()
  }
})

</script>

<template>
  <div class="bp-root">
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

    <!-- ══ FAIXA DE FILA OFFLINE / RESILIÊNCIA DO QUIOSQUE ═══════════════ -->
    <div v-if="!kioskOnline || filaPendenteCount > 0" class="kiosk-queue-banner" role="status" aria-live="polite">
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

    <!-- ══ CARD CONTAINER (Tablet-focused layout) ════════════════════════ -->
    <!-- Modo Deus / Admin Override Panel -->
    <div v-if="isAdmin" class="admin-god-panel">
      <div class="god-panel-left">
        <Settings :size="16" class="god-icon" aria-hidden="true" />
        <span class="god-title">Modo Administrador — Controle Global de Setores</span>
      </div>
      <div class="god-panel-right">
        <label for="select-god-setor" class="god-label">Simular como Setor:</label>
        <select
          id="select-god-setor"
          v-model="selecionouSetorId"
          class="god-select"
          :disabled="loadingSetores || loadingBip || codigoTicketAtivo !== null"
        >
          <option value="">Selecione um setor da rota</option>
          <option v-for="setor in setoresSimulacao" :key="setor.id" :value="setor.id">
            {{ setor.nome }}
          </option>
        </select>
      </div>
    </div>

    <main class="bp-card">
      <header class="bp-card-header">
        <div class="bp-header-info">
          <Barcode :size="24" class="header-icon" aria-hidden="true" />
          <div>
            <h2 class="bp-card-title">Bipagem Operacional</h2>
            <p class="bp-card-desc">Chão de fábrica — Registro de rastreamento de produção</p>
          </div>
        </div>
        <div v-if="ordemAtiva" class="bp-header-badge">
          <span
            class="flow-badge"
            :class="ordemPermiteAvancoParcial ? 'flow-badge--parcial' : 'flow-badge--total'"
          >
            <Layers v-if="ordemPermiteAvancoParcial" :size="13" aria-hidden="true" />
            <Box v-else :size="13" aria-hidden="true" />
            <span>{{ ordemPermiteAvancoParcial ? 'Avanço Parcial (TASK-048)' : 'Fluxo Total (Bloco)' }}</span>
          </span>
        </div>
      </header>

      <form @submit.prevent class="bp-form">
        <fieldset :disabled="!podeBipar" style="border: 0; padding: 0; margin: 0; min-width: 0;">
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
            <div class="select-input select-input--disabled" role="status" aria-live="polite">
              <template v-if="loadingSetores">Carregando rota da ordem...</template>
              <template v-else>{{ setorSelecionado?.nome || (ordemAtiva ? 'Leia o ticket do setor' : 'Aguardando ordem ou ticket') }}</template>
            </div>
          </div>
          <span v-if="ordemAtiva && rotaCongelada && resumoRota" class="field-hint">
            Rota desta ordem: {{ resumoRota }}
          </span>
          <span v-else-if="ordemAtiva && !loadingSetores && !rotaCongelada" class="field-hint-security">
            Esta ordem não possui uma rota congelada; a bipagem não pode inferir setores.
          </span>
        </div>

        <!-- ── TIPO DE LOTE SELECTOR ── -->
        <div class="field-group">
          <span class="field-label">Tipo de Lote</span>
          <div class="tabs-selector">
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
          <span v-if="codigoTicketAtivo" class="field-hint text-indigo-700 mt-2 block font-medium">
            O ticket identificou automaticamente o setor e o fluxo {{ tipoLote === 'CAIXA_TESTE' ? 'Caixa Teste' : 'Lote Principal' }}.
          </span>
        </div>

        <!-- ── BARCODE INPUT & CAMERA ACTION ── -->
        <div class="field-group">
          <label for="input-barcode" class="field-label">Código de Barras (Ticket ou Ordem de Teste)</label>
          <div class="input-action-row">
            <div class="barcode-input-wrapper">
              <Barcode :size="24" class="barcode-input-icon" aria-hidden="true" />
              <input
                id="input-barcode"
                ref="inputFocusRef"
                v-model="codigoLeitura"
                type="text"
                class="barcode-input"
                placeholder="Aguardando bipagem..."
                autocomplete="off"
                :disabled="loadingBip"
                @keydown.enter.prevent="onEnterBarcode"
              />
            </div>
            <button
              type="button"
              class="btn-camera"
              @click="iniciarCamera"
              :disabled="loadingBip"
              title="Ler código com a câmera traseira"
              aria-label="Escanear com a câmera"
            >
              <Camera :size="20" aria-hidden="true" />
            </button>
          </div>
          <span class="field-hint">Foque este campo e utilize o leitor físico ou clique no ícone da câmera para escanear</span>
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

          <div class="action-grid">
            <button
              type="button"
              class="btn-action btn-action--parcial"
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
              class="btn-action btn-action--final"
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

          <div class="action-grid">
            <button
              type="button"
              class="btn-action btn-action--entrada"
              :disabled="loadingBip || loadingSetores || ordemAguardandoModelagem"
              @click="processarBipagem('entrada')"
            >
              <Loader2 v-if="loadingBip && acaoPendente === 'entrada'" :size="20" class="spinner" aria-hidden="true" />
              <ArrowRight v-else :size="20" aria-hidden="true" />
              <span>Registrar Entrada</span>
            </button>

            <button
              type="button"
              class="btn-action btn-action--saida"
              :disabled="loadingBip || loadingSetores || ordemAguardandoModelagem"
              @click="processarBipagem('saida')"
            >
              <Loader2 v-if="loadingBip && acaoPendente === 'saida'" :size="20" class="spinner" aria-hidden="true" />
              <ArrowLeft v-else :size="20" aria-hidden="true" />
              <span>Registrar Saída</span>
            </button>
          </div>
        </div>

        <div class="ocorrencia-divider"></div>

        <button
          type="button"
          class="btn-ocorrencia"
          :disabled="!ordemAtiva || !selecionouSetorId || ordemAguardandoModelagem || loadingBip || loadingSetores"
          @click="abrirModalOcorrencia"
        >
          <AlertOctagon :size="20" class="ocorrencia-icon" aria-hidden="true" />
          <span>Reportar Ocorrencia</span>
        </button>
        </fieldset>
      </form>
    </main>

    <!-- ══ MODAL DE OCORRÊNCIA ═══════════════════════════════════════════ -->
    <BipagemOcorrenciaModal
      :show="showOcorrenciaModal"
      :loading-ocorrencia="loadingOcorrencia"
      :form="ocorrenciaForm"
      :ordem-codigo-barras="ordemAtiva?.codigoBarras"
      :setor-nome="setores.find(s => s.id === selecionouSetorId)?.nome"
      :pode-interromper-sla="podeInterromperSla"
      :foto-preview="fotoPreview"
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
/* ═══════════════════════════════════════════════════════
   MODAL RFID QUIOSQUE — TEMA LIGHT (PASSO 8.2)
═══════════════════════════════════════════════════════ */
.bp-rfid-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.bp-rfid-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  box-shadow: 0 20px 60px -10px rgba(0, 0, 0, 0.2);
  width: 100%;
  max-width: 480px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bp-rfid-header {
  padding: 1.5rem;
  text-align: center;
  border-bottom: 1px solid #f1f5f9;
  background: #f8fafc;
}

.bp-rfid-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0 0 0.25rem;
}

.bp-rfid-subtitle {
  font-size: 0.875rem;
  color: #64748b;
  margin: 0;
}

.bp-rfid-body {
  padding: 2rem 1.5rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.25rem;
  position: relative;
}

/* Alerta discreto inline (substitui a tarja invasiva) */
.bp-rfid-error-inline {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  width: 100%;
  background: #fff1f2;
  border: 1px solid #fca5a5;
  border-radius: 0.5rem;
  padding: 0.75rem 1rem;
  color: #991b1b;
}

.bp-rfid-error-inline-icon {
  color: #dc2626;
  flex-shrink: 0;
  margin-top: 2px;
}

.bp-rfid-error-msg {
  font-size: 0.875rem;
  font-weight: 700;
  margin: 0;
  color: #991b1b;
}

.bp-rfid-error-hint {
  font-size: 0.75rem;
  color: #b91c1c;
  margin: 0.125rem 0 0;
}

.bp-rfid-icon-ring {
  width: 5rem;
  height: 5rem;
  border-radius: 50%;
  background: #f1f5f9;
  border: 3px solid #cbd5e1;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.3s;
}

.bp-rfid-icon-ring--loading {
  border-color: #1e40af;
  animation: rfid-pulse 1.5s ease-in-out infinite;
}

@keyframes rfid-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(30, 64, 175, 0.2); }
  50%       { box-shadow: 0 0 0 10px rgba(30, 64, 175, 0); }
}

.bp-rfid-lock-icon {
  color: #64748b;
}

.bp-rfid-spinner {
  color: #1e40af;
  animation: spin 1s linear infinite;
}

.bp-rfid-instruction {
  font-size: 0.9375rem;
  color: #334155;
  text-align: center;
  margin: 0;
}

.bp-rfid-footer {
  padding: 1rem 1.5rem;
  border-top: 1px solid #f1f5f9;
  background: #f8fafc;
  display: flex;
  justify-content: center;
}

.bp-rfid-hidden-input {
  opacity: 0;
  position: absolute;
  z-index: -10;
  pointer-events: none;
}

/* Transição do modal RFID */
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
  transform: scale(0.97);
}

.bp-root {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: calc(100vh - 8rem);
  padding: 1rem;
}

/* Admin God Panel style */
.admin-god-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  max-width: 32rem;
  padding: 0.75rem 1rem;
  background: #eff6ff;
  border: 1.5px solid #bfdbfe;
  border-radius: 0.75rem;
  margin-bottom: 1rem;
  box-shadow: 0 2px 4px rgba(30, 58, 138, 0.04);
}
.god-panel-left {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: #1e40af;
}
.god-icon {
  flex-shrink: 0;
  animation: pulse 2s infinite ease-in-out;
}
.god-title {
  font-size: 0.75rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.god-panel-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.god-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: #475569;
}
.god-select {
  padding: 0.375rem 0.625rem;
  font-size: 0.75rem;
  font-weight: 700;
  font-family: inherit;
  color: #1e40af;
  background: #ffffff;
  border: 1px solid #dbeafe;
  border-radius: 0.375rem;
  outline: none;
  cursor: pointer;
  transition: border-color 0.15s;
}
.god-select:focus {
  border-color: #3b82f6;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

.bp-card {
  width: 100%;
  max-width: 32rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  box-shadow:
    0 4px 6px -1px rgba(0, 0, 0, 0.05),
    0 10px 15px -3px rgba(0, 0, 0, 0.08);
  overflow: hidden;
}

.bp-card-header {
  padding: 1.5rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.bp-header-info {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.header-icon {
  color: #1e40af;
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

.bp-form {
  padding: 1.75rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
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
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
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
  color: #1e40af;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}

.tab-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* Barcode Input and camera action row */
.input-action-row {
  display: flex;
  gap: 0.75rem;
  width: 100%;
}

.barcode-input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
}

.barcode-input-icon {
  position: absolute;
  left: 1.25rem;
  color: #94a3b8;
  pointer-events: none;
}

.barcode-input {
  width: 100%;
  padding: 1.125rem 1.25rem 1.125rem 3.5rem;
  font-size: 1.5rem;
  font-family: monospace;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #0f172a;
  background: #f8fafc;
  border: 2px solid #e2e8f0;
  border-radius: 0.75rem;
  outline: none;
  transition: all 0.15s ease;
}

.barcode-input::placeholder {
  color: #cbd5e1;
  font-family: inherit;
  font-weight: 500;
  font-size: 1.25rem;
  letter-spacing: 0;
}

.barcode-input:focus {
  border-color: #1e40af;
  background: #ffffff;
  box-shadow: 0 0 0 4px rgba(30, 64, 175, 0.1);
}

.btn-camera {
  width: 3.5rem; /* Combinar com a altura de 56px */
  height: 3.5rem;
  background: #f1f5f9;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: #475569;
  transition: all 0.15s ease;
  flex-shrink: 0;
}

.btn-camera:hover:not(:disabled) {
  background: #e2e8f0;
  color: #0f172a;
  border-color: #cbd5e1;
}

.btn-camera:active:not(:disabled) {
  transform: scale(0.97);
}

.btn-camera:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ═══════════════════════════════════════════════════════
   ACTION BUTTONS E RESPONSIVIDADE ULTRA (PASSO 8.2)
═══════════════════════════════════════════════════════ */
.action-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  margin-top: 0.5rem;
}

@media (min-width: 768px) {
  .action-grid {
    grid-template-columns: 1fr 1fr;
  }
}

.btn-action {
  min-height: 48px;
  height: auto;
  padding: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  border: none;
  border-radius: 0.75rem;
  font-size: 0.9375rem;
  font-weight: 700;
  font-family: inherit;
  color: #ffffff;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.1s cubic-bezier(0.32, 0.72, 0, 1), box-shadow 0.15s;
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
  background: linear-gradient(135deg, #0f172a, #1e40af);
}

.btn-action--entrada:hover:not(:disabled) {
  box-shadow: 0 6px 20px rgba(30, 64, 175, 0.25);
}

.btn-action--saida {
  background: linear-gradient(135deg, #1e293b, #475569);
}

.btn-action--saida:hover:not(:disabled) {
  box-shadow: 0 6px 20px rgba(71, 85, 105, 0.25);
}

.btn-action--conferencia {
  background: linear-gradient(135deg, #4f46e5, #7c3aed);
}

.btn-action--conferencia:hover:not(:disabled) {
  box-shadow: 0 6px 20px rgba(124, 58, 237, 0.25);
}

.btn-action--parcial {
  background: linear-gradient(135deg, #065f46, #059669);
  color: #ffffff;
}

.btn-action--parcial:hover:not(:disabled) {
  box-shadow: 0 6px 20px rgba(5, 150, 105, 0.3);
}

.btn-action--final {
  background: linear-gradient(135deg, #3730a3, #4f46e5);
  color: #ffffff;
}

.btn-action--final:hover:not(:disabled) {
  box-shadow: 0 6px 20px rgba(79, 70, 229, 0.3);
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
  border: 1px solid #93c5fd;
  color: #1e40af;
}

.fluxo-icon {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

/* ── Modal de Bloqueio de Predecessores ── */
.bloqueio-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  z-index: 10001;
}

.bloqueio-modal-content {
  background: #ffffff;
  border-radius: 1rem;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
  width: 100%;
  max-width: 520px;
  overflow: hidden;
  border: 1px solid #fed7aa;
}

.bloqueio-modal-header {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.25rem 1.5rem;
  background: #fff7ed;
  border-bottom: 1px solid #ffedd5;
}

.bloqueio-modal-icon-wrapper {
  background: #ffedd5;
  color: #ea580c;
  padding: 0.625rem;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bloqueio-alert-icon {
  color: #ea580c;
}

.bloqueio-modal-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: #9a3412;
  margin: 0;
}

.bloqueio-modal-desc {
  font-size: 0.8125rem;
  color: #c2410c;
}

.bloqueio-modal-body {
  padding: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.bloqueio-alert-box {
  display: flex;
  gap: 0.75rem;
  padding: 1rem;
  border-radius: 0.5rem;
  background-color: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  font-size: 0.875rem;
  line-height: 1.45;
}

.bloqueio-info-icon {
  flex-shrink: 0;
  color: #dc2626;
  margin-top: 0.125rem;
}

.bloqueio-alert-detail {
  margin-top: 0.5rem;
  font-size: 0.8125rem;
  color: #b91c1c;
}

.bloqueio-question {
  font-size: 0.9375rem;
  font-weight: 600;
  color: #1e293b;
  margin: 0;
}

.bloqueio-subtext {
  font-size: 0.8125rem;
  color: #64748b;
  line-height: 1.4;
  margin: 0;
}

.bloqueio-modal-footer {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 1.25rem 1.5rem;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
}

.btn-cancelar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.625rem 1rem;
  border-radius: 0.625rem;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #475569;
  font-weight: 600;
  font-size: 0.875rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-cancelar:hover:not(:disabled) {
  background: #f1f5f9;
  color: #1e293b;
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
  z-index: 9999;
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
   CAMERA OVERLAY MODAL
═══════════════════════════════════════════════════════ */
.camera-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  z-index: 10000;
}

.camera-modal-content {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  width: 100%;
  max-width: 28rem;
  padding: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
}

.camera-modal-header {
  display: flex;
  flex-direction: column;
}

.camera-modal-title {
  font-size: 1rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.02em;
}

.camera-modal-desc {
  font-size: 0.75rem;
  color: #64748b;
}

.camera-scanner-area {
  position: relative;
  width: 100%;
  aspect-ratio: 1.0;
  background: #0f172a;
  border-radius: 0.75rem;
  overflow: hidden;
  border: 2px solid #e2e8f0;
}

.camera-canvas {
  width: 100%;
  height: 100%;
}

.camera-error-banner {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 2rem;
  background: #fef2f2;
  color: #b91c1c;
  text-align: center;
  font-size: 0.8125rem;
  font-weight: 600;
}

.btn-cancel-camera {
  height: 3.5rem;
  width: 100%;
  background: #fef2f2;
  border: 1.5px solid #fecaca;
  border-radius: 0.75rem;
  color: #b91c1c;
  font-size: 0.9375rem;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-cancel-camera:hover {
  background: #fee2e2;
  border-color: #fca5a5;
}

.btn-cancel-camera:active {
  transform: scale(0.97);
}

/* Animations */
.block-pop-enter-active { transition: all 0.25s cubic-bezier(0.32, 0.72, 0, 1); }
.block-pop-leave-active { transition: all 0.18s ease; }
.block-pop-enter-from  { opacity: 0; transform: translateY(-8px) scale(0.96); }
.block-pop-leave-to    { opacity: 0; transform: translateY(-6px) scale(0.97); }

.field-reveal-enter-active { transition: all 0.2s ease; }
.field-reveal-leave-active { transition: all 0.15s ease; }
.field-reveal-enter-from   { opacity: 0; transform: translateY(-4px); max-height: 0; }
.field-reveal-leave-to     { opacity: 0; max-height: 0; }

/* ═══════════════════════════════════════════════════════
   OCORRÊNCIA TRIGGER & MODAL
   ═══════════════════════════════════════════════════════ */
.ocorrencia-divider {
  height: 1px;
  background: #e2e8f0;
  margin: 0.5rem 0;
  width: 100%;
}

.btn-ocorrencia {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 3.5rem;
  padding: 0.875rem 1.5rem;
  font-size: 0.875rem;
  font-weight: 700;
  font-family: inherit;
  color: #b91c1c;
  background: #fef2f2;
  border: 1.5px solid #fecaca;
  border-radius: 0.75rem;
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

.active-op-badge {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.875rem 1rem;
  background: #f8fafc;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  color: #475569;
}

.active-op-text {
  font-size: 0.8125rem;
  font-weight: 700;
}

/* Modal Layout */
.ocorrencia-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.6);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  z-index: 10000;
  overflow-y: auto;
}

.ocorrencia-modal-content {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  width: 100%;
  max-width: 32rem;
  padding: 1.75rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
  max-height: 90vh;
  overflow-y: auto;
}

.ocorrencia-modal-header {
  display: flex;
  flex-direction: column;
}

.ocorrencia-modal-title {
  font-size: 1.125rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.02em;
}

.ocorrencia-modal-desc {
  font-size: 0.75rem;
  color: #64748b;
  margin-top: 0.125rem;
}

.ocorrencia-modal-form {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

/* Inputs adicionais */
.text-input {
  width: 100%;
  padding: 0.625rem 0.875rem;
  font-size: 0.875rem;
  font-family: inherit;
  font-weight: 600;
  color: #0f172a;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  transition: border-color 0.15s;
}

.text-input:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.textarea-input {
  width: 100%;
  padding: 0.625rem 0.875rem;
  font-size: 0.875rem;
  font-family: inherit;
  font-weight: 600;
  color: #0f172a;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  outline: none;
  resize: vertical;
  transition: border-color 0.15s;
}

.textarea-input:focus {
  border-color: #1e40af;
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.08);
}

.form-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

/* Toggle Switch */
.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
}

.toggle-info {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.toggle-title {
  font-size: 0.8125rem;
  font-weight: 700;
  color: #334155;
}

.toggle-desc {
  font-size: 0.6875rem;
  color: #64748b;
}

/* Switch slider */
.switch {
  position: relative;
  display: inline-block;
  width: 2.75rem;
  height: 1.5rem;
  flex-shrink: 0;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  cursor: pointer;
  inset: 0;
  background-color: #cbd5e1;
  transition: .2s;
}

.slider:before {
  position: absolute;
  content: "";
  height: 1.125rem;
  width: 1.125rem;
  left: 0.1875rem;
  bottom: 0.1875rem;
  background-color: white;
  transition: .2s;
}

input:checked + .slider {
  background-color: #b91c1c;
}

input:focus + .slider {
  box-shadow: 0 0 1px #b91c1c;
}

input:checked + .slider:before {
  transform: translateX(1.25rem);
}

.slider.round {
  border-radius: 34px;
}

.slider.round:before {
  border-radius: 50%;
}

/* Photo Upload Group */
.photo-upload-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 1.5rem;
  border: 2px dashed #cbd5e1;
  border-radius: 0.5rem;
  background: #f8fafc;
  cursor: pointer;
  text-align: center;
  transition: background-color 0.15s, border-color 0.15s;
}

.photo-upload-box:hover {
  background: #f1f5f9;
  border-color: #94a3b8;
}

.upload-box-icon {
  color: #64748b;
}

.upload-box-text {
  font-size: 0.75rem;
  font-weight: 600;
  color: #475569;
}

.photo-preview-box {
  position: relative;
  width: 100%;
  border-radius: 0.5rem;
  overflow: hidden;
  border: 1.5px solid #e2e8f0;
}

.photo-preview-image {
  width: 100%;
  max-height: 12rem;
  object-fit: cover;
  display: block;
}

.btn-remove-photo {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  width: 1.75rem;
  height: 1.75rem;
  background: rgba(15, 23, 42, 0.75);
  border: none;
  border-radius: 50%;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-remove-photo:hover {
  background: rgba(239, 68, 68, 0.9);
}

/* Modal Actions */
.modal-action-row {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.btn-modal-cancel {
  padding: 0.625rem 1.25rem;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #475569;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-modal-cancel:hover:not(:disabled) {
  background: #f8fafc;
}

.btn-modal-submit {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.25rem;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #ffffff;
  background: #b91c1c;
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.1s;
}

.btn-modal-submit:hover:not(:disabled) {
  opacity: 0.9;
  box-shadow: 0 4px 12px rgba(185, 28, 28, 0.2);
}

.btn-modal-submit:active:not(:disabled) {
  transform: scale(0.97);
}

.btn-modal-submit:disabled, .btn-modal-cancel:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Custom Scrollbar */
.custom-scrollbar::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: rgba(15, 23, 42, 0.6);
  border-radius: 4px;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(51, 65, 85, 0.8);
  border-radius: 4px;
}
.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: rgba(71, 85, 105, 1);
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
  max-width: 36rem;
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
