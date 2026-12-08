<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Activity, ChevronLeft, ChevronRight, RefreshCw } from '@lucide/vue'
import api from '../api/axios'
import { authStore } from '../api/auth.store'
import PageHeader from '../components/ui/PageHeader.vue'
import FilterBar from '../components/ui/FilterBar.vue'

type CategoriaHistorico =
  | 'CONFIGURACAO'
  | 'MODELAGEM_ROTAS'
  | 'ORDEM'
  | 'BIPAGEM'
  | 'QUALIDADE'
  | 'OCORRENCIA'
  | 'RETRABALHO'
  | 'CHECKLIST'
  | 'CORTE_APOIO'
  | 'RBAC'

type ModuloHistorico =
  | 'TODOS'
  | 'MODELAGEM_ROTAS'
  | 'PRODUCAO'
  | 'ORDENS'
  | 'QUALIDADE'
  | 'CONFIGURACOES'
  | 'RBAC'

interface OpcaoHistorico {
  id: string
  nome: string
  plantaId?: string
  ativo?: boolean
}

interface OpcoesFiltro {
  acessoTodasPlantas: boolean
  plantaId: string | null
  plantas: OpcaoHistorico[]
  setores: OpcaoHistorico[]
  categorias: Array<{ chave: CategoriaHistorico; nome: string }>
  modulos: Array<{ chave: ModuloHistorico; nome: string }>
}

const CATEGORIAS_MODULO: Array<{ chave: ModuloHistorico; label: string }> = [
  { chave: 'TODOS', label: 'Todos' },
  { chave: 'MODELAGEM_ROTAS', label: 'Modelagem e Rotas' },
  { chave: 'PRODUCAO', label: 'Produção' },
  { chave: 'ORDENS', label: 'Ordens' },
  { chave: 'QUALIDADE', label: 'Qualidade' },
  { chave: 'CONFIGURACOES', label: 'Configurações' },
  { chave: 'RBAC', label: 'Acessos' },
]

interface EventoHistorico {
  id: string
  dataHora: string
  categoria: CategoriaHistorico
  acao: string
  rotuloAcao: string
  descricao: string
  usuario: { id: string | null; nome: string | null } | null
  responsavel: string | null
  planta: { id: string | null; nome: string | null } | null
  setor: { id: string | null; nome: string | null } | null
  ordem: { id: string | null; codigoBarras: string | null } | null
  entidade: { tipo: string; id: string }
  dadosAnteriores: Record<string, unknown> | null
  dadosNovos: Record<string, unknown> | null
  detalhes: Record<string, unknown> | null
}

const opcoes = ref<OpcoesFiltro>({
  acessoTodasPlantas: false,
  plantaId: null,
  plantas: [],
  setores: [],
  categorias: [],
  modulos: [],
})
const filtros = ref({
  plantaId: '',
  setorId: '',
  categoria: '' as CategoriaHistorico | '',
  modulo: 'TODOS' as ModuloHistorico,
  dataInicio: '',
  dataFim: '',
  busca: '',
})
const eventos = ref<EventoHistorico[]>([])
const pagina = ref(1)
const limite = ref(25)
const total = ref(0)
const totalPaginas = ref(0)
const carregandoFiltros = ref(true)
const erroFiltros = ref(false)
const carregando = ref(true)
const erroConsulta = ref(false)

const periodoInvalido = computed(() => Boolean(
  filtros.value.dataInicio && filtros.value.dataFim && filtros.value.dataInicio > filtros.value.dataFim,
))
const setoresVisiveis = computed(() => opcoes.value.setores.filter(
  setor => !filtros.value.plantaId || setor.plantaId === filtros.value.plantaId,
))
const paginaExibida = computed(() => Math.max(totalPaginas.value, 1))
const resumo = computed(() => `${total.value.toLocaleString('pt-BR')} registro${total.value === 1 ? '' : 's'}`)

async function carregarOpcoes() {
  carregandoFiltros.value = true
  erroFiltros.value = false
  try {
    const { data } = await api.get('/historico/filtros', {
      params: opcoes.value.acessoTodasPlantas && filtros.value.plantaId
        ? { plantaId: filtros.value.plantaId }
        : undefined,
    })
    opcoes.value = {
      acessoTodasPlantas: data.acessoTodasPlantas === true,
      plantaId: data.plantaId ?? null,
      plantas: Array.isArray(data.plantas) ? data.plantas : [],
      setores: Array.isArray(data.setores) ? data.setores : [],
      categorias: Array.isArray(data.categorias) ? data.categorias : [],
      modulos: Array.isArray(data.modulos) ? data.modulos : [],
    }
  } catch {
    erroFiltros.value = true
  } finally {
    carregandoFiltros.value = false
  }
}

let eventosAbortController: AbortController | null = null

async function carregarEventos() {
  if (periodoInvalido.value) return
  eventosAbortController?.abort()
  const controller = new AbortController()
  eventosAbortController = controller

  carregando.value = true
  erroConsulta.value = false

  const params: Record<string, string | number> = {
    pagina: pagina.value,
    limite: limite.value,
  }
  if (filtros.value.plantaId) params.plantaId = filtros.value.plantaId
  if (filtros.value.setorId) params.setorId = filtros.value.setorId
  if (filtros.value.modulo && filtros.value.modulo !== 'TODOS') {
    params.modulo = filtros.value.modulo
  } else if (filtros.value.categoria) {
    params.categoria = filtros.value.categoria
  }
  if (filtros.value.dataInicio) params.dataInicio = filtros.value.dataInicio
  if (filtros.value.dataFim) params.dataFim = filtros.value.dataFim
  if (filtros.value.busca.trim()) params.busca = filtros.value.busca.trim()

  try {
    const { data } = await api.get('/historico/movimentacoes', { params, signal: controller.signal })
    eventos.value = Array.isArray(data.itens) ? data.itens : []
    total.value = Number(data.total) || 0
    totalPaginas.value = Number(data.totalPaginas) || 0
  } catch (err: any) {
    if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
      return
    }
    erroConsulta.value = true
    eventos.value = []
  } finally {
    if (eventosAbortController === controller) {
      carregando.value = false
    }
  }
}

async function aplicarFiltros() {
  pagina.value = 1
  await carregarEventos()
}

async function selecionarModulo(modulo: ModuloHistorico) {
  if (filtros.value.modulo === modulo) return
  filtros.value.modulo = modulo
  filtros.value.categoria = ''
  pagina.value = 1
  await carregarEventos()
}

async function limparFiltros() {
  filtros.value = {
    plantaId: '',
    setorId: '',
    categoria: '',
    modulo: 'TODOS',
    dataInicio: '',
    dataFim: '',
    busca: '',
  }
  pagina.value = 1
  await carregarOpcoes()
  await carregarEventos()
}

async function alterarPlanta() {
  filtros.value.setorId = ''
  pagina.value = 1
  await carregarOpcoes()
  await carregarEventos()
}

async function irParaPagina(novaPagina: number) {
  if (novaPagina < 1 || novaPagina > totalPaginas.value || novaPagina === pagina.value) return
  pagina.value = novaPagina
  await carregarEventos()
}

async function alterarLimite(event: Event) {
  limite.value = Number((event.target as HTMLSelectElement).value) || 25
  pagina.value = 1
  await carregarEventos()
}

function formatarData(valor: string) {
  const data = new Date(valor)
  if (Number.isNaN(data.getTime())) return valor
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(data)
}

const CAMPOS_IGNORADOS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'created_at',
  'updated_at',
  'usuarioId',
  'usuario_id',
  'plantaId',
  'planta_id',
  'setorId',
  'setor_id',
  'ordemId',
  'ordem_id',
  'passwordHash',
  'senhaHash',
])

const ROTULOS_CAMPOS: Record<string, string> = {
  versao: 'Versão',
  ativo: 'Status',
  nome: 'Nome',
  permitido: 'Permissão',
  slaPadraoMin: 'SLA padrão',
  slaAlvoMin: 'SLA alvo',
  status: 'Status',
  justificativa: 'Justificativa',
  motivo: 'Motivo',
  observacao: 'Observação',
  observacoes: 'Observações',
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
  tipo: 'Tipo',
  label: 'Rótulo',
}

function formatarNomeCampo(campo: string): string {
  if (ROTULOS_CAMPOS[campo]) return ROTULOS_CAMPOS[campo]
  const comEspacos = campo
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase()
  return comEspacos.charAt(0).toUpperCase() + comEspacos.slice(1)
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
  if (typeof valor === 'string') return valor
  if (Array.isArray(valor)) {
    const itens = valor
      .filter((item) => item === null || typeof item !== 'object')
      .map((item) => String(item))
    return itens.length > 0 ? itens.join(', ') : null
  }
  return null
}

function obterResumoAlteracoes(evento: EventoHistorico): string[] {
  const linhas: string[] = []
  const anteriores = evento.dadosAnteriores ?? {}
  const novos = evento.dadosNovos ?? {}
  const detalhes = evento.detalhes ?? {}

  const chavesDiff = Array.from(new Set([...Object.keys(anteriores), ...Object.keys(novos)]))
    .filter((chave) => !CAMPOS_IGNORADOS.has(chave))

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
      if (depoisFmt !== null) {
        linhas.push(`${rotulo}: ${depoisFmt}`)
      }
    } else if (temAntes) {
      const antesFmt = formatarValorLegivel(chave, anteriores[chave])
      if (antesFmt !== null) {
        linhas.push(`${rotulo} anterior: ${antesFmt}`)
      }
    }
  }

  for (const [chave, valor] of Object.entries(detalhes)) {
    if (CAMPOS_IGNORADOS.has(chave)) continue
    if (chave in novos || chave in anteriores) continue
    const fmt = formatarValorLegivel(chave, valor)
    if (fmt !== null) {
      linhas.push(`${formatarNomeCampo(chave)}: ${fmt}`)
    }
  }

  return linhas
}

function obterLinhaResumo(evento: EventoHistorico): string {
  const alteracoes = obterResumoAlteracoes(evento)
  const partes: string[] = []
  if (evento.descricao?.trim()) {
    partes.push(evento.descricao.trim())
  }
  if (alteracoes.length > 0) {
    partes.push(alteracoes.join(' · '))
  }
  return partes.join(' — ')
}

function obterLocalEvento(evento: EventoHistorico): string {
  const partes = [evento.planta?.nome, evento.setor?.nome].filter(Boolean)
  return partes.join(' / ')
}

onMounted(async () => {
  await carregarOpcoes()
  await carregarEventos()
})

onUnmounted(() => {
  eventosAbortController?.abort()
})
</script>

<template>
  <section class="history-page">
    <PageHeader
      title="Histórico de Movimentações"
      subtitle="Registro cronológico de alterações e movimentações."
      :icon="Activity"
      :breadcrumbs="[{ label: 'Administração' }, { label: 'Histórico de Movimentações' }]"
    >
      <template #actions>
        <button class="button button--secondary refresh-button" type="button" :disabled="carregando" @click="carregarEventos">
          <RefreshCw :size="16" :class="{ spinning: carregando }" aria-hidden="true" />
          Atualizar
        </button>
      </template>
    </PageHeader>

    <div class="category-pills" role="group" aria-label="Filtrar histórico por categoria">
      <button
        v-for="cat in CATEGORIAS_MODULO"
        :key="cat.chave"
        type="button"
        class="category-pill"
        :class="{ 'category-pill--active': filtros.modulo === cat.chave }"
        :aria-pressed="filtros.modulo === cat.chave"
        @click="selecionarModulo(cat.chave)"
      >
        {{ cat.label }}
      </button>
    </div>

    <form class="mt-2" @submit.prevent="aplicarFiltros">
      <FilterBar
        v-model="filtros.busca"
        placeholder="Ordem, pessoa, evento ou setor"
        aria-label="Buscar movimentações"
        :results-label="resumo"
        elevated
        @search="aplicarFiltros"
        @clear="aplicarFiltros"
      >
        <template #filters>
          <select
            v-if="(authStore.isMultiPlanta?.value || authStore.isAdminAutomacao.value) && opcoes.acessoTodasPlantas"
            v-model="filtros.plantaId"
            aria-label="Planta"
            class="h-10 rounded-control border border-slate-200 bg-surface-card px-3 text-xs font-medium text-content-primary"
            :disabled="carregandoFiltros"
            @change="alterarPlanta"
          >
            <option value="">Todas as plantas</option>
            <option v-for="planta in opcoes.plantas" :key="planta.id" :value="planta.id">
              {{ planta.nome }}{{ planta.ativo === false ? ' (inativa)' : '' }}
            </option>
          </select>

          <select
            v-model="filtros.setorId"
            aria-label="Setor"
            class="h-10 rounded-control border border-slate-200 bg-surface-card px-3 text-xs font-medium text-content-primary"
            :disabled="carregandoFiltros || setoresVisiveis.length === 0"
          >
            <option value="">Todos os setores</option>
            <option v-for="setor in setoresVisiveis" :key="setor.id" :value="setor.id">{{ setor.nome }}</option>
          </select>

          <input
            v-model="filtros.dataInicio"
            type="date"
            aria-label="Data inicial"
            class="h-10 rounded-control border border-slate-200 bg-surface-card px-3 text-xs font-medium text-content-primary"
          >
          <input
            v-model="filtros.dataFim"
            type="date"
            aria-label="Data final"
            class="h-10 rounded-control border border-slate-200 bg-surface-card px-3 text-xs font-medium text-content-primary"
          >
        </template>

        <template #actions>
          <button class="button button--secondary" type="button" @click="limparFiltros">Limpar filtros</button>
          <button class="button button--primary" type="submit" :disabled="periodoInvalido || carregando">
            Aplicar filtros
          </button>
        </template>

        <template v-if="erroFiltros || periodoInvalido" #footer>
          <p v-if="erroFiltros" class="inline-error" role="alert">
            Não foi possível carregar as opções de filtro.
            <button type="button" class="retry-link" @click="carregarOpcoes">Tentar novamente</button>
          </p>
          <p v-if="periodoInvalido" class="validation-error" role="alert">A data inicial precisa ser anterior ou igual à data final.</p>
        </template>
      </FilterBar>
    </form>

    <div v-if="erroConsulta" class="state-card state-card--error" role="alert">
      <div>
        <h2>Não foi possível carregar o histórico</h2>
        <p>Verifique sua conexão e tente novamente.</p>
      </div>
      <button class="button button--secondary" type="button" @click="carregarEventos">Tentar novamente</button>
    </div>

    <div v-else-if="carregando" class="state-card" aria-live="polite">
      <span class="loading-spinner" aria-hidden="true"></span>
      <p>Carregando movimentações…</p>
    </div>

    <div v-else-if="eventos.length === 0" class="state-card">
      <span class="empty-icon" aria-hidden="true"><Activity :size="24" /></span>
      <h2>Nenhuma movimentação encontrada</h2>
      <p>Altere os filtros ou tente um período diferente.</p>
    </div>

    <template v-else>
      <ol class="timeline" aria-label="Movimentações em ordem cronológica">
        <li v-for="evento in eventos" :key="evento.id" class="timeline-item">
          <span class="timeline-marker" aria-hidden="true"></span>
          <article class="event-card">
            <h2 class="event-title">{{ evento.rotuloAcao }}</h2>
            <p v-if="obterLinhaResumo(evento)" class="event-change">{{ obterLinhaResumo(evento) }}</p>
            <footer class="event-meta">
              <span>Responsável: {{ evento.usuario?.nome || evento.responsavel || 'Sistema' }}</span>
              <span v-if="obterLocalEvento(evento)">{{ obterLocalEvento(evento) }}</span>
              <span v-if="evento.ordem?.codigoBarras">Ordem {{ evento.ordem.codigoBarras }}</span>
              <time :datetime="new Date(evento.dataHora).toISOString()">{{ formatarData(evento.dataHora) }}</time>
            </footer>
          </article>
        </li>
      </ol>

      <footer class="pagination-card">
        <label class="page-size">
          Exibir
          <select :value="limite" @change="alterarLimite">
            <option :value="25">25</option>
            <option :value="50">50</option>
            <option :value="100">100</option>
          </select>
          por página
        </label>
        <div class="pagination-controls" aria-label="Paginação do histórico">
          <button class="button button--secondary page-button" type="button" :disabled="pagina <= 1 || carregando" aria-label="Página anterior" @click="irParaPagina(pagina - 1)">
            <ChevronLeft :size="17" aria-hidden="true" />
          </button>
          <span>Página <strong>{{ pagina }}</strong> de <strong>{{ paginaExibida }}</strong></span>
          <button class="button button--secondary page-button" type="button" :disabled="pagina >= totalPaginas || carregando" aria-label="Próxima página" @click="irParaPagina(pagina + 1)">
            <ChevronRight :size="17" aria-hidden="true" />
          </button>
        </div>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.history-page {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  width: 100%;
  min-width: 0;
  overflow-x: clip;
  padding: 0 0 1.5rem;
  color: #1e293b;
}

.category-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  margin-top: 0.25rem;
}

.category-pill {
  display: inline-flex;
  align-items: center;
  min-height: 2.125rem;
  padding: 0.35rem 0.85rem;
  border: 1px solid #e2e8f0;
  border-radius: 9999px;
  background: #ffffff;
  color: #475569;
  font: inherit;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.category-pill:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #1e293b;
}

.category-pill--active {
  background: #eff6ff;
  border-color: #bfdbfe;
  color: #1d4ed8;
}

.category-pill--active:hover {
  background: #dbeafe;
  border-color: #93c5fd;
  color: #1e40af;
}

.event-meta,
.pagination-card,
.pagination-controls {
  display: flex;
  align-items: center;
}

.button {
  display: inline-flex;
  min-height: 2.35rem;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.45rem 0.875rem;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  cursor: pointer;
  font: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.button:disabled { cursor: not-allowed; opacity: 0.55; }
.button--primary { color: #ffffff; background: #2563eb; }
.button--primary:hover:not(:disabled) { background: #1d4ed8; }
.button--secondary { color: #475569; background: #ffffff; border-color: #e2e8f0; }
.button--secondary:hover:not(:disabled) { background: #f8fafc; border-color: #cbd5e1; color: #1e293b; }
.refresh-button { flex: 0 0 auto; }
.spinning { animation: spin 1s linear infinite; }

.event-card,
.state-card,
.pagination-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
}

.validation-error,
.inline-error { margin: 0; color: #b91c1c; font-size: 0.75rem; }
.retry-link { padding: 0; color: #b91c1c; background: none; border: 0; cursor: pointer; font: inherit; font-weight: 700; text-decoration: underline; }

.timeline { position: relative; display: flex; flex-direction: column; gap: 0.5rem; margin: 0; padding: 0 0 0 1.15rem; list-style: none; }
.timeline::before { position: absolute; top: 0.85rem; bottom: 0.85rem; left: 0.3rem; width: 1.5px; background: #e2e8f0; content: ''; }
.timeline-item { position: relative; min-width: 0; }
.timeline-marker { position: absolute; top: 0.95rem; left: -1.15rem; width: 0.625rem; height: 0.625rem; background: #3b82f6; border: 2px solid #ffffff; border-radius: 50%; box-shadow: 0 0 0 1px #bfdbfe; }
.event-card { min-width: 0; padding: 0.7rem 0.9rem; display: flex; flex-direction: column; gap: 0.25rem; }
.event-title { margin: 0; color: #1e293b; font-size: 0.9rem; font-weight: 600; line-height: 1.3; }
.event-change { margin: 0; color: #475569; font-size: 0.8125rem; line-height: 1.4; overflow-wrap: anywhere; }
.event-meta { flex-wrap: wrap; gap: 0.35rem 0.65rem; margin-top: 0.15rem; color: #64748b; font-size: 0.74rem; }
.event-meta > *:not(:last-child)::after { content: '·'; margin-left: 0.65rem; color: #cbd5e1; }
.event-meta time { font-variant-numeric: tabular-nums; }

.state-card { display: flex; min-height: 9rem; flex-direction: column; align-items: center; justify-content: center; gap: 0.5rem; padding: 1.5rem; text-align: center; }
.state-card--error { flex-direction: row; justify-content: space-between; text-align: left; }
.state-card h2 { margin: 0; color: #1e293b; font-size: 0.95rem; }
.state-card p { margin: 0; color: #64748b; font-size: 0.82rem; }
.state-card--error h2 { color: #b91c1c; }
.loading-spinner { width: 1.5rem; height: 1.5rem; border: 2px solid #dbeafe; border-top-color: #2563eb; border-radius: 50%; animation: spin 0.8s linear infinite; }
.empty-icon { display: grid; place-items: center; width: 2.5rem; height: 2.5rem; margin-bottom: 0.25rem; color: #2563eb; background: #eff6ff; border-radius: 0.5rem; }

.pagination-card { justify-content: space-between; gap: 1rem; margin-top: 0.5rem; padding: 0.65rem 0.9rem; }
.page-size { display: inline-flex; align-items: center; gap: 0.4rem; color: #64748b; font-size: 0.76rem; }
.page-size select { height: 2rem; padding: 0 0.4rem; color: #334155; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 0.45rem; }
.pagination-controls { gap: 0.7rem; color: #64748b; font-size: 0.76rem; }
.page-button { width: 2.1rem; min-height: 2.1rem; padding: 0; }
.pagination-controls strong { color: #1e293b; }

@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 640px) {
  .history-page { padding: 0 0 1rem; }
  .refresh-button { width: 2.5rem; min-width: 2.5rem; padding: 0; overflow: hidden; font-size: 0; gap: 0; }
  .timeline { padding-left: 1rem; }
  .timeline-marker { left: -1rem; }
  .event-card { padding: 0.65rem 0.75rem; }
  .state-card--error { align-items: flex-start; flex-direction: column; }
  .pagination-card { align-items: flex-start; flex-direction: column; }
  .pagination-controls { align-self: flex-end; }
}
</style>
