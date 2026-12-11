export interface EventoHistoricoFormatavel {
  acao: string
  rotuloAcao: string
  descricao: string
  dadosAnteriores: Record<string, unknown> | null
  dadosNovos: Record<string, unknown> | null
  detalhes: Record<string, unknown> | null
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UPPER_SNAKE_REGEX = /^[A-Z0-9]+(_[A-Z0-9]+)+$/

export const TRADUCOES_ENUM: Record<string, string> = {
  CAIXA_TESTE: 'Caixa Teste',
  LOTE_PRINCIPAL: 'Lote Principal',
  AGUARDANDO_MODELAGEM: 'Aguardando Modelagem',
  AGUARDANDO_MATERIAL: 'Aguardando Material',
  CONFERENCIA_INICIAL: 'Conferência Inicial',
  AGUARDANDO_VALIDACAO: 'Aguardando Validação',
  EM_CORTE: 'Em Corte',
  INSPECAO_QUALIDADE: 'Inspeção de Qualidade',
  EM_RETRABALHO: 'Em Retrabalho',
  SERIGRAFIA: 'Serigrafia',
  APOIO: 'Apoio',
  BORDADO: 'Bordado',
  COSTURA_PROGRAMADA: 'Costura Programada',
  COSTURA: 'Costura',
  PRE_FABRICADO: 'Pré-Fabricado',
  MONTAGEM: 'Montagem',
  VULCANIZADO: 'Vulcanizado',
  LABORATORIO: 'Laboratório',
  AGUARDANDO_RESULTADO_FINAL: 'Aguardando Avaliação',
  APROVACAO_CONCESSAO: 'Aprovação com Concessão',
  APROVADO: 'Aprovado',
  REPROVADO: 'Reprovado',
  LIBERADO_PRODUCAO: 'Liberado para Produção',
  EM_PROCESSO: 'Em Processo',
  CONCLUIDO: 'Concluído',
  APROVADO_PARCIAL: 'Aprovado Parcialmente',
  APROVADO_CONCESSAO: 'Aprovado com Concessão',
  CONFORME: 'Conforme',
  NAO_CONFORME: 'Não Conforme',
  REUNIAO_CONSENSO: 'Reunião de Consenso',
  INTERMEDIARIA: 'Intermediária',
  SAIDA_SETOR: 'Saída de Setor',
  FORMAL: 'Formal',
  LABORATORIO_APOIO: 'Laboratório de Apoio',
  PARCIAL: 'Parcial',
  FINAL: 'Final',
  TOTAL: 'Fluxo Total',
  BAIXA: 'Baixa',
  MEDIA: 'Média',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
}

const ENUM_TOKEN_REGEX = new RegExp(`\\b(${Object.keys(TRADUCOES_ENUM).join('|')})\\b`, 'g')

const CAMPOS_IGNORADOS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'created_at',
  'updated_at',
  'passwordHash',
  'senhaHash',
  'descricao',
  'tipo',
  'declaracao',
  'operacao',
  'modoAtualizacao',
  'responsavel',
])

const ROTULOS_CAMPOS: Record<string, string> = {
  versao: 'Versão',
  ativo: 'Status',
  nome: 'Nome',
  permitido: 'Permissão',
  slaPadraoMin: 'SLA padrão',
  slaAlvoMin: 'SLA alvo',
  status: 'Status',
  liberadoProducao: 'Liberado para produção',
  permitirAvancoParcial: 'Avanço parcial',
  possuiCaixaTeste: 'Caixa Teste',
  interrompeSla: 'Interrompe SLA',
  podeInterromperSla: 'Pode pausar SLA',
  dataCorte: 'Previsão de corte',
  tipoLote: 'Lote',
  resultado: 'Resultado',
  justificativa: 'Justificativa',
  motivo: 'Motivo',
  observacao: 'Observação',
  observacoes: 'Observação',
  comentario: 'Comentário',
  resolucao: 'Resolução',
  estacao: 'Estação',
  modelo: 'Modelo',
  gravidade: 'Gravidade',
  setorDestino: 'Setor de destino',
  valor: 'Valor',
  valorJson: 'Valor',
  ordem: 'Ordem',
  ordemFluxo: 'Ordem no fluxo',
  exigeChecklist: 'Exige checklist',
  bloqueiaSeDivergencia: 'Bloqueia divergência',
  cidade: 'Cidade',
  estado: 'UF',
  codigoBarras: 'Código de barras',
  codigoProduto: 'Código do produto',
  label: 'Rótulo',
}

function capitalizarPrimeiraLetra(texto: string): string {
  const limpo = texto.trim()
  if (!limpo) return ''
  return limpo.charAt(0).toLocaleUpperCase('pt-BR') + limpo.slice(1)
}

function ehCampoTecnico(chave: string): boolean {
  return CAMPOS_IGNORADOS.has(chave) || /(Id|_id)$/.test(chave)
}

export function traduzirValorEnum(valor: string): string {
  const limpo = valor.trim()
  if (!limpo) return ''
  const upper = limpo.toUpperCase()
  if (TRADUCOES_ENUM[upper]) return TRADUCOES_ENUM[upper]
  if (UPPER_SNAKE_REGEX.test(limpo)) {
    return capitalizarPrimeiraLetra(limpo.toLocaleLowerCase('pt-BR').replace(/_/g, ' '))
  }
  return limpo.replace(ENUM_TOKEN_REGEX, (token) => TRADUCOES_ENUM[token] ?? token)
}

function formatarNomeCampo(campo: string): string {
  if (ROTULOS_CAMPOS[campo]) return ROTULOS_CAMPOS[campo]
  const comEspacos = campo
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase()
  return capitalizarPrimeiraLetra(comEspacos)
}

function formatarValorLegivel(campo: string, valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === '') return 'Não informado'
  if (typeof valor === 'boolean') {
    if (campo === 'ativo') return valor ? 'Ativo' : 'Inativo'
    return valor ? 'Sim' : 'Não'
  }
  if (typeof valor === 'number') {
    if (campo === 'slaPadraoMin' || campo === 'slaAlvoMin') return `${valor} min`
    return String(valor)
  }
  if (typeof valor === 'string') {
    const limpo = valor.trim()
    if (!limpo) return 'Não informado'
    if (UUID_REGEX.test(limpo)) return null
    return traduzirValorEnum(limpo)
  }
  if (Array.isArray(valor)) {
    const itens = valor
      .filter((item) => item === null || typeof item !== 'object')
      .map((item) => traduzirValorEnum(String(item)))
      .filter((item) => Boolean(item) && !UUID_REGEX.test(item))
    return itens.length > 0 ? itens.join(', ') : null
  }
  return null
}

function lerString(obj: Record<string, unknown> | null, chave: string): string {
  const raw = obj?.[chave]
  return typeof raw === 'string' ? raw.trim() : ''
}

function obterResumoAlteracoes(evento: EventoHistoricoFormatavel): string[] {
  const linhas: string[] = []
  const anteriores = evento.dadosAnteriores ?? {}
  const novos = evento.dadosNovos ?? {}
  const detalhes = evento.detalhes ?? {}
  const omitirResultadoVeredito = evento.acao === 'VEREDITO_FINAL_REGISTRADO' && 'status' in novos

  const chavesDiff = Array.from(new Set([...Object.keys(anteriores), ...Object.keys(novos)]))
    .filter((chave) => !ehCampoTecnico(chave))
    .filter((chave) => !(omitirResultadoVeredito && chave === 'resultado'))

  for (const chave of chavesDiff) {
    const temAntes = chave in anteriores
    const temDepois = chave in novos
    const rotulo = formatarNomeCampo(chave)

    if (temAntes && temDepois) {
      const antesFmt = formatarValorLegivel(chave, anteriores[chave])
      const depoisFmt = formatarValorLegivel(chave, novos[chave])
      if (antesFmt !== null && depoisFmt !== null && antesFmt !== depoisFmt) {
        linhas.push(`${rotulo}: ${antesFmt} → ${depoisFmt}`)
      }
    } else if (temDepois) {
      const depoisFmt = formatarValorLegivel(chave, novos[chave])
      if (depoisFmt !== null && depoisFmt !== 'Não informado') {
        linhas.push(`${rotulo}: ${depoisFmt}`)
      }
    } else if (temAntes) {
      const antesFmt = formatarValorLegivel(chave, anteriores[chave])
      if (antesFmt !== null && antesFmt !== 'Não informado') {
        linhas.push(`${rotulo} anterior: ${antesFmt}`)
      }
    }
  }

  for (const [chave, valor] of Object.entries(detalhes)) {
    if (ehCampoTecnico(chave)) continue
    if (chave in novos || chave in anteriores) continue
    const fmt = formatarValorLegivel(chave, valor)
    if (fmt !== null && fmt !== 'Não informado') {
      linhas.push(`${formatarNomeCampo(chave)}: ${fmt}`)
    }
  }

  return linhas
}

function formatarAcaoSimples(evento: EventoHistoricoFormatavel): string | null {
  const detalhes = evento.detalhes ?? evento.dadosNovos ?? {}
  const lote = lerString(detalhes, 'tipoLote')
  const loteLabel = lote ? traduzirValorEnum(lote) : ''
  const estacao = lerString(detalhes, 'estacao')

  if (evento.acao === 'BIPAGEM_ENTRADA' || evento.acao === 'BIPAGEM_SAIDA') {
    const base = evento.acao === 'BIPAGEM_ENTRADA' ? 'Entrada registrada' : 'Saída registrada'
    const partes = [loteLabel ? `${base} — ${loteLabel}` : base]
    if (estacao) partes.push(`Estação: ${estacao}`)
    return partes.join(' · ')
  }

  if (evento.acao === 'INSPECAO_REGISTRADA') {
    const resultado = lerString(detalhes, 'resultado').toUpperCase()
    const tituloResultado: Record<string, string> = {
      APROVADO: 'Inspeção aprovada',
      REPROVADO: 'Inspeção reprovada',
      APROVADO_PARCIAL: 'Inspeção aprovada parcialmente',
      APROVADO_CONCESSAO: 'Inspeção aprovada com concessão',
    }
    const base = tituloResultado[resultado] ?? 'Inspeção registrada'
    const partes = [loteLabel ? `${base} — ${loteLabel}` : base]
    const obs = lerString(detalhes, 'observacoes')
    if (obs) partes.push(`Observação: ${traduzirValorEnum(obs)}`)
    return partes.join(' · ')
  }

  if (evento.acao === 'APROVACAO_FINAL') {
    const resultado = lerString(detalhes, 'resultado').toUpperCase()
    const tituloResultado: Record<string, string> = {
      APROVADO: 'Aprovado para produção',
      APROVADO_CONCESSAO: 'Aprovado com concessão',
      REPROVADO: 'Reprovado',
    }
    const base = tituloResultado[resultado] ?? 'Avaliação final registrada'
    const justificativa = lerString(detalhes, 'justificativa')
    return justificativa ? `${base} — Justificativa: ${traduzirValorEnum(justificativa)}` : base
  }

  if (evento.acao === 'SETOR_VALIDADO') {
    const aprovado = detalhes.aprovado
    const base = aprovado === true ? 'Setor aprovado' : aprovado === false ? 'Setor reprovado' : 'Validação registrada'
    const comentario = lerString(detalhes, 'comentario')
    return comentario ? `${base} — ${traduzirValorEnum(comentario)}` : base
  }

  if (
    evento.acao === 'TRANSFERENCIA_PARCIAL' ||
    evento.acao === 'TRANSFERENCIA_FINAL' ||
    evento.acao === 'TRANSFERENCIA_CONCLUSAO_FINAL'
  ) {
    const base = traduzirValorEnum(evento.descricao || formatarTituloEvento(evento))
    const obs = lerString(detalhes, 'observacao')
    const partes = [loteLabel ? `${base} — ${loteLabel}` : base]
    if (obs) partes.push(traduzirValorEnum(obs))
    return partes.join(' · ')
  }

  if (evento.acao === 'ORDEM_CRIADA') {
    const modelo = lerString(detalhes, 'modelo')
    const codigo = lerString(detalhes, 'codigoProduto')
    if (modelo) return codigo ? `Modelo ${modelo} (${codigo})` : `Modelo ${modelo}`
  }

  if (evento.acao === 'OCORRENCIA_REGISTRADA') {
    const base = traduzirValorEnum(evento.descricao || '')
    const descDetalhes = lerString(detalhes, 'descricao')
    const gravidade = lerString(detalhes, 'gravidade')
    const partes: string[] = []
    if (base) partes.push(base)
    if (descDetalhes && descDetalhes !== base) partes.push(traduzirValorEnum(descDetalhes))
    if (gravidade) partes.push(`Gravidade: ${traduzirValorEnum(gravidade)}`)
    return partes.join(' · ')
  }

  if (evento.acao === 'OCORRENCIA_RESOLVIDA') {
    const base = traduzirValorEnum(evento.descricao || '')
    const resolucao = lerString(detalhes, 'resolucao')
    return [base, resolucao ? traduzirValorEnum(resolucao) : ''].filter(Boolean).join(' — ')
  }

  if (
    evento.acao === 'RETRABALHO_REGISTRADO' ||
    evento.acao === 'RETRABALHO_INICIADO' ||
    evento.acao === 'RETRABALHO_CONCLUIDO'
  ) {
    const destino = lerString(detalhes, 'setorDestino')
    const descDetalhes = lerString(detalhes, 'descricao')
    const partes: string[] = []
    if (destino) partes.push(`Destino: ${destino}`)
    if (descDetalhes) partes.push(traduzirValorEnum(descDetalhes))
    return partes.join(' · ')
  }

  return null
}

export function formatarTituloEvento(evento: Pick<EventoHistoricoFormatavel, 'rotuloAcao' | 'acao'>): string {
  const bruto = evento.rotuloAcao?.trim() || evento.acao?.trim() || 'Evento registrado'
  if (UPPER_SNAKE_REGEX.test(bruto)) {
    return traduzirValorEnum(bruto)
  }
  return capitalizarPrimeiraLetra(bruto)
}

export function obterLinhaResumo(evento: EventoHistoricoFormatavel): string {
  const simples = formatarAcaoSimples(evento)
  if (simples !== null) return simples

  const alteracoes = obterResumoAlteracoes(evento)
  const titulo = formatarTituloEvento(evento).toLowerCase()
  const desc = evento.descricao?.trim() ? traduzirValorEnum(evento.descricao.trim()) : ''
  const descRedundante =
    !desc ||
    desc.toLowerCase() === titulo ||
    evento.acao === 'VEREDITO_FINAL_REGISTRADO'

  const partes: string[] = []
  if (!descRedundante) {
    partes.push(desc)
  }
  if (alteracoes.length > 0) {
    partes.push(alteracoes.join(' · '))
  }
  return partes.join(' — ')
}
