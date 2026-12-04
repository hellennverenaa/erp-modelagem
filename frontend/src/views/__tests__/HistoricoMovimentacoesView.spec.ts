import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import HistoricoMovimentacoesView from '../HistoricoMovimentacoesView.vue'

const { apiGetMock, isAdminAutomacaoMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  isAdminAutomacaoMock: { value: true },
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'u1', nomeCompleto: 'Hellen', plantaId: 'p1' } },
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
})
