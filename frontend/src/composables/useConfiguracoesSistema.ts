import { computed, onMounted, ref } from 'vue'
import {
  configuracoesSistemaService,
  type ConfiguracaoSistemaItem,
  type ConfiguracaoHistoricoItem,
  type TransicaoFluxoItem,
  type ConfigCategoriaItem,
  type ConfigOpcaoItem,
  type PlantaItem,
  type SetorItem,
  type MarcaItem,
} from '../api/configuracoes-sistema.service'
import { authStore } from '../api/auth.store'
import { configStore } from '../api/config.store'

export type ConfigTabId =
  | 'geral'
  | 'plantas_setores'
  | 'regras_fluxo'
  | 'catalogos'
  | 'slas_qualidade'
  | 'historico'

export interface ConfigToast {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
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

export function splitSlaMinutos(min?: number | null): { horas: number; minutos: number } {
  const safe = Math.max(1, Math.round(Number(min) || 480))
  return {
    horas: Math.floor(safe / 60),
    minutos: safe % 60,
  }
}

export function useConfiguracoesSistema() {
  const activeTab = ref<ConfigTabId>('geral')
  const loading = ref(true)
  const saving = ref(false)
  const toasts = ref<ConfigToast[]>([])
  let toastSeq = 0

  const configuracoes = ref<ConfiguracaoSistemaItem[]>([])
  const historico = ref<ConfiguracaoHistoricoItem[]>([])
  const transicoes = ref<TransicaoFluxoItem[]>([])
  const categorias = ref<ConfigCategoriaItem[]>([])
  const marcas = ref<MarcaItem[]>([])
  const plantas = ref<PlantaItem[]>([])
  const setores = ref<SetorItem[]>([])
  const showBrandManagerModal = ref(false)

  const searchFluxo = ref('')
  const searchHistorico = ref('')
  const selectedCategoriaSlug = ref<string>('subsetor_corte')
  const plantaFiltroSetores = ref('')
  const slaDrafts = ref<Record<string, { horas: number; minutos: number }>>({})
  const savingSetorSlaId = ref<string | null>(null)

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

  async function carregarTodosDados() {
    loading.value = true
    try {
      const [configsRes, transicoesRes, categoriasRes, plantasRes, setoresRes, histRes, marcasRes] =
        await Promise.all([
          configuracoesSistemaService.listarConfiguracoes(),
          configuracoesSistemaService.listarTransicoes().catch(() => []),
          configuracoesSistemaService.listarCategorias().catch(() => []),
          configuracoesSistemaService.listarPlantas(true).catch(() => []),
          configuracoesSistemaService.listarSetores(true).catch(() => []),
          configuracoesSistemaService.obterHistoricoGeral(50).catch(() => []),
          configuracoesSistemaService.listarMarcas().catch(() => []),
        ])

      configuracoes.value = configsRes
      transicoes.value = transicoesRes
      categorias.value = categoriasRes
      plantas.value = plantasRes
      setores.value = setoresRes
      marcas.value = marcasRes
      const drafts: Record<string, { horas: number; minutos: number }> = {}
      for (const s of setoresRes) {
        drafts[s.id] = splitSlaMinutos(s.slaPadraoMin)
      }
      slaDrafts.value = drafts
      historico.value = histRes

      if (categorias.value.length > 0 && !selectedCategoriaSlug.value) {
        selectedCategoriaSlug.value = categorias.value[0].slug
      }
    } catch {
      addToast('error', 'Erro ao carregar dados das configurações do sistema.')
    } finally {
      loading.value = false
    }
  }

  onMounted(() => {
    void carregarTodosDados()
  })

  const configsGerais = computed(() => {
    return configuracoes.value.filter((c) => ['geral', 'producao', 'etiquetas'].includes(c.categoria))
  })

  const configsSlasQualidade = computed(() => {
    return configuracoes.value.filter((c) => ['sla', 'qualidade'].includes(c.categoria))
  })

  const transicoesFiltradas = computed(() => {
    const q = searchFluxo.value.trim().toLowerCase()
    if (!q) return transicoes.value
    return transicoes.value.filter(
      (t) =>
        t.statusOrigem.toLowerCase().includes(q) ||
        t.statusDestino.toLowerCase().includes(q) ||
        t.acaoNecessaria.toLowerCase().includes(q) ||
        (t.descricao && t.descricao.toLowerCase().includes(q))
    )
  })

  const categoriaAtiva = computed(() => {
    return categorias.value.find((c) => c.slug === selectedCategoriaSlug.value) || null
  })

  const historicoFiltrado = computed(() => {
    const q = searchHistorico.value.trim().toLowerCase()
    if (!q) return historico.value
    return historico.value.filter(
      (h) =>
        (h.configuracao?.chave && h.configuracao.chave.toLowerCase().includes(q)) ||
        (h.usuarioNome && h.usuarioNome.toLowerCase().includes(q)) ||
        (h.justificativa && h.justificativa.toLowerCase().includes(q))
    )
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

      historico.value = await configuracoesSistemaService.obterHistoricoGeral(50)

      addToast('success', `Configuração ${res.configuracao.chave} atualizada com sucesso!`)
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

      historico.value = await configuracoesSistemaService.obterHistoricoGeral(50)
      addToast('success', `${config.chave} agora está ${novoValor ? 'ATIVADA' : 'DESATIVADA'}`)
    } catch (err: any) {
      addToast('error', err.response?.data?.error || 'Erro ao alternar configuração.')
    }
  }

  async function toggleStatusPlanta(planta: PlantaItem) {
    if (!podeEditar.value) return
    const novoStatus = !planta.ativo
    try {
      await configuracoesSistemaService.atualizarPlanta(planta.id, { ativo: novoStatus })
      planta.ativo = novoStatus
      addToast('success', `Planta "${planta.nome}" ${novoStatus ? 'ativada' : 'desativada'}.`)
    } catch {
      addToast('error', 'Falha ao atualizar status da planta.')
    }
  }

  async function toggleStatusSetor(setor: SetorItem) {
    if (!podeEditar.value) return
    const novoStatus = !setor.ativo
    try {
      await configuracoesSistemaService.atualizarSetor(setor.id, { ativo: novoStatus })
      setor.ativo = novoStatus
      addToast('success', `Setor "${setor.nome}" ${novoStatus ? 'ativado' : 'desativado'}.`)
    } catch {
      addToast('error', 'Falha ao atualizar status do setor.')
    }
  }

  function updateSlaDraft(setorId: string, field: 'horas' | 'minutos', rawVal: string) {
    const current = slaDrafts.value[setorId] || { horas: 8, minutos: 0 }
    const num = Math.max(0, Math.round(Number(rawVal) || 0))
    slaDrafts.value = {
      ...slaDrafts.value,
      [setorId]: {
        horas: field === 'horas' ? Math.min(168, num) : current.horas,
        minutos: field === 'minutos' ? Math.min(59, num) : current.minutos,
      },
    }
  }

  function getSlaDraftTotal(setorId: string): number {
    const d = slaDrafts.value[setorId]
    if (!d) return 480
    return d.horas * 60 + d.minutos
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
        [setor.id]: splitSlaMinutos(setor.slaPadraoMin),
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
    if (!podeEditar.value) return
    const novoValor = !transicao[campo]
    try {
      await configuracoesSistemaService.atualizarTransicao(transicao.id, { [campo]: novoValor })
      transicao[campo] = novoValor as never
      addToast('success', `Regra de transição "${transicao.acaoNecessaria}" atualizada.`)
    } catch {
      addToast('error', 'Falha ao atualizar regra da esteira.')
    }
  }

  async function toggleStatusOpcao(opcao: ConfigOpcaoItem) {
    if (!podeEditar.value) return
    const novoStatus = !opcao.ativo
    try {
      await configuracoesSistemaService.atualizarOpcao(opcao.id, { ativo: novoStatus })
      opcao.ativo = novoStatus
      addToast('success', `Opção "${opcao.label}" ${novoStatus ? 'ativada' : 'desativada'}.`)
    } catch {
      addToast('error', 'Falha ao atualizar opção auxiliar.')
    }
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

      const cat = categoriaAtiva.value
      if (cat) {
        if (!cat.opcoes) cat.opcoes = []
        cat.opcoes.push(res.opcao)
        cat.opcoes.sort((a, b) => a.ordem - b.ordem)
      }

      addToast('success', `Opção "${res.opcao.label}" adicionada ao catálogo!`)
      fecharModalNovaOpcao()
    } catch (err: any) {
      novaOpcaoError.value = err.response?.data?.error || err.message || 'Erro ao criar opção.'
    } finally {
      saving.value = false
    }
  }

  async function recarregarMarcas() {
    configStore.invalidateMarcas()
    marcas.value = await configuracoesSistemaService.listarMarcas().catch(() => [])
    addToast('success', 'Lista de marcas atualizada.')
  }

  return {
    activeTab,
    loading,
    saving,
    toasts,
    configuracoes,
    historico,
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
    searchFluxo,
    searchHistorico,
    selectedCategoriaSlug,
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
    transicoesFiltradas,
    categoriaAtiva,
    historicoFiltrado,
    carregarTodosDados,
    formatarData: formatarDataAuditoria,
    formatarValorVisual,
    formatarSlaMinutos,
    updateSlaDraft,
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
    abrirModalNovaOpcao,
    fecharModalNovaOpcao,
    salvarNovaOpcao,
    recarregarMarcas,
  }
}
