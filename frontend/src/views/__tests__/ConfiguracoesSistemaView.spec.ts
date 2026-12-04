import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import ConfiguracoesSistemaView from '../ConfiguracoesSistemaView.vue'
import BrandManagerModal from '../../components/BrandManagerModal.vue'
import { configuracoesSistemaService } from '../../api/configuracoes-sistema.service'

const { apiGetMock, apiPatchMock, apiDeleteMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPatchMock: vi.fn(),
  apiDeleteMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    patch: apiPatchMock,
    delete: apiDeleteMock,
    post: vi.fn(),
    put: vi.fn(),
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'u1', nomeCompleto: 'Hellen', plantaId: 'p1' } },
    isAdminAutomacao: { value: true },
    hasPermission: () => true,
  },
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('ConfiguracoesSistemaView', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    apiGetMock.mockReset()
    apiPatchMock.mockReset()
    apiDeleteMock.mockReset()

    apiGetMock.mockImplementation((url: string) => {
      if (url === '/configuracoes') {
        return Promise.resolve({
          data: [
            {
              id: 'cfg1',
              chave: 'ETIQUETAS_COPIAS_PADRAO',
              categoria: 'etiquetas',
              tipo: 'number',
              valorJson: 1,
              escopo: 'global',
              escopoId: null,
              descricao: 'Quantidade padrão de etiquetas emitidas por lote',
              editavel: true,
              ativo: true,
              versao: 1,
              atualizadoPorId: null,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            {
              id: 'cfg2',
              chave: 'QUALIDADE_CHECKLIST_BLOQUEANTE',
              categoria: 'qualidade',
              tipo: 'boolean',
              valorJson: true,
              escopo: 'global',
              escopoId: null,
              descricao: 'Bloqueia avanço se qualidade reprovar',
              editavel: true,
              ativo: true,
              versao: 1,
              atualizadoPorId: null,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
          ],
        })
      }
      if (url === '/admin/transicoes-fluxo') {
        return Promise.resolve({
          data: [
            {
              id: 'tr1',
              statusOrigem: 'EM_CORTE',
              statusDestino: 'INSPECAO_QUALIDADE',
              acaoNecessaria: 'CONCLUIR_CORTE',
              permissaoNecessaria: 'BIPAR_CORTE',
              exigeChecklist: true,
              bloqueiaSeDivergencia: false,
              setorTipo: null,
              descricao: 'Encaminha lote cortado para inspeção.',
              ativo: true,
              ordem: 4,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            {
              id: 'tr2',
              statusOrigem: 'AGUARDANDO_MODELAGEM',
              statusDestino: 'AGUARDANDO_MATERIAL',
              acaoNecessaria: 'CONFIGURAR_MODELO',
              permissaoNecessaria: 'EDITAR_MODELOS',
              exigeChecklist: false,
              bloqueiaSeDivergencia: false,
              setorTipo: null,
              descricao: null,
              ativo: true,
              ordem: 1,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            {
              id: 'tr3',
              statusOrigem: 'INSPECAO_QUALIDADE',
              statusDestino: 'EXPEDICAO',
              acaoNecessaria: 'APROVAR_QUALIDADE',
              permissaoNecessaria: 'APROVAR_QUALIDADE',
              exigeChecklist: true,
              bloqueiaSeDivergencia: true,
              setorTipo: null,
              descricao: null,
              ativo: true,
              ordem: 5,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            {
              id: 'tr4',
              statusOrigem: 'EXPEDICAO',
              statusDestino: 'CONCLUIDO',
              acaoNecessaria: 'CONCLUIR_EXPEDICAO',
              permissaoNecessaria: null,
              exigeChecklist: false,
              bloqueiaSeDivergencia: false,
              setorTipo: null,
              descricao: null,
              ativo: true,
              ordem: 6,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
          ],
        })
      }
      if (url === '/configuracoes/categorias') {
        return Promise.resolve({
          data: [
            {
              id: 'cat1',
              slug: 'subsetor_corte',
              nomeExibicao: 'Subsetor de Corte',
              descricao: 'Máquinas e frentes de corte',
              ativo: true,
              opcoes: [
                { id: 'op1', categoriaId: 'cat1', valor: 'BALANCIM', label: 'Balancim', ordem: 1, ativo: true },
              ],
            },
            {
              id: 'cat2',
              slug: 'setor_tipo',
              nomeExibicao: 'Tipo de Setor',
              descricao: 'Etapas da esteira',
              ativo: true,
              opcoes: [
                { id: 'op2', categoriaId: 'cat2', valor: 'FINAL_RACE', label: 'Final Race', ordem: 1, ativo: true },
              ],
            },
          ],
        })
      }
      if (url === '/admin/plantas') {
        return Promise.resolve({
          data: [
            { id: 'p1', nome: 'Santo Estêvão', endereco: null, cidade: 'Santo Estêvão', estado: 'BA', ativo: true, createdAt: '2026-01-01T00:00:00Z' },
            { id: 'p2', nome: 'Itabuna', endereco: null, cidade: 'Itabuna', estado: 'BA', ativo: false, createdAt: '2026-01-01T00:00:00Z' },
          ],
        })
      }
      if (url === '/admin/setores') {
        return Promise.resolve({
          data: [
            {
              id: 's1',
              nome: 'Modelagem',
              plantaId: 'p1',
              tipoOpcaoId: 'op-t1',
              tipoOpcaoValor: 'MODELAGEM',
              tipoOpcaoLabel: 'Modelagem',
              ordemFluxo: 1,
              isCondicional: false,
              slaPadraoMin: 480,
              ativo: true,
              createdAt: '2026-01-01T00:00:00Z',
            },
            {
              id: 's2',
              nome: 'Serigrafia',
              plantaId: 'p1',
              tipoOpcaoId: 'op-t2',
              tipoOpcaoValor: 'APOIO',
              tipoOpcaoLabel: 'Apoio',
              ordemFluxo: 5,
              isCondicional: true,
              slaPadraoMin: 90,
              ativo: true,
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
        })
      }
      if (url === '/configuracoes/historico') return Promise.resolve({ data: [] })
      if (url === '/admin/marcas/gerenciamento') {
        return Promise.resolve({
          data: [{ id: 'm1', nome: 'Marca Alpha', ativo: true }],
        })
      }
      return Promise.resolve({ data: [] })
    })

    apiPatchMock.mockResolvedValue({ data: {} })
    apiDeleteMock.mockResolvedValue({ data: {} })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('exibe exatamente 4 abas e remove Auditoria & Histórico', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(ConfiguracoesSistemaView)
    app.mount(container)
    await flushPromises()

    const tabs = Array.from(container.querySelectorAll('nav[role="tablist"] button[role="tab"]'))
    const tabLabels = tabs.map((t) => t.textContent?.trim())
    expect(tabLabels).toEqual([
      'Plantas e Setores',
      'Parâmetros',
      'Catálogos e Marcas',
      'Regras da Esteira',
    ])
    expect(container.textContent).not.toContain('Auditoria & Histórico')
  })

  it('exibe Parâmetros em lista limpa unificada e Regras da Esteira sem jargões técnicos', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(ConfiguracoesSistemaView)
    app.mount(container)
    await flushPromises()

    const tabParametros = Array.from(container.querySelectorAll('button[role="tab"]'))
      .find((b) => b.textContent?.includes('Parâmetros')) as HTMLButtonElement
    tabParametros.click()
    await flushPromises()

    expect(container.textContent).toContain('Produção e Etiquetas')
    expect(container.textContent).toContain('Prazos e Qualidade')
    expect(container.textContent).toContain('Quantidade padrão de etiquetas por lote')
    expect(container.textContent).toContain('1 etiqueta')
    expect(container.textContent).toContain('Bloquear avanço se qualidade reprovar')
    expect(container.textContent).toContain('Sim — Bloqueia avanço')
    expect(container.textContent).toContain('Alterar')
    expect(container.textContent).not.toContain('ETIQUETAS_COPIAS_PADRAO')
    expect(container.textContent).not.toContain('Todas as plantas')

    const tabFluxo = Array.from(container.querySelectorAll('button[role="tab"]'))
      .find((b) => b.textContent?.includes('Regras da Esteira')) as HTMLButtonElement
    tabFluxo.click()
    await flushPromises()

    expect(container.textContent).not.toContain('Sequência padrão da esteira')
    expect(container.textContent).not.toContain('EDITAR_MODELOS')
    expect(container.textContent).not.toContain('BIPAR_CORTE')
    expect(container.textContent).toContain('Modelagem')
    expect(container.textContent).toContain('Corte')
    expect(container.textContent).toContain('Qualidade')
    expect(container.textContent).toContain('Qualquer operador')

    const btnBloqueia = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Bloqueia: Não') as HTMLButtonElement
    btnBloqueia.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/admin/transicoes-fluxo/tr1', { bloqueiaSeDivergencia: true })
    expect(container.textContent).toContain('Bloqueia: Sim')
  })

  it('lista todas as plantas e exibe setores em 5 colunas sem coluna Tipo, permitindo editar tempo padrão', async () => {
    const confirmMock = vi.fn()
    window.confirm = confirmMock

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(ConfiguracoesSistemaView)
    app.mount(container)
    await flushPromises()

    expect(container.textContent).toContain('Santo Estêvão')
    expect(container.textContent).toContain('Itabuna')
    expect(container.textContent).toContain('Inativa')

    const tables = container.querySelectorAll('table.data-table')
    expect(tables.length).toBe(2)
    const setorHeaders = Array.from(tables[1].querySelectorAll('thead th')).map((th) => th.textContent?.trim())
    expect(setorHeaders).toEqual(['Ordem', 'Setor', 'Regra', 'Tempo Padrão', 'Status'])
    expect(setorHeaders).not.toContain('Tipo')

    expect(tables[1].textContent).toContain('Obrigatório')
    expect(tables[1].textContent).toContain('Condicional')

    const inputTempoModelagem = container.querySelector('input[aria-label="Tempo padrão de Modelagem"]') as HTMLInputElement
    expect(inputTempoModelagem.value).toBe('8')
    inputTempoModelagem.value = '6'
    inputTempoModelagem.dispatchEvent(new Event('input'))
    await flushPromises()

    const btnSalvarTempo = Array.from(tables[1].querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Salvar') as HTMLButtonElement
    expect(btnSalvarTempo).toBeTruthy()
    btnSalvarTempo.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/admin/setores/s1', { slaPadraoMin: 360 })

    apiPatchMock.mockClear()

    const btnInativar = Array.from(tables[0].querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    expect(btnInativar).toBeTruthy()

    confirmMock.mockReturnValueOnce(false)
    btnInativar.click()
    await flushPromises()
    expect(apiPatchMock).not.toHaveBeenCalled()

    confirmMock.mockReturnValueOnce(true)
    btnInativar.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/admin/plantas/p1', { ativo: false })
  })

  it('separa Marcas em sub-aba própria e atualiza lista ao trocar de categoria em Catálogos e Marcas', async () => {
    const confirmMock = vi.fn().mockReturnValue(true)
    window.confirm = confirmMock

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(ConfiguracoesSistemaView)
    app.mount(container)
    await flushPromises()

    const tabCatalogos = Array.from(container.querySelectorAll('button[role="tab"]'))
      .find((b) => b.textContent?.includes('Catálogos e Marcas')) as HTMLButtonElement
    tabCatalogos.click()
    await flushPromises()

    // Na categoria Subsetor de Corte, exibe Balancim e NÃO exibe a tabela de Marcas
    expect(container.textContent).toContain('Balancim')
    expect(container.textContent).not.toContain('Marca Alpha')

    // Ao clicar na categoria Tipo de Setor, atualiza imediatamente para Final Race
    const subTabTipoSetor = Array.from(container.querySelectorAll('.category-tabs-bar button[role="tab"]'))
      .find((b) => b.textContent?.includes('Tipo de Setor')) as HTMLButtonElement
    subTabTipoSetor.click()
    await flushPromises()
    expect(container.textContent).toContain('Final Race')
    expect(container.textContent).not.toContain('Balancim')
    expect(container.textContent).not.toContain('Marca Alpha')

    // Volta para Subsetor de Corte para testar inativação e exclusão de opção
    const subTabCorte = Array.from(container.querySelectorAll('.category-tabs-bar button[role="tab"]'))
      .find((b) => b.textContent?.includes('Subsetor de Corte')) as HTMLButtonElement
    subTabCorte.click()
    await flushPromises()

    const inativarOpcaoBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    inativarOpcaoBtn.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/configuracoes/opcoes/op1', { ativo: false })

    const excluirOpcaoBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    excluirOpcaoBtn.click()
    await flushPromises()
    expect(apiDeleteMock).toHaveBeenCalledWith('/configuracoes/opcoes/op1')
    expect(container.querySelector('table')?.textContent).not.toContain('Balancim')

    // Clica na sub-aba Marcas e verifica tabela exclusiva de Marcas + ações
    const subTabMarcas = Array.from(container.querySelectorAll('.category-tabs-bar button[role="tab"]'))
      .find((b) => b.textContent?.includes('Marcas')) as HTMLButtonElement
    subTabMarcas.click()
    await flushPromises()
    expect(container.textContent).toContain('Marca Alpha')

    const inativarMarcaBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    inativarMarcaBtn.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/admin/marcas/m1', { ativo: false })

    const excluirMarcaBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    excluirMarcaBtn.click()
    await flushPromises()
    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/marcas/m1')
    expect(container.querySelector('table')?.textContent).not.toContain('Marca Alpha')
  })

  it('não dispara fallback para /admin/marcas quando /admin/marcas/gerenciamento retorna 401', async () => {
    apiGetMock.mockRejectedValueOnce({ response: { status: 401 } })
    const res = await configuracoesSistemaService.listarMarcas()
    expect(res).toEqual([])
    expect(apiGetMock).toHaveBeenCalledTimes(1)
    expect(apiGetMock).toHaveBeenCalledWith('/admin/marcas/gerenciamento')
  })
})

describe('BrandManagerModal', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    apiGetMock.mockReset()
    apiDeleteMock.mockReset()
    apiGetMock.mockResolvedValue({ data: [{ id: 'm1', nome: 'Marca Beta', ativo: true }] })
    apiDeleteMock.mockResolvedValue({ data: { mensagem: 'Marca excluída com sucesso.' } })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('exclui marca via endpoint DELETE /admin/marcas/:id após confirmação', async () => {
    window.confirm = vi.fn().mockReturnValue(true)

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(BrandManagerModal)
    app.mount(container)
    await flushPromises()

    const btnExcluir = Array.from(document.body.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    expect(btnExcluir).toBeTruthy()

    btnExcluir.click()
    await flushPromises()

    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/marcas/m1')
  })
})
