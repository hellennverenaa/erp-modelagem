export interface LeadTimeItem {
  ordemId?: string | null
  codigoBarras: string
  tipoLote: string
  leadTimeHoras: number
  modelo: string
  marca: string
  marcaCorHex?: string | null
  dataInicio: string
  status?: string
  etapaAtual?: string
}

export interface WipOrdemItem {
  ordemId: string
  ordemCodigo: string
  modeloNome: string
  marcaNome: string
  marcaCorHex?: string | null
  tipoLote: string
  setorAtual: string
  status: string
  dataInicio: string
}

export interface LeadTimeLoteDetalhe {
  ordemId: string
  ordemCodigo: string
  modeloNome: string
  marcaNome: string
  marcaCorHex?: string | null
  leadTimeHoras: number
  dataInicio: string
  dataFim: string | null
}

export interface KpiAData {
  totalOrdensAtivas: number
  mediaCaixaTeste: number
  mediaLotePrincipal: number
  grafico: LeadTimeItem[]
  ordensAtivas?: WipOrdemItem[]
  lotesCaixaTeste?: LeadTimeLoteDetalhe[]
  lotesLotePrincipal?: LeadTimeLoteDetalhe[]
}

export interface PecaAfetadaGargalo {
  id: string
  nome: string
  numero?: string | null
  setorCorte?: string | null
}

export interface GargaloItem {
  id: string
  ordemId?: string | null
  ordemCodigo?: string
  modeloNome?: string
  marcaNome?: string
  titulo: string
  descricao: string
  tipoOcorrencia: string
  gravidade: string
  status: string
  dataOcorrencia: string
  criadoEm?: string
  setorId: string
  setor: string
  setorNome?: string
  plantaId: string | null
  planta: string
  reportadoPor: string
  responsavelNome?: string
  interrompeSla?: boolean
  pecasAfetadas?: PecaAfetadaGargalo[]
  totalFotos: number
  fotos: string[]
  anexos?: string[]
}

export interface KpiBResumoItem {
  setorId: string | null
  setor: string
  plantaId: string | null
  planta: string
  gravidade: string
  quantidade: number
}

export interface FpySetor {
  setorId: string
  setor: string
  plantaId: string
  planta: string
  totalInspecoes: number
  aprovadasPrimeira: number
  fpyPercentual: number
}

export interface FpyInspecaoDetalhe {
  id: string
  ordemId: string | null
  ordemCodigo: string
  modeloNome: string
  marcaNome: string
  setorId: string
  setorNome: string
  resultado: string
  inspetoraNome: string
  dataInspecao: string
}

export interface KpiCData {
  fpyGlobal: number | null
  totalInspecoes: number
  setores: FpySetor[]
  inspecoes?: FpyInspecaoDetalhe[]
}

export interface RetrabalhoSetor {
  setorId: string
  setorOrigem: string
  plantaId: string
  planta: string
  totalRetrabalhos: number
  tempoMedioMin: number | null
  tiposDivergencia: string
  percentualDoTotal: number
}

export interface RetrabalhoCasoDetalhe {
  id: string
  ordemId: string | null
  ordemCodigo: string
  modeloNome: string
  marcaNome: string
  setorOrigemId: string
  setorOrigemNome: string
  motivo: string
  pecaNome: string
  dataHora: string
  tempoMin: number | null
  status: string
}

export interface KpiDData {
  totalRetrabalhos: number
  setores: RetrabalhoSetor[]
  casos?: RetrabalhoCasoDetalhe[]
}

export type DashboardDetailModalPayload =
  | {
      tipo: 'wip'
      totalOrdensAtivas: number
      ordens: WipOrdemItem[]
    }
  | {
      tipo: 'lead_time_caixa_teste'
      mediaHoras: number
      lotes: LeadTimeLoteDetalhe[]
    }
  | {
      tipo: 'lead_time_lote_principal'
      mediaHoras: number
      lotes: LeadTimeLoteDetalhe[]
    }
  | {
      tipo: 'variacao_lead_time'
      item: LeadTimeItem
    }
  | {
      tipo: 'ocorrencia'
      ocorrencia: GargaloItem
    }
  | {
      tipo: 'fpy'
      fpyGlobal: number | null
      totalInspecoes: number
      setorFiltro?: FpySetor | null
      inspecoes: FpyInspecaoDetalhe[]
    }
  | {
      tipo: 'retrabalho'
      totalRetrabalhos: number
      setorFiltro?: RetrabalhoSetor | null
      casos: RetrabalhoCasoDetalhe[]
    }

export interface DashboardPlantaOption {
  id: string
  nome: string
  ativo: boolean
}

export interface DashboardSetorOption {
  id: string
  nome: string
  plantaId: string
  planta: string
  ativo: boolean
}

export interface DashboardFilterOptions {
  acessoTodasPlantas: boolean
  plantaId: string | null
  plantas: DashboardPlantaOption[]
  setores: DashboardSetorOption[]
}
