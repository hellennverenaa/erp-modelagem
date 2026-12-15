import { devError, devWarn } from '../utils/devLog'
import type { ModeloDetalhe, PecaModelo } from '../api/modelos.types'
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

export const CORTE_AUTOMATICO_SLA_KEY = 'CORTE_AUTOMATICO'
export const CONFERENCIA_INICIAL_SLA_KEY = 'CONFERENCIA_INICIAL'

export interface RotaSalvaPayload {
  rota: RotaRascunhoEtapa[]
  slasPorSetor: Record<string, number>
  slaCorteAutomaticoMin?: number | null
}

export interface MaquinaCorteAtivaItem {
  key: string
  tipoValor: string
  label: string
  setorId: string
  pecasCount: number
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

export const MAP_BLOCK_TO_TIPO: Record<string, string> = {
  'corte-dublagem': 'CORTE_DUBLAGEM',
  apoio: 'APOIO',
  costura: 'COSTURA',
  montagem: 'MONTAGEM',
  laboratorio: 'LABORATORIO',
  serigrafia: 'SERIGRAFIA',
  bordado: 'BORDADO',
  'costura-programada': 'COSTURA_PROGRAMADA',
  'pre-fabricado': 'PRE_FABRICADO',
  vulcanizado: 'VULCANIZADO',
  'corte-cn': 'CORTE_CN',
  'corte-couro': 'CORTE_COURO',
  'corte-laser': 'CORTE_LASER',
  'corte-balancim': 'CORTE_BALANCIM',
}

const CONFERENCIA_INICIAL_TIPOS = ['ALMOXARIFADO_MODELAGEM', 'NAVALHA'] as const
const TELAS_TIPO = 'TELAS'
const CORTE_CANONICAL_KEYS: Array<{
  key: keyof AutoEnableMaquinas
  tipoValor: string
  defaultLabel: string
}> = [
  { key: 'ponte', tipoValor: 'CORTE_PONTE', defaultLabel: 'Ponte' },
  { key: 'lectra', tipoValor: 'CORTE_LECTRA', defaultLabel: 'Lectra' },
  { key: 'atom', tipoValor: 'CORTE_ATOM', defaultLabel: 'Atom' },
  { key: 'laser', tipoValor: 'CORTE_LASER', defaultLabel: 'Laser' },
  { key: 'cn', tipoValor: 'CORTE_CN', defaultLabel: 'CN' },
  { key: 'couro', tipoValor: 'CORTE_COURO', defaultLabel: 'Couro' },
  { key: 'balancim', tipoValor: 'CORTE_BALANCIM', defaultLabel: 'Balancim' },
]

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function normalizeSlaMinutes(value: unknown, fallback = 120): number {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return Math.min(10080, Math.max(1, Math.round(fallback)))
  }
  return Math.min(10080, Math.max(1, Math.round(num)))
}

export function normalizeCutTypeCode(valor: string): string {
  const norm = valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
  return `CORTE_${norm.replace(/^CORTE_/, '')}`
}

function formatCutLabel(tipoValor: string, setorNome?: string): string {
  if (setorNome) {
    const stripped = setorNome.replace(/^Corte\s+/i, '').trim()
    if (stripped) return stripped
  }
  const raw = tipoValor.replace(/^CORTE_/, '').replace(/_/g, ' ').trim()
  if (raw === 'CN') return 'CN'
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()
}

export const fixedStart: RouteBlock = {
  id: 'conferencia-inicial',
  label: 'Conferência Inicial',
  tipo: 'fixo',
  icon: CheckCheck,
  color: '#475569',
  description: 'Almoxarifado · Navalha',
}

export const fixedMiddle: RouteBlock[] = [
  {
    id: 'corte-automatico',
    label: 'Corte Automático',
    tipo: 'fixo',
    icon: Scissors,
    color: '#475569',
    description: 'Máquinas de corte',
  },
  {
    id: 'costura',
    label: 'Costura',
    tipo: 'fixo',
    icon: Shirt,
    color: '#475569',
    description: 'Costura Principal',
  },
  {
    id: 'montagem',
    label: 'Montagem',
    tipo: 'fixo',
    icon: Layers,
    color: '#475569',
    description: 'Montagem Final do Produto',
  },
]

export const fixedEnd: RouteBlock = {
  id: 'laboratorio',
  label: 'Laboratório',
  tipo: 'fixo',
  icon: FlaskConical,
  color: '#475569',
  description: 'Inspeção Final + Veredito',
}

function createInitialFloatingBlocks(): RouteBlock[] {
  return [
    {
      id: 'costura-programada',
      label: 'Costura Programada',
      tipo: 'flutuante',
      icon: PrinterCheck,
      color: '#475569',
      description: 'Pode ser paralela ao Apoio ou adjacente à Costura',
    },
    {
      id: 'bordado',
      label: 'Bordado',
      tipo: 'flutuante',
      icon: Zap,
      color: '#475569',
      description: 'Posicione entre Apoio e Montagem',
    },
    {
      id: 'pre-fabricado',
      label: 'Pré-Fabricado',
      tipo: 'flutuante',
      icon: Package,
      color: '#475569',
      description: 'Antes, junto ou depois de Montagem',
    },
  ]
}

export function getBlockBg(block: RouteBlock): string {
  if (block.tipo === 'fixo') return '#ffffff'
  return '#f8fafc'
}

export function getBlockBorder(_block: RouteBlock): string {
  return '#e2e8f0'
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
      authStore.isAdminAutomacao.value ||
      (authStore.hasPermission('EDITAR_ROTA') &&
        (authStore.hasPermission('EDITAR_TELA_CONSTRUTOR_ROTA') ||
          (props.isWizardMode === true && authStore.hasPermission('CONFIGURAR_MODELO_ORDEM')))),
  )

  const setoresData = ref<any[]>([])
  const plantas = ref<any[]>([])
  const plantaEfetivaId = computed(() =>
    String(props.plantaId || authStore.plantaAtivaId.value || '').trim(),
  )
  const plantaSelecionadaNome = computed(
    () =>
      plantas.value.find((planta) => planta.id === plantaEfetivaId.value)?.nome ||
      authStore.user.value?.plantaNome ||
      'planta pendente',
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

  const toggleCorteCN = ref(false)
  const toggleCorteCouro = ref(false)
  const toggleCorteLaser = ref(false)
  const toggleCorteAtom = ref(false)
  const toggleCorteBalancim = ref(false)
  const pecasDoModelo = ref<Pick<PecaModelo, 'setorCorteOpcao'>[]>([])
  const slaCorteAutomaticoMin = ref<number | null>(null)
  const savingRota = ref(false)
  let rotaAbortController: AbortController | null = null
  const maquinasDoModelo = ref<{
    ponte: boolean
    lectra: boolean
    atom: boolean
    balancim: boolean
    cn: boolean
    couro: boolean
    laser: boolean
  } | null>(null)

  function getPlantSetores() {
    const targetPlantaId = plantaEfetivaId.value
    return setoresData.value.filter(
      (item) =>
        item.ativo !== false && (!targetPlantaId || item.plantaId === targetPlantaId),
    )
  }

  function getSetorByTipo(tipoValor: string, fallbackNome?: string) {
    const normalizedTipo = tipoValor.trim().toUpperCase()
    const plantSetores = getPlantSetores()
    const byTipo = plantSetores.find((item) => {
      const itemTipo = String(item.tipoOpcaoValor || item.tipo || '')
        .trim()
        .toUpperCase()
      return itemTipo === normalizedTipo
    })
    if (byTipo) return byTipo
    if (fallbackNome) {
      const normalizedNome = fallbackNome.trim().toLowerCase()
      return plantSetores.find((item) => item.nome.trim().toLowerCase() === normalizedNome)
    }
    return undefined
  }

  function getIdByTipo(tipoValor: string, fallbackNome?: string): string {
    const s = getSetorByTipo(tipoValor, fallbackNome)
    if (!s && fallbackNome) {
      devWarn(
        `[RouteBuilder] Setor '${fallbackNome}' (${tipoValor}) não encontrado no BD para a planta '${plantaEfetivaId.value}'.`,
      )
    }
    return s ? s.id : ''
  }

  function getConferenciaInicialSetores(includeTelas = toggleSerigrafia.value) {
    const tipos: string[] = [...CONFERENCIA_INICIAL_TIPOS]
    if (includeTelas) tipos.push(TELAS_TIPO)
    return tipos
      .map((tipo) =>
        getSetorByTipo(
          tipo,
          tipo === 'ALMOXARIFADO_MODELAGEM'
            ? 'Almoxarifado da Modelagem'
            : tipo === 'NAVALHA'
              ? 'Navalha'
              : 'Telas',
        ),
      )
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
  }

  const fixedStartDescription = computed(() => {
    const setoresConf = getConferenciaInicialSetores()
    if (setoresConf.length > 0) {
      return setoresConf.map((s) => s.nome).join(' · ')
    }
    return toggleSerigrafia.value ? 'Almoxarifado da Modelagem · Navalha · Telas' : 'Almoxarifado da Modelagem · Navalha'
  })

  const maquinasAtivasLista = computed<MaquinaCorteAtivaItem[]>(() => {
    const lista: MaquinaCorteAtivaItem[] = []
    const countsByTipo = new Map<string, number>()

    for (const peca of pecasDoModelo.value) {
      const rawValor = String(
        peca.setorCorteOpcao?.valor || peca.setorCorteOpcao?.label || '',
      ).trim()
      if (!rawValor) continue
      const tipoValor = normalizeCutTypeCode(rawValor)
      countsByTipo.set(tipoValor, (countsByTipo.get(tipoValor) ?? 0) + 1)
    }

    if (props.autoEnableMaquinas) {
      for (const item of CORTE_CANONICAL_KEYS) {
        const defaultActive = item.key === 'ponte' || item.key === 'lectra'
        const active = props.autoEnableMaquinas[item.key] ?? defaultActive
        if (!active) continue
        const setor = getSetorByTipo(item.tipoValor, `Corte ${item.defaultLabel}`)
        lista.push({
          key: String(item.key),
          tipoValor: item.tipoValor,
          label: formatCutLabel(item.tipoValor, setor?.nome),
          setorId: setor?.id || '',
          pecasCount: countsByTipo.get(item.tipoValor) ?? 0,
        })
      }
      return lista
    }

    if (countsByTipo.size > 0) {
      const canonicalOrder = new Map<string, number>(
        CORTE_CANONICAL_KEYS.map((c, idx) => [c.tipoValor, idx]),
      )
      const tiposOrdenados = [...countsByTipo.keys()].sort((a, b) => {
        const ordA = canonicalOrder.get(a) ?? 999
        const ordB = canonicalOrder.get(b) ?? 999
        if (ordA !== ordB) return ordA - ordB
        return a.localeCompare(b)
      })
      for (const tipoValor of tiposOrdenados) {
        const setor = getSetorByTipo(tipoValor, `Corte ${formatCutLabel(tipoValor)}`)
        lista.push({
          key: tipoValor.replace(/^CORTE_/, '').toLowerCase(),
          tipoValor,
          label: formatCutLabel(tipoValor, setor?.nome),
          setorId: setor?.id || '',
          pecasCount: countsByTipo.get(tipoValor) ?? 0,
        })
      }
      return lista
    }

    if (maquinasDoModelo.value) {
      for (const item of CORTE_CANONICAL_KEYS) {
        if (!maquinasDoModelo.value[item.key]) continue
        const setor = getSetorByTipo(item.tipoValor, `Corte ${item.defaultLabel}`)
        lista.push({
          key: String(item.key),
          tipoValor: item.tipoValor,
          label: formatCutLabel(item.tipoValor, setor?.nome),
          setorId: setor?.id || '',
          pecasCount: 0,
        })
      }
      return lista
    }

    return lista
  })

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
    const activeTypes = new Set(maquinasAtivasLista.value.map((m) => m.tipoValor))
    if (activeTypes.size > 0 || pecasDoModelo.value.length > 0) {
      return {
        ponte: activeTypes.has('CORTE_PONTE'),
        lectra: activeTypes.has('CORTE_LECTRA'),
        atom: activeTypes.has('CORTE_ATOM'),
        balancim: activeTypes.has('CORTE_BALANCIM'),
        cn: activeTypes.has('CORTE_CN'),
        couro: activeTypes.has('CORTE_COURO'),
        laser: activeTypes.has('CORTE_LASER'),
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
  const activeModeloId = computed(() => String(props.modeloId || selectedModeloId.value || '').trim())
  const modeloSelecionado = computed(
    () => modelos.value.find((m) => m.id === activeModeloId.value) || null,
  )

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
    } catch (err) {
      devError('[RouteBuilder] Erro ao carregar setores:', err)
    }
  }

  function getId(nome: string): string {
    const targetPlantaId = plantaEfetivaId.value
    const normalizedNome = nome.trim().toLowerCase()
    const s = setoresData.value.find(
      (item) =>
        item.ativo !== false &&
        item.nome.trim().toLowerCase() === normalizedNome &&
        (!targetPlantaId || item.plantaId === targetPlantaId),
    )
    if (!s) {
      devWarn(
        `[RouteBuilder] Setor '${nome}' não encontrado no BD para a planta '${targetPlantaId}'.`,
      )
    }
    return s ? s.id : ''
  }

  function getSetorIdForBlock(block: RouteBlock | string): string {
    if (!block) return ''
    if (typeof block === 'string') {
      const normalized = block.trim().toLowerCase()
      if (normalized === 'conferencia-inicial' || normalized === 'conferência inicial') {
        return CONFERENCIA_INICIAL_SLA_KEY
      }
      if (normalized === 'corte-automatico' || normalized === 'corte automático') {
        return CORTE_AUTOMATICO_SLA_KEY
      }
      if (MAP_BLOCK_TO_TIPO[block]) {
        return getIdByTipo(MAP_BLOCK_TO_TIPO[block], MAP_BLOCK_TO_NOME[block] || block)
      }
      const entryByNome = Object.entries(MAP_BLOCK_TO_NOME).find(
        ([, nome]) => nome.trim().toLowerCase() === normalized,
      )
      if (entryByNome && MAP_BLOCK_TO_TIPO[entryByNome[0]]) {
        return getIdByTipo(MAP_BLOCK_TO_TIPO[entryByNome[0]], entryByNome[1])
      }
      return getId(block)
    }
    if (block.id === 'conferencia-inicial') return CONFERENCIA_INICIAL_SLA_KEY
    if (block.id === 'corte-automatico') return CORTE_AUTOMATICO_SLA_KEY
    if (block.id && MAP_BLOCK_TO_TIPO[block.id]) {
      return getIdByTipo(MAP_BLOCK_TO_TIPO[block.id], MAP_BLOCK_TO_NOME[block.id] || block.label)
    }
    if (block.id && MAP_BLOCK_TO_NOME[block.id]) {
      return getId(MAP_BLOCK_TO_NOME[block.id])
    }
    return getId(block.label || block.id)
  }

  function calculateMinutes(valor: number, unidade: SlaUnit): number {
    const v = Math.max(1, Math.round(Number(valor) || 1))
    const raw = unidade === 'd' ? v * 1440 : unidade === 'h' ? v * 60 : v
    return normalizeSlaMinutes(raw)
  }

  function minutesToSlaConfig(rawMin: number): SlaConfig {
    const safeMin = normalizeSlaMinutes(rawMin, 60)
    if (safeMin % 1440 === 0 && safeMin >= 1440) {
      return { valor: safeMin / 1440, unidade: 'd' }
    }
    if (safeMin % 60 === 0 && safeMin >= 60) {
      return { valor: safeMin / 60, unidade: 'h' }
    }
    return { valor: safeMin, unidade: 'min' }
  }

  function resolveConferenciaInicialSlaMin(): number {
    const explicit = sectorSlaMap.value[CONFERENCIA_INICIAL_SLA_KEY]
    if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) {
      return normalizeSlaMinutes(explicit)
    }
    const setoresConf = getConferenciaInicialSetores(true)
    for (const setor of setoresConf) {
      const fromMap = sectorSlaMap.value[setor.id]
      if (typeof fromMap === 'number' && Number.isFinite(fromMap) && fromMap > 0) {
        return normalizeSlaMinutes(fromMap)
      }
    }
    for (const setor of setoresConf) {
      const fromDb = Number(setor.slaPadraoMin)
      if (Number.isFinite(fromDb) && fromDb > 0) {
        return normalizeSlaMinutes(fromDb)
      }
    }
    return 120
  }

  function resolveCorteAutomaticoSlaMin(): number {
    if (
      typeof slaCorteAutomaticoMin.value === 'number' &&
      Number.isFinite(slaCorteAutomaticoMin.value) &&
      slaCorteAutomaticoMin.value > 0
    ) {
      return normalizeSlaMinutes(slaCorteAutomaticoMin.value)
    }
    const fromKey = sectorSlaMap.value[CORTE_AUTOMATICO_SLA_KEY]
    if (typeof fromKey === 'number' && Number.isFinite(fromKey) && fromKey > 0) {
      return normalizeSlaMinutes(fromKey)
    }
    for (const machine of maquinasAtivasLista.value) {
      if (!machine.setorId) continue
      const fromMap = sectorSlaMap.value[machine.setorId]
      if (typeof fromMap === 'number' && Number.isFinite(fromMap) && fromMap > 0) {
        return normalizeSlaMinutes(fromMap)
      }
    }
    for (const machine of maquinasAtivasLista.value) {
      if (!machine.setorId) continue
      const setorDb = setoresData.value.find((item) => item.id === machine.setorId)
      const fromDb = Number(setorDb?.slaPadraoMin)
      if (Number.isFinite(fromDb) && fromDb > 0) {
        return normalizeSlaMinutes(fromDb)
      }
    }
    const anyCutSetor = getPlantSetores().find((item) => {
      const tipo = String(item.tipoOpcaoValor || item.tipo || '').trim().toUpperCase()
      return tipo.startsWith('CORTE_') && tipo !== 'CORTE_DUBLAGEM'
    })
    const fromAnyCutDb = Number(anyCutSetor?.slaPadraoMin)
    if (Number.isFinite(fromAnyCutDb) && fromAnyCutDb > 0) {
      return normalizeSlaMinutes(fromAnyCutDb)
    }
    return 120
  }

  function syncBlockSlaMinutes(sId: string, mins: number) {
    if (!sId) return
    sectorSlaMap.value[sId] = mins
    if (sId === CONFERENCIA_INICIAL_SLA_KEY) {
      for (const setor of getConferenciaInicialSetores(true)) {
        sectorSlaMap.value[setor.id] = mins
      }
    } else if (sId === CORTE_AUTOMATICO_SLA_KEY) {
      slaCorteAutomaticoMin.value = mins
      for (const machine of maquinasAtivasLista.value) {
        if (machine.setorId) {
          sectorSlaMap.value[machine.setorId] = mins
        }
      }
    }
  }

  function getSlaConfigForBlock(block: RouteBlock | string): SlaConfig {
    const sId = getSetorIdForBlock(block)
    if (!sId) {
      return minutesToSlaConfig(120)
    }
    if (!sectorSlaConfigMap.value[sId]) {
      let rawMin: number
      if (sId === CONFERENCIA_INICIAL_SLA_KEY) {
        rawMin = resolveConferenciaInicialSlaMin()
      } else if (sId === CORTE_AUTOMATICO_SLA_KEY) {
        rawMin = resolveCorteAutomaticoSlaMin()
      } else {
        const fromSaved = sectorSlaMap.value[sId]
        const setorPadrao = Number(setoresData.value.find((item) => item.id === sId)?.slaPadraoMin)
        rawMin =
          typeof fromSaved === 'number' && Number.isFinite(fromSaved) && fromSaved > 0
            ? fromSaved
            : Number.isFinite(setorPadrao) && setorPadrao > 0
              ? setorPadrao
              : 120
      }
      sectorSlaConfigMap.value[sId] = minutesToSlaConfig(rawMin)
    }
    return sectorSlaConfigMap.value[sId]
  }

  function updateSlaValor(block: RouteBlock | string, val: number) {
    const sId = getSetorIdForBlock(block)
    if (!sId) return
    const cfg = getSlaConfigForBlock(block)
    cfg.valor = Math.max(1, Number(val) || 1)
    syncBlockSlaMinutes(sId, calculateMinutes(cfg.valor, cfg.unidade))
  }

  function updateSlaUnidade(block: RouteBlock | string, unit: SlaUnit) {
    if (unit !== 'min' && unit !== 'h' && unit !== 'd') return
    const sId = getSetorIdForBlock(block)
    if (!sId) return
    const cfg = getSlaConfigForBlock(block)
    cfg.unidade = unit
    syncBlockSlaMinutes(sId, calculateMinutes(cfg.valor, cfg.unidade))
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
    if (notify && !podeSalvarRota.value) {
      showToast('Seu perfil não pode redefinir rotas de produção.', 'error')
      return
    }
    clearZonesAndToggles()
    if (notify) showToast('Rota redefinida para o layout padrão.', 'success')
  }

  function resetDraft() {
    resetarRota(false)
    sectorSlaMap.value = {}
    sectorSlaConfigMap.value = {}
    slaCorteAutomaticoMin.value = null
    pecasDoModelo.value = []
    maquinasDoModelo.value = null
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
    if (savingRota.value) return
    if (!podeSalvarRota.value) {
      showToast('Seu perfil não pode editar rotas de produção.', 'error')
      return
    }

    const modelId = activeModeloId.value
    if (!props.isWizardMode && !modelId) {
      showToast('Por favor, selecione um modelo para salvar.', 'error')
      return
    }
    if (modelId && !UUID_REGEX.test(modelId)) {
      showToast('Modelo selecionado inválido.', 'error')
      return
    }
    const plantaId = plantaEfetivaId.value
    if (!plantaId) {
      showToast('Nenhuma unidade ativa na sessão. Selecione uma unidade na barra lateral.', 'error')
      return
    }
    if (!UUID_REGEX.test(plantaId)) {
      showToast('Unidade (planta) inválida. Selecione uma planta válida antes de salvar.', 'error')
      return
    }

    savingRota.value = true
    try {
      if (setoresData.value.length === 0) {
        await carregarSetores(true)
      }

      const maquinasList = maquinasAtivasLista.value
      const maquinas = maquinasAtivas.value
      const temCorteValido =
        maquinasList.length > 0 ||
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

      const almoxId = getIdByTipo('ALMOXARIFADO_MODELAGEM', 'Almoxarifado da Modelagem')
      const navalhaId = getIdByTipo('NAVALHA', 'Navalha')
      const telasId = toggleSerigrafia.value ? getIdByTipo('TELAS', 'Telas') : ''
      const dublagemId = toggleCorteDublagem.value ? getIdByTipo('CORTE_DUBLAGEM', 'Corte Dublagem') : ''
      const serigrafiaId = toggleSerigrafia.value ? getIdByTipo('SERIGRAFIA', 'Serigrafia') : ''
      const apoioId = toggleApoio.value ? getIdByTipo('APOIO', 'Apoio') : ''
      const costuraId = getIdByTipo('COSTURA', 'Costura')
      const montagemId = getIdByTipo('MONTAGEM', 'Montagem')
      const vulcanizadoId = toggleVulcanizado.value ? getIdByTipo('VULCANIZADO', 'Vulcanizado') : ''
      const laboratorioId = getIdByTipo('LABORATORIO', 'Laboratório')

      const blocosFlutuantes = [
        ...zoneAntesApoio.value,
        ...zoneJuntoApoio.value,
        ...zoneEntreApoioCostura.value,
        ...zoneJuntoCostura.value,
        ...zoneEntreCosturaMontagem.value,
        ...zoneJuntoMontagem.value,
        ...zonePosMontagem.value,
      ]

      const setoresAusentes: string[] = []
      if (!almoxId) setoresAusentes.push('Almoxarifado da Modelagem')
      if (!navalhaId) setoresAusentes.push('Navalha')
      if (toggleSerigrafia.value && !telasId) setoresAusentes.push('Telas')
      if (toggleCorteDublagem.value && !dublagemId) setoresAusentes.push('Corte Dublagem')
      for (const machine of maquinasList) {
        if (!machine.setorId) {
          setoresAusentes.push(`Corte ${machine.label}`)
        }
      }
      if (toggleSerigrafia.value && !serigrafiaId) setoresAusentes.push('Serigrafia')
      if (toggleApoio.value && !apoioId) setoresAusentes.push('Apoio')
      if (!costuraId) setoresAusentes.push('Costura')
      if (!montagemId) setoresAusentes.push('Montagem')
      if (!laboratorioId) setoresAusentes.push('Laboratório')
      if (toggleVulcanizado.value && !vulcanizadoId) setoresAusentes.push('Vulcanizado')
      for (const bloco of blocosFlutuantes) {
        if (!getSetorIdForBlock(bloco)) {
          setoresAusentes.push(MAP_BLOCK_TO_NOME[bloco.id] || bloco.label)
        }
      }

      if (setoresAusentes.length > 0) {
        showToast(
          `A rota não foi salva. A planta selecionada não possui: ${[...new Set(setoresAusentes)].join(', ')}.`,
          'error',
        )
        return
      }

      const rotaSalvar: RotaRascunhoEtapa[] = []
      let currentOrdem = 1

      const confOrdem = currentOrdem
      rotaSalvar.push({
        setorId: almoxId,
        ordem: confOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
      rotaSalvar.push({
        setorId: navalhaId,
        ordem: confOrdem,
        obrigatorio: true,
        tipoExecucao: 'PARALELO',
        bipagemApenasSaida: false,
      })
      if (toggleSerigrafia.value) {
        rotaSalvar.push({
          setorId: telasId,
          ordem: confOrdem,
          obrigatorio: true,
          tipoExecucao: 'PARALELO',
          bipagemApenasSaida: false,
        })
      }
      currentOrdem++

      if (toggleCorteDublagem.value) {
        rotaSalvar.push({
          setorId: dublagemId,
          ordem: currentOrdem++,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        })
      }

      const subsetoresOrdem = currentOrdem
      const cutSetorIdsSet = new Set<string>()
      for (const machine of maquinasList) {
        if (machine.setorId && !cutSetorIdsSet.has(machine.setorId)) {
          cutSetorIdsSet.add(machine.setorId)
          rotaSalvar.push({
            setorId: machine.setorId,
            ordem: subsetoresOrdem,
            obrigatorio: true,
            tipoExecucao: 'PARALELO',
            bipagemApenasSaida: false,
          })
        }
      }
      currentOrdem++

      if (toggleSerigrafia.value) {
        rotaSalvar.push({
          setorId: serigrafiaId,
          ordem: currentOrdem++,
          obrigatorio: false,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: false,
        })
      }

      for (const block of zoneAntesApoio.value) {
        const sId = getSetorIdForBlock(block)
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
          setorId: apoioId,
          ordem: apoioOrdem,
          obrigatorio: true,
          tipoExecucao: 'SEQUENCIAL',
          bipagemApenasSaida: true,
        })
        for (const block of zoneJuntoApoio.value) {
          const sId = getSetorIdForBlock(block)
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
        const sId = getSetorIdForBlock(block)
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
        setorId: costuraId,
        ordem: costuraOrdem,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
      })
      for (const block of zoneJuntoCostura.value) {
        const sId = getSetorIdForBlock(block)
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
        const sId = getSetorIdForBlock(block)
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
        setorId: montagemId,
        ordem: montagemOrdem,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
      })
      for (const block of zoneJuntoMontagem.value) {
        const sId = getSetorIdForBlock(block)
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
          setorId: vulcanizadoId,
          ordem: montagemOrdem,
          obrigatorio: false,
          tipoExecucao: 'PARALELO',
          bipagemApenasSaida: false,
        })
      }
      currentOrdem++

      for (const block of zonePosMontagem.value) {
        const sId = getSetorIdForBlock(block)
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
        setorId: laboratorioId,
        ordem: currentOrdem,
        obrigatorio: true,
        tipoExecucao: 'SEQUENCIAL',
        bipagemApenasSaida: false,
      })

      if (rotaSalvar.some((etapa) => !etapa.setorId || !UUID_REGEX.test(etapa.setorId))) {
        showToast('A rota contém setores sem cadastro válido na planta selecionada.', 'error')
        return
      }

      const rotaSanitizada: RotaRascunhoEtapa[] = rotaSalvar.map((etapa) => ({
        setorId: String(etapa.setorId).trim(),
        ordem: Math.max(1, Math.round(Number(etapa.ordem) || 1)),
        obrigatorio: Boolean(etapa.obrigatorio),
        tipoExecucao: etapa.tipoExecucao === 'PARALELO' ? 'PARALELO' : 'SEQUENCIAL',
        bipagemApenasSaida: Boolean(etapa.bipagemApenasSaida),
      }))

      const confSetorIds = new Set(getConferenciaInicialSetores(true).map((s) => s.id))
      const confSlaMin = normalizeSlaMinutes(resolveConferenciaInicialSlaMin())
      const corteSlaMin = normalizeSlaMinutes(resolveCorteAutomaticoSlaMin())

      const slasPorSetor: Record<string, number> = {}
      for (const r of rotaSanitizada) {
        if (!r.setorId) continue
        if (confSetorIds.has(r.setorId)) {
          slasPorSetor[r.setorId] = confSlaMin
        } else if (cutSetorIdsSet.has(r.setorId)) {
          slasPorSetor[r.setorId] = corteSlaMin
        } else {
          const setorDb = setoresData.value.find((item) => item.id === r.setorId)
          slasPorSetor[r.setorId] = normalizeSlaMinutes(
            sectorSlaMap.value[r.setorId] ?? setorDb?.slaPadraoMin ?? 120,
          )
        }
      }
      slasPorSetor[CORTE_AUTOMATICO_SLA_KEY] = corteSlaMin

      const payload: RotaSalvaPayload = {
        rota: rotaSanitizada,
        slasPorSetor,
        slaCorteAutomaticoMin: corteSlaMin,
      }
      if (props.isWizardMode && !modelId) {
        showToast('Rota pronta. Ela será persistida ao finalizar o novo teste.', 'success')
        markSaveSuccess()
        onRotaSalva(payload)
        return
      }

      const response = await api.put(`/rotas/${modelId}`, {
        plantaId,
        rota: rotaSanitizada,
        slasPorSetor,
      })
      if (response.status === 200) {
        const slasSalvos: Record<string, number> = { ...slasPorSetor }
        if (response.data?.slasPorSetor && typeof response.data.slasPorSetor === 'object') {
          for (const [key, val] of Object.entries(response.data.slasPorSetor)) {
            const num = Number(val)
            if (Number.isFinite(num) && num > 0) {
              slasSalvos[key] = normalizeSlaMinutes(num)
            }
          }
        }
        if (Array.isArray(response.data?.rota)) {
          for (const etapa of response.data.rota) {
            const num = Number(etapa?.slaAlvoMin)
            if (etapa?.setorId && Number.isFinite(num) && num > 0) {
              slasSalvos[etapa.setorId] = normalizeSlaMinutes(num)
            }
          }
        }
        const corteSlaRetornado = Number(response.data?.slaCorteAutomaticoMin)
        if (Number.isFinite(corteSlaRetornado) && corteSlaRetornado > 0) {
          const corteNormalizado = normalizeSlaMinutes(corteSlaRetornado)
          slasSalvos[CORTE_AUTOMATICO_SLA_KEY] = corteNormalizado
          slaCorteAutomaticoMin.value = corteNormalizado
        } else {
          slaCorteAutomaticoMin.value = slasSalvos[CORTE_AUTOMATICO_SLA_KEY] ?? corteSlaMin
        }

        for (const [key, val] of Object.entries(slasSalvos)) {
          sectorSlaMap.value[key] = normalizeSlaMinutes(val)
        }
        const firstConfSalvo = [...confSetorIds].find(
          (id) => typeof slasSalvos[id] === 'number' && slasSalvos[id] > 0,
        )
        if (firstConfSalvo) {
          sectorSlaMap.value[CONFERENCIA_INICIAL_SLA_KEY] = slasSalvos[firstConfSalvo]
        }

        for (const [key, cfg] of Object.entries(sectorSlaConfigMap.value)) {
          const savedMin = sectorSlaMap.value[key]
          if (typeof savedMin === 'number' && Number.isFinite(savedMin) && savedMin > 0) {
            if (calculateMinutes(cfg.valor, cfg.unidade) !== savedMin) {
              sectorSlaConfigMap.value[key] = minutesToSlaConfig(savedMin)
            }
          }
        }

        showToast(
          props.isWizardMode
            ? 'Rota salva. Finalizando a configuração da ordem...'
            : 'Rota de produção salva com sucesso.',
          'success',
        )
        markSaveSuccess()
        onRotaSalva({
          rota: rotaSanitizada,
          slasPorSetor: slasSalvos,
          slaCorteAutomaticoMin: slaCorteAutomaticoMin.value,
        })
      } else {
        showToast('Falha ao salvar a rota de produção.', 'error')
      }
    } catch (err: any) {
      devError(err)
      const data = err?.response?.data
      const detalhesList = Array.isArray(data?.detalhes)
        ? data.detalhes
            .map((d: any) => (d?.campo && d?.mensagem ? `${d.campo}: ${d.mensagem}` : d?.mensagem))
            .filter(Boolean)
        : []
      const baseMsg = data?.error || 'Erro ao conectar no servidor para salvar a rota.'
      const errorMsg =
        detalhesList.length > 0 ? `${baseMsg} (${detalhesList.join('; ')})` : baseMsg
      showToast(errorMsg, 'error')
    } finally {
      savingRota.value = false
    }
  }

  async function carregarModelos() {
    if (props.isWizardMode || props.modeloId) return
    loadingModelos.value = true
    try {
      const response = await api.get('/rotas/modelos')
      modelos.value = response.data || []
    } catch (err) {
      devError('[RouteBuilder] Falha ao carregar modelos:', err)
      showToast('Falha ao carregar lista de modelos.', 'error')
    } finally {
      loadingModelos.value = false
    }
  }

  function applyPecasToState(pecasList: Pick<PecaModelo, 'setorCorteOpcao'>[]) {
    pecasDoModelo.value = pecasList
    const valores = pecasList.map((peca) =>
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
  }

  async function carregarMaquinasDoModelo(modeloId: string) {
    if (props.autoEnableMaquinas) return
    maquinasDoModelo.value = null
    pecasDoModelo.value = []
    try {
      const { data } = await api.get<ModeloDetalhe>(`/admin/modelos/${modeloId}`)
      applyPecasToState(Array.isArray(data?.pecas) ? data.pecas : [])
    } catch (err) {
      devError('[RouteBuilder] Falha ao carregar sub-setores das peças:', err)
      showToast('Não foi possível carregar os sub-setores vinculados às peças do modelo.', 'error')
    }
  }

  async function carregarRotaDoModelo(modeloId: string) {
    if (!modeloId || !plantaEfetivaId.value) return

    rotaAbortController?.abort()
    const controller = new AbortController()
    rotaAbortController = controller

    sectorSlaMap.value = {}
    sectorSlaConfigMap.value = {}
    slaCorteAutomaticoMin.value = null
    pecasDoModelo.value = []
    maquinasDoModelo.value = null
    clearZonesAndToggles()

    try {
      const response = await api.get(`/rotas/${modeloId}`, {
        params: { plantaId: plantaEfetivaId.value },
        signal: controller.signal,
      })

      if (Array.isArray(response.data?.setores) && response.data.setores.length > 0) {
        const plantId = plantaEfetivaId.value
        const outrosSetores = setoresData.value.filter((s) => s.plantaId !== plantId)
        setoresData.value = [...outrosSetores, ...response.data.setores]
      }

      if (Array.isArray(response.data?.pecas)) {
        applyPecasToState(response.data.pecas)
      } else {
        await carregarMaquinasDoModelo(modeloId)
      }

      const slasPorSetorResp = response.data?.slasPorSetor
      if (slasPorSetorResp && typeof slasPorSetorResp === 'object') {
        for (const [key, val] of Object.entries(slasPorSetorResp)) {
          const num = Number(val)
          if (Number.isFinite(num) && num > 0) {
            sectorSlaMap.value[key] = num
          }
        }
      }

      const rotaData = Array.isArray(response.data?.rota) ? response.data.rota : []
      for (const etapa of rotaData) {
        const slaAlvoMin = Number(etapa.slaAlvoMin)
        if (etapa.setorId && etapa.slaAlvoMin != null && Number.isFinite(slaAlvoMin) && slaAlvoMin > 0) {
          sectorSlaMap.value[etapa.setorId] = slaAlvoMin
        }
      }

      const corteSlaFromResp = Number(
        response.data?.slaCorteAutomaticoMin ?? slasPorSetorResp?.[CORTE_AUTOMATICO_SLA_KEY],
      )
      if (Number.isFinite(corteSlaFromResp) && corteSlaFromResp > 0) {
        slaCorteAutomaticoMin.value = corteSlaFromResp
        sectorSlaMap.value[CORTE_AUTOMATICO_SLA_KEY] = corteSlaFromResp
      } else {
        const cutSetorIds = new Set(maquinasAtivasLista.value.map((m) => m.setorId).filter(Boolean))
        const firstCutEtapa = rotaData.find((r: any) => cutSetorIds.has(r.setorId) && Number(r.slaAlvoMin) > 0)
        if (firstCutEtapa) {
          slaCorteAutomaticoMin.value = Number(firstCutEtapa.slaAlvoMin)
          sectorSlaMap.value[CORTE_AUTOMATICO_SLA_KEY] = slaCorteAutomaticoMin.value
        }
      }

      const confSetoresIds = new Set(getConferenciaInicialSetores(true).map((s) => s.id))
      const firstConfEtapa = rotaData.find((r: any) => confSetoresIds.has(r.setorId) && Number(r.slaAlvoMin) > 0)
      if (firstConfEtapa) {
        sectorSlaMap.value[CONFERENCIA_INICIAL_SLA_KEY] = Number(firstConfEtapa.slaAlvoMin)
      } else {
        const confFromSlas = [...confSetoresIds]
          .map((id) => Number(slasPorSetorResp?.[id]))
          .find((val) => Number.isFinite(val) && val > 0)
        if (confFromSlas) {
          sectorSlaMap.value[CONFERENCIA_INICIAL_SLA_KEY] = confFromSlas
        }
      }

      // Limpa cache de exibição para recalcular a partir dos SLAs reais carregados do banco
      sectorSlaConfigMap.value = {}

      if (rotaData.length === 0) return

      const apoioId = getIdByTipo('APOIO', 'Apoio')
      const costuraId = getIdByTipo('COSTURA', 'Costura')
      const montagemId = getIdByTipo('MONTAGEM', 'Montagem')
      const dublagemId = getIdByTipo('CORTE_DUBLAGEM', 'Corte Dublagem')
      const serigrafiaId = getIdByTipo('SERIGRAFIA', 'Serigrafia')
      const vulcanizadoId = getIdByTipo('VULCANIZADO', 'Vulcanizado')
      const almoxId = getIdByTipo('ALMOXARIFADO_MODELAGEM', 'Almoxarifado da Modelagem')
      const laboratorioId = getIdByTipo('LABORATORIO', 'Laboratório')

      const apoioItem = apoioId ? rotaData.find((r: any) => r.setorId === apoioId) : undefined
      const costuraItem = costuraId ? rotaData.find((r: any) => r.setorId === costuraId) : undefined
      const montagemItem = montagemId ? rotaData.find((r: any) => r.setorId === montagemId) : undefined

      const apoioOrdem = apoioItem ? apoioItem.ordem : null
      const costuraOrdem = costuraItem ? costuraItem.ordem : 99
      const montagemOrdem = montagemItem ? montagemItem.ordem : 99

      if (dublagemId && rotaData.some((r: any) => r.setorId === dublagemId)) {
        toggleCorteDublagem.value = true
      }
      if (apoioId && rotaData.some((r: any) => r.setorId === apoioId)) {
        toggleApoio.value = true
      }
      if (serigrafiaId && rotaData.some((r: any) => r.setorId === serigrafiaId)) {
        toggleSerigrafia.value = true
      }
      if (vulcanizadoId && rotaData.some((r: any) => r.setorId === vulcanizadoId)) {
        toggleVulcanizado.value = true
      }

      const flutuantesMapeados = createInitialFloatingBlocks().map((bloco) => ({
        ...bloco,
        sId: getIdByTipo(MAP_BLOCK_TO_TIPO[bloco.id], MAP_BLOCK_TO_NOME[bloco.id]),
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
          if (dbItem.setorId !== serigrafiaId && dbItem.setorId !== almoxId) {
            zoneAntesApoio.value.push(block)
          }
        } else if (apoioOrdem !== null && dbItem.ordem > apoioOrdem && dbItem.ordem < costuraOrdem) {
          zoneEntreApoioCostura.value.push(block)
        } else if (apoioOrdem === null && dbItem.ordem < costuraOrdem) {
          if (dbItem.setorId !== serigrafiaId && dbItem.setorId !== almoxId) {
            zoneEntreApoioCostura.value.push(block)
          }
        } else if (dbItem.ordem > costuraOrdem && dbItem.ordem < montagemOrdem) {
          zoneEntreCosturaMontagem.value.push(block)
        } else if (dbItem.ordem > montagemOrdem && dbItem.setorId !== laboratorioId) {
          zonePosMontagem.value.push(block)
        }

        floatingAvailable.value = floatingAvailable.value.filter((f) => f.id !== flut.id)
      }
    } catch (err: any) {
      if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
        return
      }
      devError('[RouteBuilder] Falha ao buscar rota do modelo:', err)
      showToast('Falha ao carregar rota salva deste modelo.', 'error')
    }
  }

  async function handlePlantaChanged() {
    await carregarSetores(true)
    if (!props.isWizardMode) {
      selectedModeloId.value = ''
      clearZonesAndToggles()
      pecasDoModelo.value = []
      maquinasDoModelo.value = null
      sectorSlaMap.value = {}
      sectorSlaConfigMap.value = {}
      slaCorteAutomaticoMin.value = null
      await carregarModelos()
    }
    if (props.modeloId) {
      void carregarRotaDoModelo(props.modeloId)
    }
  }

  onMounted(async () => {
    if (typeof window !== 'undefined') {
      window.addEventListener('erp:planta-changed', handlePlantaChanged)
    }
    await carregarSetores()
    if (!props.isWizardMode) void carregarModelos()
    if (props.modeloId) {
      void carregarRotaDoModelo(props.modeloId)
    }
  })

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('erp:planta-changed', handlePlantaChanged)
    }
    rotaAbortController?.abort()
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

  watch(plantaEfetivaId, () => {
    if (activeModeloId.value && setoresData.value.length > 0) {
      void carregarRotaDoModelo(activeModeloId.value)
    }
  })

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
    } else {
      rotaAbortController?.abort()
      resetDraft()
    }
  })

  return {
    podeSalvarRota,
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
    maquinasAtivasLista,
    slaCorteAutomaticoMin,
    savingRota,
    selectedModeloId,
    modelos,
    loadingModelos,
    activeModeloId,
    modeloSelecionado,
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
