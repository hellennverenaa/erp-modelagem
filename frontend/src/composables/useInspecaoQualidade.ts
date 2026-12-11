import { devError, devWarn } from '../utils/devLog'
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import api from '../api/axios'
import { subscribeSocketEvents } from '../api/socket'
import { authStore } from '../api/auth.store'

export interface Setor {
  id: string
  nome: string
  codigo?: string
  descricao?: string
}

export interface EtapaPendenteUI {
  rastreamentoId: string
  setorId: string
  setorNome: string
  ordemFluxo: number
  status: string
  isParcialEmAndamento: boolean
  pecaId?: string
  dataEntrada: string | null
  dataSaida: string | null
}

export interface OpFilaInspecaoUI {
  chave: string
  ordemTesteId: string
  codigoBarras: string
  modeloNome: string
  tipoLote: string
  permitirAvancoParcial: boolean
  etapas: EtapaPendenteUI[]
}

export interface FotoEvidencia {
  file: File
  previewUrl: string
  name: string
  size: string
}

export type ResultadoDecisao = 'APROVADO' | 'APROVADO_COM_CONCESSAO' | 'REPROVADO'
export type ToastType = 'success' | 'error' | 'info'

export interface UseInspecaoQualidadeOptions {
  onFocusInput?: () => void
}

const TIPOS_IMAGEM_PERMITIDOS = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const TAMANHO_MAX_FOTO_BYTES = 10 * 1024 * 1024

/**
 * Gerencia a fila única por OP, etapas ordenadas, fluxo contínuo de avaliação
 * e upload/reenvio de evidências fotográficas da Central de Inspeção de Qualidade.
 */
export function useInspecaoQualidade(options: UseInspecaoQualidadeOptions = {}) {
  const codigoLeitura = ref('')
  const lotesPendentesInspecao = ref<any[]>([])
  const opAtiva = ref<OpFilaInspecaoUI | null>(null)
  const etapaSelecionadaId = ref('')
  const aplicarEmTodasEtapas = ref(false)
  const setoresList = ref<Setor[]>([])
  const setorFiltroId = ref('')

  const loadingLotes = ref(false)
  const loadingSetores = ref(false)
  const loadingSubmissao = ref(false)
  let pendentesAbortController: AbortController | null = null

  const resultadoDecisao = ref<ResultadoDecisao | null>(null)
  const observacaoDivergencia = ref('')
  const fotosEvidencias = ref<FotoEvidencia[]>([])
  const fotosPendentes = ref<FotoEvidencia[]>([])
  const inspecaoFotosPendentesId = ref('')
  const loadingFotosPendentes = ref(false)

  const showModalQuiosque = ref(false)
  const inspetoraAutenticada = ref<any>(null)

  const showCameraModal = ref(false)
  const cameraError = ref('')
  const isCameraActive = ref(false)
  let html5QrcodeScanner: import('html5-qrcode').Html5Qrcode | null = null

  const showToast = ref(false)
  const toastMsg = ref('')
  const toastType = ref<ToastType>('success')
  let toastTimer: ReturnType<typeof setTimeout> | null = null

  const inputScanRef = ref<HTMLInputElement | null>(null)

  const isReprovado = computed(() => resultadoDecisao.value === 'REPROVADO')
  const podeEditarInspecao = computed(() => authStore.hasPermission('EDITAR_TELA_INSPECAO_QUALIDADE'))
  const usuarioSetorId = computed(() => authStore.user.value?.setorId || null)
  const podeFiltrarPorSetor = computed(() => {
    const isAdminGlobal =
      authStore.isAdminAutomacao.value ||
      authStore.hasPermission('ADMINISTRAR_BIPAGEM') ||
      authStore.hasPermission('ADMINISTRAR_CONFIGURACOES') ||
      authStore.hasPermission('TELA_GESTAO_RBAC')
    return isAdminGlobal || !usuarioSetorId.value
  })
  const setorUsuarioNome = computed(() => {
    if (!usuarioSetorId.value) return null
    return setoresList.value.find((s) => s.id === usuarioSetorId.value)?.nome || null
  })

  const etapaSelecionada = computed<EtapaPendenteUI | null>(() => {
    if (!opAtiva.value || opAtiva.value.etapas.length === 0) return null
    return (
      opAtiva.value.etapas.find((e) => e.setorId === etapaSelecionadaId.value) ??
      opAtiva.value.etapas[0]
    )
  })

  const podeSubmeter = computed(() => {
    if (!podeEditarInspecao.value || !opAtiva.value || !etapaSelecionada.value || !resultadoDecisao.value) {
      return false
    }
    if (isReprovado.value) {
      return observacaoDivergencia.value.trim().length >= 5
    }
    return true
  })

  // Agrupa pendências em 1 card por OP, mantendo as etapas ordenadas pela esteira
  const opsNaFila = computed<OpFilaInspecaoUI[]>(() => {
    const termo = codigoLeitura.value.trim().toUpperCase()
    const map = new Map<string, OpFilaInspecaoUI>()

    for (const rast of lotesPendentesInspecao.value) {
      const ordemTesteId = rast.ordemTesteId || rast.ordemTeste?.id
      const codigo = (rast.ordemTeste?.codigoBarras || ordemTesteId || 'OP').toUpperCase()
      const tipoLote = rast.tipoLote || 'LOTE_PRINCIPAL'
      const setorId = rast.setorId || rast.setor?.id || ''
      const setorNome = rast.setor?.nome || 'Setor N/A'
      const ordemFluxo = Number(rast.setor?.ordemFluxo ?? 999)

      if (setorFiltroId.value && setorId !== setorFiltroId.value) {
        continue
      }

      const chaveOp = `${ordemTesteId}_${tipoLote}`
      const etapaItem: EtapaPendenteUI = {
        rastreamentoId: rast.id,
        setorId,
        setorNome,
        ordemFluxo,
        status: rast.status,
        isParcialEmAndamento: !rast.dataSaida && Boolean(rast.dataEntrada),
        pecaId: rast.pecaId || rast.peca?.id,
        dataEntrada: rast.dataEntrada || null,
        dataSaida: rast.dataSaida || null,
      }

      if (!map.has(chaveOp)) {
        map.set(chaveOp, {
          chave: chaveOp,
          ordemTesteId,
          codigoBarras: codigo,
          modeloNome: rast.ordemTeste?.modelo?.nome || 'Modelo N/A',
          tipoLote,
          permitirAvancoParcial: Boolean(rast.ordemTeste?.permitirAvancoParcial),
          etapas: [etapaItem],
        })
      } else {
        const grupo = map.get(chaveOp)!
        if (!grupo.etapas.some((e) => e.setorId === setorId)) {
          grupo.etapas.push(etapaItem)
        }
      }
    }

    const lista = Array.from(map.values())
    for (const op of lista) {
      op.etapas.sort((a, b) => {
        if (a.ordemFluxo !== b.ordemFluxo) return a.ordemFluxo - b.ordemFluxo
        const tA = new Date(a.dataSaida || a.dataEntrada || 0).getTime()
        const tB = new Date(b.dataSaida || b.dataEntrada || 0).getTime()
        return tA - tB
      })
    }

    if (termo && !opAtiva.value) {
      return lista.filter(
        (op) =>
          op.codigoBarras.includes(termo) ||
          op.etapas.some((e) => e.setorNome.toUpperCase().includes(termo)),
      )
    }

    return lista
  })

  const modalQuiosqueSubtitulo = computed(() => {
    if (!opAtiva.value) return 'Aproxime seu crachá para validar a inspeção'
    if (aplicarEmTodasEtapas.value && !isReprovado.value && opAtiva.value.etapas.length > 1) {
      return `Aproxime seu crachá para aprovar ${opAtiva.value.etapas.length} etapas da ${opAtiva.value.codigoBarras}`
    }
    return `Aproxime seu crachá para validar a etapa ${etapaSelecionada.value?.setorNome || ''}`
  })

  function triggerToast(msg: string, type: ToastType = 'success') {
    toastMsg.value = msg
    toastType.value = type
    showToast.value = true
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      showToast.value = false
    }, 4000)
  }

  function forcarFocoInput() {
    nextTick(() => {
      if (options.onFocusInput) {
        options.onFocusInput()
        return
      }
      if (inputScanRef.value) {
        inputScanRef.value.focus()
      }
    })
  }

  function tocarSomSucesso() {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(880, ctx.currentTime)
      osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.15)
      gain.gain.setValueAtTime(0.15, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.2)
    } catch {
      // Audio Context restrito pelo navegador
    }
  }

  async function iniciarCamera() {
    showCameraModal.value = true
    cameraError.value = ''
    await nextTick()

    try {
      const { Html5Qrcode } = await import('html5-qrcode')
      html5QrcodeScanner = new Html5Qrcode('camera-reader-inspecao')
      await html5QrcodeScanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          codigoLeitura.value = decodedText
          pararCamera()
          buscarEAtivarLote()
        },
        () => {}
      )
      isCameraActive.value = true
    } catch (err: any) {
      devError('[InspecaoQualidadeView] Erro ao acessar câmera:', err)
      cameraError.value = 'Não foi possível acessar a câmera do dispositivo. Verifique as permissões do navegador.'
    }
  }

  async function pararCamera() {
    if (html5QrcodeScanner && isCameraActive.value) {
      try {
        await html5QrcodeScanner.stop()
        html5QrcodeScanner.clear()
      } catch (err) {
        devWarn('[InspecaoQualidadeView] Aviso ao parar câmera:', err)
      }
    }
    isCameraActive.value = false
    showCameraModal.value = false
    forcarFocoInput()
  }

  async function carregarPendentes() {
    if (pendentesAbortController) {
      pendentesAbortController.abort()
    }
    pendentesAbortController = new AbortController()
    loadingLotes.value = true
    try {
      const params: Record<string, string> = {}
      if (podeFiltrarPorSetor.value && setorFiltroId.value) {
        params.setorId = setorFiltroId.value
      }
      const resPendentes = await api.get('/inspecoes/pendentes', {
        params,
        signal: pendentesAbortController.signal,
      })
      lotesPendentesInspecao.value = resPendentes.data || []
    } catch (err: any) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
        return
      }
      devError('[InspecaoQualidadeView] Erro ao carregar fila pendente:', err)
      triggerToast('Não foi possível carregar a fila de inspeção de qualidade.', 'error')
    } finally {
      loadingLotes.value = false
    }
  }

  async function carregarDadosIniciais() {
    loadingSetores.value = true
    try {
      const [resSetores] = await Promise.all([
        api.get('/admin/setores'),
        carregarPendentes(),
      ])
      setoresList.value = resSetores.data || []
    } catch (err: any) {
      devError('[InspecaoQualidadeView] Erro ao carregar setores:', err)
      triggerToast('Não foi possível carregar os setores para inspeção.', 'error')
    } finally {
      loadingSetores.value = false
      forcarFocoInput()
    }
  }

  function atualizarFiltroSetor(novoSetorId: string) {
    setorFiltroId.value = novoSetorId
    opAtiva.value = null
    etapaSelecionadaId.value = ''
    void carregarPendentes()
  }

  function selecionarOp(op: OpFilaInspecaoUI) {
    opAtiva.value = op
    etapaSelecionadaId.value = op.etapas[0]?.setorId || ''
    codigoLeitura.value = op.codigoBarras
    resetarFormularioDecisao()
  }

  function selecionarEtapa(setorId: string) {
    etapaSelecionadaId.value = setorId
    resetarFormularioDecisao()
  }

  function buscarEAtivarLote() {
    const codigo = codigoLeitura.value.trim().toUpperCase()
    if (!codigo) {
      triggerToast('Digite ou bipe o código de barras da Ordem de Teste.', 'error')
      forcarFocoInput()
      return
    }

    const opEncontrada = opsNaFila.value.find(
      (op) => op.codigoBarras === codigo || op.ordemTesteId.toUpperCase() === codigo
    )

    if (opEncontrada) {
      selecionarOp(opEncontrada)
      return
    }

    triggerToast(`Nenhuma etapa pendente de inspeção para "${codigo}" no seu setor.`, 'error')
    opAtiva.value = null
    etapaSelecionadaId.value = ''
    forcarFocoInput()
  }

  function resetarOrdemAtiva() {
    opAtiva.value = null
    etapaSelecionadaId.value = ''
    codigoLeitura.value = ''
    resetarFormularioDecisao()
    forcarFocoInput()
  }

  function resetarFormularioDecisao() {
    resultadoDecisao.value = null
    observacaoDivergencia.value = ''
    aplicarEmTodasEtapas.value = false
    limparFotosEvidencias()
  }

  function processarArquivosFotos(files: File[]) {
    const imagens = files.filter((f) => TIPOS_IMAGEM_PERMITIDOS.includes(f.type))
    if (imagens.length === 0) {
      triggerToast('Selecione apenas arquivos de imagem válidos (PNG, JPG, WebP).', 'error')
      return
    }

    for (const file of imagens) {
      if (file.size > TAMANHO_MAX_FOTO_BYTES) {
        triggerToast(`A foto "${file.name}" excede o tamanho máximo de 10MB.`, 'error')
        continue
      }

      const previewUrl = URL.createObjectURL(file)
      const sizeKb = (file.size / 1024).toFixed(1) + ' KB'
      fotosEvidencias.value.push({
        file,
        previewUrl,
        name: file.name,
        size: sizeKb
      })
    }
  }

  function removerFoto(index: number) {
    const foto = fotosEvidencias.value[index]
    if (foto) {
      URL.revokeObjectURL(foto.previewUrl)
      fotosEvidencias.value.splice(index, 1)
    }
  }

  function limparFotosEvidencias() {
    for (const foto of fotosEvidencias.value) {
      URL.revokeObjectURL(foto.previewUrl)
    }
    fotosEvidencias.value = []
  }

  async function reenviarFotosPendentes() {
    if (loadingFotosPendentes.value || !inspecaoFotosPendentesId.value) return
    loadingFotosPendentes.value = true
    try {
      const falhas: FotoEvidencia[] = []
      for (const foto of fotosPendentes.value) {
        const formData = new FormData()
        formData.append('file', foto.file)
        try {
          await api.post(`/inspecoes/${inspecaoFotosPendentesId.value}/anexos`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
          })
          URL.revokeObjectURL(foto.previewUrl)
        } catch {
          falhas.push(foto)
        }
      }
      fotosPendentes.value = falhas
      if (falhas.length === 0) inspecaoFotosPendentesId.value = ''
      triggerToast(
        falhas.length ? `${falhas.length} foto(s) ainda não foram enviadas. Tente novamente.` : 'Fotos de evidência enviadas.',
        falhas.length ? 'error' : 'success'
      )
    } finally {
      loadingFotosPendentes.value = false
    }
  }

  function solicitarAutenticacaoESalvar() {
    if (!opAtiva.value || !etapaSelecionada.value) {
      triggerToast('Selecione uma Ordem de Teste para realizar a avaliação.', 'error')
      return
    }

    if (!resultadoDecisao.value) {
      triggerToast('Selecione a decisão de qualidade (Aprovado, Concessão ou Reprovado).', 'error')
      return
    }

    if (isReprovado.value && observacaoDivergencia.value.trim().length < 5) {
      triggerToast('Descreva o motivo da reprovação (mínimo 5 caracteres).', 'error')
      return
    }

    showModalQuiosque.value = true
  }

  async function onInspetoraAutenticadaSucesso(inspetora: any) {
    showModalQuiosque.value = false
    inspetoraAutenticada.value = inspetora
    await executarSubmissaoInspecao(inspetora)
  }

  async function executarSubmissaoInspecao(inspetora: any) {
    if (!opAtiva.value || !etapaSelecionada.value || !resultadoDecisao.value) return

    if (fotosPendentes.value.length) {
      triggerToast('Reenvie as fotos pendentes antes de registrar outra inspeção.', 'error')
      return
    }

    loadingSubmissao.value = true
    const chaveOpAtual = opAtiva.value.chave
    const codigoOpAtual = opAtiva.value.codigoBarras
    const emLote = aplicarEmTodasEtapas.value && !isReprovado.value && opAtiva.value.etapas.length > 1

    try {
      const resultadoEnum = resultadoDecisao.value === 'APROVADO_COM_CONCESSAO'
        ? 'APROVADO_CONCESSAO'
        : resultadoDecisao.value

      let inspecaoId: string | undefined

      if (emLote) {
        const resBatch = await api.post('/inspecoes/batch', {
          ordemTesteId: opAtiva.value.ordemTesteId,
          setorIds: opAtiva.value.etapas.map((e) => e.setorId),
          tipoInspecao: 'SAIDA_SETOR',
          tipoLote: opAtiva.value.tipoLote || 'LOTE_PRINCIPAL',
          resultado: resultadoEnum,
          observacoes: observacaoDivergencia.value.trim() || undefined,
          codigoCrachao: inspetora?.codigoCredencial || undefined,
          inspetorId: inspetora?.id || undefined,
        })
        inspecaoId = resBatch?.data?.inspecoes?.[0]?.id
      } else {
        const etapa = etapaSelecionada.value
        const payloadInspecao: any = {
          ordemTesteId: opAtiva.value.ordemTesteId,
          setorId: etapa.setorId,
          tipoInspecao: 'SAIDA_SETOR',
          tipoLote: opAtiva.value.tipoLote || 'LOTE_PRINCIPAL',
          resultado: resultadoEnum,
          observacoes: observacaoDivergencia.value.trim() || undefined,
          pecaId: etapa.pecaId || undefined,
          codigoCrachao: inspetora?.codigoCredencial || undefined,
          inspetorId: inspetora?.id || undefined,
        }

        if (resultadoDecisao.value === 'REPROVADO') {
          payloadInspecao.setorDestinoId = etapa.setorId
          payloadInspecao.descricaoDefeito = observacaoDivergencia.value.trim()
        }

        const res = await api.post('/inspecoes', payloadInspecao)
        inspecaoId = res?.data?.inspecao?.id || res?.data?.id
      }

      if (fotosEvidencias.value.length > 0) {
        fotosPendentes.value = fotosEvidencias.value
        fotosEvidencias.value = []
        inspecaoFotosPendentesId.value = inspecaoId || ''
        if (inspecaoId) await reenviarFotosPendentes()
      }

      const acaoTexto = resultadoDecisao.value === 'APROVADO'
        ? 'Aprovada'
        : (resultadoDecisao.value === 'APROVADO_COM_CONCESSAO' ? 'Aprovada com Concessão' : 'Reprovada')

      triggerToast(
        emLote
          ? `${opAtiva.value.etapas.length} etapas da ${codigoOpAtual} (${acaoTexto}) salvas!`
          : `Etapa ${etapaSelecionada.value.setorNome} (${acaoTexto}) salva!`,
        fotosPendentes.value.length ? 'info' : 'success'
      )
      if (!fotosPendentes.value.length) {
        tocarSomSucesso()
      }

      await carregarPendentes()

      // Fluxo contínuo: se a OP ainda tiver etapas pendentes, avança automaticamente para a próxima
      const opAtualizada = opsNaFila.value.find((op) => op.chave === chaveOpAtual)
      if (opAtualizada && opAtualizada.etapas.length > 0) {
        selecionarOp(opAtualizada)
      } else {
        resetarOrdemAtiva()
      }
    } catch (err: any) {
      devError('[InspecaoQualidadeView] Erro ao submeter inspeção:', err?.response?.data || err)
      const errorData = err?.response?.data
      const descError = errorData?.error || errorData?.message || 'Falha ao registrar avaliação de qualidade.'
      triggerToast(`Falha operacional: ${descError}`, 'error')
    } finally {
      loadingSubmissao.value = false
      inspetoraAutenticada.value = null
    }
  }

  let wsRefreshTimer: ReturnType<typeof setTimeout> | null = null
  let unsubscribeSocket: (() => void) | null = null

  function schedulePendentesRefresh() {
    if (wsRefreshTimer) return
    wsRefreshTimer = setTimeout(() => {
      wsRefreshTimer = null
      void carregarPendentes()
    }, 400)
  }

  onMounted(() => {
    carregarDadosIniciais()
    unsubscribeSocket = subscribeSocketEvents(
      [
        'rastreamento:atualizado',
        'peca:avanco',
        'transferencia:realizada',
        'transferencia:reaberta',
        'ordem:status',
        'ordem:atualizada',
        'dashboard:update',
      ],
      schedulePendentesRefresh,
    )
  })

  onUnmounted(() => {
    if (pendentesAbortController) pendentesAbortController.abort()
    if (wsRefreshTimer) {
      clearTimeout(wsRefreshTimer)
      wsRefreshTimer = null
    }
    unsubscribeSocket?.()
    unsubscribeSocket = null
    limparFotosEvidencias()
    for (const foto of fotosPendentes.value) URL.revokeObjectURL(foto.previewUrl)
    if (toastTimer) clearTimeout(toastTimer)
  })

  return {
    codigoLeitura,
    lotesPendentesInspecao,
    opAtiva,
    etapaSelecionadaId,
    etapaSelecionada,
    aplicarEmTodasEtapas,
    setoresList,
    setorFiltroId,
    setorUsuarioNome,
    podeFiltrarPorSetor,
    loadingLotes,
    loadingSetores,
    loadingSubmissao,
    resultadoDecisao,
    observacaoDivergencia,
    fotosEvidencias,
    fotosPendentes,
    inspecaoFotosPendentesId,
    loadingFotosPendentes,
    showModalQuiosque,
    inspetoraAutenticada,
    showCameraModal,
    cameraError,
    isCameraActive,
    showToast,
    toastMsg,
    toastType,
    inputScanRef,
    isReprovado,
    podeEditarInspecao,
    podeSubmeter,
    opsNaFila,
    modalQuiosqueSubtitulo,
    triggerToast,
    forcarFocoInput,
    iniciarCamera,
    pararCamera,
    carregarDadosIniciais,
    carregarPendentes,
    atualizarFiltroSetor,
    selecionarOp,
    selecionarEtapa,
    buscarEAtivarLote,
    resetarOrdemAtiva,
    resetarFormularioDecisao,
    processarArquivosFotos,
    removerFoto,
    limparFotosEvidencias,
    reenviarFotosPendentes,
    solicitarAutenticacaoESalvar,
    onInspetoraAutenticadaSucesso
  }
}
