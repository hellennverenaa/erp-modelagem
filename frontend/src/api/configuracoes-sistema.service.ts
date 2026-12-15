import api from './axios'

export type TipoConfiguracao = 'string' | 'number' | 'boolean' | 'json'
export type EscopoConfiguracao = 'global' | 'planta' | 'setor'

export interface ConfiguracaoSistemaItem {
  id: string
  chave: string
  categoria: string
  tipo: TipoConfiguracao
  valorJson: any
  escopo: EscopoConfiguracao
  escopoId: string | null
  descricao: string
  editavel: boolean
  ativo: boolean
  versao: number
  atualizadoPorId: string | null
  createdAt: string
  updatedAt: string
}

export interface ConfiguracaoHistoricoItem {
  id: string
  configuracaoId: string
  valorAnterior: any
  valorNovo: any
  usuarioId: string | null
  usuarioNome: string
  justificativa: string | null
  createdAt: string
  configuracao?: {
    id: string
    chave: string
    descricao: string
    categoria: string
    tipo: string
  }
}

export interface TransicaoFluxoItem {
  id: string
  statusOrigem: string
  statusDestino: string
  acaoNecessaria: string
  permissaoNecessaria: string | null
  exigeChecklist: boolean
  bloqueiaSeDivergencia: boolean
  setorTipo: string | null
  descricao: string | null
  ativo: boolean
  ordem: number
  createdAt: string
  updatedAt: string
}

export interface ConfigOpcaoItem {
  id: string
  categoriaId: string
  valor: string
  label: string
  ordem: number
  ativo: boolean
}

export interface ConfigCategoriaItem {
  id: string
  slug: string
  nomeExibicao: string
  descricao: string | null
  ativo: boolean
  opcoes?: ConfigOpcaoItem[]
}

export interface PlantaItem {
  id: string
  nome: string
  endereco: string | null
  cidade: string | null
  estado: string | null
  ativo: boolean
  createdAt: string
}

export interface SetorItem {
  id: string
  nome: string
  plantaId: string
  tipoOpcaoId: string
  tipoOpcaoValor?: string | null
  tipoOpcaoLabel?: string | null
  ordemFluxo: number
  isCondicional: boolean
  slaPadraoMin: number
  ativo: boolean
  createdAt: string
}

export interface MarcaItem {
  id: string
  nome: string
  corHex?: string | null
  ativo: boolean
}

function validarLista<T>(data: T[]): T[] {
  if (!Array.isArray(data)) throw new Error('Resposta inválida ao carregar lista de configurações.')
  return data
}

export const configuracoesSistemaService = {
  async listarConfiguracoes(filtros?: { categoria?: string; escopo?: string }): Promise<ConfiguracaoSistemaItem[]> {
    const { data } = await api.get<ConfiguracaoSistemaItem[]>('/configuracoes', { params: filtros })
    return validarLista(data)
  },

  async obterConfiguracaoPorChave(chave: string): Promise<ConfiguracaoSistemaItem> {
    const { data } = await api.get<ConfiguracaoSistemaItem>(`/configuracoes/${encodeURIComponent(chave)}`)
    return data
  },

  async atualizarConfiguracao(
    chave: string,
    payload: { valor: any; justificativa?: string }
  ): Promise<{ mensagem: string; configuracao: ConfiguracaoSistemaItem }> {
    const { data } = await api.put<{ mensagem: string; configuracao: ConfiguracaoSistemaItem }>(
      `/configuracoes/${encodeURIComponent(chave)}`,
      payload
    )
    return data
  },

  async obterHistoricoChave(chave: string): Promise<ConfiguracaoHistoricoItem[]> {
    const { data } = await api.get<ConfiguracaoHistoricoItem[]>(`/configuracoes/${encodeURIComponent(chave)}/historico`)
    return data || []
  },

  async obterHistoricoGeral(limite = 50): Promise<ConfiguracaoHistoricoItem[]> {
    const { data } = await api.get<ConfiguracaoHistoricoItem[]>('/configuracoes/historico', {
      params: { limite }
    })
    return data || []
  },

  async listarTransicoes(): Promise<TransicaoFluxoItem[]> {
    const { data } = await api.get<TransicaoFluxoItem[]>('/admin/transicoes-fluxo')
    return validarLista(data)
  },

  async criarTransicao(payload: {
    statusOrigem: string
    statusDestino: string
    acaoNecessaria: string
    permissaoNecessaria?: string | null
    exigeChecklist?: boolean
    bloqueiaSeDivergencia?: boolean
    descricao?: string | null
    ordem?: number
    ativo?: boolean
  }): Promise<{ mensagem: string; transicao: TransicaoFluxoItem }> {
    const { data } = await api.post<{ mensagem: string; transicao: TransicaoFluxoItem }>(
      '/admin/transicoes-fluxo',
      payload
    )
    return data
  },

  async atualizarTransicao(
    id: string,
    payload: Partial<Pick<TransicaoFluxoItem, 'ativo' | 'exigeChecklist' | 'bloqueiaSeDivergencia' | 'descricao' | 'ordem'>>
  ): Promise<{ mensagem: string; transicao: TransicaoFluxoItem }> {
    const { data } = await api.patch<{ mensagem: string; transicao: TransicaoFluxoItem }>(
      `/admin/transicoes-fluxo/${encodeURIComponent(id)}`,
      payload
    )
    return data
  },

  async excluirTransicao(id: string): Promise<{ mensagem: string; transicao: Pick<TransicaoFluxoItem, 'id' | 'statusOrigem' | 'statusDestino' | 'acaoNecessaria'> }> {
    const { data } = await api.delete<{
      mensagem: string
      transicao: Pick<TransicaoFluxoItem, 'id' | 'statusOrigem' | 'statusDestino' | 'acaoNecessaria'>
    }>(`/admin/transicoes-fluxo/${encodeURIComponent(id)}`)
    return data
  },

  async listarCategorias(): Promise<ConfigCategoriaItem[]> {
    const { data } = await api.get<ConfigCategoriaItem[]>('/configuracoes/categorias')
    return validarLista(data)
  },

  async criarOpcao(payload: {
    categoria: string
    valor: string
    label: string
    ordem?: number
  }): Promise<{ mensagem: string; opcao: ConfigOpcaoItem }> {
    const { data } = await api.post<{ mensagem: string; opcao: ConfigOpcaoItem }>('/configuracoes/opcoes', payload)
    return data
  },

  async atualizarOpcao(
    id: string,
    payload: { label?: string; ativo?: boolean; ordem?: number }
  ): Promise<{ mensagem: string; opcao: ConfigOpcaoItem }> {
    const { data } = await api.patch<{ mensagem: string; opcao: ConfigOpcaoItem }>(
      `/configuracoes/opcoes/${encodeURIComponent(id)}`,
      payload
    )
    return data
  },

  async excluirOpcao(id: string): Promise<{ mensagem: string; opcao: ConfigOpcaoItem }> {
    const { data } = await api.delete<{ mensagem: string; opcao: ConfigOpcaoItem }>(
      `/configuracoes/opcoes/${encodeURIComponent(id)}`
    )
    return data
  },

  async listarPlantas(incluirInativas = true): Promise<PlantaItem[]> {
    const { data } = await api.get<PlantaItem[]>('/admin/plantas', {
      params: { incluirInativas },
      skipPlantaContext: true,
    })
    return validarLista(data)
  },

  async atualizarPlanta(
    id: string,
    payload: Partial<Pick<PlantaItem, 'nome' | 'endereco' | 'cidade' | 'estado' | 'ativo'>>
  ): Promise<{ mensagem: string; planta: PlantaItem }> {
    const { data } = await api.patch<{ mensagem: string; planta: PlantaItem }>(
      `/admin/plantas/${encodeURIComponent(id)}`,
      payload
    )
    return data
  },

  async listarSetores(incluirInativos = true, plantaId?: string): Promise<SetorItem[]> {
    const params: Record<string, unknown> = { incluirInativos }
    if (plantaId) {
      params.plantaId = plantaId
    }
    const { data } = await api.get<SetorItem[]>('/admin/setores', { params })
    return validarLista(data)
  },

  async atualizarSetor(
    id: string,
    payload: Partial<Pick<SetorItem, 'nome' | 'ordemFluxo' | 'isCondicional' | 'ativo' | 'slaPadraoMin'>>
  ): Promise<{ mensagem: string; setor: SetorItem }> {
    const { data } = await api.patch<{ mensagem: string; setor: SetorItem }>(
      `/admin/setores/${encodeURIComponent(id)}`,
      payload
    )
    return data
  },

  async listarMarcas(): Promise<MarcaItem[]> {
    try {
      const { data } = await api.get<MarcaItem[]>('/admin/marcas/gerenciamento')
      return validarLista(data)
    } catch (err: any) {
      if (err?.response?.status !== 404) throw err
      const { data } = await api.get<MarcaItem[]>('/admin/marcas')
      return validarLista(data)
    }
  },

  async atualizarMarca(
    id: string,
    payload: { nome?: string; corHex?: string | null; ativo?: boolean }
  ): Promise<MarcaItem> {
    const { data } = await api.patch<MarcaItem>(
      `/admin/marcas/${encodeURIComponent(id)}`,
      payload
    )
    return data
  },

  async excluirMarca(id: string): Promise<{ mensagem: string; marca: MarcaItem }> {
    const { data } = await api.delete<{ mensagem: string; marca: MarcaItem }>(
      `/admin/marcas/${encodeURIComponent(id)}`
    )
    return data
  }
}
