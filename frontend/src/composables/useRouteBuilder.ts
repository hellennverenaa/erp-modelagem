import { computed, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import {
  CheckCheck,
  Flame,
  FlaskConical,
  Layers,
  Package,
  PrinterCheck,
  Scissors,
  Shirt,
  Wrench,
  Zap,
} from '@lucide/vue'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import { configStore } from '../api/config.store'

export type SlaUnit = 'min' | 'h' | 'd'

export interface SlaConfig {
  valor: number
  unidade: SlaUnit
}

export interface AutoEnableMaquinas {
  atom?: boolean
  balancim?: boolean
  cn?: boolean
  couro?: boolean
  laser?: boolean
  lectra?: boolean
  ponte?: boolean
}

export interface RouteBuilderProps {
  modeloId?: string
  isWizardMode?: boolean
  plantaId?: string
  autoEnableMaquinas?: AutoEnableMaquinas
}

export interface RouteBlock {
  id: string
  label: string
  tipo: 'fixo' | 'flutuante' | 'condicional'
  icon: Component
  color: string
  description: string
}

export interface TimelineBlock extends RouteBlock {
  isConditional?: boolean
  isParallel?: boolean
  tipoExecucao?: 'PARALELO' | 'SEQUENCIAL'
}

export interface RotaRascunhoEtapa {
  setorId: string
  ordem: number
  obrigatorio: boolean
  tipoExecucao: 'SEQUENCIAL' | 'PARALELO'
  bipagemApenasSaida: boolean
}

export interface RotaSalvaPayload {
  rota: RotaRascunhoEtapa[]
  slasPorSetor: Record<string, number>
}

export type RouteZoneId =
  | 'zoneAntesApoio'
  | 'zoneJuntoApoio'
  | 'zoneEntreApoioCostura'
  | 'zoneJuntoCostura'
  | 'zoneEntreCosturaMontagem'
  | 'zoneJuntoMontagem'
  | 'zonePosMontagem'

export const MAP_BLOCK_TO_NOME: Record<string, string> = {
  'corte-dublagem': 'Corte Dublagem',
  apoio: 'Apoio',
  costura: 'Costura',
  montagem: 'Montagem',
  laboratorio: 'Laboratório',
  serigrafia: 'Serigrafia',
  bordado: 'Bordado',
  'costura-programada': 'Costura Programada',
  'pre-fabricado': 'Pré-Fabricado',
  vulcanizado: 'Vulcanizado',
  'corte-cn': 'Corte CN',
  'corte-couro': 'Corte Couro',
  'corte-laser': 'Corte Laser',
  'corte-balancim': 'Corte Balancim',
}

export const fixedStart: RouteBlock = {
  id: 'conferencia-inicial',
  label: 'Conferência Inicial',
  tipo: 'fixo',
  icon: CheckCheck,
  color: '#1e40af',
  description: 'Almoxarifado · Navalha',
}

export const fixedMiddle: RouteBlock[] = [
  {
    id: 'corte-automatico',
    label: 'Corte Automático',
    tipo: 'fixo',
    icon: Scissors,
    color: '#0f172a',
    description: 'Máquinas de corte',
  },
  {
    id: 'costura',
    label: 'Costura',
    tipo: 'fixo',
    icon: Shirt,
    color: '#0f172a',
    description: 'Costura Principal',
  },
  {
    id: 'montagem',
    label: 'Montagem',
    tipo: 'fixo',
    icon: Layers,
    color: '#0f172a',
    description: 'Montagem Final do Produto',
  },
]

export const fixedEnd: RouteBlock = {
  id: 'laboratorio',
  label: 'Laboratório',
  tipo: 'fixo',
  icon: FlaskConical,
  color: '#166534',
  description: 'Inspeção Final + Veredito',
}

function createInitialFloatingBlocks(): RouteBlock[] {
  return [
    {
      id: 'costura-programada',
      label: 'Costura Programada',
      tipo: 'flutuante',
      icon: PrinterCheck,
      color: '#7c3aed',
      description: 'Pode ser paralela ao Apoio ou adjacente à Costura',
    },
    {
      id: 'bordado',
      label: 'Bordado',
      tipo: 'flutuante',
      icon: Zap,
      color: '#b45309',
      description: 'Posicione entre Apoio e Montagem',
    },
    {
      id: 'pre-fabricado',
      label: 'Pré-Fabricado',
      tipo: 'flutuante',
      icon: Package,
      color: '#0369a1',
      description: 'Antes, junto ou depois de Montagem',
    },
  ]
}

export function getBlockBg(block: RouteBlock): string {
  if (block.tipo === 'fixo') return '#ffffff'
  if (block.tipo === 'flutuante') return '#faf5ff'
  return '#fff7ed'
}

export function getBlockBorder(block: RouteBlock): string {
  if (block.tipo === 'fixo') return '#e2e8f0'
  if (block.tipo === 'flutuante') return '#ddd6fe'
  return '#fed7aa'
}

export function validarPosicionamento(
  itemId: string,
  zonaId: RouteZoneId,
): { valido: boolean; mensagem?: string } {
  if (zonaId === 'zoneAntesApoio') {
    return {
      valido: false,
      mensagem: 'Nenhum dos setores flutuantes pode ser posicionado antes do Apoio.',
    }
  }

  if (itemId === 'costura-programada') {
    const zonasValidas: RouteZoneId[] = ['zoneJuntoApoio', 'zoneEntreApoioCostura', 'zoneJuntoCostura']
    if (!zonasValidas.includes(zonaId)) {
      return {
        valido: false,
        mensagem:
          'O setor Costura Programada só pode ser inserido no Apoio (paralelo), junto da Costura (paralelo) ou de forma isolada após o Apoio.',
      }
    }
  }

  if (itemId === 'bordado') {
    const zonasValidas: RouteZoneId[] = ['zoneEntreApoioCostura', 'zoneEntreCosturaMontagem']
    if (!zonasValidas.includes(zonaId)) {
      return {
        valido: false,
        mensagem: 'O setor Bordado só pode ser posicionado no intervalo entre o Apoio e a Montagem.',
      }
    }
  }

  if (itemId === 'pre-fabricado') {
    const zonasValidas: RouteZoneId[] = ['zoneEntreCosturaMontagem', 'zoneJuntoMontagem', 'zonePosMontagem']
    if (!zonasValidas.includes(zonaId)) {
      return {
        valido: false,
        mensagem:
          'O setor Pré-Fabricado só pode ser inserido antes, junto (paralelo) ou após a Montagem.',
      }
    }
  }

  return { valido: true }
}

export function useRouteBuilder(
  props: RouteBuilderProps,
  onRotaSalva: (payload: RotaSalvaPayload) => void,
) {
  const podeSalvarRota = computed(
    () =>
      authStore.hasPermission('EDITAR_ROTA') &&
      (authStore.hasPermission('EDITAR_TELA_CONSTRUTOR_ROTA') ||
        (props.isWizardMode === true && authStore.hasPermission('CONFIGURAR_MODELO_ORDEM'))),
  )

  const setoresData = ref<any[]>([])
  const plantas = ref<any[]>([])
  const selectedPlantaId = ref('')
  const podeTrocarPlanta = computed(() => authStore.isAdminAutomacao.value)
  const plantaEfetivaId = computed(() => props.plantaId || selectedPlantaId.value)
  const plantaSelecionadaNome = computed(
    () => plantas.value.find((planta) => planta.id === plantaEfetivaId.value)?.nome || 'planta pendente',
  )

  const sectorSlaMap = ref<Record<string, number>>({})
  const sectorSlaConfigMap = ref<Record<string, SlaConfig>>({})

  const floatingAvailable = ref<RouteBlock[]>(createInitialFloatingBlocks())
  const zoneAntesApoio = ref<RouteBlock[]>([])
  const zoneJuntoApoio = ref<RouteBlock[]>([])
  const zoneEntreApoioCostura = ref<RouteBlock[]>([])
  const zoneJuntoCostura = ref<RouteBlock[]>([])
  const zoneEntreCosturaMontagem = ref<RouteBlock[]>([])
  const zoneJuntoMontagem = ref<RouteBlock[]>([])
  const zonePosMontagem = ref<RouteBlock[]>([])

  const toggleCorteDublagem = ref(false)
  const toggleApoio = ref(false)
  const toggleSerigrafia = ref(false)
  const toggleVulcanizado = ref(false)
  const fixedStartDescription = computed(() =>
    toggleSerigrafia.value ? 'Almoxarifado · Navalha · Telas' : fixedStart.description,
  )

  const toggleCorteCN = ref(false)
  const toggleCorteCouro = ref(false)
  const toggleCorteLaser = ref(false)
  const toggleCorteAtom = ref(false)
  const toggleCorteBalancim = ref(false)
  const maquinasDoModelo = ref<{
    ponte: boolean
    lectra: boolean
    atom: boolean
    balancim: boolean
    cn: boolean
    couro: boolean
    laser: boolean
  } | null>(null)

  const maquinasAtivas = computed(() => {
    if (props.autoEnableMaquinas) {
      return {
        ponte: props.autoEnableMaquinas.ponte ?? true,
        lectra: props.autoEnableMaquinas.lectra ?? true,
        atom: props.autoEnableMaquinas.atom ?? false,
        balancim: props.autoEnableMaquinas.balancim ?? false,
        cn: props.autoEnableMaquinas.cn ?? false,
        couro: props.autoEnableMaquinas.couro ?? false,
        laser: props.autoEnableMaquinas.laser ?? false,
      }
    }
    if (maquinasDoModelo.value) return maquinasDoModelo.value
    return {
      ponte: true,
      lectra: true,
      atom: toggleCorteAtom.value,
      balancim: toggleCorteBalancim.value,
      cn: toggleCorteCN.value,
      couro: toggleCorteCouro.value,
      laser: toggleCorteLaser.value,
    }
  })

  const selectedModeloId = ref('')
  const modelos = ref<any[]>([])
  const loadingModelos = ref(false)
  const activeModeloId = computed(() => props.modeloId || selectedModeloId.value)

  const isDragging = ref(false)
  const toastMsg = ref('')
  const toastType = ref<'success' | 'error'>('success')
  const showToastBanner = ref(false)
  const saveSuccess = ref(false)

  let toastTimeout: ReturnType<typeof setTimeout> | null = null
  let saveSuccessTimeout: ReturnType<typeof setTimeout> | null = null

  function showToast(msg: string, type: 'success' | 'error' = 'success') {
    if (toastTimeout) clearTimeout(toastTimeout)
    toastMsg.value = msg
    toastType.value = type
    showToastBanner.value = true
    toastTimeout = setTimeout(() => {
      showToastBanner.value = false
    }, 5000)
  }

  async function carregarSetores(force = false) {
    try {
      const [setoresDataList, plantasDataList] = await Promise.all([
        configStore.getSetores(force),
        configStore.getPlantas(force),
      ])
      setoresData.value = setoresDataList || []
      const podeAcessarTodas = authStore.isAdminAutomacao.value
      const plantaUsuario = authStore.user.value?.plantaId
      plantas.value = (plantasDataList || []).filter(
        (planta: any) => planta.ativo && (podeAcessarTodas || planta.id === plantaUsuario),
      )
      if (!selectedPlantaId.value && plantas.value.length > 0) {
        selectedPlantaId.value =
          props.plantaId && plantas.value.some((p) => p.id === props.plantaId)
            ? props.plantaId
            : plantas.value[0].id
      }
    } catch (err) {
      console.error('[RouteBuilder] Erro ao carregar setores:', err)
    }
  }

  function getId(nome: string): string {
    const targetPlantaId = plantaEfetivaId.value || selectedPlantaId.value
    const normalizedNome = nome.trim().toLowerCase()
    const s = setoresData.value.find(
      (item) =>
        item.ativo !== false &&
        item.nome.trim().toLowerCase() === normalizedNome &&
        (!targetPlantaId || item.plantaId === targetPlantaId),
    )
    if (!s) {
      console.warn(
        `[RouteBuilder] Setor '${nome}' não encontrado no BD para a planta '${targetPlantaId}'.`,
      )
    }
    return s ? s.id : ''
  }

  function getSetorIdForBlock(block: RouteBlock | string): string {
    if (!block) return ''
    if (typeof block === 'string') return getId(block)
    if (block.id && MAP_BLOCK_TO_NOME[block.id]) {
      return getId(MAP_BLOCK_TO_NOME[block.id])
    }
    return getId(block.label || block.id)
  }

  function calculateMinutes(valor: number, unidade: SlaUnit): number {
    const v = Math.max(1, Number(valor) || 1)
    if (unidade === 'd') return v * 1440
    if (unidade === 'h') return v * 60
    return v
  }

  function getSlaConfigForBlock(block: RouteBlock | string): SlaConfig {
    const sId = getSetorIdForBlock(block)
    if (!sectorSlaConfigMap.value[sId]) {
      const setorPadrao = setoresData.value.find((item) => item.id === sId)?.slaPadraoMin
      const rawMin = sectorSlaMap.value[sId] ?? setorPadrao ?? 120
      let valor = rawMin
      let unidade: SlaUnit = 'min'
      if (rawMin % 1440 === 0 && rawMin >= 1440) {
        valor = rawMin / 1440
        unidade = 'd'
      } else if (rawMin % 60 === 0 && rawMin >= 60) {
        valor = rawMin / 60
        unidade = 'h'
      }
      sectorSlaConfigMap.value[sId] = { valor, unidade }
    }
    return sectorSlaConfigMap.value[sId]
  }

  function updateSlaValor(block: RouteBlock | string, val: number) {
    const cfg = getSlaConfigForBlock(block)
    cfg.valor = Math.max(1, Number(val) || 1)
    const sId = getSetorIdForBlock(block)
    if (sId) {
      sectorSlaMap.value[sId] = calculateMinutes(cfg.valor, cfg.unidade)
    }
  }

  function updateSlaUnidade(block: RouteBlock | string, unit: SlaUnit) {
    const cfg = getSlaConfigForBlock(block)
    cfg.unidade = unit
    const sId = getSetorIdForBlock(block)
    if (sId) {
      sectorSlaMap.value[sId] = calculateMinutes(cfg.valor, cfg.unidade)
    }
  }

  function getZonaArray(zonaId: RouteZoneId) {
    const zones = {
      zoneAntesApoio,
      zoneJuntoApoio,
      zoneEntreApoioCostura,
      zoneJuntoCostura,
      zoneEntreCosturaMontagem,
      zoneJuntoMontagem,
      zonePosMontagem,
    }
    return zones[zonaId] ?? null
  }

  function aoAdicionarItem(evt: any, zonaId: RouteZoneId) {
    const zonaArray = getZonaArray(zonaId)
    if (!zonaArray) return

    const item = zonaArray.value[evt.newIndex]
    if (!item) return

    const validacao = validarPosicionamento(item.id, zonaId)
    if (!validacao.valido) {
      zonaArray.value.splice(evt.newIndex, 1)

      if (!floatingAvailable.value.some((x) => x.id === item.id)) {
        floatingAvailable.value.push(item)
      }

      showToast(validacao.mensagem || 'Operação não permitida.', 'error')
    }
  }

  function removerSetor(block: RouteBlock) {
    zoneAntesApoio.value = zoneAntesApoio.value.filter((x) => x.id !== block.id)
    zoneJuntoApoio.value = zoneJuntoApoio.value.filter((x) => x.id !== block.id)
    zoneEntreApoioCostura.value = zoneEntreApoioCostura.value.filter((x) => x.id !== block.id)
    zoneJuntoCostura.value = zoneJuntoCostura.value.filter((x) => x.id !== block.id)
    zoneEntreCosturaMontagem.value = zoneEntreCosturaMontagem.value.filter((x) => x.id !== block.id)
    zoneJuntoMontagem.value = zoneJuntoMontagem.value.filter((x) => x.id !== block.id)
    zonePosMontagem.value = zonePosMontagem.value.filter((x) => x.id !== block.id)

    if (!floatingAvailable.value.some((x) => x.id === block.id)) {
      floatingAvailable.value.push(block)
    }
  }

  function clearZonesAndToggles() {
    zoneAntesApoio.value = []
    zoneJuntoApoio.value = []
    zoneEntreApoioCostura.value = []
    zoneJuntoCostura.value = []
    zoneEntreCosturaMontagem.value = []
    zoneJuntoMontagem.value = []
    zonePosMontagem.value = []

    toggleCorteDublagem.value = false
    toggleApoio.value = false
    toggleSerigrafia.value = false
    toggleVulcanizado.value = false
    toggleCorteCN.value = false
    toggleCorteCouro.value = false
    toggleCorteLaser.value = false
    toggleCorteAtom.value = false
    toggleCorteBalancim.value = false

    floatingAvailable.value = createInitialFloatingBlocks()
  }

  function resetarRota(notify = true) {
    clearZonesAndToggles()
    if (notify) showToast('Rota redefinida para o layout padrão.', 'success')
  }

  function resetDraft() {
    resetarRota(false)
    sectorSlaMap.value = {}
    sectorSlaConfigMap.value = {}
  }

  const fullTimeline = computed<TimelineBlock[]>(() => {
    const result: TimelineBlock[] = []

    result.push({ ...fixedStart, tipoExecucao: 'SEQUENCIAL' })
    if (toggleCorteDublagem.value) {
      result.push({
        id: 'corte-dublagem',
        label: 'Corte Dublagem',
        tipo: 'condicional',
        icon: Layers,
        color: '#0284c7',
        description: 'Ativado via toggle — materiais dublados',
        isConditional: true,
        tipoExecucao: 'SEQUENCIAL',
      })
    }
    result.push({ ...fixedMiddle[0], tipoExecucao: 'SEQUENCIAL' })

    if (toggleSerigrafia.value) {
      result.push({
        id: 'serigrafia',
        label: 'Serigrafia',
        tipo: 'condicional',
        icon: Flame,
        color: '#dc2626',
        description: 'Ativado via toggle — após Corte',
        isConditional: true,
        tipoExecucao: 'SEQUENCIAL',
      })
    }

    for (const block of zoneAntesApoio.value) {
      result.push({ ...block, tipoExecucao: 'SEQUENCIAL' })
    }

    if (toggleApoio.value) {
      result.push({
        id: 'apoio',
        label: 'Apoio',
        tipo: 'condicional',
        icon: Wrench,
        color: '#0f172a',
        description: 'Etapas de suporte ao corte (PREN/FUSE)',
        isConditional: true,
        tipoExecucao: 'SEQUENCIAL',
      })
      for (const block of zoneJuntoApoio.value) {
        result.push({ ...block, isParallel: true, tipoExecucao: 'PARALELO' })
      }
    }

    for (const block of zoneEntreApoioCostura.value) {
      result.push({ ...block, tipoExecucao: 'SEQUENCIAL' })
    }

    result.push({ ...fixedMiddle[1], tipoExecucao: 'SEQUENCIAL' })
    for (const block of zoneJuntoCostura.value) {
      result.push({ ...block, isParallel: true, tipoExecucao: 'PARALELO' })
    }

    for (const block of zoneEntreCosturaMontagem.value) {
      result.push({ ...block, tipoExecucao: 'SEQUENCIAL' })
    }

    result.push({ ...fixedMiddle[2], tipoExecucao: 'SEQUENCIAL' })
    for (const block of zoneJuntoMontagem.value) {
      result.push({ ...block, isParallel: true, tipoExecucao: 'PARALELO' })
    }

    if (toggleVulcanizado.value) {
      result.push({
        id: 'vulcanizado',
        label: 'Vulcanizado',
        tipo: 'condicional',
        icon: Flame,
        color: '#ea580c',
        description: 'Paralelo com Montagem',
        isConditional: true,
        isParallel: true,
        tipoExecucao: 'PARALELO',
      })
    }

    for (const block of zonePosMontagem.value) {
      result.push({ ...block, tipoExecucao: 'SEQUENCIAL' })
    }

    result.push({ ...fixedEnd, tipoExecucao: 'SEQUENCIAL' })

    return result
  })

  function markSaveSuccess() {
    if (saveSuccessTimeout) clearTimeout(saveSuccessTimeout)
    saveSuccess.value = true
    saveSuccessTimeout = setTimeout(() => {
      saveSuccess.value = false
    }, 3000)
  }

  async function salvarRota() {
    if (!podeSalvarRota.value) {
      showToast('Seu perfil não pode editar rotas de produção.', 'error')
      return
    }

    const modelId = activeModeloId.value
    if (!props.isWizardMode && !modelId) {
      showToast('Por favor, selecione um modelo para salvar.', 'error')
      return
    }
    const plantaId = plantaEfetivaId.value
    if (!plantaId) {
      showToast('Selecione a planta da rota.', 'error')
      return
    }

    if (setoresData.value.length === 0) {
      await carregarSetores(true)
    }

    const maquinas = maquinasAtivas.value
    const temCorteValido =
      maquinas.lectra ||
      maquinas.ponte ||
      maquinas.atom ||
      maquinas.balancim ||
      maquinas.cn ||
      maquinas.couro ||
      maquinas.laser
    if (!temCorteValido) {
      showToast(
        'Vincule ao menos uma peça a um sub-setor de corte válido antes de montar a rota.',
        'error',
      )
      return
    }

    const blocosFlutuantes = [
      ...zoneAntesApoio.value,
      ...zoneJuntoApoio.value,
      ...zoneEntreApoioCostura.value,
      ...zoneJuntoCostura.value,
      ...zoneEntreCosturaMontagem.value,
      ...zoneJuntoMontagem.value,
      ...zonePosMontagem.value,
    ]
    const nomesEsperados = [
      'Almoxarifado da Modelagem',
      'Navalha',
      ...(toggleSerigrafia.value ? ['Telas'] : []),
      ...(toggleCorteDublagem.value ? ['Corte Dublagem'] : []),
      ...(maquinas.ponte ? ['Corte Ponte'] : []),
      ...(maquinas.lectra ? ['Corte Lectra'] : []),
      ...(maquinas.atom ? ['Corte Atom'] : []),
      ...(maquinas.cn ? ['Corte CN'] : []),
      ...(maquinas.couro ? ['Corte Couro'] : []),
      ...(maquinas.laser ? ['Corte Laser'] : []),
      ...(maquinas.balancim ? ['Corte Balancim'] : []),
      ...(toggleSerigrafia.value ? ['Serigrafia'] : []),
      ...(toggleApoio.value ? ['Apoio'] : []),
      'Costura',
      'Montagem',
      'Laboratório',
      ...(toggleVulcanizado.value ? ['Vulcanizado'] : []),
      ...blocosFlutuantes.map((bloco) => MAP_BLOCK_TO_NOME[bloco.id] || bloco.label),
    ]
    const setoresAusentes = [...new Set(nomesEsperados.filter((nome) => !getId(nome)))]
    if (setoresAusentes.length > 0) {
      showToast(
        `A rota não foi salva. A planta selecionada não possui: ${setoresAusentes.join(', ')}.`,
        'error',
      )
      return
    }

    const rotaSalvar: RotaRascunhoEtapa[] = []
    let currentOrdem = 1

    const confOrdem = currentOrdem
    rotaSalvar.push({
      setorId: getId('Almoxarifado da Modelagem'),
      ordem: confOrdem,
      obrigatorio: true,
      tipoExecucao: 'PARALELO',
      bipagemApenasSaida: false,
    })
    rotaSalvar.push({
      setorId: getId('Navalha'),
      ordem: confOrdem,
      obrigatorio: true,
      tipoExecucao: 'PARALELO',
      bipagemApenasSaida: false,
    })
    if (toggleSerigrafia.value) {
      rotaSalvar.push({
        setorId: getId('Telas'),
        ordem: confOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    currentOrdem++

    if (toggleCorteDublagem.value) {
      rotaSalvar.push({
        setorId: getId('Corte Dublagem'),
        ordem: currentOrdem++,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
      })
    }

    const subsetoresOrdem = currentOrdem
    if (maquinas.ponte) {
      rotaSalvar.push({
        setorId: getId('Corte Ponte'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    if (maquinas.lectra) {
      rotaSalvar.push({
        setorId: getId('Corte Lectra'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    if (maquinas.atom) {
      rotaSalvar.push({
        setorId: getId('Corte Atom'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    if (maquinas.cn) {
      rotaSalvar.push({
        setorId: getId('Corte CN'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    if (maquinas.couro) {
      rotaSalvar.push({
        setorId: getId('Corte Couro'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    if (maquinas.laser) {
      rotaSalvar.push({
        setorId: getId('Corte Laser'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    if (maquinas.balancim) {
      rotaSalvar.push({
        setorId: getId('Corte Balancim'),
        ordem: subsetoresOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    currentOrdem++

    if (toggleSerigrafia.value) {
      rotaSalvar.push({
        setorId: getId('Serigrafia'),
        ordem: currentOrdem++,
        obrigatorio: false,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
      })
    }

    for (const block of zoneAntesApoio.value) {
      const sId = getId(MAP_BLOCK_TO_NOME[block.id])
      if (sId) {
        rotaSalvar.push({
          setorId: sId,
          ordem: currentOrdem++,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        })
      }
    }

    if (toggleApoio.value) {
      const apoioOrdem = currentOrdem
      rotaSalvar.push({
        setorId: getId('Apoio'),
        ordem: apoioOrdem,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: true,
      })
      for (const block of zoneJuntoApoio.value) {
        const sId = getId(MAP_BLOCK_TO_NOME[block.id])
        if (sId) {
          rotaSalvar.push({
            setorId: sId,
            ordem: apoioOrdem,
            obrigatorio: true,
            tipoExecucao: 'PARALELO',
            bipagemApenasSaida: false,
          })
        }
      }
      currentOrdem++
    }

    for (const block of zoneEntreApoioCostura.value) {
      const sId = getId(MAP_BLOCK_TO_NOME[block.id])
      if (sId) {
        rotaSalvar.push({
          setorId: sId,
          ordem: currentOrdem++,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        })
      }
    }

    const costuraOrdem = currentOrdem
    rotaSalvar.push({
      setorId: getId('Costura'),
      ordem: costuraOrdem,
      obrigatorio: true,
      tipoExecucao: 'SEQUENCIAL',
      bipagemApenasSaida: false,
    })
    for (const block of zoneJuntoCostura.value) {
      const sId = getId(MAP_BLOCK_TO_NOME[block.id])
      if (sId) {
        rotaSalvar.push({
          setorId: sId,
          ordem: costuraOrdem,
          obrigatorio: true,
          tipoExecucao: 'PARALELO',
          bipagemApenasSaida: false,
        })
      }
    }
    currentOrdem++

    for (const block of zoneEntreCosturaMontagem.value) {
      const sId = getId(MAP_BLOCK_TO_NOME[block.id])
      if (sId) {
        rotaSalvar.push({
          setorId: sId,
          ordem: currentOrdem++,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        })
      }
    }

    const montagemOrdem = currentOrdem
    rotaSalvar.push({
      setorId: getId('Montagem'),
      ordem: montagemOrdem,
      obrigatorio: true,
      tipoExecucao: 'SEQUENCIAL',
      bipagemApenasSaida: false,
    })
    for (const block of zoneJuntoMontagem.value) {
      const sId = getId(MAP_BLOCK_TO_NOME[block.id])
      if (sId) {
        rotaSalvar.push({
          setorId: sId,
          ordem: montagemOrdem,
          obrigatorio: true,
          tipoExecucao: 'PARALELO',
          bipagemApenasSaida: false,
        })
      }
    }
    if (toggleVulcanizado.value) {
      rotaSalvar.push({
        setorId: getId('Vulcanizado'),
        ordem: montagemOrdem,
        obrigatorio: false,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
    }
    currentOrdem++

    for (const block of zonePosMontagem.value) {
      const sId = getId(MAP_BLOCK_TO_NOME[block.id])
      if (sId) {
        rotaSalvar.push({
          setorId: sId,
          ordem: currentOrdem++,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        })
      }
    }

    rotaSalvar.push({
      setorId: getId('Laboratório'),
      ordem: currentOrdem,
      obrigatorio: true,
      tipoExecucao: 'SEQUENCIAL',
      bipagemApenasSaida: false,
    })

    if (rotaSalvar.some((etapa) => !etapa.setorId)) {
      showToast('A rota contém setores sem cadastro na planta selecionada.', 'error')
      return
    }

    const slasPorSetor: Record<string, number> = {}
    for (const r of rotaSalvar) {
      if (r.setorId) {
        slasPorSetor[r.setorId] = sectorSlaMap.value[r.setorId] ?? 120
      }
    }

    const payload: RotaSalvaPayload = { rota: rotaSalvar, slasPorSetor }
    if (props.isWizardMode && !modelId) {
      showToast('Rota pronta. Ela será persistida ao finalizar o novo teste.', 'success')
      markSaveSuccess()
      onRotaSalva(payload)
      return
    }

    try {
      const response = await api.put(`/rotas/${modelId}`, {
        plantaId,
        rota: rotaSalvar,
        slasPorSetor,
      })
      if (response.status === 200) {
        showToast(
          props.isWizardMode
            ? 'Rota salva. Finalizando a configuração da ordem...'
            : 'Rota de produção salva com sucesso.',
          'success',
        )
        markSaveSuccess()
        onRotaSalva(payload)
      } else {
        showToast('Falha ao salvar a rota de produção.', 'error')
      }
    } catch (err: any) {
      console.error(err)
      const errorMsg = err?.response?.data?.error || 'Erro ao conectar no servidor para salvar a rota.'
      showToast(errorMsg, 'error')
    }
  }

  async function carregarModelos() {
    if (props.isWizardMode || props.modeloId) return
    loadingModelos.value = true
    try {
      const response = await api.get('/rotas/modelos')
      modelos.value = response.data || []
    } catch (err) {
      console.error('[RouteBuilder] Falha ao carregar modelos:', err)
      showToast('Falha ao carregar lista de modelos.', 'error')
    } finally {
      loadingModelos.value = false
    }
  }

  async function carregarMaquinasDoModelo(modeloId: string) {
    if (props.autoEnableMaquinas) return
    maquinasDoModelo.value = null
    try {
      const { data } = await api.get(`/admin/modelos/${modeloId}`)
      const valores = (data.pecas || []).map((peca: any) =>
        String(peca.setorCorteOpcao?.valor || peca.setorCorteOpcao?.label || '')
          .trim()
          .toUpperCase(),
      )
      const usa = (termo: string) =>
        valores.some((valor: string) => valor === termo || valor.endsWith(`_${termo}`))
      maquinasDoModelo.value = {
        ponte: usa('PONTE'),
        lectra: usa('LECTRA'),
        atom: usa('ATOM'),
        balancim: usa('BALANCIM'),
        cn: usa('CN'),
        couro: usa('COURO'),
        laser: usa('LASER'),
      }
      toggleCorteAtom.value = maquinasDoModelo.value.atom
      toggleCorteBalancim.value = maquinasDoModelo.value.balancim
      toggleCorteCN.value = maquinasDoModelo.value.cn
      toggleCorteCouro.value = maquinasDoModelo.value.couro
      toggleCorteLaser.value = maquinasDoModelo.value.laser
    } catch (err) {
      console.error('[RouteBuilder] Falha ao carregar sub-setores das peças:', err)
      showToast('Não foi possível carregar os sub-setores vinculados às peças do modelo.', 'error')
    }
  }

  async function carregarRotaDoModelo(modeloId: string) {
    if (!modeloId || !plantaEfetivaId.value) return

    sectorSlaMap.value = {}
    sectorSlaConfigMap.value = {}
    clearZonesAndToggles()

    try {
      await carregarMaquinasDoModelo(modeloId)
      const response = await api.get(`/rotas/${modeloId}`, {
        params: { plantaId: plantaEfetivaId.value },
      })
      const rotaData = response.data?.rota || []

      for (const etapa of rotaData) {
        const slaAlvoMin = Number(etapa.slaAlvoMin)
        if (etapa.setorId && etapa.slaAlvoMin != null && Number.isFinite(slaAlvoMin)) {
          sectorSlaMap.value[etapa.setorId] = slaAlvoMin
        }
      }

      if (rotaData.length === 0) return

      const apoioItem = rotaData.find((r: any) => r.setorId === getId('Apoio'))
      const costuraItem = rotaData.find((r: any) => r.setorId === getId('Costura'))
      const montagemItem = rotaData.find((r: any) => r.setorId === getId('Montagem'))

      const apoioOrdem = apoioItem ? apoioItem.ordem : null
      const costuraOrdem = costuraItem ? costuraItem.ordem : 99
      const montagemOrdem = montagemItem ? montagemItem.ordem : 99

      if (rotaData.some((r: any) => r.setorId === getId('Corte Dublagem')))
        toggleCorteDublagem.value = true
      if (rotaData.some((r: any) => r.setorId === getId('Apoio'))) toggleApoio.value = true
      if (rotaData.some((r: any) => r.setorId === getId('Serigrafia'))) toggleSerigrafia.value = true
      if (rotaData.some((r: any) => r.setorId === getId('Vulcanizado')))
        toggleVulcanizado.value = true

      const flutuantesMapeados = createInitialFloatingBlocks().map((bloco) => ({
        ...bloco,
        sId: getId(MAP_BLOCK_TO_NOME[bloco.id]),
      }))

      for (const flut of flutuantesMapeados) {
        if (!flut.sId) continue

        const dbItem = rotaData.find((r: any) => r.setorId === flut.sId)
        if (!dbItem) continue

        const block: RouteBlock = {
          id: flut.id,
          label: flut.label,
          tipo: 'flutuante',
          icon: flut.icon,
          color: flut.color,
          description: flut.description,
        }

        if (apoioOrdem !== null && dbItem.ordem === apoioOrdem && dbItem.tipoExecucao === 'PARALELO') {
          zoneJuntoApoio.value.push(block)
        } else if (dbItem.ordem === costuraOrdem && dbItem.tipoExecucao === 'PARALELO') {
          zoneJuntoCostura.value.push(block)
        } else if (dbItem.ordem === montagemOrdem && dbItem.tipoExecucao === 'PARALELO') {
          zoneJuntoMontagem.value.push(block)
        } else if (apoioOrdem !== null && dbItem.ordem < apoioOrdem) {
          if (
            dbItem.setorId !== getId('Serigrafia') &&
            dbItem.setorId !== getId('Almoxarifado da Modelagem')
          ) {
            zoneAntesApoio.value.push(block)
          }
        } else if (apoioOrdem !== null && dbItem.ordem > apoioOrdem && dbItem.ordem < costuraOrdem) {
          zoneEntreApoioCostura.value.push(block)
        } else if (apoioOrdem === null && dbItem.ordem < costuraOrdem) {
          if (
            dbItem.setorId !== getId('Serigrafia') &&
            dbItem.setorId !== getId('Almoxarifado da Modelagem')
          ) {
            zoneEntreApoioCostura.value.push(block)
          }
        } else if (dbItem.ordem > costuraOrdem && dbItem.ordem < montagemOrdem) {
          zoneEntreCosturaMontagem.value.push(block)
        } else if (dbItem.ordem > montagemOrdem && dbItem.setorId !== getId('Laboratório')) {
          zonePosMontagem.value.push(block)
        }

        floatingAvailable.value = floatingAvailable.value.filter((f) => f.id !== flut.id)
      }
    } catch (err) {
      console.error('[RouteBuilder] Falha ao buscar rota do modelo:', err)
      showToast('Falha ao carregar rota salva deste modelo.', 'error')
    }
  }

  onMounted(async () => {
    await carregarSetores(true)
    if (!props.isWizardMode) void carregarModelos()
    if (props.modeloId) {
      void carregarRotaDoModelo(props.modeloId)
    }
  })

  onBeforeUnmount(() => {
    if (toastTimeout) clearTimeout(toastTimeout)
    if (saveSuccessTimeout) clearTimeout(saveSuccessTimeout)
  })

  watch(
    () => props.modeloId,
    (newId) => {
      if (newId) {
        void carregarRotaDoModelo(newId)
      }
    },
  )

  watch(
    () => props.plantaId,
    () => {
      if (activeModeloId.value && setoresData.value.length > 0) {
        void carregarRotaDoModelo(activeModeloId.value)
      }
    },
  )

  watch(
    () => props.autoEnableMaquinas,
    (val) => {
      if (val) {
        if (val.atom !== undefined) toggleCorteAtom.value = val.atom
        if (val.balancim !== undefined) toggleCorteBalancim.value = val.balancim
        if (val.cn !== undefined) toggleCorteCN.value = val.cn
        if (val.couro !== undefined) toggleCorteCouro.value = val.couro
        if (val.laser !== undefined) toggleCorteLaser.value = val.laser
      }
    },
    { immediate: true, deep: true },
  )

  watch(toggleApoio, (ativo) => {
    if (!ativo && zoneJuntoApoio.value.length > 0) {
      zoneEntreApoioCostura.value.push(...zoneJuntoApoio.value)
      zoneJuntoApoio.value = []
    }
  })

  watch(selectedModeloId, (newId) => {
    if (newId) {
      void carregarRotaDoModelo(newId)
    }
  })

  watch(selectedPlantaId, () => {
    if (!props.plantaId && selectedModeloId.value && setoresData.value.length > 0) {
      void carregarRotaDoModelo(selectedModeloId.value)
    }
  })

  return {
    podeSalvarRota,
    podeTrocarPlanta,
    plantas,
    selectedPlantaId,
    plantaEfetivaId,
    plantaSelecionadaNome,
    floatingAvailable,
    zoneAntesApoio,
    zoneJuntoApoio,
    zoneEntreApoioCostura,
    zoneJuntoCostura,
    zoneEntreCosturaMontagem,
    zoneJuntoMontagem,
    zonePosMontagem,
    toggleCorteDublagem,
    toggleApoio,
    toggleSerigrafia,
    toggleVulcanizado,
    toggleCorteCN,
    toggleCorteCouro,
    toggleCorteLaser,
    toggleCorteBalancim,
    fixedStartDescription,
    maquinasAtivas,
    selectedModeloId,
    modelos,
    loadingModelos,
    activeModeloId,
    isDragging,
    toastMsg,
    toastType,
    showToastBanner,
    saveSuccess,
    fullTimeline,
    getSlaConfigForBlock,
    updateSlaValor,
    updateSlaUnidade,
    aoAdicionarItem,
    removerSetor,
    resetarRota,
    resetDraft,
    salvarRota,
  }
}
