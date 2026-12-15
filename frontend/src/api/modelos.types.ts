export interface CatalogoPecaItem {
  id: string
  numero: string
  nome: string
  codigoOriginal: string | null
}

interface SetorCorteOpcao {
  id: string
  valor: string
  label: string
}

export interface PecaModelo {
  id: string
  nome: string
  codigoBarras: string | null
  descricao: string | null
  catalogoPecaId: string | null
  setorCorteOpcaoId: string | null
  setorCorteOpcao?: SetorCorteOpcao | null
}

export interface PecaModeloDetalhe extends PecaModelo {
  catalogoPeca: CatalogoPecaItem | null
  setorCorteOpcao: SetorCorteOpcao | null
}

export interface RotaModeloItem {
  id: string
  ordem: number
  obrigatorio: boolean
  slaAlvoMin?: number | null
  setor: { id: string; nome: string }
}

export interface ModeloIdentificacao {
  id: string
  nome: string
  codigoProduto: string
}

export interface ModeloDisponivel extends ModeloIdentificacao {
  marcaId: string
  marca: { id: string; nome: string; ativo: boolean } | null
  dataCorte: string | null
  status: string
  ativo: boolean
  createdAt: string
}

export interface ModeloCatalogo extends ModeloDisponivel {
  pecasCount: number
}

export interface ModeloDetalhe extends ModeloDisponivel {
  pecas: PecaModeloDetalhe[]
  rotas: RotaModeloItem[]
}
