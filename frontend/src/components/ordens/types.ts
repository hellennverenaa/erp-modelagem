import type { ModeloIdentificacao, PecaModelo, RotaModeloItem } from '../../api/modelos.types'

interface ModeloOrdem extends ModeloIdentificacao {
  dataCorte?: string | null
  pecas?: PecaModelo[]
  rotas?: RotaModeloItem[]
}

export interface DossieResumo {
  id: string
  status: string
  geradoEm?: string | null
  tamanhoBytes?: number | null
}

export interface AprovacaoFinalResumo {
  id: string
  resultado: 'APROVADO' | 'APROVADO_CONCESSAO' | 'REPROVADO'
  justificativa: string
  dataAprovacao: string
  aprovador?: {
    id: string
    nomeCompleto?: string
    usuario?: string
  } | null
}

export interface RotaSnapshotOrdem {
  versao: number
  plantaId: string
  etapas: Array<{
    setorId: string
    nome: string
    ordem: number
    obrigatorio: boolean
  }>
}

export interface OrdemTeste {
  id: string
  codigoBarras: string
  modeloId: string
  plantaId: string
  prioridadePcp: string
  status: string
  liberadoProducao: boolean
  possuiCaixaTeste: boolean | null
  permitirAvancoParcial?: boolean
  observacoes: string | null
  dataFimReal?: string | null
  slasPorSetor?: Record<string, number> | null
  pecasRemanejadas?: Record<string, string> | null
  rotaSnapshot?: RotaSnapshotOrdem | null
  dossie?: DossieResumo | null
  aprovacaoFinal?: AprovacaoFinalResumo | null
  createdAt: string
  updatedAt: string
  modelo?: ModeloOrdem
}

export interface Planta {
  id: string
  nome: string
  cidade: string | null
  estado: string | null
}

export interface SetorInfo {
  id: string
  nome: string
  tipoSetor?: string | null
}

export interface OperadorInfo {
  id: string
  nomeCompleto: string
  usuario: string
}

export interface EstacaoInfo {
  id?: string
  nome?: string
  codigo?: string
}

export interface RastreamentoHistorico {
  id: string
  ordemTesteId: string
  setorId: string
  tipoLote: string
  dataEntrada: string | null
  dataSaida: string | null
  tempoPermanenciaMin: number | null
  status: string
  setor: SetorInfo | null
  operadorEntrada: OperadorInfo | null
  operadorSaida: OperadorInfo | null
  estacao?: EstacaoInfo | null
  itens?: RastreamentoHistorico[]
}

export interface HistoricoResponse {
  ordemTesteId: string
  total: number
  historico: RastreamentoHistorico[]
}

export interface TicketSetorInfo {
  id: string
  codigoBarras: string
  tipoLote: 'LOTE_PRINCIPAL' | 'CAIXA_TESTE'
  ordemEtapa: number
  rotaVersao: number
  setorNomeSnapshot: string
}

export interface TicketsSetorResponse {
  ordemTesteId: string
  codigoBarras: string
  modeloNome: string
  rotaCongelada?: boolean
  tickets: TicketSetorInfo[]
}

export interface SlaSetorFormItem {
  setorKey: string
  setorNome: string
  valor: number
  unidade: 'min' | 'h' | 'd'
}

export type GrupoImpressaoTickets = 'LOTE_PRINCIPAL' | 'CAIXA_TESTE' | 'CORTE' | 'TODOS'
