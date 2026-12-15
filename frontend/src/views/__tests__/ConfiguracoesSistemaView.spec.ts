import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import ConfiguracoesSistemaView from '../ConfiguracoesSistemaView.vue'
import { authStore } from '../../api/auth.store'
import { configStore } from '../../api/config.store'
import { useConfiguracoesSistema } from '../../composables/useConfiguracoesSistema'
import BrandManagerModal from '../../components/BrandManagerModal.vue'
import { configuracoesSistemaService } from '../../api/configuracoes-sistema.service'

const { apiGetMock, apiPatchMock, apiDeleteMock, apiPostMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPatchMock: vi.fn(),
  apiDeleteMock: vi.fn(),
  apiPostMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  isAuthSessionRejected: () => false,
  default: {
    get: apiGetMock,
    patch: apiPatchMock,
    delete: apiDeleteMock,
    post: apiPostMock,
    put: vi.fn(),
  },
}))

vi.mock('../../api/auth.store', async () => {
  const { computed, ref } = await import('vue')
  const plantaSelecionada = ref<string | null>('p1')

  return {
    authStore: {
      plantaAtivaId: computed(() => plantaSelecionada.value),
      user: { value: { id: 'u1', nomeCompleto: 'Hellen', plantaId: 'p1' } },
      isAdminAutomacao: { value: true },
      hasPermission: () => true,
      setPlantaAtiva(plantaId: string | null) {
        plantaSelecionada.value = plantaId
      },
    },
  }
})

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
    apiPostMock.mockReset()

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
            {
              id: 'cfg3',
              chave: 'SLA_PADRAO_SETOR_MINUTOS',
              categoria: 'sla',
              tipo: 'number',
              valorJson: 1440,
              escopo: 'global',
              escopoId: null,
              descricao: 'Prazo padrão em minutos',
              editavel: true,
              ativo: true,
              versao: 1,
              atualizadoPorId: null,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            {
              id: 'cfg4',
              chave: 'SLA_TOLERANCIA_ATRASO_MINUTOS',
              categoria: 'sla',
              tipo: 'number',
              valorJson: 30,
              escopo: 'global',
              escopoId: null,
              descricao: 'Tolerância de atraso',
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
              permissaoNecessaria: 'BIPAR_SAIDA',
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
              permissaoNecessaria: 'CONFIGURAR_MODELO_ORDEM',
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
              permissaoNecessaria: 'INSPECIONAR_SETOR',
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
          data: [{ id: 'm1', nome: 'Marca Alpha', corHex: '#0f766e', ativo: true }],
        })
      }
      return Promise.resolve({ data: [] })
    })

    apiPatchMock.mockResolvedValue({ data: {} })
    apiDeleteMock.mockResolvedValue({ data: {} })
    apiPostMock.mockResolvedValue({
      data: {
        mensagem: 'Regra da esteira criada com sucesso.',
        transicao: {
          id: 'tr-new',
          statusOrigem: 'COSTURA',
          statusDestino: 'EXPEDICAO',
          acaoNecessaria: 'CONCLUIR_COSTURA',
          permissaoNecessaria: 'BIPAR_COSTURA',
          exigeChecklist: false,
          bloqueiaSeDivergencia: true,
          setorTipo: null,
          descricao: null,
          ativo: true,
          ordem: 7,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      },
    })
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

    expect(container.textContent).toContain('Etiquetas')
    expect(container.textContent).toContain('Qualidade')
    expect(container.textContent).toContain('Prazos (SLA)')
    expect(container.textContent).toContain('Quantidade padrão de etiquetas por lote')
    expect(container.textContent).toContain('1 etiqueta')
    expect(container.textContent).toContain('Bloquear avanço se qualidade reprovar')
    expect(container.textContent).toContain('Sim')
    expect(container.textContent).toContain('24h')
    expect(container.textContent).toContain('30 min')
    expect(container.textContent).not.toContain('Sim — Bloqueia avanço')
    expect(container.textContent).not.toContain('Alterar')
    expect(container.textContent).not.toContain('ETIQUETAS_COPIAS_PADRAO')
    expect(container.textContent).not.toContain('Todas as plantas')

    // Clica na linha de parâmetro para abrir o ConfigEditModal
    const primeiraParamRow = container.querySelector('.param-row') as HTMLDivElement
    primeiraParamRow.click()
    await flushPromises()

    const editModal = document.body.querySelector('[role="dialog"]')
    expect(editModal).toBeTruthy()
    expect(editModal!.textContent).toContain('Quantidade padrão de etiquetas por lote')
    const salvarEditBtn = Array.from(editModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Salvar Alteração')) as HTMLButtonElement
    expect(salvarEditBtn.className).toContain('bg-blue-600')
    const cancelarEditBtn = Array.from(editModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Cancelar') as HTMLButtonElement
    expect(cancelarEditBtn.className).toContain('border-slate-200')
    cancelarEditBtn.click()
    await flushPromises()

    const tabFluxo = Array.from(container.querySelectorAll('button[role="tab"]'))
      .find((b) => b.textContent?.includes('Regras da Esteira')) as HTMLButtonElement
    tabFluxo.click()
    await flushPromises()

    expect(container.textContent).not.toContain('Sequência padrão da esteira')
    expect(container.textContent).not.toContain('CONFIGURAR_MODELO_ORDEM')
    expect(container.textContent).not.toContain('BIPAR_SAIDA')
    expect(container.textContent).not.toContain('regras cadastradas')
    expect(container.textContent).not.toContain('Encaminha lote cortado para inspeção.')
    expect(container.textContent).toContain('Modelagem')
    expect(container.textContent).toContain('Operação')
    expect(container.textContent).toContain('Qualidade')
    expect(container.textContent).toContain('Qualquer operador')

    const esteiraHeaders = Array.from(container.querySelectorAll('table.data-table thead th')).map((th) =>
      th.textContent?.trim(),
    )
    expect(esteiraHeaders).toEqual(['Ordem', 'De → Para', 'Ação', 'Responsável', 'Status'])

    // Clica na primeira regra para abrir o modal de gerenciamento da regra
    const primeiraRegraRow = container.querySelector('table.data-table tbody tr') as HTMLTableRowElement
    primeiraRegraRow.click()
    await flushPromises()

    const regraModal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Regra da Esteira"]')
    expect(regraModal).toBeTruthy()
    const checkboxes = Array.from(regraModal!.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[]
    // Alterna "Bloqueia Divergência" (segundo checkbox)
    checkboxes[1].checked = true
    checkboxes[1].dispatchEvent(new Event('change'))
    await flushPromises()

    const salvarRegraBtn = Array.from(regraModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Salvar alterações')) as HTMLButtonElement
    salvarRegraBtn.click()
    await flushPromises()

    expect(apiPatchMock).toHaveBeenCalledWith(
      '/admin/transicoes-fluxo/tr1',
      expect.objectContaining({ bloqueiaSeDivergencia: true }),
    )

    // Abre "+ Nova Regra" e cria nova transição via POST
    const novaRegraBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Nova Regra')) as HTMLButtonElement
    expect(novaRegraBtn).toBeTruthy()
    novaRegraBtn.click()
    await flushPromises()

    const novaModal = document.body.querySelector('[role="dialog"][aria-label="Nova Regra da Esteira"]')
    expect(novaModal).toBeTruthy()
    const origemInput = novaModal!.querySelector('#nova-regra-origem') as HTMLInputElement
    const destinoInput = novaModal!.querySelector('#nova-regra-destino') as HTMLInputElement
    const acaoInput = novaModal!.querySelector('#nova-regra-acao') as HTMLInputElement
    origemInput.value = 'COSTURA'
    origemInput.dispatchEvent(new Event('input'))
    destinoInput.value = 'EXPEDICAO'
    destinoInput.dispatchEvent(new Event('input'))
    acaoInput.value = 'CONCLUIR_COSTURA'
    acaoInput.dispatchEvent(new Event('input'))
    await flushPromises()

    const formNovaRegra = novaModal!.querySelector('form') as HTMLFormElement
    formNovaRegra.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith(
      '/admin/transicoes-fluxo',
      expect.objectContaining({
        statusOrigem: 'COSTURA',
        statusDestino: 'EXPEDICAO',
        acaoNecessaria: 'CONCLUIR_COSTURA',
      }),
    )

    // Reabre a primeira regra e exclui via DELETE
    const regraParaExcluirRow = container.querySelector('table.data-table tbody tr') as HTMLTableRowElement
    regraParaExcluirRow.click()
    await flushPromises()

    const modalExcluir = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Regra da Esteira"]')
    const btnExcluirRegra = Array.from(modalExcluir!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir regra') as HTMLButtonElement
    btnExcluirRegra.click()
    await flushPromises()

    const btnConfirmarExclusaoRegra = Array.from(modalExcluir!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirmar exclusão') as HTMLButtonElement
    btnConfirmarExclusaoRegra.click()
    await flushPromises()

    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/transicoes-fluxo/tr2')
  })

  it('lista plantas e setores com linhas clicáveis abrindo modal de ações sem botões repetidos', async () => {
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
    expect(tables[1].textContent).toContain('8h')

    // Clica na linha de Modelagem para editar Tempo Padrão no modal
    const modelagemRow = tables[1].querySelector('tbody tr') as HTMLTableRowElement
    modelagemRow.click()
    await flushPromises()

    const setorModal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Setor"]')
    expect(setorModal).toBeTruthy()
    const inputSlaModal = setorModal!.querySelector('#modal-setor-sla') as HTMLInputElement
    expect(inputSlaModal.value).toBe('8')
    inputSlaModal.value = '6'
    inputSlaModal.dispatchEvent(new Event('input'))
    await flushPromises()

    const salvarSetorBtn = Array.from(setorModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Salvar alterações')) as HTMLButtonElement
    salvarSetorBtn.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith(
      '/admin/setores/s1',
      expect.objectContaining({ slaPadraoMin: 360 }),
    )

    apiPatchMock.mockClear()

    // Clica na linha da planta Santo Estêvão para abrir modal e inativar com confirmação inline
    const plantaRow = tables[0].querySelector('tbody tr') as HTMLTableRowElement
    plantaRow.click()
    await flushPromises()

    const plantaModal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Planta Fabril"]')
    expect(plantaModal).toBeTruthy()
    const btnInativar = Array.from(plantaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    btnInativar.click()
    await flushPromises()
    expect(confirmMock).not.toHaveBeenCalled()

    const btnCancelarInativacao = Array.from(plantaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Cancelar') as HTMLButtonElement
    btnCancelarInativacao.click()
    await flushPromises()
    expect(apiPatchMock).not.toHaveBeenCalled()

    const btnInativar2 = Array.from(plantaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    btnInativar2.click()
    await flushPromises()
    const btnConfirmarInativacao = Array.from(plantaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirmar inativação') as HTMLButtonElement
    btnConfirmarInativacao.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/admin/plantas/p1', { ativo: false })
  })

  it('separa Marcas em sub-aba própria, abre modal ao clicar na linha e exibe erro 409 da API ao excluir', async () => {
    const confirmMock = vi.fn()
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

    expect(container.textContent).toContain('Balancim')
    expect(container.textContent).not.toContain('Marca Alpha')

    const subTabTipoSetor = Array.from(container.querySelectorAll('.category-tabs-bar button[role="tab"]'))
      .find((b) => b.textContent?.includes('Tipo de Setor')) as HTMLButtonElement
    subTabTipoSetor.click()
    await flushPromises()
    expect(container.textContent).toContain('Final Race')
    expect(container.textContent).not.toContain('Balancim')
    expect(container.textContent).not.toContain('Marca Alpha')

    const subTabCorte = Array.from(container.querySelectorAll('.category-tabs-bar button[role="tab"]'))
      .find((b) => b.textContent?.includes('Subsetor de Corte')) as HTMLButtonElement
    subTabCorte.click()
    await flushPromises()

    // Clica na linha de Balancim para abrir modal de ação
    const opcaoRow = container.querySelector('table.data-table tbody tr') as HTMLTableRowElement
    opcaoRow.click()
    await flushPromises()

    const opcaoModal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Opção do Catálogo"]')
    expect(opcaoModal).toBeTruthy()
    const inativarOpcaoBtn = Array.from(opcaoModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    inativarOpcaoBtn.click()
    await flushPromises()
    const confirmarInativarOpcao = Array.from(opcaoModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirmar inativação') as HTMLButtonElement
    confirmarInativarOpcao.click()
    await flushPromises()
    expect(apiPatchMock).toHaveBeenCalledWith('/configuracoes/opcoes/op1', { ativo: false })

    // Reabre para excluir opção
    const opcaoRow2 = container.querySelector('table.data-table tbody tr') as HTMLTableRowElement
    opcaoRow2.click()
    await flushPromises()
    const opcaoModal2 = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Opção do Catálogo"]')
    const excluirOpcaoBtn = Array.from(opcaoModal2!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    excluirOpcaoBtn.click()
    await flushPromises()
    const confirmExclusaoOpcao = Array.from(opcaoModal2!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirmar exclusão') as HTMLButtonElement
    confirmExclusaoOpcao.click()
    await flushPromises()
    expect(apiDeleteMock).toHaveBeenCalledWith('/configuracoes/opcoes/op1')
    expect(container.querySelector('table')?.textContent).not.toContain('Balancim')

    // Clica na sub-aba Marcas e testa clique na linha + erro 409 + exclusão
    const subTabMarcas = Array.from(container.querySelectorAll('.category-tabs-bar button[role="tab"]'))
      .find((b) => b.textContent?.includes('Marcas')) as HTMLButtonElement
    subTabMarcas.click()
    await flushPromises()
    expect(container.textContent).toContain('Marca Alpha')

    const marcaRow = container.querySelector('table.data-table tbody tr') as HTMLTableRowElement
    const marcaDot = marcaRow.querySelector('span.rounded-full') as HTMLElement | null
    expect(marcaDot?.style.backgroundColor).toBe('#0f766e')
    marcaRow.click()
    await flushPromises()
    const marcaModal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Marca"]')
    expect(marcaModal).toBeTruthy()
    expect(marcaModal!.querySelector('input[type="color"]')).toBeTruthy()

    apiDeleteMock.mockRejectedValueOnce({
      response: { status: 409, data: { error: 'Existem 2 modelos ativos usando esta marca.' } },
    })

    const excluirMarcaBtn = Array.from(marcaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    excluirMarcaBtn.click()
    await flushPromises()
    const confirmExclusaoMarcaFail = Array.from(marcaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirmar exclusão') as HTMLButtonElement
    confirmExclusaoMarcaFail.click()
    await flushPromises()
    expect(marcaModal!.textContent).toContain('Existem 2 modelos ativos usando esta marca.')

    const excluirMarcaBtn2 = Array.from(marcaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    excluirMarcaBtn2.click()
    await flushPromises()
    const confirmExclusaoMarcaOk = Array.from(marcaModal!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirmar exclusão') as HTMLButtonElement
    confirmExclusaoMarcaOk.click()
    await flushPromises()
    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/marcas/m1')
    expect(container.querySelector('table')?.textContent).not.toContain('Marca Alpha')
    expect(confirmMock).not.toHaveBeenCalled()
  })

  function montarLoader() {
    let loader!: ReturnType<typeof useConfiguracoesSistema>
    app = createApp({
      setup() {
        loader = useConfiguracoesSistema()
        return () => null
      },
    })
    container = document.createElement('div')
    app.mount(container)
    return loader
  }

  it.each([[500, 'erro'], [403, 'sem_permissao']] as const)(
    'preserva setores após HTTP %s e permite recarregar uma lista vazia',
    async (status, estado) => {
      const loader = montarLoader()
      await flushPromises()
      const anteriores = [...loader.setores.value]
      expect(anteriores.length).toBeGreaterThan(0)

      apiGetMock.mockResolvedValueOnce({ data: [] })
      apiGetMock.mockRejectedValueOnce({ response: { status } })
      await loader.carregarTodosDados()

      expect(loader.errosCarga.value.plantas_setores).toBe(estado)
      expect(loader.setores.value).toEqual(anteriores)

      loader.activeTab.value = 'parametros'
      await flushPromises()
      apiGetMock.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [] })
      loader.activeTab.value = 'plantas_setores'
      await flushPromises()
      expect(loader.errosCarga.value.plantas_setores).toBeUndefined()
      expect(loader.setores.value).toEqual([])

      loader.activeTab.value = 'parametros'
      await flushPromises()
      const chamadas = apiGetMock.mock.calls.length
      loader.activeTab.value = 'plantas_setores'
      await flushPromises()
      expect(apiGetMock).toHaveBeenCalledTimes(chamadas)
    },
  )

  it('deduplica a carga e ignora resposta tardia da planta anterior', async () => {
    let resolverSetores!: (resposta: { data: unknown[] }) => void
    apiGetMock.mockResolvedValueOnce({ data: [] }).mockImplementationOnce(
      () => new Promise((resolve) => { resolverSetores = resolve }),
    )
    const loader = montarLoader()
    const cargaAnterior = loader.carregarTodosDados()
    expect(apiGetMock).toHaveBeenCalledTimes(2)

    try {
      apiGetMock.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [] })
      authStore.setPlantaAtiva('p2')
      await flushPromises()
      expect(apiGetMock).toHaveBeenCalledTimes(4)

      resolverSetores({ data: [{ id: 'antigo', plantaId: 'p1' }] })
      await cargaAnterior
      expect(loader.setores.value).toEqual([])
    } finally {
      authStore.setPlantaAtiva('p1')
    }
  })

  it('usa listagens distintas para gerenciamento e seleção operacional de marcas', async () => {
    const ativa = { id: 'm1', nome: 'Marca Alpha', ativo: true }
    const inativa = { id: 'm2', nome: 'Marca Beta', ativo: false }
    apiGetMock.mockResolvedValueOnce({ data: [ativa, inativa] })
    apiGetMock.mockResolvedValueOnce({ data: [ativa] })

    try {
      await expect(configuracoesSistemaService.listarMarcas()).resolves.toEqual([ativa, inativa])
      await expect(configStore.getMarcas(true)).resolves.toEqual([ativa])
      await expect(configStore.getMarcas()).resolves.toEqual([ativa])
      expect(apiGetMock.mock.calls).toEqual([
        ['/admin/marcas/gerenciamento'],
        ['/admin/marcas'],
      ])
    } finally {
      configStore.invalidateMarcas(true)
    }
  })

  it('rejeita payload inválido de marcas', async () => {
    apiGetMock.mockResolvedValueOnce({ data: null })
    await expect(configuracoesSistemaService.listarMarcas()).rejects.toThrow('Resposta inválida')
  })

  it.each([401, 403, 404, 500])('propaga HTTP %s de marcas sem fallback', async (status) => {
    apiGetMock.mockRejectedValueOnce({ response: { status } })
    await expect(configuracoesSistemaService.listarMarcas()).rejects.toMatchObject({
      response: { status },
    })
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

  it('exclui marca via endpoint DELETE /admin/marcas/:id após confirmação no ConfirmModal e exibe erro 409 real', async () => {
    const confirmMock = vi.fn()
    window.confirm = confirmMock

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(BrandManagerModal)
    app.mount(container)
    await flushPromises()

    apiDeleteMock.mockRejectedValueOnce({
      response: { status: 409, data: { error: 'Existe 1 modelo ativo usando esta marca.' } },
    })

    const btnExcluir = Array.from(document.body.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    expect(btnExcluir).toBeTruthy()

    btnExcluir.click()
    await flushPromises()
    expect(confirmMock).not.toHaveBeenCalled()

    const modalConfirm1 = Array.from(document.body.querySelectorAll('[role="alertdialog"] button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    expect(modalConfirm1.className).not.toContain('bg-red-600')
    expect(modalConfirm1.className).toContain('bg-blue-600')
    modalConfirm1.click()
    await flushPromises()
    expect(document.body.textContent).toContain('Existe 1 modelo ativo usando esta marca.')

    btnExcluir.click()
    await flushPromises()
    const modalConfirm2 = Array.from(document.body.querySelectorAll('[role="alertdialog"] button'))
      .find((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement
    modalConfirm2.click()
    await flushPromises()

    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/marcas/m1')
  })

  it('não dispara GET /admin/marcas/gerenciamento duplicado ao cadastrar ou alterar status no BrandManagerModal', async () => {
    apiPostMock.mockResolvedValueOnce({ data: { id: 'm2', nome: 'Marca Gama', corHex: '#2563eb', ativo: true } })
    apiPatchMock.mockResolvedValueOnce({ data: { id: 'm2', nome: 'Marca Gama', corHex: '#2563eb', ativo: false } })

    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(BrandManagerModal)
    app.mount(container)
    await flushPromises()

    expect(apiGetMock).toHaveBeenCalledTimes(1)

    const input = document.body.querySelector('#brand-name') as HTMLInputElement
    input.value = 'Marca Gama'
    input.dispatchEvent(new Event('input'))
    await flushPromises()

    const form = document.body.querySelector('form.brand-form') as HTMLFormElement
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith('/admin/marcas', { nome: 'Marca Gama', corHex: null })
    expect(apiGetMock).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('Marca Gama')

    const toggleBtn = Array.from(document.body.querySelectorAll('button.brand-toggle'))
      .find((b) => b.textContent?.trim() === 'Inativar') as HTMLButtonElement
    toggleBtn.click()
    await flushPromises()

    expect(apiPatchMock).toHaveBeenCalled()
    expect(apiGetMock).toHaveBeenCalledTimes(1)
  })
})

describe('ConfiguracoesSistemaView - Lazy-load por aba e invalidação de cache', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    apiGetMock.mockReset()
    apiPostMock.mockReset()
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/plantas') return Promise.resolve({ data: [{ id: 'p1', nome: 'SEST', ativo: true }] })
      if (url === '/admin/setores') return Promise.resolve({ data: [] })
      if (url === '/configuracoes') return Promise.resolve({ data: [] })
      if (url === '/configuracoes/categorias') {
        return Promise.resolve({
          data: [{ id: 'cat1', slug: 'subsetor_corte', nomeExibicao: 'Subsetor de Corte', ativo: true, opcoes: [] }],
        })
      }
      if (url === '/admin/marcas/gerenciamento') return Promise.resolve({ data: [] })
      if (url === '/admin/transicoes-fluxo') return Promise.resolve({ data: [] })
      return Promise.resolve({ data: [] })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('carrega apenas os endpoints da aba ativa no mount inicial e carrega demais abas sob demanda', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(ConfiguracoesSistemaView)
    app.mount(container)
    await flushPromises()

    const urlsMount = apiGetMock.mock.calls.map((c) => c[0])
    expect(urlsMount).toContain('/admin/plantas')
    expect(urlsMount).toContain('/admin/setores')
    expect(urlsMount).not.toContain('/configuracoes')
    expect(urlsMount).not.toContain('/configuracoes/categorias')
    expect(urlsMount).not.toContain('/admin/transicoes-fluxo')

    const tabParametros = Array.from(container.querySelectorAll('button[role="tab"]'))
      .find((b) => b.textContent?.includes('Parâmetros')) as HTMLButtonElement
    tabParametros.click()
    await flushPromises()

    expect(apiGetMock.mock.calls.some((c) => c[0] === '/configuracoes')).toBe(true)
  })
})
