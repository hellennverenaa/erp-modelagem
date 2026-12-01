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

export interface ItemRastreamentoSetor {
  rastreamentoId: string
  setorId: string
  setorNome: string
  pecaId?: string
}

export interface OpAgrupadaUI {
  codigoBarras: string
  ordemTesteId: string
  quantidadePares: number
  tipoLote: string
  modeloNome: string
  maquinasSetoresNomes: string[]
  setorContextoTexto: string
  items: ItemRastreamentoSetor[]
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
  const lotesDisponiveis = ref<any[]>([])
  const lotesPendentesInspecao = ref<any[]>([])
  const opAgrupadaAtiva = ref<OpAgrupadaUI | null>(null)
  const setoresList = ref<Setor[]>([])

  const loadingLotes = ref(false)
  const loadingSetores = ref(false)
  const loadingSubmissao = ref(false)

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

  const podeSubmeter = computed(() => {
    if (!podeEditarInspecao.value || !opAgrupadaAtiva.value || !resultadoDecisao.value) return false
    if (isReprovado.value) {
      return Boolean(setorOrigemFalhaId.value && observacaoDivergencia.value.trim().length >= 5)
    }
    return true
  })

  // Agrupa os rastreamentos pendentes de inspeção por OP (codigoBarras)
  const opsPendentesAgrupadas = computed<OpAgrupadaUI[]>(() => {
    const map = new Map<string, OpAgrupadaUI>()

    for (const rast of lotesPendentesInspecao.value) {
      const codigo = (rast.ordemTeste?.codigoBarras || rast.ordemTesteId || 'OP').toUpperCase()
      const setorNome = rast.setor?.nome || 'Setor N/A'
      const setorId = rast.setorId || rast.setor?.id

      if (!map.has(codigo)) {
        map.set(codigo, {
          codigoBarras: codigo,
          ordemTesteId: rast.ordemTesteId || rast.ordemTeste?.id,
          quantidadePares: rast.ordemTeste?.quantidadePares || 0,
          tipoLote: rast.tipoLote || 'LOTE_PRINCIPAL',
          modeloNome: rast.ordemTeste?.modelo?.nome || 'Modelo N/A',
          maquinasSetoresNomes: [setorNome],
          setorContextoTexto: setorNome,
          items: [{
            rastreamentoId: rast.id,
            setorId,
            setorNome,
            pecaId: rast.pecaId || rast.peca?.id
          }]
        })
      } else {
        const grupo = map.get(codigo)!
        if (!grupo.maquinasSetoresNomes.includes(setorNome)) {
          grupo.maquinasSetoresNomes.push(setorNome)
        }
        if (!grupo.items.some(i => i.setorId === setorId)) {
          grupo.items.push({
            rastreamentoId: rast.id,
            setorId,
            setorNome,
            pecaId: rast.pecaId || rast.peca?.id
          })
        }
      }
    }

    for (const grupo of map.values()) {
      if (grupo.maquinasSetoresNomes.length > 1) {
        grupo.setorContextoTexto = `MÁQUINAS/SUBSETORES: ${grupo.maquinasSetoresNomes.join(', ')}`
      } else {
        grupo.setorContextoTexto = grupo.maquinasSetoresNomes[0] || 'Setor Operacional'
      }
    }

    return Array.from(map.values())
  })

  const modalQuiosqueSubtitulo = computed(() => {
    const setoresTexto = opAgrupadaAtiva.value?.maquinasSetoresNomes.join(', ') || 'Setores Operacionais'
    return `Aproxime seu crachá para validar a qualidade do(s) setor(es) ${setoresTexto}`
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

  async function carregarDadosIniciais() {
    loadingSetores.value = true
    loadingLotes.value = true
    try {
      const [resSetores, resLotes, resPendentes] = await Promise.all([
        api.get('/admin/setores'),
        api.get('/lotes', { params: { ativosOnly: 'true', page: 1, limit: 100 } }),
        api.get('/inspecoes/pendentes')
      ])
      setoresList.value = resSetores.data || []
      lotesDisponiveis.value = Array.isArray(resLotes.data) ? resLotes.data : (resLotes.data?.data || [])
      lotesPendentesInspecao.value = resPendentes.data || []
    } catch (err: any) {
      console.error('[InspecaoQualidadeView] Erro ao carregar dados iniciais:', err)
      triggerToast('Não foi possível carregar a fila de inspeção de qualidade.', 'error')
    } finally {
      loadingSetores.value = false
      loadingLotes.value = false
      forcarFocoInput()
    }
  }

  function selecionarOpAgrupada(grupo: OpAgrupadaUI) {
    opAgrupadaAtiva.value = grupo
    codigoLeitura.value = grupo.codigoBarras
    resetarFormularioDecisao()
    triggerToast(`OP ${grupo.codigoBarras} selecionada com ${grupo.items.length} etapa(s) para inspeção.`, 'info')
  }

  function buscarEAtivarLote() {
    const codigo = codigoLeitura.value.trim().toUpperCase()
    if (!codigo) {
      triggerToast('Digite ou bipe o código de barras da Ordem de Teste.', 'error')
      forcarFocoInput()
      return
    }

    const grupoEncontrado = opsPendentesAgrupadas.value.find(
      g => g.codigoBarras === codigo || g.ordemTesteId.toUpperCase() === codigo
    )

    if (grupoEncontrado) {
      selecionarOpAgrupada(grupoEncontrado)
      return
    }

    const loteEncontrado = lotesDisponiveis.value.find(
      l => (l.codigoBarras || '').toUpperCase() === codigo || (l.id || '').toUpperCase() === codigo
    )

    if (loteEncontrado) {
      const setorNome = loteEncontrado.setorAtual?.nome || 'Setor Operacional'
      const setorId = loteEncontrado.setorAtual?.id || ''
      opAgrupadaAtiva.value = {
        codigoBarras: loteEncontrado.codigoBarras,
        ordemTesteId: loteEncontrado.id,
        quantidadePares: loteEncontrado.quantidadePares || 0,
        tipoLote: loteEncontrado.tipoLote || 'LOTE_PRINCIPAL',
        modeloNome: loteEncontrado.modelo?.nome || 'Modelo N/A',
        maquinasSetoresNomes: [setorNome],
        setorContextoTexto: setorNome,
        items: [{
          rastreamentoId: loteEncontrado.id,
          setorId,
          setorNome
        }]
      }
      resetarFormularioDecisao()
      triggerToast(`OP ${loteEncontrado.codigoBarras} selecionada para inspeção.`, 'info')
    } else {
      triggerToast(`Ordem de Teste com código "${codigo}" não foi localizada na fila.`, 'error')
      opAgrupadaAtiva.value = null
      forcarFocoInput()
    }
  }

  function resetarOrdemAtiva() {
    opAgrupadaAtiva.value = null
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
    if (!opAgrupadaAtiva.value) {
      triggerToast('Selecione uma Ordem de Teste para realizar a avaliação.', 'error')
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
    if (!opAgrupadaAtiva.value || !resultadoDecisao.value) return

    if (fotosPendentes.value.length) {
      triggerToast('Reenvie as fotos pendentes antes de registrar outra inspeção.', 'error')
      return
    }

    loadingSubmissao.value = true
    try {
      const resultadoEnum = resultadoDecisao.value === 'APROVADO_COM_CONCESSAO'
        ? 'APROVADO_CONCESSAO'
        : resultadoDecisao.value

      const itemsParaInspecionar = opAgrupadaAtiva.value.items

      // Dispara POST /api/inspecoes simultaneamente via Promise.all para todos os subsetores da OP
      const promisesInspecao = itemsParaInspecionar.map(item => {
        const payloadInspecao: any = {
          ordemTesteId: opAgrupadaAtiva.value!.ordemTesteId,
          setorId: item.setorId,
          tipoInspecao: 'SAIDA_SETOR',
          tipoLote: opAgrupadaAtiva.value!.tipoLote || 'LOTE_PRINCIPAL',
          resultado: resultadoEnum,
          observacoes: observacaoDivergencia.value.trim() || undefined,
          pecaId: item.pecaId || undefined
        }

        if (resultadoDecisao.value === 'REPROVADO') {
          payloadInspecao.setorDestinoId = setorOrigemFalhaId.value
          payloadInspecao.descricaoDefeito = observacaoDivergencia.value.trim()
        }

        return api.post('/inspecoes', payloadInspecao)
      })

      const resArray = await Promise.all(promisesInspecao)

      // A inspeção já está gravada. Retry de fotos não deve recriá-la.
      const primeiraInspecaoId = resArray[0]?.data?.inspecao?.id || resArray[0]?.data?.id
      if (fotosEvidencias.value.length > 0) {
        fotosPendentes.value = fotosEvidencias.value
        fotosEvidencias.value = []
        inspecaoFotosPendentesId.value = primeiraInspecaoId || ''
        if (primeiraInspecaoId) await reenviarFotosPendentes()
      }

      const acaoTexto = resultadoDecisao.value === 'APROVADO'
        ? 'Aprovada'
        : (resultadoDecisao.value === 'APROVADO_COM_CONCESSAO' ? 'Aprovada com Concessão' : 'Reprovada (Retrabalho)')

      triggerToast(
        `Inspeção (${acaoTexto}) concluída para ${itemsParaInspecionar.length} etapa(s) da OP ${opAgrupadaAtiva.value.codigoBarras} em 1 pancada só!`,
        fotosPendentes.value.length ? 'info' : 'success'
      )
      if (fotosPendentes.value.length) {
        triggerToast('Inspeção registrada, mas há fotos não enviadas. Use Reenviar fotos antes de sair.', 'error')
      } else {
        tocarSomSucesso()
      }

      await carregarDadosIniciais()
      resetarOrdemAtiva()
    } catch (err: any) {
      console.error('[InspecaoQualidadeView] Erro ao submeter inspeções em lote:', err?.response?.data || err)
      const errorData = err?.response?.data
      const descError = errorData?.error || errorData?.message || 'Falha ao registrar avaliação de qualidade em lote.'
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
    limparFotosEvidencias()
    for (const foto of fotosPendentes.value) URL.revokeObjectURL(foto.previewUrl)
    if (toastTimer) clearTimeout(toastTimer)
  })

  return {
    codigoLeitura,
    lotesDisponiveis,
    lotesPendentesInspecao,
    opAgrupadaAtiva,
    setoresList,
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
    opsPendentesAgrupadas,
    modalQuiosqueSubtitulo,
    triggerToast,
    forcarFocoInput,
    iniciarCamera,
    pararCamera,
    carregarDadosIniciais,
    selecionarOpAgrupada,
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
