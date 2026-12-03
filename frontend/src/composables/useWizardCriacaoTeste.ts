import { computed, ref } from 'vue'
import api, { isTransientApiFailure } from '../api/axios'
import { authStore } from '../api/auth.store'
import { configStore, type Setor } from '../api/config.store'
import { toDateInputValue } from '../utils/date'
import { converterSlaParaMinutos, type SlaUnidade } from '../utils/sla'
import { gerarUuidV4 } from './useKioskQueue'
import type { FichaTecnicaImportResult } from '../components/modelos/FichaTecnicaImportModal.vue'

export const CORTE_AUTOMATICO_SLA_KEY = 'CORTE_AUTOMATICO'
const CORTE_AUTOMATICO_PENDENTE_KEY = 'CORTE_AUTOMATICO_PENDENTE'
const CONFERENCIA_INICIAL_TYPES = new Set(['ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'TELAS'])
const CORTE_DUBLAGEM_TYPE = 'CORTE_DUBLAGEM'
const CORTE_MACHINE_TYPES = [
  'CORTE_LECTRA',
  'CORTE_ATOM',
  'CORTE_PONTE',
  'CORTE_CN',
  'CORTE_COURO',
  'CORTE_LASER',
] as const
const CORTE_MACHINE_TYPES_SET = new Set<string>(CORTE_MACHINE_TYPES)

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
  slasPorSetor?: Record<string, number> | null
  modelo?: Modelo
  planta?: Planta
}

export interface MaquinaOpcao {
  id: string
  label: string
  valor: string
}

export interface PecaSelecionada {
  id: string
  catalogoPecaId: string
  numero: string
  nome: string
  codigoOriginal: string | null
  setorCorteOpcaoId: string
}

export interface RotaModelagemEtapa {
  setorId: string
  setorNome: string
  setorTipo: string | null
  ordem: number
  slaAlvoMin: number
  obrigatorio: boolean
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
  bipagemApenasSaida: boolean
}

export interface RotaModelagemGrupo {
  key: string
  ordem: number
  label: string
  sublabel: string | null
  setorIds: string[]
  slaAlvoMin: number
  slaHoras: number
  isParallel: boolean
  isCorteAutomatico?: boolean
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

export function useWizardCriacaoTeste() {
  const podeCriarPcp = computed(() => authStore.hasPermission('EDITAR_TELA_NOVA_ORDEM_TESTE'))
  const podeConfigurarModelagem = computed(() =>
    authStore.hasPermission('CONFIGURAR_MODELO_ORDEM') && authStore.hasPermission('EDITAR_ROTA'),
  )
  const podeAdministrarModelos = computed(
    () => authStore.isAdminAutomacao.value || authStore.hasPermission('ADMINISTRAR_MODELOS'),
  )
  const podeTrocarPlanta = computed(() => authStore.isAdminAutomacao.value)
  const temAcessoAosDoisFluxos = computed(() => podeCriarPcp.value && podeConfigurarModelagem.value)

  const activeMode = ref<'pcp' | 'modelagem'>(podeCriarPcp.value ? 'pcp' : 'modelagem')
  const currentStep = ref(1)
  const loadingInit = ref(true)
  const loadingModelo = ref(false)
  const loadingOrdem = ref(false)
  const loadingDetalhesModelagem = ref(false)
  const loadingModelagem = ref(false)
  const loadingPdf = ref(false)
  const errorModelo = ref('')
  const errorOrdem = ref('')
  const errorModelagem = ref('')

  const marcas = ref<Marca[]>([])
  const plantas = ref<Planta[]>([])
  const modelosDisponiveis = ref<Modelo[]>([])
  const ordensPendentes = ref<OrdemTeste[]>([])
  const selectedExistingModelId = ref('')
  const activeModelId = ref('')
  const selectedOrder = ref<OrdemTeste | null>(null)
  const completedOrder = ref<OrdemTeste | null>(null)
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
  const loadingResumoModelo = ref(false)

  const maquinasCorte = ref<MaquinaOpcao[]>([])
  const setoresPlanta = ref<Setor[]>([])
  const pecasSelecionadas = ref<PecaSelecionada[]>([])
  const rotaModelagem = ref<RotaModelagemEtapa[]>([])
  const slasConfiguradosNaImportacao = ref(false)
  const slaCorteAutomaticoMin = ref<number>(0)
  const slasEditadosPorSetor = ref<Record<string, number>>({})
  const loadingMaquinas = ref(false)
  const errorMaquinas = ref('')
  const caixaTeste = ref<boolean | null>(null)

  const toasts = ref<Toast[]>([])
  let toastId = 0

  let pendingOrdemIdempotencyKey: string | null = null

  const plantaUsuarioId = computed(() => authStore.user.value?.plantaId || '')
  const plantasPermitidas = computed(() =>
    plantas.value.filter(
      (planta) => authStore.isAdminAutomacao.value || planta.id === plantaUsuarioId.value,
    ),
  )

  const resumoSubsetoresCorte = computed<Array<{ id: string; label: string; count: number }>>(() => {
    const labelPorId = new Map(maquinasCorte.value.map((m) => [m.id, m.label || m.valor]))
    const contagem = new Map<string, { id: string; label: string; count: number }>()
    for (const peca of pecasSelecionadas.value) {
      if (!peca.setorCorteOpcaoId) continue
      const label = labelPorId.get(peca.setorCorteOpcaoId) || 'Outro'
      const atual = contagem.get(peca.setorCorteOpcaoId)
      if (atual) atual.count += 1
      else contagem.set(peca.setorCorteOpcaoId, { id: peca.setorCorteOpcaoId, label, count: 1 })
    }
    return Array.from(contagem.values())
  })

  const rotaAgrupadaModelagem = computed<RotaModelagemGrupo[]>(() => {
    const ordenadas = [...rotaModelagem.value].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
    const conferenciaStages: RotaModelagemEtapa[] = []
    const dublagemStages: RotaModelagemEtapa[] = []
    const cutStages: RotaModelagemEtapa[] = []
    const afterCutStages: RotaModelagemEtapa[] = []

    for (const etapa of ordenadas) {
      const tipo = etapa.setorTipo?.toUpperCase() || ''
      if (CONFERENCIA_INICIAL_TYPES.has(tipo)) {
        conferenciaStages.push(etapa)
      } else if (tipo === CORTE_DUBLAGEM_TYPE) {
        dublagemStages.push(etapa)
      } else if (CORTE_MACHINE_TYPES_SET.has(tipo)) {
        cutStages.push(etapa)
      } else {
        afterCutStages.push(etapa)
      }
    }

    const result: RotaModelagemGrupo[] = []
    const pushGroupedByOrdem = (stages: RotaModelagemEtapa[], prefix: string) => {
      const buckets = new Map<number, RotaModelagemEtapa[]>()
      for (const etapa of stages) {
        const ordem = etapa.ordem ?? 0
        const bucket = buckets.get(ordem)
        if (bucket) bucket.push(etapa)
        else buckets.set(ordem, [etapa])
      }
      for (const [ordem, etapas] of buckets.entries()) {
        const slaAlvoMin = etapas[0]?.slaAlvoMin ?? 0
        result.push({
          key: `${prefix}-ordem-${ordem}`,
          ordem,
          label: etapas.map((e) => e.setorNome).join(' · '),
          sublabel: etapas.length > 1 ? 'Em paralelo' : null,
          setorIds: etapas.map((e) => e.setorId),
          slaAlvoMin,
          slaHoras: slaAlvoMin ? Math.max(1, Math.round(slaAlvoMin / 60)) : 0,
          isParallel: etapas.length > 1 || etapas.some((e) => e.tipoExecucao === 'PARALELO'),
        })
      }
    }

    pushGroupedByOrdem(conferenciaStages, 'conf')
    pushGroupedByOrdem(dublagemStages, 'dub')

    if (ordenadas.length > 0 || pecasSelecionadas.value.length > 0) {
      if (cutStages.length > 0) {
        const slaAlvoMin = slaCorteAutomaticoMin.value || cutStages[0]?.slaAlvoMin || 0
        result.push({
          key: 'corte-automatico',
          ordem: cutStages[0].ordem,
          label: `Corte Automático · ${cutStages.map((e) => e.setorNome).join(' · ')}`,
          sublabel: cutStages.length > 1 ? 'Em paralelo' : null,
          setorIds: cutStages.map((e) => e.setorId),
          slaAlvoMin,
          slaHoras: slaAlvoMin ? Math.max(1, Math.round(slaAlvoMin / 60)) : 0,
          isParallel: cutStages.length > 1 || cutStages.some((e) => e.tipoExecucao === 'PARALELO'),
          isCorteAutomatico: true,
        })
      } else {
        const ordemPlaceholder =
          (dublagemStages[dublagemStages.length - 1]?.ordem ??
            conferenciaStages[conferenciaStages.length - 1]?.ordem ??
            0) + 1
        const slaAlvoMin = slaCorteAutomaticoMin.value
        result.push({
          key: 'corte-automatico',
          ordem: ordemPlaceholder,
          label: 'Corte Automático',
          sublabel: 'Máquinas de corte definidas ao vincular as peças',
          setorIds: [CORTE_AUTOMATICO_SLA_KEY],
          slaAlvoMin,
          slaHoras: slaAlvoMin ? Math.max(1, Math.round(slaAlvoMin / 60)) : 0,
          isParallel: false,
          isCorteAutomatico: true,
        })
      }
    }

    pushGroupedByOrdem(afterCutStages, 'pos')
    return result
  })

  function toast(type: Toast['type'], message: string) {
    const id = ++toastId
    toasts.value.push({ id, type, message })
    setTimeout(() => {
      toasts.value = toasts.value.filter((item) => item.id !== id)
    }, 4500)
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

  async function abrirImportacaoFichaTecnica() {
    if (!podeAdministrarModelos.value) return
    showImportModal.value = true
    if (maquinasCorte.value.length > 0) return
    try {
      const maqList = await configStore.getMaquinasCorte()
      maquinasCorte.value = maqList || []
    } catch {
      toast('error', 'Não foi possível carregar os sub-setores de corte para importação.')
    }
  }

  async function handleFichaTecnicaImported(result: FichaTecnicaImportResult) {
    configStore.invalidateModelos()
    const tasks: Promise<unknown>[] = [carregarModelosDisponiveis()]
    if (result.marcaCriadaAutomaticamente) {
      configStore.invalidateMarcas()
      tasks.push(
        configStore.getMarcas().then((data) => {
          marcas.value = (data as any) || []
        }),
      )
    }
    await Promise.all(tasks)
    if (result.plantaId && (podeTrocarPlanta.value || !formOrdem.value.plantaId)) {
      formOrdem.value.plantaId = result.plantaId
    }
    selectedExistingModelId.value = result.modelo.id
    await selecionarModeloExistente()
    if (activeModelId.value === result.modelo.id && currentStep.value !== 2) {
      currentStep.value = 2
    }
  }

  async function usarModeloExistenteDaImportacao(modeloId: string) {
    showImportModal.value = false
    if (!modeloId) return
    selectedExistingModelId.value = modeloId
    await selecionarModeloExistente()
    if (activeModelId.value === modeloId && currentStep.value !== 2) {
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
      pendingOrdemIdempotencyKey = null
      formModelo.value = {
        nome: data.nome,
        codigoProduto: data.codigoProduto,
        marcaId: data.marcaId || data.marca?.id || '',
        dataCorte: toDateInputValue(data.dataCorte),
      }

      const maqMap = new Map((maquinasRes || []).map((m) => [m.id, m.label || m.valor]))
      modeloPecasResumo.value = (data.pecas || []).map((p: any) => ({
        id: p.id || p.catalogoPecaId || p.nome,
        numero: p.catalogoPeca?.numero || p.numero || '—',
        nome: p.catalogoPeca?.nome || p.nome || 'Peça',
        setorCorteLabel:
          maqMap.get(p.setorCorteOpcaoId) ||
          p.setorCorteOpcao?.label ||
          p.setorCorteOpcao?.valor ||
          'A definir na Modelagem',
      }))

      const rotaBruta = Array.isArray(rotaRes.data?.rota) ? rotaRes.data.rota : []
      modeloRotaResumo.value = [...rotaBruta]
        .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
        .map((etapa: any, idx: number) => ({
          setorId: etapa.setorId || etapa.setor?.id || '',
          setorNome: etapa.setor?.nome || etapa.setorNome || `Setor #${idx + 1}`,
          ordem: etapa.ordem ?? idx + 1,
          slaAlvoMin: Number(etapa.slaAlvoMin) || Number(etapa.setor?.slaPadraoMin) || 0,
          obrigatorio: etapa.obrigatorio ?? true,
          tipoExecucao: (etapa.tipoExecucao || 'SEQUENCIAL') as 'SEQUENCIAL' | 'PARALELO',
          bipagemApenasSaida: Boolean(etapa.bipagemApenasSaida),
        }))
        .filter((e) => Boolean(e.setorId))

      errorModelo.value = ''
      currentStep.value = 2
      toast('success', `Modelo ${data.codigoProduto} carregado. Informe a Previsão de Corte para criar a ordem.`)
    } catch (error: any) {
      toast('error', error.response?.data?.error || 'Não foi possível carregar o modelo selecionado.')
    } finally {
      loadingModelo.value = false
      loadingResumoModelo.value = false
    }
  }

  async function submitOrdem() {
    if (!podeCriarPcp.value || loadingOrdem.value) return
    if (!activeModelId.value) {
      errorOrdem.value = 'Importe ou selecione o modelo antes de criar a ordem.'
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

  async function carregarSetoresDaPlanta(plantaId: string): Promise<Setor[]> {
    const cached = await configStore.getSetores().catch(() => [] as Setor[])
    const daPlanta = cached.filter((s) => s.plantaId === plantaId && s.ativo !== false)
    if (daPlanta.length > 0) return daPlanta
    const { data } = await api.get<Setor[]>('/admin/setores', { params: { plantaId } })
    return (data || []).filter((s) => s.ativo !== false)
  }

  async function selecionarOrdemPendente(ordem: OrdemTeste) {
    selectedOrder.value = ordem
    completedOrder.value = null
    activeMode.value = 'modelagem'
    caixaTeste.value = ordem.possuiCaixaTeste
    errorModelagem.value = ''
    errorMaquinas.value = ''
    pecasSelecionadas.value = []
    rotaModelagem.value = []
    slasConfiguradosNaImportacao.value = false
    slaCorteAutomaticoMin.value = 0
    slasEditadosPorSetor.value = {}
    loadingDetalhesModelagem.value = true
    loadingMaquinas.value = true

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

    try {
      const [modeloRes, maquinasList, rotaRes, setoresList] = await Promise.all([
        api.get<Modelo>(`/admin/modelos/${ordem.modeloId}`),
        configStore.getMaquinasCorte(),
        api.get<{
          rota?: any[]
          slasPorSetor?: Record<string, number>
          slaCorteAutomaticoMin?: number | null
          slasConfiguradosNaImportacao?: boolean
        }>(`/rotas/${ordem.modeloId}`, {
          params: { plantaId: ordem.plantaId },
        }),
        carregarSetoresDaPlanta(ordem.plantaId),
      ])

      maquinasCorte.value = maquinasList || []
      if (maquinasCorte.value.length === 0) {
        errorMaquinas.value = 'Nenhum sub-setor de corte está ativo no cadastro.'
      }

      setoresPlanta.value = setoresList || []
      const setorPorId = new Map(setoresPlanta.value.map((s) => [s.id, s]))

      const modeloData = modeloRes.data
      pecasSelecionadas.value = (modeloData.pecas || []).map((peca: any) => ({
        id: peca.id,
        catalogoPecaId: peca.catalogoPecaId,
        numero: peca.catalogoPeca?.numero || peca.numero || '—',
        nome: peca.nome || peca.catalogoPeca?.nome || 'Peça',
        codigoOriginal: peca.catalogoPeca?.codigoOriginal || null,
        setorCorteOpcaoId: peca.setorCorteOpcaoId || '',
      }))

      const rotaBruta = Array.isArray(rotaRes.data?.rota) ? rotaRes.data.rota : []
      const etapasCarregadas = [...rotaBruta]
        .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
        .map((etapa: any, idx: number) => {
          const setorId = etapa.setorId || etapa.setor?.id || ''
          const setorInfo = setorPorId.get(setorId)
          return {
            setorId,
            setorNome: etapa.setor?.nome || setorInfo?.nome || `Setor #${idx + 1}`,
            setorTipo:
              etapa.setor?.tipoOpcao?.valor ||
              setorInfo?.tipoOpcaoValor ||
              setorInfo?.tipo ||
              null,
            ordem: etapa.ordem ?? idx + 1,
            slaAlvoMin: Number(etapa.slaAlvoMin) || Number(setorInfo?.slaPadraoMin) || 0,
            obrigatorio: etapa.obrigatorio ?? !setorInfo?.isCondicional,
            tipoExecucao: (etapa.tipoExecucao || 'SEQUENCIAL') as 'SEQUENCIAL' | 'PARALELO',
            bipagemApenasSaida: Boolean(etapa.bipagemApenasSaida),
          }
        })
        .filter((e) => Boolean(e.setorId))

      for (const etapa of etapasCarregadas) {
        if (etapa.slaAlvoMin > 0) {
          slasEditadosPorSetor.value[etapa.setorId] = etapa.slaAlvoMin
        }
      }

      const slaCorteDaApi =
        rotaRes.data?.slaCorteAutomaticoMin ??
        rotaRes.data?.slasPorSetor?.[CORTE_AUTOMATICO_SLA_KEY] ??
        rotaRes.data?.slasPorSetor?.[CORTE_AUTOMATICO_PENDENTE_KEY] ??
        ordem.slasPorSetor?.[CORTE_AUTOMATICO_SLA_KEY] ??
        ordem.slasPorSetor?.[CORTE_AUTOMATICO_PENDENTE_KEY]
      const slaCorteDaRota = etapasCarregadas.find(
        (e) => e.setorTipo && CORTE_MACHINE_TYPES_SET.has(e.setorTipo.toUpperCase()) && e.slaAlvoMin > 0,
      )?.slaAlvoMin
      const slaCorteDoSetorPlanta = setoresPlanta.value.find(
        (s) =>
          s.tipoOpcaoValor &&
          CORTE_MACHINE_TYPES_SET.has(s.tipoOpcaoValor.toUpperCase()) &&
          Number(s.slaPadraoMin) > 0,
      )?.slaPadraoMin
      const slaCorteInicial =
        (typeof slaCorteDaApi === 'number' && Number.isFinite(slaCorteDaApi) && slaCorteDaApi > 0
          ? slaCorteDaApi
          : undefined) ??
        slaCorteDaRota ??
        (slaCorteDoSetorPlanta ? Number(slaCorteDoSetorPlanta) : 0)

      slaCorteAutomaticoMin.value = slaCorteInicial
      if (slaCorteInicial > 0) {
        slasEditadosPorSetor.value[CORTE_AUTOMATICO_SLA_KEY] = slaCorteInicial
      }

      slasConfiguradosNaImportacao.value =
        Boolean(rotaRes.data?.slasConfiguradosNaImportacao) ||
        (etapasCarregadas.length > 0 && etapasCarregadas.every((e) => e.slaAlvoMin > 0))

      rotaModelagem.value =
        pecasSelecionadas.value.length > 0
          ? sincronizarSetoresCorteNaRota(etapasCarregadas)
          : etapasCarregadas
    } catch (error: any) {
      errorModelagem.value =
        error.response?.data?.error || 'Não foi possível carregar as peças e rota da ordem.'
    } finally {
      loadingMaquinas.value = false
      loadingDetalhesModelagem.value = false
    }
  }

  function atualizarSetorPeca(index: number, setorCorteOpcaoId: string) {
    const peca = pecasSelecionadas.value[index]
    if (peca) {
      peca.setorCorteOpcaoId = setorCorteOpcaoId
      if (rotaModelagem.value.length > 0) {
        rotaModelagem.value = sincronizarSetoresCorteNaRota(rotaModelagem.value)
      }
    }
  }

  function atualizarSlaGrupoModelagem(
    setorIds: string[],
    valorRaw: number | string,
    unidade: SlaUnidade = 'h',
  ) {
    const parsed = Number(valorRaw)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const slaMin = converterSlaParaMinutos(parsed, unidade)
    const isCorteGroup =
      setorIds.includes(CORTE_AUTOMATICO_SLA_KEY) ||
      rotaModelagem.value.some(
        (e) =>
          setorIds.includes(e.setorId) &&
          e.setorTipo &&
          CORTE_MACHINE_TYPES_SET.has(e.setorTipo.toUpperCase()),
      )

    if (isCorteGroup) {
      slaCorteAutomaticoMin.value = slaMin
      slasEditadosPorSetor.value[CORTE_AUTOMATICO_SLA_KEY] = slaMin
      for (const etapa of rotaModelagem.value) {
        if (etapa.setorTipo && CORTE_MACHINE_TYPES_SET.has(etapa.setorTipo.toUpperCase())) {
          etapa.slaAlvoMin = slaMin
          slasEditadosPorSetor.value[etapa.setorId] = slaMin
        }
      }
      return
    }

    for (const etapa of rotaModelagem.value) {
      if (setorIds.includes(etapa.setorId)) {
        etapa.slaAlvoMin = slaMin
        slasEditadosPorSetor.value[etapa.setorId] = slaMin
      }
    }
  }

  function sincronizarSetoresCorteNaRota(etapasAtuais: RotaModelagemEtapa[]): RotaModelagemEtapa[] {
    const maquinaPorId = new Map(
      maquinasCorte.value.map((m) => [
        m.id,
        `CORTE_${m.valor.trim().toUpperCase().replace(/^CORTE_/, '')}`,
      ]),
    )
    const todosTiposMaquinaCorte = new Set<string>([
      ...CORTE_MACHINE_TYPES,
      ...Array.from(maquinaPorId.values()).filter((t) => t !== CORTE_DUBLAGEM_TYPE),
    ])
    const tiposUsados = new Set(
      pecasSelecionadas.value
        .map((p) => maquinaPorId.get(p.setorCorteOpcaoId))
        .filter((t): t is string => Boolean(t) && t !== CORTE_DUBLAGEM_TYPE),
    )

    if (tiposUsados.size === 0) {
      return [...etapasAtuais].sort((a, b) => a.ordem - b.ordem)
    }

    const etapasExistentesPorTipo = new Map<string, RotaModelagemEtapa>()
    const nonCutStages: RotaModelagemEtapa[] = []
    for (const etapa of [...etapasAtuais].sort((a, b) => a.ordem - b.ordem)) {
      const tipo = etapa.setorTipo?.toUpperCase() || ''
      if (todosTiposMaquinaCorte.has(tipo)) {
        if (!etapasExistentesPorTipo.has(tipo)) {
          etapasExistentesPorTipo.set(tipo, etapa)
        }
      } else {
        nonCutStages.push({ ...etapa })
      }
    }

    const conferenciaStages: RotaModelagemEtapa[] = []
    const dublagemStages: RotaModelagemEtapa[] = []
    const afterCutStages: RotaModelagemEtapa[] = []
    for (const stage of nonCutStages) {
      const tipo = stage.setorTipo?.toUpperCase() || ''
      if (CONFERENCIA_INICIAL_TYPES.has(tipo)) {
        conferenciaStages.push({ ...stage, ordem: 1, tipoExecucao: 'PARALELO' })
      } else if (tipo === CORTE_DUBLAGEM_TYPE) {
        dublagemStages.push({ ...stage, tipoExecucao: 'SEQUENCIAL' })
      } else {
        afterCutStages.push(stage)
      }
    }

    let currentOrdem = conferenciaStages.length > 0 ? 1 : 0
    for (const stage of dublagemStages) {
      stage.ordem = ++currentOrdem
    }

    const cutOrdem = ++currentOrdem
    const orderedTiposUsados = [
      ...CORTE_MACHINE_TYPES.filter((t) => tiposUsados.has(t)),
      ...Array.from(tiposUsados).filter((t) => !CORTE_MACHINE_TYPES_SET.has(t)),
    ]

    const targetCutStages: RotaModelagemEtapa[] = []
    for (const tipo of orderedTiposUsados) {
      const setor = setoresPlanta.value.find(
        (s) => s.tipoOpcaoValor?.toUpperCase() === tipo && s.ativo !== false,
      )
      const etapaExistente = etapasExistentesPorTipo.get(tipo)
      const setorId = setor?.id ?? etapaExistente?.setorId
      if (!setorId) continue
      const slaAlvoMin =
        slaCorteAutomaticoMin.value ||
        Number(setor?.slaPadraoMin) ||
        etapaExistente?.slaAlvoMin ||
        0
      targetCutStages.push({
        setorId,
        setorNome: setor?.nome ?? etapaExistente?.setorNome ?? tipo,
        setorTipo: tipo,
        ordem: cutOrdem,
        slaAlvoMin,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }

    let prevOriginalOrdem: number | null = null
    let prevWasParallel = false
    for (const stage of afterCutStages) {
      const isParallel = stage.tipoExecucao === 'PARALELO'
      const canShareOrder =
        prevOriginalOrdem !== null &&
        stage.ordem === prevOriginalOrdem &&
        (isParallel || prevWasParallel)
      if (!canShareOrder) {
        currentOrdem++
      }
      prevOriginalOrdem = stage.ordem
      prevWasParallel = isParallel
      stage.ordem = currentOrdem
    }

    return [...conferenciaStages, ...dublagemStages, ...targetCutStages, ...afterCutStages]
  }

  async function salvarVinculosELiberarProducao() {
    if (!selectedOrder.value || !podeConfigurarModelagem.value || loadingModelagem.value) return
    if (pecasSelecionadas.value.length === 0) {
      errorModelagem.value = 'Nenhuma peça foi encontrada para este modelo.'
      return
    }
    if (pecasSelecionadas.value.some((p) => !p.id || !p.setorCorteOpcaoId)) {
      errorModelagem.value = 'Selecione o sub-setor de corte de todas as peças.'
      return
    }
    if (caixaTeste.value === null) {
      errorModelagem.value = 'Informe se o modelo possui Caixa Teste.'
      return
    }
    if (rotaModelagem.value.length === 0) {
      errorModelagem.value = 'Nenhuma etapa de rota foi carregada para esta ordem.'
      return
    }

    loadingModelagem.value = true
    errorModelagem.value = ''
    try {
      const rotaSincronizada = sincronizarSetoresCorteNaRota(rotaModelagem.value)
      const slasPorSetor: Record<string, number> = {}
      for (const etapa of rotaSincronizada) {
        if (etapa.slaAlvoMin > 0) {
          slasPorSetor[etapa.setorId] = etapa.slaAlvoMin
        }
      }
      if (slaCorteAutomaticoMin.value > 0) {
        slasPorSetor[CORTE_AUTOMATICO_SLA_KEY] = slaCorteAutomaticoMin.value
      }

      const { data } = await api.put(`/ordens-teste/${selectedOrder.value.id}/modelagem/finalizar`, {
        possuiCaixaTeste: Boolean(caixaTeste.value),
        pecas: pecasSelecionadas.value.map((p) => ({
          id: p.id,
          catalogoPecaId: p.catalogoPecaId,
          setorCorteOpcaoId: p.setorCorteOpcaoId,
        })),
        rota: rotaSincronizada.map((etapa) => ({
          setorId: etapa.setorId,
          ordem: etapa.ordem,
          ...(etapa.slaAlvoMin > 0 ? { slaAlvoMin: etapa.slaAlvoMin } : {}),
          obrigatorio: etapa.obrigatorio,
          tipoExecucao: etapa.tipoExecucao,
          bipagemApenasSaida: etapa.bipagemApenasSaida,
        })),
        slasPorSetor,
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
      toast('success', 'Vínculos salvos e ordem liberada para produção.')
    } catch (error: any) {
      errorModelagem.value =
        error.response?.data?.error || 'Não foi possível salvar os vínculos e liberar a ordem.'
    } finally {
      loadingModelagem.value = false
    }
  }

  async function imprimirEtiqueta() {
    if (!completedOrder.value?.id || !podeCriarPcp.value || loadingPdf.value) return
    loadingPdf.value = true
    try {
      let setorId =
        authStore.user.value?.setorId ||
        rotaModelagem.value[0]?.setorId ||
        setoresPlanta.value[0]?.id ||
        ''

      if (!setorId && completedOrder.value.plantaId) {
        const setores = await carregarSetoresDaPlanta(completedOrder.value.plantaId).catch(() => [])
        setorId = setores[0]?.id || ''
      }

      if (!setorId) {
        toast('error', 'Não foi possível identificar o setor para impressão da etiqueta.')
        return
      }

      const response = await api.post(
        '/etiquetas/gerar',
        {
          ordemTesteIds: [completedOrder.value.id],
          setorId,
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
    pendingOrdemIdempotencyKey = null
    formModelo.value = { nome: '', codigoProduto: '', marcaId: '', dataCorte: '' }
    modeloPecasResumo.value = []
    modeloRotaResumo.value = []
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
    rotaModelagem.value = []
    slaCorteAutomaticoMin.value = 0
    caixaTeste.value = null
    pendingOrdemIdempotencyKey = null
    carregarOrdensPendentes()
  }

  async function trocarModo(modo: 'pcp' | 'modelagem') {
    completedOrder.value = null
    selectedOrder.value = null
    activeMode.value = modo
    currentStep.value = modo === 'pcp' ? 1 : 0
    pendingOrdemIdempotencyKey = null
    if (modo === 'modelagem') await carregarOrdensPendentes()
  }

  return {
    podeCriarPcp,
    podeConfigurarModelagem,
    podeAdministrarModelos,
    podeTrocarPlanta,
    temAcessoAosDoisFluxos,
    activeMode,
    currentStep,
    loadingInit,
    loadingModelo,
    loadingOrdem,
    loadingDetalhesModelagem,
    loadingModelagem,
    loadingPdf,
    loadingResumoModelo,
    errorModelo,
    errorOrdem,
    errorModelagem,
    marcas,
    plantasPermitidas,
    modelosDisponiveis,
    ordensPendentes,
    selectedExistingModelId,
    activeModelId,
    selectedOrder,
    completedOrder,
    showImportModal,
    formModelo,
    formOrdem,
    modeloPecasResumo,
    modeloRotaResumo,
    maquinasCorte,
    pecasSelecionadas,
    resumoSubsetoresCorte,
    rotaModelagem,
    rotaAgrupadaModelagem,
    slasConfiguradosNaImportacao,
    loadingMaquinas,
    errorMaquinas,
    caixaTeste,
    toasts,
    toast,
    carregarOrdensPendentes,
    carregarDadosIniciais,
    abrirImportacaoFichaTecnica,
    handleFichaTecnicaImported,
    usarModeloExistenteDaImportacao,
    selecionarModeloExistente,
    submitOrdem,
    selecionarOrdemPendente,
    atualizarSetorPeca,
    atualizarSlaGrupoModelagem,
    salvarVinculosELiberarProducao,
    imprimirEtiqueta,
    iniciarNovaOrdem,
    voltarParaFilaModelagem,
    trocarModo,
  }
}
