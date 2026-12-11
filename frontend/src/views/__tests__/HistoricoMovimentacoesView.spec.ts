import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, reactive } from 'vue'
import HistoricoMovimentacoesView from '../HistoricoMovimentacoesView.vue'

const { apiGetMock, isAdminAutomacaoMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  isAdminAutomacaoMock: { value: true },
}))

const routeQueryMock = reactive<Record<string, unknown>>({})

vi.mock('vue-router', () => ({
  useRoute: () => ({
    query: routeQueryMock,
  }),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'u1', nomeCompleto: 'Hellen', plantaId: 'p1' } },
    plantaAtivaId: { value: 'p1' },
    isAdminAutomacao: isAdminAutomacaoMock,
  },
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}

describe('HistoricoMovimentacoesView', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    for (const key of Object.keys(routeQueryMock)) {
      delete routeQueryMock[key]
    }
    apiGetMock.mockReset()
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/historico/filtros') {
        return Promise.resolve({
          data: {
            acessoTodasPlantas: true,
            plantaId: null,
            plantas: [{ id: 'p1', nome: 'Santo Estêvão', ativo: true }],
            setores: [{ id: 's1', nome: 'Costura', plantaId: 'p1' }],
            categorias: [
              { chave: 'MODELAGEM_ROTAS', nome: 'Modelagem e Rotas' },
              { chave: 'BIPAGEM', nome: 'Bipagem' },
              { chave: 'CONFIGURACAO', nome: 'Configuração' },
              { chave: 'RBAC', nome: 'RBAC e Acessos' },
            ],
            modulos: [
              { chave: 'TODOS', nome: 'Todos os Módulos' },
              { chave: 'MODELAGEM_ROTAS', nome: 'Modelagem e Rotas' },
              { chave: 'PRODUCAO', nome: 'Produção e Bipagem' },
              { chave: 'ORDENS', nome: 'Ordens de Teste' },
              { chave: 'QUALIDADE', nome: 'Qualidade e Ocorrências' },
              { chave: 'CONFIGURACOES', nome: 'Configurações do Sistema' },
              { chave: 'RBAC', nome: 'RBAC e Acessos' },
            ],
          },
        })
      }

      if (url === '/historico/movimentacoes') {
        return Promise.resolve({
          data: {
            itens: [
              {
                id: 'auditoria:1',
                dataHora: '2026-12-03T12:00:00.000Z',
                categoria: 'MODELAGEM_ROTAS',
                acao: 'ROTA_MODELO_ATUALIZADA',
                rotuloAcao: 'Rota do modelo atualizada',
                descricao: 'Rota do modelo 502698 atualizada (v2)',
                usuario: { id: 'u1', nome: 'Hellen' },
                responsavel: null,
                planta: { id: 'p1', nome: 'Santo Estêvão' },
                setor: null,
                ordem: null,
                entidade: { tipo: 'modelos', id: 'm1' },
                dadosAnteriores: { versao: 1 },
                dadosNovos: { versao: 2 },
                detalhes: null,
              },
              {
                id: 'auditoria:2',
                dataHora: '2026-12-03T11:30:00.000Z',
                categoria: 'RBAC',
                acao: 'RBAC_PERMISSAO_ALTERADA',
                rotuloAcao: 'Permissão RBAC alterada',
                descricao: 'Permissão EDITAR_ROTA concedida ao perfil Modelagem',
                usuario: { id: 'u1', nome: 'Hellen' },
                responsavel: null,
                planta: null,
                setor: null,
                ordem: null,
                entidade: { tipo: 'perfil_permissoes', id: 'perm1' },
                dadosAnteriores: null,
                dadosNovos: { permitido: true },
                detalhes: null,
              },
            ],
            pagina: 1,
            limite: 25,
            total: 2,
            totalPaginas: 1,
          },
        })
      }

      return Promise.resolve({ data: {} })
    })
  })

  afterEach(() => {
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('renderiza eventos unificados e filtra por módulo ao clicar nas pílulas de categoria', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(HistoricoMovimentacoesView)
    app.mount(container)

    await flushPromises()

    expect(container.textContent).toContain('Rota do modelo atualizada')
    expect(container.textContent).toContain('Permissão RBAC alterada')
    expect(container.textContent).toContain('Responsável: Hellen')
    expect(container.textContent).toContain('Santo Estêvão')
    expect(container.textContent).toContain('Versão: 1 → 2')
    expect(container.textContent).toContain('Permissão: Sim')
    expect(container.querySelectorAll('time').length).toBeGreaterThanOrEqual(2)
    expect(container.querySelectorAll('.event-summary-list')).toHaveLength(0)
    expect(container.querySelectorAll('pre')).toHaveLength(0)
    expect(container.querySelectorAll('details')).toHaveLength(0)
    expect(container.textContent).not.toContain('"versao"')
    expect(container.textContent).not.toContain('{')
    expect(container.querySelector('select[aria-label="Planta"]')).toBeNull()

    const filtrosCall = apiGetMock.mock.calls.find(([url]) => url === '/historico/filtros')
    expect(filtrosCall?.[1]?.params).toEqual({ plantaId: 'p1' })

    const buttons = Array.from(container.querySelectorAll('.category-pill')) as HTMLButtonElement[]
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      'Todos',
      'Modelagem e Rotas',
      'Produção',
      'Ordens',
      'Qualidade',
      'Configurações',
      'Acessos',
    ])

    const acessosBtn = buttons.find((b) => b.textContent?.trim() === 'Acessos')
    expect(acessosBtn).toBeTruthy()
    acessosBtn!.click()
    await flushPromises()

    const movCalls = apiGetMock.mock.calls.filter(([url]) => url === '/historico/movimentacoes')
    const lastCallParams = movCalls[movCalls.length - 1]?.[1]?.params
    expect(lastCallParams).toMatchObject({
      plantaId: 'p1',
      modulo: 'RBAC',
      pagina: 1,
      limite: 25,
    })

    const modelagemBtn = buttons.find((b) => b.textContent?.trim() === 'Modelagem e Rotas')
    modelagemBtn!.click()
    await flushPromises()

    const movCalls2 = apiGetMock.mock.calls.filter(([url]) => url === '/historico/movimentacoes')
    const lastCallParams2 = movCalls2[movCalls2.length - 1]?.[1]?.params
    expect(lastCallParams2).toMatchObject({
      modulo: 'MODELAGEM_ROTAS',
      pagina: 1,
      limite: 25,
    })
  })

  it('elimina jargões técnicos, enums crús e UUIDs exibindo títulos capitalizados, Antes → Depois e ações simples em português', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/historico/filtros') {
        return Promise.resolve({
          data: {
            acessoTodasPlantas: false,
            plantaId: 'p1',
            plantas: [{ id: 'p1', nome: 'Santo Estêvão', ativo: true }],
            setores: [{ id: 's1', nome: 'Costura', plantaId: 'p1' }],
            categorias: [],
            modulos: [{ chave: 'TODOS', nome: 'Todos os Módulos' }],
          },
        })
      }
      if (url === '/historico/movimentacoes') {
        return Promise.resolve({
          data: {
            itens: [
              {
                id: 'auditoria:ver-1',
                dataHora: '2026-12-09T10:00:00.000Z',
                categoria: 'QUALIDADE',
                acao: 'VEREDITO_FINAL_REGISTRADO',
                rotuloAcao: 'veredito final registrado',
                descricao: 'Veredito final (APROVADO) registrado na ordem OT-010.',
                usuario: { id: 'u1', nome: 'Hellen' },
                responsavel: null,
                planta: { id: 'p1', nome: 'Santo Estêvão' },
                setor: null,
                ordem: { id: 'o1', codigoBarras: 'OT-010' },
                entidade: { tipo: 'ordens_teste', id: 'o1' },
                dadosAnteriores: { status: 'AGUARDANDO_RESULTADO_FINAL', liberadoProducao: false },
                dadosNovos: {
                  status: 'LIBERADO_PRODUCAO',
                  resultado: 'APROVADO',
                  liberadoProducao: true,
                  justificativa: 'Amostra dentro do padrão',
                  dossieId: '11111111-1111-4111-8111-111111111111',
                  descricao: 'Veredito final (APROVADO) registrado na ordem OT-010.',
                },
                detalhes: null,
              },
              {
                id: 'bipagem-entrada:b1',
                dataHora: '2026-12-09T09:30:00.000Z',
                categoria: 'BIPAGEM',
                acao: 'BIPAGEM_ENTRADA',
                rotuloAcao: 'Entrada bipada',
                descricao: 'Entrada registrada no setor',
                usuario: { id: 'u2', nome: 'João' },
                responsavel: null,
                planta: { id: 'p1', nome: 'Santo Estêvão' },
                setor: { id: 's1', nome: 'Costura' },
                ordem: { id: 'o1', codigoBarras: 'OT-010' },
                entidade: { tipo: 'rastreamentos', id: 'b1' },
                dadosAnteriores: null,
                dadosNovos: null,
                detalhes: { tipoLote: 'CAIXA_TESTE' },
              },
              {
                id: 'inspecao:i1',
                dataHora: '2026-12-09T09:40:00.000Z',
                categoria: 'QUALIDADE',
                acao: 'INSPECAO_REGISTRADA',
                rotuloAcao: 'Inspeção registrada',
                descricao: 'Inspeção de qualidade registrada',
                usuario: { id: 'u3', nome: 'Maria' },
                responsavel: null,
                planta: { id: 'p1', nome: 'Santo Estêvão' },
                setor: { id: 's1', nome: 'Costura' },
                ordem: { id: 'o1', codigoBarras: 'OT-010' },
                entidade: { tipo: 'inspecoes', id: 'i1' },
                dadosAnteriores: null,
                dadosNovos: null,
                detalhes: { tipo: 'SAIDA_SETOR', tipoLote: 'CAIXA_TESTE', resultado: 'APROVADO' },
              },
              {
                id: 'aprovacao-final:a1',
                dataHora: '2026-12-09T09:50:00.000Z',
                categoria: 'QUALIDADE',
                acao: 'APROVACAO_FINAL',
                rotuloAcao: 'Aprovação final',
                descricao: 'Aprovação final registrada',
                usuario: { id: 'u1', nome: 'Hellen' },
                responsavel: null,
                planta: { id: 'p1', nome: 'Santo Estêvão' },
                setor: null,
                ordem: { id: 'o1', codigoBarras: 'OT-010' },
                entidade: { tipo: 'aprovacoes_finais', id: 'a1' },
                dadosAnteriores: null,
                dadosNovos: null,
                detalhes: { tipo: 'REUNIAO_CONSENSO', resultado: 'APROVADO', justificativa: 'Lote conforme' },
              },
            ],
            pagina: 1,
            limite: 25,
            total: 4,
            totalPaginas: 1,
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(HistoricoMovimentacoesView)
    app.mount(container)

    await flushPromises()

    const text = container.textContent || ''
    expect(text).toContain('Veredito final registrado')
    expect(text).toContain('Status: Aguardando Avaliação → Liberado para Produção')
    expect(text).toContain('Liberado para produção: Não → Sim')
    expect(text).toContain('Justificativa: Amostra dentro do padrão')
    expect(text).toContain('Entrada registrada — Caixa Teste')
    expect(text).toContain('Inspeção aprovada — Caixa Teste')
    expect(text).toContain('Aprovado para produção — Justificativa: Lote conforme')

    // Zero termos técnicos, enums crús ou UUIDs na UI
    expect(text).not.toContain('AGUARDANDO_RESULTADO_FINAL')
    expect(text).not.toContain('LIBERADO_PRODUCAO')
    expect(text).not.toContain('APROVADO')
    expect(text).not.toContain('CAIXA_TESTE')
    expect(text).not.toContain('SAIDA_SETOR')
    expect(text).not.toContain('REUNIAO_CONSENSO')
    expect(text).not.toContain('Dossie id')
    expect(text).not.toContain('11111111-1111-4111-8111-111111111111')
    expect(text).not.toContain('Tipo:')
    expect(text).not.toContain('Descricao:')
  })

  it('seleciona automaticamente a aba Acessos ao abrir /dashboard/historico?categoria=RBAC e reage a mudanças na query', async () => {
    routeQueryMock.categoria = 'RBAC'

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(HistoricoMovimentacoesView)
    app.mount(container)

    await flushPromises()

    const acessosBtn = Array.from(container.querySelectorAll('.category-pill')).find(
      (b) => b.textContent?.trim() === 'Acessos',
    ) as HTMLButtonElement | undefined
    expect(acessosBtn).toBeTruthy()
    expect(acessosBtn?.getAttribute('aria-pressed')).toBe('true')
    expect(acessosBtn?.classList.contains('category-pill--active')).toBe(true)

    const movCalls = apiGetMock.mock.calls.filter(([url]) => url === '/historico/movimentacoes')
    expect(movCalls).toHaveLength(1)
    expect(movCalls[0]?.[1]?.params).toMatchObject({
      modulo: 'RBAC',
      pagina: 1,
      limite: 25,
    })

    routeQueryMock.categoria = 'ORDENS'
    await flushPromises()

    const ordensBtn = Array.from(container.querySelectorAll('.category-pill')).find(
      (b) => b.textContent?.trim() === 'Ordens',
    ) as HTMLButtonElement | undefined
    expect(ordensBtn?.getAttribute('aria-pressed')).toBe('true')
    const movCallsAfter = apiGetMock.mock.calls.filter(([url]) => url === '/historico/movimentacoes')
    expect(movCallsAfter).toHaveLength(2)
    expect(movCallsAfter[1]?.[1]?.params).toMatchObject({
      modulo: 'ORDENS',
      pagina: 1,
      limite: 25,
    })
  })

  it('carrega filtros e movimentações em paralelo e reutiliza opções ao limpar filtros', async () => {
    let resolverFiltros!: (value: any) => void
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/historico/filtros') {
        return new Promise((resolve) => {
          resolverFiltros = resolve
        })
      }
      if (url === '/historico/movimentacoes') {
        return Promise.resolve({ data: { itens: [], total: 0, totalPaginas: 0 } })
      }
      return Promise.resolve({ data: {} })
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(HistoricoMovimentacoesView)
    app.mount(container)

    expect(apiGetMock.mock.calls.map(([url]) => url)).toEqual([
      '/historico/filtros',
      '/historico/movimentacoes',
    ])

    resolverFiltros({
      data: {
        acessoTodasPlantas: false,
        plantaId: 'p1',
        plantas: [{ id: 'p1', nome: 'Santo Estêvão', ativo: true }],
        setores: [{ id: 's1', nome: 'Costura', plantaId: 'p1' }],
        categorias: [],
        modulos: [],
      },
    })
    await flushPromises()

    const limparBtn = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Limpar filtros',
    ) as HTMLButtonElement
    limparBtn.click()
    await flushPromises()

    expect(apiGetMock.mock.calls.filter(([url]) => url === '/historico/filtros')).toHaveLength(1)
    expect(apiGetMock.mock.calls.filter(([url]) => url === '/historico/movimentacoes')).toHaveLength(2)
  })
})
