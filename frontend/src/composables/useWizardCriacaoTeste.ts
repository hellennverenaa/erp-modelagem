import { computed, ref } from 'vue'
import api, { isTransientApiFailure } from '../api/axios'
import { authStore } from '../api/auth.store'
import { configStore } from '../api/config.store'
import { toDateInputValue } from '../utils/date'
import { gerarUuidV4 } from './useKioskQueue'
import type { FichaTecnicaImportResult } from '../components/modelos/FichaTecnicaImportModal.vue'

export interface Marca {
  id: string
  nome: string
  ativo: boolean
}

export interface Planta {
  id: string
  nome: string
  cidade: string | null
}

export interface Modelo {
  id: string
  nome: string
  codigoProduto: string
  marcaId: string
  marca?: Marca
  dataCorte: string | null
  pecas?: any[]
}

export interface OrdemTeste {
  id: string
  modeloId: string
  plantaId: string
  codigoBarras: string
  status: string
  dataInicio?: string
  prioridadePcp?: string
  possuiCaixaTeste: boolean | null
  permitirAvancoParcial?: boolean | null
  observacoes?: string | null
  modelo?: Modelo
  planta?: Planta
}

export interface CatalogoItem {
  id: string
  numero: string
  nome: string
  codigoOriginal: string | null
}

export interface MaquinaOpcao {
  id: string
  label: string
  valor: string
}

export interface PecaSelecionada {
  id?: string
  catalogoPecaId: string
  numero: string
  nome: string
  codigoOriginal: string | null
  setorCorteOpcaoId: string
}

export interface RotaSalvaPayload {
  rota: Array<{
    setorId: string
    ordem: number
    obrigatorio: boolean
    tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
    bipagemApenasSaida: boolean
  }>
  slasPorSetor: Record<string, number>
}

export interface Toast {
  id: number
  type: 'success' | 'error'
  message: string
}

export interface FormModeloState {
  nome: string
  codigoProduto: string
  marcaId: string
  dataCorte: string
}

export interface FormOrdemState {
  plantaId: string
  permitirAvancoParcial: boolean
  observacoes: string
}

export interface ModeloPecaResumo {
  id: string
  numero: string
  nome: string
  setorCorteLabel: string
}

export interface ModeloRotaEtapaResumo {
  setorId: string
  setorNome: string
  ordem: number
  slaAlvoMin: number
  obrigatorio: boolean
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
  bipagemApenasSaida: boolean
}

export interface MaquinasUsadasState {
  lectra: boolean
  ponte: boolean
  atom: boolean
  cn: boolean
  couro: boolean
  laser: boolean
}

export function useWizardCriacaoTeste() {
  const podeCriarPcp = computed(() => authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE'))
  const podeConfigurarModelagem = computed(() =>
    authStore.hasPermission('CONFIGURAR_MODELO_ORDEM') && authStore.hasPermission('EDITAR_ROTA'),
  )
  const podeAdministrarModelos = computed(
    () => authStore.isAdminAutomacao.value || authStore.hasPermission('ADMINISTRAR_MODELOS'),
  )
  const podeTrocarPlanta = computed(() => authStore.isAdminAutomacao.value)
  const podeEditarSla = computed(
    () => authStore.isAdminAutomacao.value || authStore.hasPermission('EDITAR_ROTA'),
  )
  const temAcessoAosDoisFluxos = computed(() => podeCriarPcp.value && podeConfigurarModelagem.value)

  const activeMode = ref<'pcp' | 'modelagem'>(podeCriarPcp.value ? 'pcp' : 'modelagem')
  const currentStep = ref(1)
  const loadingInit = ref(true)
  const loadingModelo = ref(false)
  const loadingOrdem = ref(false)
  const loadingPecas = ref(false)
  const loadingRota = ref(false)
  const loadingPdf = ref(false)
  const errorModelo = ref('')
  const errorOrdem = ref('')
  const errorPecas = ref('')
  const errorRota = ref('')

  const marcas = ref<Marca[]>([])
  const selectedInactiveBrandName = ref('')
  const plantas = ref<Planta[]>([])
  const modelosDisponiveis = ref<Modelo[]>([])
  const ordensPendentes = ref<OrdemTeste[]>([])
  const selectedExistingModelId = ref('')
  const activeModelId = ref('')
  const selectedOrder = ref<OrdemTeste | null>(null)
  const completedOrder = ref<OrdemTeste | null>(null)
  const showBrandManager = ref(false)
  const showImportModal = ref(false)

  const formModelo = ref<FormModeloState>({
    nome: '',
    codigoProduto: '',
    marcaId: '',
    dataCorte: '',
  })
  const formOrdem = ref<FormOrdemState>({
    plantaId: '',
    permitirAvancoParcial: false,
    observacoes: '',
  })

  const modeloPecasResumo = ref<ModeloPecaResumo[]>([])
  const modeloRotaResumo = ref<ModeloRotaEtapaResumo[]>([])
  const slasExcecaoOrdem = ref<Record<string, number>>({})
  const loadingResumoModelo = ref(false)

  const catalogoPecas = ref<CatalogoItem[]>([])
  const maquinasCorte = ref<MaquinaOpcao[]>([])
  const pecasSelecionadas = ref<PecaSelecionada[]>([])
  const loadingCatalogo = ref(false)
  const loadingMaquinas = ref(false)
  const catalogoCarregado = ref(false)
  const maquinasCarregadas = ref(false)
  const errorCatalogo = ref('')
  const errorMaquinas = ref('')
  const caixaTeste = ref<boolean | null>(null)
  const routeSalva = ref<RotaSalvaPayload | null>(null)

  const toasts = ref<Toast[]>([])
  let toastId = 0

  let pendingModeloIdempotencyKey: string | null = null
  let pendingOrdemIdempotencyKey: string | null = null

  const plantaUsuarioId = computed(() => authStore.user.value?.plantaId || '')
  const plantasPermitidas = computed(() =>
    plantas.value.filter(
      (planta) => authStore.isAdminAutomacao.value || planta.id === plantaUsuarioId.value,
    ),
  )

  function maquinaDaPeca(peca: PecaSelecionada): string {
    const opcao = maquinasCorte.value.find((item) => item.id === peca.setorCorteOpcaoId)
    return (opcao?.valor || opcao?.label || '').trim().toLocaleUpperCase('pt-BR')
  }

  const maquinasUsadas = computed<MaquinasUsadasState>(() => {
    const valores = new Set(pecasSelecionadas.value.map(maquinaDaPeca))
    const usa = (valor: string) => [...valores].some((item) => item === valor || item.endsWith(`_${valor}`))
    return {
      lectra: usa('LECTRA'),
      ponte: usa('PONTE'),
      atom: usa('ATOM'),
      cn: usa('CN'),
      couro: usa('COURO'),
      laser: usa('LASER'),
    }
  })

  const routeBuilderKey = computed(
    () => `${selectedOrder.value?.modeloId || 'sem-modelo'}:${selectedOrder.value?.plantaId || 'sem-planta'}`,
  )

  function toast(type: Toast['type'], message: string) {
    const id = ++toastId
    toasts.value.push({ id, type, message })
    setTimeout(() => {
      toasts.value = toasts.value.filter((item) => item.id !== id)
    }, 4500)
  }

  function ordenarMarcasDisponiveis() {
    marcas.value.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  }

  function upsertMarcaDisponivel(marca: Marca) {
    if (!marca.ativo) return
    const index = marcas.value.findIndex((item) => item.id === marca.id)
    if (index === -1) marcas.value.push(marca)
    else marcas.value[index] = marca
    ordenarMarcasDisponiveis()
  }

  function marcaCriada(marca: Marca) {
    configStore.invalidateMarcas()
    upsertMarcaDisponivel(marca)
    if (!activeModelId.value) {
      formModelo.value.marcaId = marca.id
      selectedInactiveBrandName.value = ''
    }
  }

  function marcaAtualizada(marca: Marca) {
    configStore.invalidateMarcas()
    if (marca.ativo) {
      upsertMarcaDisponivel(marca)
      if (formModelo.value.marcaId === marca.id) selectedInactiveBrandName.value = ''
      return
    }

    marcas.value = marcas.value.filter((item) => item.id !== marca.id)
    if (formModelo.value.marcaId !== marca.id) return

    if (activeModelId.value) {
      // A marca não pode ser escolhida em novos modelos, mas permanece legível
      // enquanto o formulário de um modelo existente estiver bloqueado.
      selectedInactiveBrandName.value = marca.nome
    } else {
      formModelo.value.marcaId = ''
      selectedInactiveBrandName.value = marca.nome
    }
  }

  async function carregarModelosDisponiveis() {
    if (!podeCriarPcp.value) return
    try {
      const data = await configStore.getModelos()
      modelosDisponiveis.value = (data as any) || []
    } catch {
      toast('error', 'Não foi possível carregar os modelos sem ordem para retomada.')
    }
  }

  async function carregarOrdensPendentes() {
    if (!podeConfigurarModelagem.value) return
    try {
      const { data } = await api.get<OrdemTeste[] | { data?: OrdemTeste[] }>('/lotes', {
        params: { status: 'AGUARDANDO_MODELAGEM', page: 1, limit: 100 },
      })
      const lista = Array.isArray(data) ? data : (data?.data || [])
      ordensPendentes.value = lista
        .filter((ordem) => ordem.status === 'AGUARDANDO_MODELAGEM')
        .sort((a, b) => new Date(a.dataInicio || '').getTime() - new Date(b.dataInicio || '').getTime())
    } catch {
      toast('error', 'Não foi possível carregar a fila de ordens aguardando Modelagem.')
    }
  }

  async function carregarDadosIniciais() {
    const tarefas: Promise<void>[] = []
    if (podeCriarPcp.value) {
      tarefas.push(
        (async () => {
          const data = await configStore.getMarcas()
          marcas.value = (data as any) || []
        })(),
      )
      tarefas.push(
        (async () => {
          const data = await configStore.getPlantas()
          plantas.value = (data as any) || []
          const primeira = plantasPermitidas.value[0]
          if (!formOrdem.value.plantaId) {
            formOrdem.value.plantaId = plantaUsuarioId.value || primeira?.id || ''
          }
        })(),
      )
      tarefas.push(carregarModelosDisponiveis())
    }
    if (podeConfigurarModelagem.value) tarefas.push(carregarOrdensPendentes())
    const resultados = await Promise.allSettled(tarefas)
    if (resultados.some((item) => item.status === 'rejected')) {
      toast('error', 'Alguns dados iniciais não puderam ser carregados.')
    }
    loadingInit.value = false
  }

  function atualizarSlaExcecao(setorId: string, slaAlvoMin: number) {
    if (!setorId) return
    const safe = Math.max(1, Math.min(10080, Math.round(slaAlvoMin || 1)))
    slasExcecaoOrdem.value = {
      ...slasExcecaoOrdem.value,
      [setorId]: safe,
    }
  }

  async function abrirImportacaoFichaTecnica() {
    if (!podeAdministrarModelos.value) return
    showImportModal.value = true
    if (maquinasCorte.value.length > 0) return
    try {
      const maqList = await configStore.getMaquinasCorte()
      maquinasCorte.value = maqList || []
      maquinasCarregadas.value = true
    } catch {
      toast('error', 'Não foi possível carregar os sub-setores de corte para importação.')
    }
  }

  async function handleFichaTecnicaImported(result: FichaTecnicaImportResult) {
    configStore.invalidateModelos()
    await carregarModelosDisponiveis()
    if (result.plantaId && (podeTrocarPlanta.value || !formOrdem.value.plantaId)) {
      formOrdem.value.plantaId = result.plantaId
    }
    selectedExistingModelId.value = result.modelo.id
    await selecionarModeloExistente()
    if (activeModelId.value === result.modelo.id && currentStep.value !== 2) {
      currentStep.value = 2
    }
  }

  async function selecionarModeloExistente() {
    if (!selectedExistingModelId.value || loadingModelo.value) return
    loadingModelo.value = true
    loadingResumoModelo.value = true
    try {
      const targetPlantaId = formOrdem.value.plantaId || plantaUsuarioId.value || plantasPermitidas.value[0]?.id || ''
      const [modeloRes, maquinasRes, rotaRes] = await Promise.all([
        api.get<Modelo>(`/admin/modelos/${selectedExistingModelId.value}`),
        configStore.getMaquinasCorte().catch(() => [] as MaquinaOpcao[]),
        targetPlantaId
          ? api
              .get<{ rota?: any[] }>(`/rotas/${selectedExistingModelId.value}`, {
                params: { plantaId: targetPlantaId },
              })
              .catch(() => ({ data: { rota: [] } }))
          : Promise.resolve({ data: { rota: [] } }),
      ])

      const data = modeloRes.data
      activeModelId.value = data.id
      pendingModeloIdempotencyKey = null
      pendingOrdemIdempotencyKey = null
      formModelo.value = {
        nome: data.nome,
        codigoProduto: data.codigoProduto,
        marcaId: data.marcaId || data.marca?.id || '',
        dataCorte: toDateInputValue(data.dataCorte),
      }
      selectedInactiveBrandName.value =
        data.marca?.nome && !marcas.value.some((marca) => marca.id === data.marca?.id)
          ? data.marca.nome
          : ''

      const maqMap = new Map((maquinasRes || []).map((m) => [m.id, m.label || m.valor]))
      modeloPecasResumo.value = (data.pecas || []).map((p: any) => ({
        id: p.id || p.catalogoPecaId || p.nome,
        numero: p.catalogoPeca?.numero || p.numero || '—',
        nome: p.catalogoPeca?.nome || p.nome || 'Peça',
        setorCorteLabel:
          maqMap.get(p.setorCorteOpcaoId) ||
          p.setorCorteOpcao?.label ||
          p.setorCorteOpcao?.valor ||
          'Corte',
      }))

      const rotaBruta = Array.isArray(rotaRes.data?.rota) ? rotaRes.data.rota : []
      const rotaOrdenada = [...rotaBruta]
        .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
        .map((etapa: any, idx: number) => ({
          setorId: etapa.setorId || etapa.setor?.id || '',
          setorNome: etapa.setor?.nome || etapa.setorNome || `Setor #${idx + 1}`,
          ordem: etapa.ordem ?? idx + 1,
          slaAlvoMin: Number(etapa.slaAlvoMin) || Number(etapa.setor?.slaPadraoMin) || 480,
          obrigatorio: etapa.obrigatorio ?? true,
          tipoExecucao: (etapa.tipoExecucao || 'SEQUENCIAL') as 'SEQUENCIAL' | 'PARALELO',
          bipagemApenasSaida: Boolean(etapa.bipagemApenasSaida),
        }))
        .filter((e) => Boolean(e.setorId))

      modeloRotaResumo.value = rotaOrdenada
      const slasMap: Record<string, number> = {}
      for (const e of rotaOrdenada) {
        slasMap[e.setorId] = e.slaAlvoMin
      }
      slasExcecaoOrdem.value = slasMap

      errorModelo.value = ''
      if (modeloPecasResumo.value.length > 0 && modeloRotaResumo.value.length > 0) {
        currentStep.value = 2
        toast(
          'success',
          `Modelo ${data.codigoProduto} carregado com ${modeloPecasResumo.value.length} peças e rota pronta. Informe apenas a Previsão de Corte.`,
        )
      } else {
        currentStep.value = 1
        toast('success', `Modelo ${data.codigoProduto} carregado. Avance para informar a previsão de corte e criar a ordem.`)
      }
    } catch (error: any) {
      toast('error', error.response?.data?.error || 'Não foi possível carregar o modelo selecionado.')
    } finally {
      loadingModelo.value = false
      loadingResumoModelo.value = false
    }
  }

  async function submitModelo() {
    if (!podeCriarPcp.value || loadingModelo.value) return
    const nome = formModelo.value.nome.trim()
    const codigoProduto = formModelo.value.codigoProduto.trim()
    if (!nome || !codigoProduto || !formModelo.value.marcaId) {
      errorModelo.value = 'Preencha marca, código e nome do modelo.'
      return
    }
    if (!/^\d+$/.test(codigoProduto)) {
      errorModelo.value = 'O código do produto deve conter somente números.'
      return
    }

    loadingModelo.value = true
    errorModelo.value = ''
    try {
      if (!activeModelId.value) {
        if (!pendingModeloIdempotencyKey) {
          pendingModeloIdempotencyKey = gerarUuidV4()
        }
        const { data } = await api.post(
          '/admin/modelos/rascunho',
          {
            marcaId: formModelo.value.marcaId,
            codigoProduto,
            nome,
          },
          {
            headers: {
              'Idempotency-Key': pendingModeloIdempotencyKey,
            },
          },
        )
        activeModelId.value = data.modelo.id
        pendingModeloIdempotencyKey = null
      }
      currentStep.value = 2
      configStore.invalidateModelos()
      await carregarModelosDisponiveis()
      toast('success', 'Modelo salvo. Informe a previsão de corte para criar a ordem de teste.')
    } catch (error: any) {
      if (!isTransientApiFailure(error)) {
        pendingModeloIdempotencyKey = null
      }
      errorModelo.value = error.response?.data?.error || 'Não foi possível salvar o modelo.'
    } finally {
      loadingModelo.value = false
    }
  }

  function sanitizeCodigoProduto(value: string) {
    formModelo.value.codigoProduto = value.replace(/\D/g, '').slice(0, 50)
  }

  async function submitOrdem() {
    if (!podeCriarPcp.value || loadingOrdem.value) return
    if (!activeModelId.value) {
      errorOrdem.value = 'Salve ou selecione o modelo antes de criar a ordem.'
      currentStep.value = 1
      return
    }
    if (!formOrdem.value.plantaId) {
      errorOrdem.value = 'Selecione a planta que receberá o teste.'
      return
    }
    if (!formModelo.value.dataCorte) {
      errorOrdem.value = 'Informe a previsão de corte do modelo.'
      return
    }

    loadingOrdem.value = true
    errorOrdem.value = ''
    if (!pendingOrdemIdempotencyKey) {
      pendingOrdemIdempotencyKey = gerarUuidV4()
    }

    try {
      const slaAlterado =
        podeEditarSla.value &&
        modeloRotaResumo.value.length > 0 &&
        modeloRotaResumo.value.some(
          (etapa) =>
            slasExcecaoOrdem.value[etapa.setorId] !== undefined &&
            slasExcecaoOrdem.value[etapa.setorId] !== etapa.slaAlvoMin,
        )

      if (slaAlterado) {
        await api.put(`/rotas/${activeModelId.value}`, {
          plantaId: formOrdem.value.plantaId,
          rota: modeloRotaResumo.value.map((etapa) => ({
            setorId: etapa.setorId,
            ordem: etapa.ordem,
            obrigatorio: etapa.obrigatorio,
            tipoExecucao: etapa.tipoExecucao,
            bipagemApenasSaida: etapa.bipagemApenasSaida,
          })),
          slasPorSetor: slasExcecaoOrdem.value,
        })
      }

      const { data } = await api.post(
        '/ordens-teste/wizard/ordem',
        {
          modeloId: activeModelId.value,
          plantaId: formOrdem.value.plantaId,
          permitirAvancoParcial: Boolean(formOrdem.value.permitirAvancoParcial),
          dataCorte: formModelo.value.dataCorte,
          observacoes: formOrdem.value.observacoes.trim() || null,
        },
        {
          headers: {
            'Idempotency-Key': pendingOrdemIdempotencyKey,
          },
        },
      )
      pendingOrdemIdempotencyKey = null
      completedOrder.value = {
        ...data.ordem,
        modeloId: activeModelId.value,
        plantaId: formOrdem.value.plantaId,
        modelo: {
          id: activeModelId.value,
          nome: formModelo.value.nome,
          codigoProduto: formModelo.value.codigoProduto,
          marcaId: formModelo.value.marcaId,
          dataCorte: formModelo.value.dataCorte,
        },
      }
      configStore.invalidateModelos()
      await Promise.all([carregarOrdensPendentes(), carregarModelosDisponiveis()])
      toast('success', 'Ordem criada e enviada para a fila da Modelagem.')
    } catch (error: any) {
      if (!isTransientApiFailure(error)) {
        pendingOrdemIdempotencyKey = null
      }
      const code = error.response?.data?.code
      errorOrdem.value = error.response?.data?.error || 'Não foi possível criar a ordem.'
      if (code === 'MODELO_TESTE_DUPLICADO') {
        await Promise.all([carregarOrdensPendentes(), carregarModelosDisponiveis()])
      }
    } finally {
      loadingOrdem.value = false
    }
  }

  async function carregarCatalogo() {
    if (catalogoCarregado.value || loadingCatalogo.value) return
    loadingCatalogo.value = true
    errorCatalogo.value = ''
    try {
      const { data } = await api.get<CatalogoItem[]>('/catalogo-pecas')
      catalogoPecas.value = data || []
      catalogoCarregado.value = true
    } catch {
      errorCatalogo.value = 'Não foi possível carregar o catálogo de peças.'
    } finally {
      loadingCatalogo.value = false
    }
  }

  async function carregarMaquinas() {
    if (maquinasCarregadas.value || loadingMaquinas.value) return
    loadingMaquinas.value = true
    errorMaquinas.value = ''
    try {
      const { data } = await api.get<any[]>('/config/opcoes/subsetor_corte').catch(() =>
        api.get<any[]>('/admin/config-opcoes', { params: { categoria: 'subsetor_corte' } }),
      )
      maquinasCorte.value = (data || []).map((item: any) => ({
        id: item.id,
        label: item.label || item.valor,
        valor: item.valor,
      }))
      maquinasCarregadas.value = true
      if (maquinasCorte.value.length === 0) {
        errorMaquinas.value = 'Nenhum sub-setor de corte está ativo no cadastro.'
      }
    } catch {
      errorMaquinas.value = 'Não foi possível carregar os sub-setores de corte.'
    } finally {
      loadingMaquinas.value = false
    }
  }

  async function carregarDetalhesModelo(modeloId: string) {
    const { data } = await api.get<Modelo>(`/admin/modelos/${modeloId}`)
    const catalogoPorId = new Map(catalogoPecas.value.map((item) => [item.id, item]))
    pecasSelecionadas.value = (data.pecas || []).map((peca: any) => {
      const itemCatalogo = peca.catalogoPeca || catalogoPorId.get(peca.catalogoPecaId)
      return {
        id: peca.id,
        catalogoPecaId: peca.catalogoPecaId,
        numero: itemCatalogo?.numero || peca.numero || '—',
        nome: peca.nome || itemCatalogo?.nome || 'Peça sem nome',
        codigoOriginal: itemCatalogo?.codigoOriginal || null,
        setorCorteOpcaoId: peca.setorCorteOpcaoId || '',
      }
    })
  }

  async function selecionarOrdemPendente(ordem: OrdemTeste) {
    selectedOrder.value = ordem
    completedOrder.value = null
    activeMode.value = 'modelagem'
    currentStep.value = 3
    caixaTeste.value = ordem.possuiCaixaTeste
    routeSalva.value = null
    errorPecas.value = ''
    errorRota.value = ''
    formModelo.value = {
      nome: ordem.modelo?.nome || 'Modelo',
      codigoProduto: ordem.modelo?.codigoProduto || '',
      marcaId: ordem.modelo?.marcaId || '',
      dataCorte: toDateInputValue(ordem.modelo?.dataCorte),
    }
    formOrdem.value = {
      plantaId: ordem.plantaId,
      permitirAvancoParcial: Boolean(ordem.permitirAvancoParcial),
      observacoes: ordem.observacoes || '',
    }
    const loaded = await Promise.allSettled([carregarCatalogo(), carregarMaquinas()])
    if (loaded.some((item) => item.status === 'rejected')) {
      toast('error', 'Não foi possível carregar toda a configuração de peças.')
    }
    try {
      await carregarDetalhesModelo(ordem.modeloId)
    } catch (error: any) {
      errorPecas.value = error.response?.data?.error || 'Não foi possível carregar as peças atuais do modelo.'
    }
  }

  function addPeca(item: CatalogoItem) {
    if (!podeAdministrarModelos.value) {
      toast('error', 'Apenas usuários com permissão ADMINISTRAR_MODELOS podem adicionar peças manualmente.')
      return
    }
    pecasSelecionadas.value.push({
      catalogoPecaId: item.id,
      numero: item.numero,
      nome: item.nome,
      codigoOriginal: item.codigoOriginal,
      setorCorteOpcaoId: '',
    })
  }

  function removerPeca(index: number) {
    if (!podeAdministrarModelos.value) {
      toast('error', 'Apenas usuários com permissão ADMINISTRAR_MODELOS podem remover peças manualmente.')
      return
    }
    const peca = pecasSelecionadas.value[index]
    if (peca?.id) {
      toast('error', 'Uma peça já persistida no modelo não pode ser removida por esta etapa para preservar os vínculos existentes.')
      return
    }
    pecasSelecionadas.value.splice(index, 1)
  }

  function atualizarSetorPeca(index: number, setorCorteOpcaoId: string) {
    const peca = pecasSelecionadas.value[index]
    if (peca) {
      peca.setorCorteOpcaoId = setorCorteOpcaoId
    }
  }

  async function salvarPecasEAvancar() {
    if (!selectedOrder.value || !podeConfigurarModelagem.value || loadingPecas.value) return
    if (pecasSelecionadas.value.length < 2) {
      errorPecas.value = 'Cadastre ao menos uma peça para Lectra e uma para Ponte.'
      return
    }
    if (pecasSelecionadas.value.some((peca) => !peca.setorCorteOpcaoId)) {
      errorPecas.value = 'Selecione o sub-setor de corte de cada peça.'
      return
    }
    if (!maquinasUsadas.value.lectra || !maquinasUsadas.value.ponte) {
      errorPecas.value = 'Vincule ao menos uma peça a Lectra e uma peça a Ponte.'
      return
    }
    if (caixaTeste.value === null) {
      errorPecas.value = 'Informe se o modelo possui Caixa Teste.'
      return
    }

    loadingPecas.value = true
    errorPecas.value = ''
    try {
      const { data } = await api.put(`/ordens-teste/${selectedOrder.value.id}/modelagem/pecas`, {
        possuiCaixaTeste: caixaTeste.value,
        pecas: pecasSelecionadas.value.map((peca) => ({
          ...(peca.id ? { id: peca.id } : {}),
          catalogoPecaId: peca.catalogoPecaId,
          setorCorteOpcaoId: peca.setorCorteOpcaoId,
        })),
      })
      const idPorCatalogo = new Map<string, string>(
        (data.pecas || []).map((peca: any): [string, string] => [peca.catalogoPecaId, peca.id]),
      )
      pecasSelecionadas.value = pecasSelecionadas.value.map((peca) => ({
        ...peca,
        id: peca.id || idPorCatalogo.get(peca.catalogoPecaId),
      }))
      selectedOrder.value.possuiCaixaTeste = caixaTeste.value
      currentStep.value = 4
      routeSalva.value = null
      errorRota.value = ''
    } catch (error: any) {
      errorPecas.value = error.response?.data?.error || 'Não foi possível salvar as peças do modelo.'
    } finally {
      loadingPecas.value = false
    }
  }

  async function finalizarModelagem(payload: RotaSalvaPayload) {
    if (!selectedOrder.value || loadingRota.value) return
    routeSalva.value = payload
    loadingRota.value = true
    errorRota.value = ''
    try {
      const { data } = await api.put(`/ordens-teste/${selectedOrder.value.id}/modelagem/finalizar`, {
        slasPorSetor: payload.slasPorSetor,
      })
      completedOrder.value = {
        ...data.ordem,
        modeloId: selectedOrder.value.modeloId,
        plantaId: selectedOrder.value.plantaId,
        modelo: selectedOrder.value.modelo || {
          id: selectedOrder.value.modeloId,
          nome: formModelo.value.nome,
          codigoProduto: formModelo.value.codigoProduto,
          marcaId: formModelo.value.marcaId,
          dataCorte: formModelo.value.dataCorte,
        },
      }
      selectedOrder.value = null
      await carregarOrdensPendentes()
      toast('success', 'Modelagem concluída. A rota foi vinculada e o teste está pronto para iniciar.')
    } catch (error: any) {
      errorRota.value = error.response?.data?.error || 'Não foi possível finalizar a configuração da rota.'
    } finally {
      loadingRota.value = false
    }
  }

  async function imprimirEtiqueta() {
    if (!completedOrder.value?.id || !podeCriarPcp.value || loadingPdf.value) return
    loadingPdf.value = true
    try {
      const response = await api.post(
        '/etiquetas/gerar',
        {
          ordemTesteIds: [completedOrder.value.id],
          setorId: authStore.user.value?.setorId || 'ecb2d21d-51db-41a7-8261-17e8a5f03fed',
          tipoLote: 'LOTE_PRINCIPAL',
        },
        { responseType: 'blob' },
      )
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }))
      window.open(url, '_blank')
      setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
    } catch {
      toast('error', 'Erro ao gerar a etiqueta da ordem.')
    } finally {
      loadingPdf.value = false
    }
  }

  function iniciarNovaOrdem() {
    completedOrder.value = null
    selectedOrder.value = null
    activeMode.value = 'pcp'
    currentStep.value = 1
    activeModelId.value = ''
    selectedExistingModelId.value = ''
    selectedInactiveBrandName.value = ''
    pendingModeloIdempotencyKey = null
    pendingOrdemIdempotencyKey = null
    formModelo.value = { nome: '', codigoProduto: '', marcaId: '', dataCorte: '' }
    modeloPecasResumo.value = []
    modeloRotaResumo.value = []
    slasExcecaoOrdem.value = {}
    formOrdem.value = {
      plantaId: plantaUsuarioId.value || plantasPermitidas.value[0]?.id || '',
      permitirAvancoParcial: false,
      observacoes: '',
    }
    errorModelo.value = ''
    errorOrdem.value = ''
  }

  function voltarParaFilaModelagem() {
    completedOrder.value = null
    selectedOrder.value = null
    activeMode.value = 'modelagem'
    currentStep.value = 0
    pecasSelecionadas.value = []
    caixaTeste.value = null
    pendingModeloIdempotencyKey = null
    pendingOrdemIdempotencyKey = null
    carregarOrdensPendentes()
  }

  async function trocarModo(modo: 'pcp' | 'modelagem') {
    completedOrder.value = null
    selectedOrder.value = null
    activeMode.value = modo
    currentStep.value = modo === 'pcp' ? 1 : 0
    pendingModeloIdempotencyKey = null
    pendingOrdemIdempotencyKey = null
    if (modo === 'modelagem') await carregarOrdensPendentes()
  }

  return {
    podeCriarPcp,
    podeConfigurarModelagem,
    podeAdministrarModelos,
    podeTrocarPlanta,
    podeEditarSla,
    temAcessoAosDoisFluxos,
    activeMode,
    currentStep,
    loadingInit,
    loadingModelo,
    loadingOrdem,
    loadingPecas,
    loadingRota,
    loadingPdf,
    loadingResumoModelo,
    errorModelo,
    errorOrdem,
    errorPecas,
    errorRota,
    marcas,
    selectedInactiveBrandName,
    plantasPermitidas,
    modelosDisponiveis,
    ordensPendentes,
    selectedExistingModelId,
    activeModelId,
    selectedOrder,
    completedOrder,
    showBrandManager,
    showImportModal,
    formModelo,
    formOrdem,
    modeloPecasResumo,
    modeloRotaResumo,
    slasExcecaoOrdem,
    catalogoPecas,
    maquinasCorte,
    pecasSelecionadas,
    loadingCatalogo,
    loadingMaquinas,
    errorCatalogo,
    errorMaquinas,
    caixaTeste,
    maquinasUsadas,
    routeBuilderKey,
    toasts,
    toast,
    marcaCriada,
    marcaAtualizada,
    carregarOrdensPendentes,
    carregarDadosIniciais,
    abrirImportacaoFichaTecnica,
    handleFichaTecnicaImported,
    selecionarModeloExistente,
    atualizarSlaExcecao,
    submitModelo,
    sanitizeCodigoProduto,
    submitOrdem,
    carregarCatalogo,
    selecionarOrdemPendente,
    addPeca,
    removerPeca,
    atualizarSetorPeca,
    salvarPecasEAvancar,
    finalizarModelagem,
    imprimirEtiqueta,
    iniciarNovaOrdem,
    voltarParaFilaModelagem,
    trocarModo,
  }
}
