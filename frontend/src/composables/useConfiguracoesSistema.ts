import { computed, onMounted, ref, watch } from 'vue'
import {
  configuracoesSistemaService,
  type ConfiguracaoSistemaItem,
  type TransicaoFluxoItem,
  type ConfigCategoriaItem,
  type ConfigOpcaoItem,
  type PlantaItem,
  type SetorItem,
  type MarcaItem,
} from '../api/configuracoes-sistema.service'
import { authStore } from '../api/auth.store'
import { isAuthSessionRejected } from '../api/axios'
import { configStore } from '../api/config.store'

export const MARCAS_CATALOGO_SLUG = '__marcas__'

export type ConfigTabId =
  | 'plantas_setores'
  | 'parametros'
  | 'catalogos'
  | 'regras_fluxo'

export type UnidadeSla = 'h' | 'min'

export interface SlaDraft {
  valor: number
  unidade: UnidadeSla
}

export interface ConfigToast {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
}

export interface ConfirmDialogState {
  show: boolean
  title: string
  message: string
  confirmLabel: string
  variant: 'primary' | 'danger'
  loading: boolean
}

export function formatarDataAuditoria(dataStr?: string): string {
  if (!dataStr) return '-'
  try {
    const d = new Date(dataStr)
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return dataStr
  }
}

export function formatarValorVisual(valor: any): string {
  if (valor === null || valor === undefined) return 'Não definido'
  if (typeof valor === 'boolean') return valor ? 'SIM' : 'NÃO'
  if (typeof valor === 'object') return JSON.stringify(valor)
  return String(valor)
}

export function formatarSlaMinutos(min?: number | null): string {
  const safe = Math.max(1, Math.round(Number(min) || 480))
  const h = Math.floor(safe / 60)
  const m = safe % 60
  if (h > 0 && m > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (h > 0) return `${h}h`
  return `${m}m`
}

export function formatarMinutosLimpo(valor: unknown): string {
  const num = Number(valor)
  if (!Number.isFinite(num)) return formatarValorVisual(valor)
  if (num >= 60 && num % 60 === 0) return `${num / 60}h`
  return `${num} min`
}

export function initSlaDraft(min?: number | null): SlaDraft {
  const safe = Math.max(1, Math.round(Number(min) || 480))
  if (safe >= 60 && safe % 60 === 0) {
    return { valor: safe / 60, unidade: 'h' }
  }
  return { valor: safe, unidade: 'min' }
}

export interface ConfigApresentacao {
  titulo: string
  descricao: string
  valorFormatado: string
}

const CONFIG_APRESENTACAO_MAP: Record<
  string,
  {
    titulo: string
    descricao: string
    formatarValor?: (valor: any) => string
  }
> = {
  ETIQUETAS_COPIAS_PADRAO: {
    titulo: 'Quantidade padrão de etiquetas por lote',
    descricao: 'Define quantas etiquetas são emitidas por padrão para cada lote ou par piloto.',
    formatarValor: (valor) => {
      const num = Number(valor)
      if (isNaN(num)) return formatarValorVisual(valor)
      return num === 1 ? '1 etiqueta' : `${num} etiquetas`
    },
  },
  EXPEDICAO_HABILITADA: {
    titulo: 'Etapa de expedição de amostras',
    descricao: 'Exige confirmação manual da expedição de amostras antes de concluir a esteira.',
    formatarValor: (valor) => (valor ? 'Ativada' : 'Desativada'),
  },
  SLA_PADRAO_SETOR_MINUTOS: {
    titulo: 'Tempo padrão das etapas',
    descricao: 'Prazo padrão de referência utilizado quando o setor não possui tempo próprio definido.',
    formatarValor: formatarMinutosLimpo,
  },
  SLA_TOLERANCIA_ATRASO_MINUTOS: {
    titulo: 'Tolerância de atraso',
    descricao: 'Margem extra em minutos antes de sinalizar que o lote entrou em atraso crítico.',
    formatarValor: formatarMinutosLimpo,
  },
  OCORRENCIA_GRAVE_PAUSA_SLA: {
    titulo: 'Pausar tempo em ocorrência grave',
    descricao: 'Pausa automaticamente a contagem do prazo da etapa enquanto houver ocorrência grave aberta.',
    formatarValor: (valor) => (valor ? 'Sim' : 'Não'),
  },
  QUALIDADE_CHECKLIST_BLOQUEANTE: {
    titulo: 'Bloquear avanço se qualidade reprovar',
    descricao: 'Impede que o lote avance para o próximo setor quando o checklist de qualidade reprovar.',
    formatarValor: (valor) => (valor ? 'Sim' : 'Não'),
  },
}

export function formatarChaveParaTitulo(chave: string): string {
  const limpa = String(chave || '').trim()
  if (!limpa) return 'Parâmetro do sistema'
  const lower = limpa.toLowerCase().replace(/_/g, ' ')
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

export function apresentarConfiguracao(
  config: Pick<ConfiguracaoSistemaItem, 'chave' | 'descricao' | 'tipo' | 'valorJson'>
): ConfigApresentacao {
  const mapped = CONFIG_APRESENTACAO_MAP[config.chave]
  if (mapped) {
    return {
      titulo: mapped.titulo,
      descricao: mapped.descricao,
      valorFormatado: mapped.formatarValor
        ? mapped.formatarValor(config.valorJson)
        : formatarValorVisual(config.valorJson),
    }
  }
  return {
    titulo: formatarChaveParaTitulo(config.chave),
    descricao: config.descricao || 'Parâmetro operacional configurado no sistema.',
    valorFormatado:
      config.tipo === 'boolean'
        ? config.valorJson
          ? 'Sim'
          : 'Não'
        : config.tipo === 'number' && config.chave.toUpperCase().includes('MINUTOS')
          ? formatarMinutosLimpo(config.valorJson)
          : formatarValorVisual(config.valorJson),
  }
}

export function obterLabelCategoria(categoria: string): string {
  const map: Record<string, string> = {
    geral: 'Geral',
    producao: 'Produção',
    etiquetas: 'Etiquetas',
    sla: 'Prazos (SLA)',
    qualidade: 'Qualidade',
  }
  return map[categoria?.toLowerCase()] || formatarChaveParaTitulo(categoria)
}

export function obterLabelEscopo(escopo: string): string {
  const map: Record<string, string> = {
    global: 'Todas as plantas',
    planta: 'Por planta',
    setor: 'Por setor',
  }
  return map[escopo?.toLowerCase()] || escopo
}

const IDENTIFICADORES_FLUXO_MAP: Record<string, string> = {
  AGUARDANDO_MODELAGEM: 'Aguardando modelagem',
  AGUARDANDO_MATERIAL: 'Aguardando material',
  CONFERENCIA_INICIAL: 'Conferência inicial',
  EM_CORTE: 'Em corte',
  INSPECAO_QUALIDADE: 'Inspeção de qualidade',
  SERIGRAFIA: 'Serigrafia',
  APOIO: 'Apoio',
  COSTURA: 'Costura',
  EM_RETRABALHO: 'Em retrabalho',
  EXPEDICAO: 'Expedição',
  CONCLUIDO: 'Concluído',
  CONFIGURAR_MODELO: 'Configurar modelo',
  RECEBER_MATERIAL: 'Receber material',
  BIPAR_ENTRADA_CORTE: 'Bipar entrada no corte',
  CONCLUIR_CORTE: 'Concluir corte',
  APROVAR_QUALIDADE: 'Aprovar qualidade',
  REPROVAR_QUALIDADE: 'Reprovar qualidade',
}

export function formatarIdentificadorFluxo(codigo?: string | null): string {
  if (!codigo) return '-'
  const upper = codigo.trim().toUpperCase()
  if (IDENTIFICADORES_FLUXO_MAP[upper]) return IDENTIFICADORES_FLUXO_MAP[upper]
  return formatarChaveParaTitulo(upper)
}

const PERMISSOES_FLUXO_MAP: Record<string, string> = {
  CONFIGURAR_MODELO_ORDEM: 'Modelagem (Configurar modelo e rota)',
  CONFIGURAR_ORDEM_TESTE: 'PCP / Modelagem (Configurar ordem de teste)',
  EDITAR_ROTA: 'Modelagem (Editar rota de produção)',
  ADMINISTRAR_MODELOS: 'Modelagem (Administrar modelos)',
  BIPAR_ENTRADA: 'Operação (Bipar entrada no setor)',
  BIPAR_SAIDA: 'Operação (Bipar saída do setor)',
  INSPECIONAR_SETOR: 'Qualidade (Inspecionar setor)',
  ADMINISTRAR_BIPAGEM: 'Liderança (Administrar bipagem)',
  REABRIR_SETOR_FLUXO: 'Liderança (Reabrir setor no fluxo)',
  REGISTRAR_VEREDICTO_FINAL: 'Gerência (Registrar veredicto final)',
  ADMINISTRAR_CONFIGURACOES: 'Administração (Configurações)',
  ADMINISTRAR_RBAC: 'Administração (RBAC)',
  EDITAR_TELA_BIPAGEM: 'Operação (Tela de Bipagem)',
  EDITAR_TELA_INSPECAO_QUALIDADE: 'Qualidade (Tela de Inspeção)',
  EDITAR_TELA_GESTAO_ORDENS: 'PCP (Tela de Ordens)',
  EDITAR_TELA_CATALOGO_MODELOS: 'Modelagem (Tela de Modelos)',
}

const PERMISSOES_CATALOGO_SUGERIDAS = Object.keys(PERMISSOES_FLUXO_MAP)

export function formatarPermissaoFluxo(permissao?: string | null): string {
  if (!permissao || !permissao.trim()) return 'Qualquer operador'
  const upper = permissao.trim().toUpperCase()
  return PERMISSOES_FLUXO_MAP[upper] || formatarChaveParaTitulo(upper)
}

export function useConfiguracoesSistema() {
  const activeTab = ref<ConfigTabId>('plantas_setores')
  const loading = ref(true)
  const saving = ref(false)
  const toasts = ref<ConfigToast[]>([])
  let toastSeq = 0

  const configuracoes = ref<ConfiguracaoSistemaItem[]>([])
  const transicoes = ref<TransicaoFluxoItem[]>([])
  const categorias = ref<ConfigCategoriaItem[]>([])
  const marcas = ref<MarcaItem[]>([])
  const plantas = ref<PlantaItem[]>([])
  const setores = ref<SetorItem[]>([])
  const showBrandManagerModal = ref(false)

  const searchFluxo = ref('')
  const selectedCategoriaSlug = ref<string>('subsetor_corte')
  const plantaFiltroSetores = ref('')
  const slaDrafts = ref<Record<string, SlaDraft>>({})
  const savingSetorSlaId = ref<string | null>(null)
  const mutatingPlantaId = ref<string | null>(null)
  const mutatingSetorId = ref<string | null>(null)
  const mutatingTransicaoId = ref<string | null>(null)
  const mutatingOpcaoId = ref<string | null>(null)
  const mutatingMarcaId = ref<string | null>(null)

  const isAdminAutomacao = computed(() => authStore.isAdminAutomacao.value)
  const setoresVisiveis = computed(() => {
    if (isAdminAutomacao.value && plantaFiltroSetores.value) {
      return setores.value.filter((s) => s.plantaId === plantaFiltroSetores.value)
    }
    return setores.value
  })

  const showEditModal = ref(false)
  const editingConfig = ref<ConfiguracaoSistemaItem | null>(null)
  const editValor = ref<any>('')
  const editJustificativa = ref('')
  const editError = ref('')

  const showNovaOpcaoModal = ref(false)
  const novaOpcaoValor = ref('')
  const novaOpcaoLabel = ref('')
  const novaOpcaoOrdem = ref<number | null>(null)
  const novaOpcaoError = ref('')

  const confirmDialog = ref<ConfirmDialogState>({
    show: false,
    title: '',
    message: '',
    confirmLabel: 'Confirmar',
    variant: 'primary',
    loading: false,
  })
  let pendingConfirmAction: (() => Promise<void>) | null = null

  function abrirConfirmacao(
    opts: Omit<ConfirmDialogState, 'show' | 'loading'>,
    onConfirm: () => Promise<void>,
  ) {
    pendingConfirmAction = onConfirm
    confirmDialog.value = {
      ...opts,
      show: true,
      loading: false,
    }
  }

  function cancelarConfirmacao() {
    if (confirmDialog.value.loading) return
    confirmDialog.value.show = false
    pendingConfirmAction = null
  }

  async function confirmarAcao() {
    if (!pendingConfirmAction || confirmDialog.value.loading) return
    confirmDialog.value.loading = true
    try {
      await pendingConfirmAction()
    } finally {
      confirmDialog.value.loading = false
      confirmDialog.value.show = false
      pendingConfirmAction = null
    }
  }

  const podeEditar = computed(() => {
    return (
      authStore.isAdminAutomacao.value ||
      authStore.hasPermission('ADMINISTRAR_CONFIGURACOES') ||
      authStore.hasPermission('TELA_GESTAO_RBAC')
    )
  })

  function addToast(type: 'success' | 'error' | 'info', message: string) {
    const id = ++toastSeq
    toasts.value.push({ id, type, message })
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id)
    }, 4000)
  }

  const loadedTabs = new Set<ConfigTabId>()
  const inFlight = new Map<ConfigTabId, Promise<boolean>>()
  const errosCarga = ref<Partial<Record<ConfigTabId, 'erro' | 'sem_permissao'>>>({})
  let contextVersion = 0

  function carregarAba(tab: ConfigTabId, force = false): Promise<boolean> {
    if (authStore.token !== undefined && !authStore.token.value) {
      loading.value = false
      return Promise.resolve(false)
    }
    const pending = inFlight.get(tab)
    if (pending) return pending
    if (!force && loadedTabs.has(tab)) return Promise.resolve(true)

    const version = contextVersion
    if (loadedTabs.size === 0) loading.value = true
    loadedTabs.delete(tab)
    const request = carregarDadosAba(tab, version).finally(() => {
      if (version !== contextVersion) return
      inFlight.delete(tab)
      if (inFlight.size === 0) loading.value = false
    })
    inFlight.set(tab, request)
    return request
  }

  async function carregarDadosAba(tab: ConfigTabId, version: number): Promise<boolean> {
    const falhas: Array<'erro' | 'sem_permissao' | 'sessao'> = []

    async function carregarLista<T>(listar: () => Promise<T[]>, aplicar: (dados: T[]) => void) {
      try {
        const dados = await listar()
        if (version === contextVersion) aplicar(dados)
      } catch (err: any) {
        const status = err?.response?.status
        if (status === 401 || isAuthSessionRejected(err)) falhas.push('sessao')
        else falhas.push(status === 403 ? 'sem_permissao' : 'erro')
      }
    }

    if (tab === 'plantas_setores') {
      await Promise.all([
        carregarLista(() => configuracoesSistemaService.listarPlantas(true), (dados) => {
          plantas.value = dados
          if (isAdminAutomacao.value && !plantaFiltroSetores.value && dados.length > 0) {
            const plantaUsuario = authStore.plantaAtivaId?.value ?? authStore.user.value?.plantaId
            plantaFiltroSetores.value =
              dados.find((p) => p.id === plantaUsuario)?.id ??
              dados.find((p) => p.ativo)?.id ??
              dados[0].id
          }
        }),
        carregarLista(() => configuracoesSistemaService.listarSetores(true), (dados) => {
          setores.value = dados
          const drafts: Record<string, SlaDraft> = {}
          for (const setor of dados) drafts[setor.id] = initSlaDraft(setor.slaPadraoMin)
          slaDrafts.value = drafts
        }),
      ])
    } else if (tab === 'parametros') {
      await carregarLista(configuracoesSistemaService.listarConfiguracoes, (dados) => {
        configuracoes.value = dados
      })
    } else if (tab === 'catalogos') {
      const podeLerMarcas =
        podeEditar.value ||
        authStore.hasPermission('TELA_CATALOGO_MODELOS') ||
        authStore.hasPermission('TELA_NOVA_ORDEM_TESTE') ||
        authStore.hasPermission('TELA_CONFIGURACOES')

      if (!podeLerMarcas) marcas.value = []
      await Promise.all([
        carregarLista(configuracoesSistemaService.listarCategorias, (dados) => {
          categorias.value = dados.map((cat) => ({
            ...cat,
            opcoes: [...(cat.opcoes ?? [])].sort(
              (a, b) => a.ordem - b.ordem || a.label.localeCompare(b.label, 'pt-BR'),
            ),
          }))
          const selecionadaExiste =
            selectedCategoriaSlug.value === MARCAS_CATALOGO_SLUG ||
            categorias.value.some((c) => c.slug === selectedCategoriaSlug.value)
          if (!selecionadaExiste) {
            selectedCategoriaSlug.value = categorias.value[0]?.slug ?? MARCAS_CATALOGO_SLUG
          }
        }),
        podeLerMarcas && carregarLista(configuracoesSistemaService.listarMarcas, (dados) => {
          marcas.value = dados
        }),
      ])
    } else if (podeEditar.value || authStore.hasPermission('TELA_TORRE_CONTROLE')) {
      await carregarLista(configuracoesSistemaService.listarTransicoes, (dados) => {
        transicoes.value = dados
      })
    } else {
      transicoes.value = []
    }

    if (version !== contextVersion) return false
    if (falhas.length === 0) {
      delete errosCarga.value[tab]
      loadedTabs.add(tab)
      return true
    }
    if (falhas.includes('sessao')) return false

    if (falhas.includes('sem_permissao')) {
      errosCarga.value[tab] = 'sem_permissao'
      addToast('error', 'Sem permissão para carregar dados das configurações do sistema.')
    }
    if (falhas.includes('erro')) {
      if (!falhas.includes('sem_permissao')) errosCarga.value[tab] = 'erro'
      addToast('error', 'Erro ao carregar dados das configurações do sistema.')
    }
    return false
  }

  async function carregarTodosDados() {
    await carregarAba(activeTab.value, true)
  }

  watch(activeTab, (tab) => {
    void carregarAba(tab)
  })

  watch(
    [
      () => authStore.plantaAtivaId?.value ?? authStore.user.value?.plantaId,
      () => authStore.user.value?.id,
      () => Boolean(authStore.token?.value),
    ],
    () => {
      contextVersion += 1
      inFlight.clear()
      loadedTabs.clear()
      errosCarga.value = {}
      toasts.value = []
      configuracoes.value = []
      transicoes.value = []
      categorias.value = []
      marcas.value = []
      plantas.value = []
      setores.value = []
      slaDrafts.value = {}
      plantaFiltroSetores.value = ''
      selectedCategoriaSlug.value = 'subsetor_corte'
      void carregarAba(activeTab.value)
    },
  )

  onMounted(() => {
    void carregarAba(activeTab.value)
  })

  const configsGerais = computed(() => {
    return configuracoes.value.filter((c) => !['sla', 'qualidade'].includes(c.categoria))
  })

  const configsSlasQualidade = computed(() => {
    return configuracoes.value.filter((c) => ['sla', 'qualidade'].includes(c.categoria))
  })

  const parametrosAgrupados = computed(() => {
    const grupos = new Map<string, ConfiguracaoSistemaItem[]>()
    for (const config of configuracoes.value) {
      const cat = (config.categoria || 'geral').toLowerCase()
      const lista = grupos.get(cat) ?? []
      lista.push(config)
      grupos.set(cat, lista)
    }
    return Array.from(grupos.entries()).map(([categoria, items]) => ({
      categoria,
      titulo: obterLabelCategoria(categoria),
      items,
    }))
  })

  const transicoesFiltradas = computed(() => {
    const q = searchFluxo.value.trim().toLowerCase()
    if (!q) return transicoes.value
    return transicoes.value.filter(
      (t) =>
        t.statusOrigem.toLowerCase().includes(q) ||
        t.statusDestino.toLowerCase().includes(q) ||
        t.acaoNecessaria.toLowerCase().includes(q) ||
        formatarIdentificadorFluxo(t.statusOrigem).toLowerCase().includes(q) ||
        formatarIdentificadorFluxo(t.statusDestino).toLowerCase().includes(q) ||
        formatarIdentificadorFluxo(t.acaoNecessaria).toLowerCase().includes(q) ||
        formatarPermissaoFluxo(t.permissaoNecessaria).toLowerCase().includes(q) ||
        (t.descricao && t.descricao.toLowerCase().includes(q))
    )
  })

  const etapasDisponiveis = computed(() => {
    const set = new Set<string>()
    for (const t of transicoes.value) {
      if (t.statusOrigem) set.add(t.statusOrigem)
      if (t.statusDestino) set.add(t.statusDestino)
    }
    return Array.from(set).sort()
  })

  const permissoesDisponiveis = computed(() => {
    const set = new Set<string>(PERMISSOES_CATALOGO_SUGERIDAS)
    for (const t of transicoes.value) {
      if (t.permissaoNecessaria) set.add(t.permissaoNecessaria)
    }
    return Array.from(set).sort()
  })

  const isMarcasTab = computed(() => selectedCategoriaSlug.value === MARCAS_CATALOGO_SLUG)

  const categoriaAtiva = computed(() => {
    if (isMarcasTab.value) return null
    return categorias.value.find((c) => c.slug === selectedCategoriaSlug.value) || null
  })

  const opcoesCategoriaAtiva = computed(() => {
    const opcoes = categoriaAtiva.value?.opcoes ?? []
    return [...opcoes].sort((a, b) => a.ordem - b.ordem || a.label.localeCompare(b.label, 'pt-BR'))
  })

  function abrirModalEdicao(config: ConfiguracaoSistemaItem) {
    editingConfig.value = config
    editValor.value = config.valorJson
    editJustificativa.value = ''
    editError.value = ''
    showEditModal.value = true
  }

  function fecharModalEdicao() {
    showEditModal.value = false
    editingConfig.value = null
    editValor.value = ''
    editJustificativa.value = ''
    editError.value = ''
  }

  async function salvarEdicaoConfiguracao() {
    if (!editingConfig.value) return
    if (!editJustificativa.value.trim()) {
      editError.value = 'A justificativa operacional é obrigatória para registrar a trilha de auditoria.'
      return
    }

    saving.value = true
    editError.value = ''

    try {
      let valorConvertido = editValor.value
      if (editingConfig.value.tipo === 'number') {
        valorConvertido = Number(editValor.value)
        if (isNaN(valorConvertido)) {
          editError.value = 'O valor informado deve ser um número válido.'
          saving.value = false
          return
        }
      } else if (editingConfig.value.tipo === 'boolean') {
        valorConvertido = Boolean(editValor.value)
      }

      const res = await configuracoesSistemaService.atualizarConfiguracao(editingConfig.value.chave, {
        valor: valorConvertido,
        justificativa: editJustificativa.value.trim(),
      })

      const idx = configuracoes.value.findIndex((c) => c.chave === res.configuracao.chave)
      if (idx !== -1) {
        configuracoes.value[idx] = res.configuracao
      }

      addToast('success', `${apresentarConfiguracao(res.configuracao).titulo} atualizado com sucesso!`)
      fecharModalEdicao()
    } catch (err: any) {
      editError.value = err.response?.data?.error || err.message || 'Erro ao atualizar configuração.'
    } finally {
      saving.value = false
    }
  }

  async function toggleConfiguracaoBooleana(config: ConfiguracaoSistemaItem) {
    if (!podeEditar.value || !config.editavel || config.tipo !== 'boolean') return

    const novoValor = !config.valorJson
    const justificativa = `Alteração rápida via toggle de interface para: ${novoValor ? 'ATIVADO' : 'DESATIVADO'}`

    try {
      const res = await configuracoesSistemaService.atualizarConfiguracao(config.chave, {
        valor: novoValor,
        justificativa,
      })

      const idx = configuracoes.value.findIndex((c) => c.chave === res.configuracao.chave)
      if (idx !== -1) {
        configuracoes.value[idx] = res.configuracao
      }

      addToast(
        'success',
        `${apresentarConfiguracao(res.configuracao).titulo} ${novoValor ? 'ativado' : 'desativado'}.`
      )
    } catch (err: any) {
      addToast('error', err.response?.data?.error || 'Erro ao alternar configuração.')
    }
  }

  async function toggleStatusPlanta(planta: PlantaItem) {
    if (!podeEditar.value || mutatingPlantaId.value === planta.id) return
    const novoStatus = !planta.ativo
    const acao = novoStatus ? 'ativar' : 'inativar'
    abrirConfirmacao(
      {
        title: novoStatus ? 'Ativar planta' : 'Inativar planta',
        message: `Deseja ${acao} a planta "${planta.nome}"?`,
        confirmLabel: novoStatus ? 'Ativar' : 'Inativar',
        variant: 'primary',
      },
      async () => {
        mutatingPlantaId.value = planta.id
        try {
          await configuracoesSistemaService.atualizarPlanta(planta.id, { ativo: novoStatus })
          planta.ativo = novoStatus
          const ativas = plantas.value.filter((p) => p.ativo)
          configStore.setPlantasCache?.(ativas)
          if (!planta.ativo && authStore.plantaAtivaId?.value === planta.id) {
            authStore.setPlantaAtiva?.(ativas[0]?.id ?? authStore.user.value?.plantaId ?? null)
          }
          addToast('success', `Planta "${planta.nome}" ${novoStatus ? 'ativada' : 'inativada'} com sucesso.`)
        } catch (err: any) {
          addToast('error', err?.response?.data?.error || err?.response?.data?.message || 'Falha ao atualizar status da planta.')
        } finally {
          mutatingPlantaId.value = null
        }
      },
    )
  }

  async function toggleStatusSetor(setor: SetorItem) {
    if (!podeEditar.value || mutatingSetorId.value === setor.id) return
    const novoStatus = !setor.ativo
    mutatingSetorId.value = setor.id
    try {
      await configuracoesSistemaService.atualizarSetor(setor.id, { ativo: novoStatus })
      setor.ativo = novoStatus
      configStore.invalidateSetores()
      addToast('success', `Setor "${setor.nome}" ${novoStatus ? 'ativado' : 'inativado'}.`)
    } catch (err: any) {
      addToast('error', err?.response?.data?.error || 'Falha ao atualizar status do setor.')
    } finally {
      mutatingSetorId.value = null
    }
  }

  function updateSlaDraftValor(setorId: string, rawVal: string) {
    const current = slaDrafts.value[setorId] || { valor: 8, unidade: 'h' as UnidadeSla }
    const maxVal = current.unidade === 'h' ? 168 : 10080
    const parsed = Math.round(Number(rawVal) || 0)
    const valor = Math.min(maxVal, Math.max(1, parsed))
    slaDrafts.value = {
      ...slaDrafts.value,
      [setorId]: {
        ...current,
        valor,
      },
    }
  }

  function updateSlaDraftUnidade(setorId: string, novaUnidade: UnidadeSla) {
    const current = slaDrafts.value[setorId] || { valor: 8, unidade: 'h' as UnidadeSla }
    if (current.unidade === novaUnidade) return
    const valorConvertido =
      novaUnidade === 'min'
        ? Math.min(10080, Math.max(1, Math.round(current.valor * 60)))
        : Math.min(168, Math.max(1, Math.round(current.valor / 60)))
    slaDrafts.value = {
      ...slaDrafts.value,
      [setorId]: {
        valor: valorConvertido,
        unidade: novaUnidade,
      },
    }
  }

  function getSlaDraftTotal(setorId: string): number {
    const d = slaDrafts.value[setorId]
    if (!d) return 480
    return d.unidade === 'h' ? d.valor * 60 : d.valor
  }

  async function salvarSlaSetor(setor: SetorItem) {
    if (!podeEditar.value || savingSetorSlaId.value) return
    const totalMin = getSlaDraftTotal(setor.id)
    if (totalMin < 1 || totalMin > 10080) {
      addToast('error', 'O SLA padrão deve ficar entre 1 minuto e 168 horas (10080 min).')
      return
    }
    savingSetorSlaId.value = setor.id
    try {
      const res = await configuracoesSistemaService.atualizarSetor(setor.id, {
        slaPadraoMin: totalMin,
      })
      setor.slaPadraoMin = res.setor?.slaPadraoMin ?? totalMin
      slaDrafts.value = {
        ...slaDrafts.value,
        [setor.id]: initSlaDraft(setor.slaPadraoMin),
      }
      configStore.invalidateSetores()
      addToast('success', `SLA padrão de "${setor.nome}" atualizado para ${formatarSlaMinutos(setor.slaPadraoMin)}.`)
    } catch (err: any) {
      addToast('error', err?.response?.data?.error || 'Falha ao atualizar SLA padrão do setor.')
    } finally {
      savingSetorSlaId.value = null
    }
  }

  async function toggleFlagTransicao(
    transicao: TransicaoFluxoItem,
    campo: 'ativo' | 'exigeChecklist' | 'bloqueiaSeDivergencia'
  ) {
    if (!podeEditar.value || mutatingTransicaoId.value === transicao.id) return
    const novoValor = !transicao[campo]
    mutatingTransicaoId.value = transicao.id
    try {
      await configuracoesSistemaService.atualizarTransicao(transicao.id, { [campo]: novoValor })
      transicao[campo] = novoValor as never
      addToast(
        'success',
        `Regra "${formatarIdentificadorFluxo(transicao.acaoNecessaria)}" atualizada.`
      )
    } catch {
      addToast('error', 'Falha ao atualizar regra da esteira.')
    } finally {
      mutatingTransicaoId.value = null
    }
  }

  async function toggleStatusOpcao(opcao: ConfigOpcaoItem) {
    if (!podeEditar.value || mutatingOpcaoId.value === opcao.id) return
    const novoStatus = !opcao.ativo
    mutatingOpcaoId.value = opcao.id
    try {
      await configuracoesSistemaService.atualizarOpcao(opcao.id, { ativo: novoStatus })
      opcao.ativo = novoStatus
      configStore.invalidateMaquinasCorte()
      addToast('success', `Opção "${opcao.label}" ${novoStatus ? 'ativada' : 'inativada'}.`)
    } catch (err: any) {
      addToast('error', err?.response?.data?.error || 'Falha ao atualizar opção auxiliar.')
    } finally {
      mutatingOpcaoId.value = null
    }
  }

  async function excluirOpcao(opcao: ConfigOpcaoItem) {
    if (!podeEditar.value || mutatingOpcaoId.value === opcao.id) return
    abrirConfirmacao(
      {
        title: 'Excluir opção',
        message: `Deseja excluir a opção "${opcao.label}"? Esta ação não pode ser desfeita.`,
        confirmLabel: 'Excluir',
        variant: 'danger',
      },
      async () => {
        mutatingOpcaoId.value = opcao.id
        try {
          await configuracoesSistemaService.excluirOpcao(opcao.id)
          const slugAtivo = selectedCategoriaSlug.value
          categorias.value = categorias.value.map((cat) =>
            cat.slug === slugAtivo
              ? { ...cat, opcoes: (cat.opcoes ?? []).filter((item) => item.id !== opcao.id) }
              : cat
          )
          configStore.invalidateMaquinasCorte()
          addToast('success', `Opção "${opcao.label}" excluída com sucesso.`)
        } catch (err: any) {
          addToast(
            'error',
            err?.response?.data?.error ||
              err?.response?.data?.message ||
              err?.message ||
              'Não foi possível excluir a opção auxiliar.',
          )
        } finally {
          mutatingOpcaoId.value = null
        }
      },
    )
  }

  function abrirModalNovaOpcao() {
    novaOpcaoValor.value = ''
    novaOpcaoLabel.value = ''
    novaOpcaoOrdem.value = null
    novaOpcaoError.value = ''
    showNovaOpcaoModal.value = true
  }

  function fecharModalNovaOpcao() {
    showNovaOpcaoModal.value = false
    novaOpcaoValor.value = ''
    novaOpcaoLabel.value = ''
    novaOpcaoOrdem.value = null
    novaOpcaoError.value = ''
  }

  async function salvarNovaOpcao() {
    if (!selectedCategoriaSlug.value) return
    if (!novaOpcaoValor.value.trim() || !novaOpcaoLabel.value.trim()) {
      novaOpcaoError.value = 'Código (valor) e Rótulo (label) são obrigatórios.'
      return
    }

    saving.value = true
    novaOpcaoError.value = ''

    try {
      const res = await configuracoesSistemaService.criarOpcao({
        categoria: selectedCategoriaSlug.value,
        valor: novaOpcaoValor.value.trim().toUpperCase(),
        label: novaOpcaoLabel.value.trim(),
        ordem: novaOpcaoOrdem.value !== null ? Number(novaOpcaoOrdem.value) : undefined,
      })

      const slugAtivo = selectedCategoriaSlug.value
      categorias.value = categorias.value.map((cat) => {
        if (cat.slug !== slugAtivo) return cat
        const opcoesAtualizadas = [...(cat.opcoes ?? []), res.opcao].sort(
          (a, b) => a.ordem - b.ordem || a.label.localeCompare(b.label, 'pt-BR')
        )
        return { ...cat, opcoes: opcoesAtualizadas }
      })

      configStore.invalidateMaquinasCorte()
      addToast('success', `Opção "${res.opcao.label}" adicionada ao catálogo!`)
      fecharModalNovaOpcao()
    } catch (err: any) {
      novaOpcaoError.value = err.response?.data?.error || err.message || 'Erro ao criar opção.'
    } finally {
      saving.value = false
    }
  }

  async function toggleStatusMarca(marca: MarcaItem) {
    if (!podeEditar.value || mutatingMarcaId.value === marca.id) return
    const novoStatus = !marca.ativo
    mutatingMarcaId.value = marca.id
    try {
      await configuracoesSistemaService.atualizarMarca(marca.id, { ativo: novoStatus })
      marca.ativo = novoStatus
      configStore.invalidateMarcas()
      addToast('success', `Marca "${marca.nome}" ${novoStatus ? 'ativada' : 'inativada'}.`)
    } catch (err: any) {
      addToast('error', err?.response?.data?.error || 'Não foi possível atualizar o status da marca.')
    } finally {
      mutatingMarcaId.value = null
    }
  }

  async function excluirMarca(marca: MarcaItem) {
    if (!podeEditar.value || mutatingMarcaId.value === marca.id) return
    abrirConfirmacao(
      {
        title: 'Excluir marca',
        message: `Deseja excluir a marca "${marca.nome}"? Esta ação não pode ser desfeita.`,
        confirmLabel: 'Excluir',
        variant: 'danger',
      },
      async () => {
        mutatingMarcaId.value = marca.id
        try {
          await configuracoesSistemaService.excluirMarca(marca.id)
          marcas.value = marcas.value.filter((item) => item.id !== marca.id)
          configStore.invalidateMarcas()
          addToast('success', `Marca "${marca.nome}" excluída com sucesso.`)
        } catch (err: any) {
          addToast(
            'error',
            err?.response?.data?.error ||
              err?.response?.data?.message ||
              err?.message ||
              'Não foi possível excluir a marca.',
          )
        } finally {
          mutatingMarcaId.value = null
        }
      },
    )
  }

  function onMarcaCriada(marca: MarcaItem) {
    const existe = marcas.value.some((item) => item.id === marca.id)
    const lista = existe
      ? marcas.value.map((item) => (item.id === marca.id ? marca : item))
      : [...marcas.value, marca]
    marcas.value = lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    configStore.invalidateMarcas()
  }

  function onMarcaAtualizada(marca: MarcaItem) {
    onMarcaCriada(marca)
  }

  function onMarcaExcluida(marcaId: string) {
    marcas.value = marcas.value.filter((item) => item.id !== marcaId)
    configStore.invalidateMarcas()
  }

  async function recarregarMarcas() {
    configStore.invalidateMarcas()
    if (await carregarAba('catalogos', true)) {
      addToast('success', 'Lista de marcas atualizada.')
    }
  }

  async function salvarPlanta(
    planta: PlantaItem,
    payload: Partial<Pick<PlantaItem, 'nome' | 'endereco' | 'cidade' | 'estado' | 'ativo'>>,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!isAdminAutomacao.value) {
      return { ok: false, error: 'A gestão de plantas é restrita ao perfil ADMIN_AUTOMACAO.' }
    }
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para editar plantas.' }
    mutatingPlantaId.value = planta.id
    try {
      const res = await configuracoesSistemaService.atualizarPlanta(planta.id, payload)
      if (res?.planta) {
        Object.assign(planta, res.planta)
      } else {
        Object.assign(planta, payload)
      }
      const ativas = plantas.value.filter((p) => p.ativo)
      configStore.setPlantasCache?.(ativas)
      if (!planta.ativo && authStore.plantaAtivaId?.value === planta.id) {
        authStore.setPlantaAtiva?.(ativas[0]?.id ?? authStore.user.value?.plantaId ?? null)
      }
      addToast('success', `Planta "${planta.nome}" atualizada com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Falha ao atualizar planta.'
      return { ok: false, error }
    } finally {
      mutatingPlantaId.value = null
    }
  }

  async function salvarSetor(
    setor: SetorItem,
    payload: Partial<Pick<SetorItem, 'nome' | 'ordemFluxo' | 'isCondicional' | 'ativo' | 'slaPadraoMin'>>,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para editar setores.' }
    mutatingSetorId.value = setor.id
    try {
      const res = await configuracoesSistemaService.atualizarSetor(setor.id, payload)
      if (res?.setor) {
        Object.assign(setor, res.setor)
      } else {
        Object.assign(setor, payload)
      }
      slaDrafts.value = {
        ...slaDrafts.value,
        [setor.id]: initSlaDraft(setor.slaPadraoMin),
      }
      configStore.invalidateSetores()
      addToast('success', `Setor "${setor.nome}" atualizado com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Falha ao atualizar setor.'
      return { ok: false, error }
    } finally {
      mutatingSetorId.value = null
    }
  }

  async function salvarOpcao(
    opcao: ConfigOpcaoItem,
    payload: { label?: string; ativo?: boolean; ordem?: number },
  ): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para editar opções.' }
    mutatingOpcaoId.value = opcao.id
    try {
      const res = await configuracoesSistemaService.atualizarOpcao(opcao.id, payload)
      if (res?.opcao) {
        Object.assign(opcao, res.opcao)
      } else {
        Object.assign(opcao, payload)
      }
      categorias.value = categorias.value.map((cat) =>
        cat.id === opcao.categoriaId
          ? {
              ...cat,
              opcoes: [...(cat.opcoes ?? [])].sort(
                (a, b) => a.ordem - b.ordem || a.label.localeCompare(b.label, 'pt-BR'),
              ),
            }
          : cat,
      )
      configStore.invalidateMaquinasCorte()
      addToast('success', `Opção "${opcao.label}" atualizada com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Falha ao atualizar opção auxiliar.'
      return { ok: false, error }
    } finally {
      mutatingOpcaoId.value = null
    }
  }

  async function excluirOpcaoDireto(opcao: ConfigOpcaoItem): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para excluir opções.' }
    mutatingOpcaoId.value = opcao.id
    try {
      await configuracoesSistemaService.excluirOpcao(opcao.id)
      const slugAtivo = selectedCategoriaSlug.value
      categorias.value = categorias.value.map((cat) =>
        cat.slug === slugAtivo
          ? { ...cat, opcoes: (cat.opcoes ?? []).filter((item) => item.id !== opcao.id) }
          : cat,
      )
      configStore.invalidateMaquinasCorte()
      addToast('success', `Opção "${opcao.label}" excluída com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        'Não foi possível excluir a opção auxiliar.'
      return { ok: false, error }
    } finally {
      mutatingOpcaoId.value = null
    }
  }

  async function salvarMarca(
    marca: MarcaItem,
    payload: { nome?: string; corHex?: string | null; ativo?: boolean },
  ): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para editar marcas.' }
    mutatingMarcaId.value = marca.id
    try {
      const res = await configuracoesSistemaService.atualizarMarca(marca.id, payload)
      if (res && typeof res === 'object' && 'id' in res) {
        Object.assign(marca, res)
      } else {
        Object.assign(marca, payload)
      }
      configStore.invalidateMarcas()
      addToast('success', `Marca "${marca.nome}" atualizada com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Não foi possível atualizar a marca.'
      return { ok: false, error }
    } finally {
      mutatingMarcaId.value = null
    }
  }

  async function excluirMarcaDireto(marca: MarcaItem): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para excluir marcas.' }
    mutatingMarcaId.value = marca.id
    try {
      await configuracoesSistemaService.excluirMarca(marca.id)
      marcas.value = marcas.value.filter((item) => item.id !== marca.id)
      configStore.invalidateMarcas()
      addToast('success', `Marca "${marca.nome}" excluída com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        'Não foi possível excluir a marca.'
      return { ok: false, error }
    } finally {
      mutatingMarcaId.value = null
    }
  }

  async function salvarTransicao(
    transicao: TransicaoFluxoItem,
    payload: Partial<Pick<TransicaoFluxoItem, 'ativo' | 'exigeChecklist' | 'bloqueiaSeDivergencia' | 'descricao' | 'ordem'>>,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para editar regras da esteira.' }
    mutatingTransicaoId.value = transicao.id
    try {
      const res = await configuracoesSistemaService.atualizarTransicao(transicao.id, payload)
      if (res?.transicao) {
        Object.assign(transicao, res.transicao)
      } else {
        Object.assign(transicao, payload)
      }
      transicoes.value = [...transicoes.value].sort(
        (a, b) => a.ordem - b.ordem || a.statusOrigem.localeCompare(b.statusOrigem, 'pt-BR'),
      )
      addToast('success', `Regra "${formatarIdentificadorFluxo(transicao.acaoNecessaria)}" atualizada.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Falha ao atualizar regra da esteira.'
      return { ok: false, error }
    } finally {
      mutatingTransicaoId.value = null
    }
  }

  async function criarTransicao(payload: {
    statusOrigem: string
    statusDestino: string
    acaoNecessaria: string
    permissaoNecessaria?: string | null
    exigeChecklist?: boolean
    bloqueiaSeDivergencia?: boolean
    descricao?: string | null
    ordem?: number
    ativo?: boolean
  }): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para criar regras da esteira.' }
    saving.value = true
    try {
      const res = await configuracoesSistemaService.criarTransicao(payload)
      if (res?.transicao) {
        transicoes.value = [...transicoes.value, res.transicao].sort(
          (a, b) => a.ordem - b.ordem || a.statusOrigem.localeCompare(b.statusOrigem, 'pt-BR'),
        )
      }
      addToast('success', 'Nova regra da esteira cadastrada com sucesso.')
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Falha ao cadastrar regra da esteira.'
      return { ok: false, error }
    } finally {
      saving.value = false
    }
  }

  async function excluirTransicao(transicao: TransicaoFluxoItem): Promise<{ ok: boolean; error?: string }> {
    if (!podeEditar.value) return { ok: false, error: 'Sem permissão para excluir regras da esteira.' }
    mutatingTransicaoId.value = transicao.id
    try {
      await configuracoesSistemaService.excluirTransicao(transicao.id)
      transicoes.value = transicoes.value.filter((item) => item.id !== transicao.id)
      addToast('success', `Regra "${formatarIdentificadorFluxo(transicao.acaoNecessaria)}" excluída com sucesso.`)
      return { ok: true }
    } catch (err: any) {
      const error =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        'Não foi possível excluir a regra da esteira.'
      return { ok: false, error }
    } finally {
      mutatingTransicaoId.value = null
    }
  }

  return {
    activeTab,
    loading,
    saving,
    toasts,
    configuracoes,
    transicoes,
    categorias,
    marcas,
    plantas,
    setores,
    showBrandManagerModal,
    setoresVisiveis,
    isAdminAutomacao,
    plantaFiltroSetores,
    slaDrafts,
    savingSetorSlaId,
    mutatingPlantaId,
    mutatingSetorId,
    mutatingTransicaoId,
    mutatingOpcaoId,
    mutatingMarcaId,
    searchFluxo,
    selectedCategoriaSlug,
    isMarcasTab,
    showEditModal,
    editingConfig,
    editValor,
    editJustificativa,
    editError,
    showNovaOpcaoModal,
    novaOpcaoValor,
    novaOpcaoLabel,
    novaOpcaoOrdem,
    novaOpcaoError,
    podeEditar,
    configsGerais,
    configsSlasQualidade,
    parametrosAgrupados,
    transicoesFiltradas,
    etapasDisponiveis,
    permissoesDisponiveis,
    categoriaAtiva,
    opcoesCategoriaAtiva,
    errosCarga,
    carregarTodosDados,
    formatarData: formatarDataAuditoria,
    formatarValorVisual,
    formatarSlaMinutos,
    apresentarConfiguracao,
    obterLabelCategoria,
    obterLabelEscopo,
    formatarIdentificadorFluxo,
    formatarPermissaoFluxo,
    updateSlaDraftValor,
    updateSlaDraftUnidade,
    getSlaDraftTotal,
    salvarSlaSetor,
    abrirModalEdicao,
    fecharModalEdicao,
    salvarEdicaoConfiguracao,
    toggleConfiguracaoBooleana,
    toggleStatusPlanta,
    toggleStatusSetor,
    toggleFlagTransicao,
    toggleStatusOpcao,
    excluirOpcao,
    abrirModalNovaOpcao,
    fecharModalNovaOpcao,
    salvarNovaOpcao,
    toggleStatusMarca,
    excluirMarca,
    recarregarMarcas,
    onMarcaCriada,
    onMarcaAtualizada,
    onMarcaExcluida,
    salvarPlanta,
    salvarSetor,
    salvarOpcao,
    excluirOpcaoDireto,
    salvarMarca,
    excluirMarcaDireto,
    salvarTransicao,
    criarTransicao,
    excluirTransicao,
    confirmDialog,
    cancelarConfirmacao,
    confirmarAcao,
  }
}
