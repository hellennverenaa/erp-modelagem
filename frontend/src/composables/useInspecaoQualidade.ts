import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { Html5Qrcode } from 'html5-qrcode'
import api from '../api/axios'
import { authStore } from '../api/auth.store'

export interface Setor {
  id: string
  nome: string
  codigo?: string
  descricao?: string
}

export interface PendenciaEtapaUI {
  chave: string
  rastreamentoId: string
  ordemTesteId: string
  codigoBarras: string
  quantidadePares: number
  tipoLote: string
  modeloNome: string
  setorId: string
  setorNome: string
  pecaId?: string
  dataSaida: string | null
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
 * Gerencia o estado, carregamento de fila pendente, fluxo de decisão/retrabalho
 * e upload/reenvio de evidências fotográficas da Central de Inspeção de Qualidade.
 */
export function useInspecaoQualidade(options: UseInspecaoQualidadeOptions = {}) {
  const codigoLeitura = ref('')
  const lotesPendentesInspecao = ref<any[]>([])
  const pendenciaAtiva = ref<PendenciaEtapaUI | null>(null)
  const setoresList = ref<Setor[]>([])
  const setorFiltroId = ref('')

  const loadingLotes = ref(false)
  const loadingSetores = ref(false)
  const loadingSubmissao = ref(false)
  let pendentesAbortController: AbortController | null = null

  const resultadoDecisao = ref<ResultadoDecisao | null>(null)
  const setorOrigemFalhaId = ref('')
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
  let html5QrcodeScanner: Html5Qrcode | null = null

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

  const podeSubmeter = computed(() => {
    if (!podeEditarInspecao.value || !pendenciaAtiva.value || !resultadoDecisao.value) return false
    if (isReprovado.value) {
      return Boolean(setorOrigemFalhaId.value && observacaoDivergencia.value.trim().length >= 5)
    }
    return true
  })

  // Lista cada pendência por etapa/setor individual (nunca agrupa 12 etapas misturadas)
  const pendenciasEtapas = computed<PendenciaEtapaUI[]>(() => {
    const termo = codigoLeitura.value.trim().toUpperCase()
    const itens: PendenciaEtapaUI[] = []

    for (const rast of lotesPendentesInspecao.value) {
      const codigo = (rast.ordemTeste?.codigoBarras || rast.ordemTesteId || 'OP').toUpperCase()
      const setorId = rast.setorId || rast.setor?.id || ''
      const setorNome = rast.setor?.nome || 'Setor N/A'
      const tipoLote = rast.tipoLote || 'LOTE_PRINCIPAL'
      const ordemTesteId = rast.ordemTesteId || rast.ordemTeste?.id

      if (setorFiltroId.value && setorId !== setorFiltroId.value) {
        continue
      }
      if (termo && !pendenciaAtiva.value && !codigo.includes(termo) && !setorNome.toUpperCase().includes(termo)) {
        continue
      }

      itens.push({
        chave: `${ordemTesteId}_${setorId}_${tipoLote}`,
        rastreamentoId: rast.id,
        ordemTesteId,
        codigoBarras: codigo,
        quantidadePares: rast.ordemTeste?.quantidadePares || 0,
        tipoLote,
        modeloNome: rast.ordemTeste?.modelo?.nome || 'Modelo N/A',
        setorId,
        setorNome,
        pecaId: rast.pecaId || rast.peca?.id,
        dataSaida: rast.dataSaida || null,
      })
    }

    return itens
  })

  const modalQuiosqueSubtitulo = computed(() => {
    const setorTexto = pendenciaAtiva.value?.setorNome || 'Setor Operacional'
    return `Aproxime seu crachá para validar a qualidade da etapa ${setorTexto}`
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
      console.error('[InspecaoQualidadeView] Erro ao acessar câmera:', err)
      cameraError.value = 'Não foi possível acessar a câmera do dispositivo. Verifique as permissões do navegador.'
    }
  }

  async function pararCamera() {
    if (html5QrcodeScanner && isCameraActive.value) {
      try {
        await html5QrcodeScanner.stop()
        html5QrcodeScanner.clear()
      } catch (err) {
        console.warn('[InspecaoQualidadeView] Aviso ao parar câmera:', err)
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
      console.error('[InspecaoQualidadeView] Erro ao carregar fila pendente:', err)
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
      console.error('[InspecaoQualidadeView] Erro ao carregar setores:', err)
      triggerToast('Não foi possível carregar os setores para inspeção.', 'error')
    } finally {
      loadingSetores.value = false
      forcarFocoInput()
    }
  }

  function atualizarFiltroSetor(novoSetorId: string) {
    setorFiltroId.value = novoSetorId
    pendenciaAtiva.value = null
    void carregarPendentes()
  }

  function selecionarPendencia(pendencia: PendenciaEtapaUI) {
    pendenciaAtiva.value = pendencia
    codigoLeitura.value = pendencia.codigoBarras
    resetarFormularioDecisao()
    triggerToast(`OP ${pendencia.codigoBarras} — etapa ${pendencia.setorNome} selecionada para inspeção.`, 'info')
  }

  function buscarEAtivarLote() {
    const codigo = codigoLeitura.value.trim().toUpperCase()
    if (!codigo) {
      triggerToast('Digite ou bipe o código de barras da Ordem de Teste.', 'error')
      forcarFocoInput()
      return
    }

    const correspondencias = pendenciasEtapas.value.filter(
      p => p.codigoBarras === codigo || p.ordemTesteId.toUpperCase() === codigo
    )

    if (correspondencias.length === 1) {
      selecionarPendencia(correspondencias[0])
      return
    }

    if (correspondencias.length > 1) {
      pendenciaAtiva.value = null
      triggerToast(
        `A OP ${codigo} possui ${correspondencias.length} etapas aguardando inspeção. Selecione a etapa desejada na fila.`,
        'info'
      )
      return
    }

    triggerToast(`Nenhuma etapa pendente de inspeção para "${codigo}" no seu setor.`, 'error')
    pendenciaAtiva.value = null
    forcarFocoInput()
  }

  function resetarOrdemAtiva() {
    pendenciaAtiva.value = null
    codigoLeitura.value = ''
    resetarFormularioDecisao()
    forcarFocoInput()
  }

  function resetarFormularioDecisao() {
    resultadoDecisao.value = null
    setorOrigemFalhaId.value = ''
    observacaoDivergencia.value = ''
    limparFotosEvidencias()
  }

  function processarArquivosFotos(files: File[]) {
    const imagens = files.filter(f => TIPOS_IMAGEM_PERMITIDOS.includes(f.type))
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
    if (!pendenciaAtiva.value) {
      triggerToast('Selecione uma etapa pendente para realizar a avaliação.', 'error')
      return
    }

    if (!resultadoDecisao.value) {
      triggerToast('Selecione a decisão de qualidade (Aprovado, Concessão ou Reprovado).', 'error')
      return
    }

    if (isReprovado.value) {
      if (!setorOrigemFalhaId.value) {
        triggerToast('Selecione o Setor de Origem da Falha para o Retrabalho Cirúrgico.', 'error')
        return
      }
      if (!observacaoDivergencia.value.trim()) {
        triggerToast('Descreva a divergência / defeito identificado no lote.', 'error')
        return
      }
    }

    showModalQuiosque.value = true
  }

  async function onInspetoraAutenticadaSucesso(inspetora: any) {
    showModalQuiosque.value = false
    inspetoraAutenticada.value = inspetora
    await executarSubmissaoInspecao(inspetora)
  }

  async function executarSubmissaoInspecao(_inspetora: any) {
    if (!pendenciaAtiva.value || !resultadoDecisao.value) return

    if (fotosPendentes.value.length) {
      triggerToast('Reenvie as fotos pendentes antes de registrar outra inspeção.', 'error')
      return
    }

    loadingSubmissao.value = true
    try {
      const resultadoEnum = resultadoDecisao.value === 'APROVADO_COM_CONCESSAO'
        ? 'APROVADO_CONCESSAO'
        : resultadoDecisao.value

      const etapa = pendenciaAtiva.value
      const payloadInspecao: any = {
        ordemTesteId: etapa.ordemTesteId,
        setorId: etapa.setorId,
        tipoInspecao: 'SAIDA_SETOR',
        tipoLote: etapa.tipoLote || 'LOTE_PRINCIPAL',
        resultado: resultadoEnum,
        observacoes: observacaoDivergencia.value.trim() || undefined,
        pecaId: etapa.pecaId || undefined,
      }

      if (resultadoDecisao.value === 'REPROVADO') {
        payloadInspecao.setorDestinoId = setorOrigemFalhaId.value
        payloadInspecao.descricaoDefeito = observacaoDivergencia.value.trim()
      }

      const res = await api.post('/inspecoes', payloadInspecao)

      // A inspeção já está gravada. Retry de fotos não deve recriá-la.
      const inspecaoId = res?.data?.inspecao?.id || res?.data?.id
      if (fotosEvidencias.value.length > 0) {
        fotosPendentes.value = fotosEvidencias.value
        fotosEvidencias.value = []
        inspecaoFotosPendentesId.value = inspecaoId || ''
        if (inspecaoId) await reenviarFotosPendentes()
      }

      const acaoTexto = resultadoDecisao.value === 'APROVADO'
        ? 'Aprovada'
        : (resultadoDecisao.value === 'APROVADO_COM_CONCESSAO' ? 'Aprovada com Concessão' : 'Reprovada (Retrabalho)')

      triggerToast(
        `Inspeção (${acaoTexto}) concluída para a etapa ${etapa.setorNome} da OP ${etapa.codigoBarras}!`,
        fotosPendentes.value.length ? 'info' : 'success'
      )
      if (fotosPendentes.value.length) {
        triggerToast('Inspeção registrada, mas há fotos não enviadas. Use Reenviar fotos antes de sair.', 'error')
      } else {
        tocarSomSucesso()
      }

      await carregarPendentes()
      resetarOrdemAtiva()
    } catch (err: any) {
      console.error('[InspecaoQualidadeView] Erro ao submeter inspeção:', err?.response?.data || err)
      const errorData = err?.response?.data
      const descError = errorData?.error || errorData?.message || 'Falha ao registrar avaliação de qualidade.'
      triggerToast(`Falha operacional: ${descError}`, 'error')
    } finally {
      loadingSubmissao.value = false
      inspetoraAutenticada.value = null
    }
  }

  onMounted(() => {
    carregarDadosIniciais()
  })

  onUnmounted(() => {
    if (pendentesAbortController) pendentesAbortController.abort()
    limparFotosEvidencias()
    for (const foto of fotosPendentes.value) URL.revokeObjectURL(foto.previewUrl)
    if (toastTimer) clearTimeout(toastTimer)
  })

  return {
    codigoLeitura,
    lotesPendentesInspecao,
    pendenciaAtiva,
    setoresList,
    setorFiltroId,
    setorUsuarioNome,
    podeFiltrarPorSetor,
    loadingLotes,
    loadingSetores,
    loadingSubmissao,
    resultadoDecisao,
    setorOrigemFalhaId,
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
    pendenciasEtapas,
    modalQuiosqueSubtitulo,
    triggerToast,
    forcarFocoInput,
    iniciarCamera,
    pararCamera,
    carregarDadosIniciais,
    carregarPendentes,
    atualizarFiltroSetor,
    selecionarPendencia,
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
