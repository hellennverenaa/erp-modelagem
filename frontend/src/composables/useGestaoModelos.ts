import { devError } from '../utils/devLog'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import { configStore } from '../api/config.store'
import { toDateInputValue } from '../utils/date'
import { useConfirmModal } from './useConfirmModal'

export interface Marca {
  id: string
  nome: string
  ativo: boolean
}

export interface PecaInfo {
  id: string
  nome: string
  setorCorteOpcaoId?: string
}

export interface Modelo {
  id: string
  nome: string
  codigoProduto: string
  dataCorte: string | null
  status: string
  ativo: boolean
  marca: Marca | null
  marcaId: string
  pecas?: PecaInfo[]
  pecasCount?: number
  createdAt: string
}

const CODIGO_PRODUTO_REGEX = /^[A-Za-z0-9._/-]+$/
const CATALOGO_SEARCH_DEBOUNCE_MS = 400
const CATALOGO_SEARCH_MIN_CHARS = 2
const CATALOGO_SEARCH_LIMIT = 25

export interface GestaoModeloToast {
  id: number
  type: 'success' | 'error'
  message: string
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
  catalogoPecaId: string
  pecaModeloId?: string
  numero: string
  nome: string
  codigoOriginal: string | null
  setorCorteOpcaoId: string
}

export interface ModeloFormState {
  marcaId: string
  codigoProduto: string
  nome: string
  dataCorte: string
}

const statusConfig: Record<string, { label: string; cls: string }> = {
  CADASTRADO: { label: 'Cadastrado', cls: 'badge--slate' },
  EM_TESTE: { label: 'Em Teste', cls: 'badge--blue' },
  LIBERADO: { label: 'Liberado', cls: 'badge--green' },
  NAO_LIBERADO: { label: 'Não Liberado', cls: 'badge--red' },
}

export function getModeloStatusBadge(s: string) {
  return statusConfig[s] ?? { label: s, cls: 'badge--slate' }
}

export function useGestaoModelos() {
  const modelos = ref<Modelo[]>([])
  const marcas = ref<Marca[]>([])

  const loading = ref(true)
  const loadingCreate = ref(false)
  const showModal = ref(false)
  const showBrandManager = ref(false)
  const modalStep = ref(1)
  const editingModeloId = ref('')
  const searchQuery = ref('')
  const toasts = ref<GestaoModeloToast[]>([])
  let toastCounter = 0

  const form = ref<ModeloFormState>({
    marcaId: '',
    codigoProduto: '',
    nome: '',
    dataCorte: '',
  })
  const formErrors = ref<Record<string, string>>({})

  const pecasSelecionadas = ref<PecaSelecionada[]>([])
  const catalogoPecas = ref<CatalogoItem[]>([])
  const loadingCatalogoPecas = ref(false)
  const maquinasCorte = ref<MaquinaOpcao[]>([])
  const searchPecaText = ref('')
  const showAutocomplete = ref(false)
  let catalogoSearchTimer: ReturnType<typeof setTimeout> | null = null
  let catalogoAbortController: AbortController | null = null

  const selectedHubModelo = ref<Modelo | null>(null)
  const showHubModal = ref(false)

  const showEditDataModal = ref(false)
  const editingDataModelo = ref<Modelo | null>(null)
  const loadingEditData = ref(false)
  const editDataForm = ref<ModeloFormState>({
    marcaId: '',
    codigoProduto: '',
    nome: '',
    dataCorte: '',
  })
  const editDataErrors = ref<Record<string, string>>({})
  const loadingToggleAtivo = ref(false)

  const { confirm } = useConfirmModal()

  const filteredModelos = computed(() => {
    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return modelos.value
    return modelos.value.filter(
      (m) =>
        m.nome.toLowerCase().includes(q) ||
        m.codigoProduto.toLowerCase().includes(q) ||
        (m.marca?.nome ?? '').toLowerCase().includes(q)
    )
  })

  const podeEditarCatalogo = computed(() => authStore.hasPermission('EDITAR_TELA_CATALOGO_MODELOS'))
  const podeAcessarRotas = computed(() => authStore.hasPermission('TELA_CONSTRUTOR_ROTA'))

  const stats = computed(() => {
    const ativos = modelos.value.filter((m) => m.ativo !== false)
    return {
      total: ativos.length,
      emTeste: ativos.filter((m) => m.status === 'EM_TESTE').length,
      liberados: ativos.filter((m) => m.status === 'LIBERADO').length,
      cadastrados: ativos.filter((m) => m.status === 'CADASTRADO').length,
    }
  })

  const filteredCatalogo = computed(() => catalogoPecas.value)

  function addToast(type: 'success' | 'error', message: string) {
    const id = ++toastCounter
    toasts.value.push({ id, type, message })
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id)
    }, 4500)
  }

  function sanitizeCodigoProduto(event: Event) {
    const input = event.target as HTMLInputElement
    const codigo = input.value.replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 50)
    form.value.codigoProduto = codigo
    input.value = codigo
  }

  async function fetchModelos(force = false) {
    loading.value = true
    try {
      const data = await configStore.getCatalogoModelos(force)
      modelos.value = data as any
    } catch {
      addToast('error', 'Erro ao carregar catálogo de modelos.')
    } finally {
      loading.value = false
    }
  }

  async function fetchMarcas(force = false) {
    try {
      const data = await configStore.getMarcas(force)
      marcas.value = data as any
    } catch {
      addToast('error', 'Erro ao carregar marcas.')
    }
  }

  async function handleMarcaCreated(marca: Marca) {
    configStore.invalidateMarcas()
    await fetchMarcas(true)
    form.value.marcaId = marca.id
    addToast('success', `Marca "${marca.nome}" cadastrada e selecionada.`)
  }

  async function handleMarcaUpdated(marca: Marca) {
    configStore.invalidateMarcas()
    await fetchMarcas(true)
    if (!marca.ativo && form.value.marcaId === marca.id) {
      form.value.marcaId = ''
    }
  }

  async function fetchStep2Options() {
    try {
      maquinasCorte.value = await configStore.getMaquinasCorte()
    } catch (err) {
      devError('[GestaoModelosView] Erro ao buscar máquinas de corte:', err)
    }
  }

  function clearCatalogoSearchPending() {
    if (catalogoSearchTimer) {
      clearTimeout(catalogoSearchTimer)
      catalogoSearchTimer = null
    }
    catalogoAbortController?.abort()
    catalogoAbortController = null
  }

  async function buscarCatalogoPecasRemoto(termoRaw: string, options?: { immediate?: boolean }) {
    const q = termoRaw.trim()
    clearCatalogoSearchPending()

    if (!q || (!options?.immediate && q.length < CATALOGO_SEARCH_MIN_CHARS)) {
      catalogoPecas.value = []
      loadingCatalogoPecas.value = false
      return
    }

    const controller = new AbortController()
    catalogoAbortController = controller
    loadingCatalogoPecas.value = true

    try {
      const { data } = await api.get<CatalogoItem[] | { data: CatalogoItem[] }>('/catalogo-pecas', {
        params: {
          q,
          page: 1,
          limit: CATALOGO_SEARCH_LIMIT,
        },
        signal: controller.signal,
      })

      if (catalogoAbortController !== controller) return
      if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.data)) {
        catalogoPecas.value = data.data
      } else {
        catalogoPecas.value = Array.isArray(data) ? data : []
      }
    } catch (err: any) {
      if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
        return
      }
      devError('[GestaoModelosView] Erro ao buscar catálogo de peças:', err)
    } finally {
      if (catalogoAbortController === controller) {
        loadingCatalogoPecas.value = false
        catalogoAbortController = null
      }
    }
  }

  function searchCatalogoImmediate() {
    const q = searchPecaText.value.trim()
    if (!q) return
    showAutocomplete.value = true
    void buscarCatalogoPecasRemoto(q, { immediate: true })
  }

  watch(searchPecaText, (novoTermo) => {
    const q = novoTermo.trim()
    if (catalogoSearchTimer) {
      clearTimeout(catalogoSearchTimer)
      catalogoSearchTimer = null
    }

    if (q.length < CATALOGO_SEARCH_MIN_CHARS) {
      catalogoAbortController?.abort()
      catalogoAbortController = null
      catalogoPecas.value = []
      loadingCatalogoPecas.value = false
      return
    }

    catalogoSearchTimer = setTimeout(() => {
      catalogoSearchTimer = null
      void buscarCatalogoPecasRemoto(q)
    }, CATALOGO_SEARCH_DEBOUNCE_MS)
  })

  function advanceToStep2() {
    formErrors.value = {}

    const codigoTrim = form.value.codigoProduto.trim()
    if (!form.value.marcaId.trim()) formErrors.value.marcaId = 'Selecione uma marca.'
    if (!codigoTrim) formErrors.value.codigoProduto = 'Código do produto é obrigatório.'
    else if (codigoTrim.length > 50 || !CODIGO_PRODUTO_REGEX.test(codigoTrim))
      formErrors.value.codigoProduto = 'Use apenas caracteres alfanuméricos (e . _ / -) com até 50 caracteres.'
    if (!form.value.nome.trim()) formErrors.value.nome = 'Nome do modelo é obrigatório.'

    if (Object.keys(formErrors.value).length > 0) return
    modalStep.value = 2
  }

  function addPecaFromCatalogo(item: CatalogoItem) {
    const jaExiste = pecasSelecionadas.value.some((p) => p.catalogoPecaId === item.id)
    if (jaExiste) {
      addToast('error', `A peça ${item.numero} - ${item.nome} já foi adicionada.`)
      return
    }

    const defaultMaquinaId = maquinasCorte.value[0]?.id || ''

    pecasSelecionadas.value.push({
      catalogoPecaId: item.id,
      numero: item.numero,
      nome: item.nome,
      codigoOriginal: item.codigoOriginal,
      setorCorteOpcaoId: defaultMaquinaId,
    })

    searchPecaText.value = ''
    showAutocomplete.value = false
  }

  function vincularPecaExistente(peca: PecaSelecionada, catalogoPecaId: string) {
    const item = catalogoPecas.value.find((opcao) => opcao.id === catalogoPecaId)
    if (!item) return
    const duplicada = pecasSelecionadas.value.some(
      (outra) => outra !== peca && outra.catalogoPecaId === item.id
    )
    if (duplicada) {
      peca.catalogoPecaId = ''
      addToast('error', `A peça ${item.numero} - ${item.nome} já está vinculada a este modelo.`)
      return
    }
    peca.catalogoPecaId = item.id
    peca.numero = item.numero
    peca.nome = item.nome
    peca.codigoOriginal = item.codigoOriginal
  }

  function removePeca(index: number) {
    pecasSelecionadas.value.splice(index, 1)
  }

  async function handleCreateModelo() {
    formErrors.value = {}

    if (!form.value.marcaId.trim()) formErrors.value.marcaId = 'Selecione uma marca.'
    if (!form.value.codigoProduto.trim()) formErrors.value.codigoProduto = 'Código do produto é obrigatório.'
    if (!form.value.nome.trim()) formErrors.value.nome = 'Nome do modelo é obrigatório.'

    if (Object.keys(formErrors.value).length > 0) {
      modalStep.value = 1
      return
    }

    loadingCreate.value = true
    try {
      if (pecasSelecionadas.value.some((peca) => !peca.catalogoPecaId || !peca.setorCorteOpcaoId)) {
        addToast('error', 'Vincule cada peça do catálogo e selecione seu sub-setor de corte.')
        return
      }
      if (editingModeloId.value) {
        await api.put(`/admin/modelos/${editingModeloId.value}/pecas`, {
          pecas: pecasSelecionadas.value.map((peca) => ({
            id: peca.pecaModeloId,
            catalogoPecaId: peca.catalogoPecaId,
            setorCorteOpcaoId: peca.setorCorteOpcaoId,
          })),
        })
        addToast('success', `Peças do modelo "${form.value.nome}" atualizadas.`)
      } else {
        await api.post('/admin/modelos', {
          marcaId: form.value.marcaId,
          codigoProduto: form.value.codigoProduto.trim(),
          nome: form.value.nome.trim(),
          dataCorte: form.value.dataCorte ? form.value.dataCorte : null,
          pecas: pecasSelecionadas.value.map((peca) => ({
            catalogoPecaId: peca.catalogoPecaId,
            setorCorteOpcaoId: peca.setorCorteOpcaoId,
          })),
        })
        addToast('success', `Modelo "${form.value.nome}" cadastrado com sucesso.`)
      }
      configStore.invalidateModelos()
      await fetchModelos(true)
      closeModal()
    } catch (err: any) {
      const code = err?.response?.data?.code
      const serverMsg = err?.response?.data?.error

      if (code === 'MODELO_DUPLICATE_CODE') {
        modalStep.value = 1
        formErrors.value.codigoProduto = 'Este código de produto já está em uso.'
      } else {
        addToast('error', typeof serverMsg === 'string' ? serverMsg : 'Erro ao cadastrar modelo.')
      }
    } finally {
      loadingCreate.value = false
    }
  }

  function openModal() {
    editingModeloId.value = ''
    modalStep.value = 1
    form.value = { marcaId: '', codigoProduto: '', nome: '', dataCorte: '' }
    pecasSelecionadas.value = []
    formErrors.value = {}
    showModal.value = true
    void fetchStep2Options()
  }

  async function openEditPecas(modelo: Modelo) {
    editingModeloId.value = modelo.id
    modalStep.value = 2
    formErrors.value = {}
    searchPecaText.value = ''
    showModal.value = true
    await fetchStep2Options()
    try {
      const { data } = await api.get(`/admin/modelos/${modelo.id}`)
      form.value = {
        marcaId: data.marcaId,
        codigoProduto: data.codigoProduto,
        nome: data.nome,
        dataCorte: toDateInputValue(data.dataCorte),
      }
      pecasSelecionadas.value = (data.pecas || []).map((peca: any) => ({
        pecaModeloId: peca.id,
        catalogoPecaId: peca.catalogoPecaId || peca.catalogoPeca?.id || '',
        numero: peca.catalogoPeca?.numero || 'Vincular',
        nome: peca.catalogoPeca?.nome || peca.nome,
        codigoOriginal: peca.catalogoPeca?.codigoOriginal || null,
        setorCorteOpcaoId: peca.setorCorteOpcaoId || '',
      }))
    } catch (err: any) {
      closeModal()
      addToast('error', err?.response?.data?.error || 'Não foi possível carregar as peças deste modelo.')
    }
  }

  function closeModal() {
    clearCatalogoSearchPending()
    searchPecaText.value = ''
    catalogoPecas.value = []
    loadingCatalogoPecas.value = false
    showAutocomplete.value = false
    showModal.value = false
    editingModeloId.value = ''
  }

  function openHub(modelo: Modelo) {
    selectedHubModelo.value = modelo
    showHubModal.value = true
  }

  function closeHub() {
    showHubModal.value = false
    selectedHubModelo.value = null
  }

  function sanitizeEditCodigoProduto(event: Event) {
    const input = event.target as HTMLInputElement
    const codigo = input.value.replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 50)
    editDataForm.value.codigoProduto = codigo
    input.value = codigo
  }

  async function openEditDados(modelo: Modelo) {
    editingDataModelo.value = modelo
    editDataErrors.value = {}
    editDataForm.value = {
      marcaId: modelo.marcaId || modelo.marca?.id || '',
      codigoProduto: modelo.codigoProduto || '',
      nome: modelo.nome || '',
      dataCorte: toDateInputValue(modelo.dataCorte),
    }
    showEditDataModal.value = true
  }

  function closeEditDados() {
    if (loadingEditData.value) return
    showEditDataModal.value = false
    editingDataModelo.value = null
    editDataErrors.value = {}
  }

  async function handleUpdateModelo() {
    const target = editingDataModelo.value
    if (!target || loadingEditData.value) return

    editDataErrors.value = {}
    if (!editDataForm.value.marcaId.trim()) {
      editDataErrors.value.marcaId = 'Selecione uma marca.'
    }
    const editCodigoTrim = editDataForm.value.codigoProduto.trim()
    if (!editCodigoTrim) {
      editDataErrors.value.codigoProduto = 'Código do produto é obrigatório.'
    } else if (editCodigoTrim.length > 50 || !CODIGO_PRODUTO_REGEX.test(editCodigoTrim)) {
      editDataErrors.value.codigoProduto = 'Use apenas caracteres alfanuméricos (e . _ / -) com até 50 caracteres.'
    }
    if (!editDataForm.value.nome.trim()) {
      editDataErrors.value.nome = 'Nome do modelo é obrigatório.'
    }

    if (Object.keys(editDataErrors.value).length > 0) return

    loadingEditData.value = true
    try {
      await api.put(`/admin/modelos/${target.id}`, {
        marcaId: editDataForm.value.marcaId,
        codigoProduto: editDataForm.value.codigoProduto.trim(),
        nome: editDataForm.value.nome.trim(),
        dataCorte: editDataForm.value.dataCorte ? editDataForm.value.dataCorte : null,
      })
      addToast('success', `Dados do modelo "${editDataForm.value.nome.trim()}" atualizados.`)
      configStore.invalidateModelos()
      await fetchModelos(true)
      showEditDataModal.value = false
      editingDataModelo.value = null
    } catch (err: any) {
      const code = err?.response?.data?.code
      const serverMsg = err?.response?.data?.error
      if (code === 'MODELO_DUPLICATE_CODE') {
        editDataErrors.value.codigoProduto = 'Este código de produto já está em uso.'
      } else {
        addToast('error', typeof serverMsg === 'string' ? serverMsg : 'Erro ao atualizar dados do modelo.')
      }
    } finally {
      loadingEditData.value = false
    }
  }

  async function handleToggleAtivoModelo(modelo: Modelo) {
    if (loadingToggleAtivo.value) return
    const isAtivo = modelo.ativo !== false
    const confirmed = await confirm({
      title: isAtivo ? 'Inativar modelo' : 'Reativar modelo',
      message: isAtivo
        ? `Deseja inativar o modelo "${modelo.nome}" (${modelo.codigoProduto})? Ele deixará de aparecer para novas ordens de teste.`
        : `Deseja reativar o modelo "${modelo.nome}" (${modelo.codigoProduto}) no catálogo?`,
      confirmLabel: isAtivo ? 'Inativar' : 'Reativar',
      cancelLabel: 'Cancelar',
    })
    if (!confirmed) return

    loadingToggleAtivo.value = true
    try {
      if (isAtivo) {
        await api.delete(`/admin/modelos/${modelo.id}`)
        addToast('success', `Modelo "${modelo.nome}" inativado com sucesso.`)
      } else {
        await api.put(`/admin/modelos/${modelo.id}`, { ativo: true })
        addToast('success', `Modelo "${modelo.nome}" reativado com sucesso.`)
      }
      configStore.invalidateModelos()
      await fetchModelos(true)
    } catch (err: any) {
      const serverMsg = err?.response?.data?.error
      addToast('error', typeof serverMsg === 'string' ? serverMsg : 'Erro ao alterar status do modelo.')
    } finally {
      loadingToggleAtivo.value = false
    }
  }

  onMounted(async () => {
    await Promise.all([fetchModelos(), fetchMarcas()])
  })

  onUnmounted(() => {
    clearCatalogoSearchPending()
  })

  return {
    modelos,
    marcas,
    loading,
    loadingCreate,
    showModal,
    showBrandManager,
    modalStep,
    editingModeloId,
    searchQuery,
    toasts,
    form,
    formErrors,
    pecasSelecionadas,
    catalogoPecas,
    loadingCatalogoPecas,
    maquinasCorte,
    searchPecaText,
    showAutocomplete,
    filteredModelos,
    podeEditarCatalogo,
    podeAcessarRotas,
    stats,
    filteredCatalogo,
    selectedHubModelo,
    showHubModal,
    showEditDataModal,
    editingDataModelo,
    loadingEditData,
    editDataForm,
    editDataErrors,
    loadingToggleAtivo,
    getStatusBadge: getModeloStatusBadge,
    addToast,
    sanitizeCodigoProduto,
    sanitizeEditCodigoProduto,
    fetchModelos,
    handleMarcaCreated,
    handleMarcaUpdated,
    advanceToStep2,
    searchCatalogoImmediate,
    addPecaFromCatalogo,
    vincularPecaExistente,
    removePeca,
    handleCreateModelo,
    openModal,
    openEditPecas,
    closeModal,
    openHub,
    closeHub,
    openEditDados,
    closeEditDados,
    handleUpdateModelo,
    handleToggleAtivoModelo,
  }
}
