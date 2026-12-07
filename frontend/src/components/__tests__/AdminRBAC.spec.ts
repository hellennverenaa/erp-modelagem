import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import AdminRBAC from '../AdminRBAC.vue'

const { apiGetMock, apiPostMock, apiPutMock, apiPatchMock, apiDeleteMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiPatchMock: vi.fn(),
  apiDeleteMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    post: apiPostMock,
    put: apiPutMock,
    patch: apiPatchMock,
    delete: apiDeleteMock,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'u-admin', nomeCompleto: 'Hellen', perfilId: 'p-auto' } },
    isAdminAutomacao: { value: true },
    hasPermission: () => true,
    refreshCurrentUser: vi.fn(),
  },
}))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
}))

const RouterLinkStub = {
  name: 'RouterLink',
  props: ['to'],
  template: '<a :href="to"><slot /></a>',
}

function mountAdminRbac(el: HTMLElement) {
  const application = createApp(AdminRBAC)
  application.component('RouterLink', RouterLinkStub)
  application.mount(el)
  return application
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('AdminRBAC', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null
  let perfisData: any[]

  beforeEach(() => {
    apiGetMock.mockReset()
    apiPostMock.mockReset()
    apiPutMock.mockReset()
    apiPatchMock.mockReset()
    apiDeleteMock.mockReset()

    perfisData = [
      { id: 'p-vis', nome: 'VISUALIZADOR', descricao: 'Somente leitura', ativo: true },
      { id: 'p-mod', nome: 'MODELISTA', descricao: 'Equipe de modelagem', ativo: true },
    ]

    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/usuarios') {
        return Promise.resolve({
          data: [
            {
              id: 'u-1',
              nomeCompleto: 'Maria Silva',
              usuario: 'maria.silva',
              cargo: 'Modelista',
              email: 'maria@dass.com',
              ativo: true,
              ultimoAcesso: null,
              perfil: { id: 'p-vis', nome: 'VISUALIZADOR', descricao: 'Somente leitura' },
              planta: { id: 'pl-1', nome: 'Santo Estêvão' },
              setorId: null,
              setor: null,
              podeInterromperSla: false,
            },
          ],
        })
      }
      if (url === '/admin/perfis') return Promise.resolve({ data: perfisData })
      if (url === '/admin/setores') {
        return Promise.resolve({
          data: [
            { id: 'sec-1', nome: 'Modelagem', plantaId: 'pl-1', isCondicional: false, ativo: true },
            { id: 'sec-2', nome: 'Corte', plantaId: 'pl-2', isCondicional: false, ativo: true },
          ],
        })
      }
      if (url === '/admin/plantas') {
        return Promise.resolve({
          data: [
            { id: 'pl-1', nome: 'Santo Estêvão', ativo: true },
            { id: 'pl-2', nome: 'Itabuna', ativo: true },
          ],
        })
      }
      if (url === '/admin/permissoes/catalogo') {
        return Promise.resolve({
          data: {
            screens: [
              {
                routeName: 'ordens',
                routePath: '/dashboard/ordens',
                label: 'Gestão de Ordens',
                viewPermission: 'TELA_GESTAO_ORDENS',
                editPermission: 'EDITAR_TELA_GESTAO_ORDENS',
              },
            ],
            globalActions: [{ acao: 'EDITAR_ROTA', label: 'Editar rota de produção' }],
            sectorActions: [{ acao: 'BIPAR_ENTRADA', label: 'Bipar entrada' }],
          },
        })
      }
      if (url.startsWith('/admin/permissoes/')) {
        return Promise.resolve({ data: [] })
      }
      return Promise.resolve({ data: [] })
    })

    apiPostMock.mockImplementation((url: string, body: any) => {
      if (url === '/admin/perfis') {
        const novo = {
          id: 'p-custom',
          nome: String(body.nome).toUpperCase(),
          descricao: body.descricao ?? null,
          ativo: true,
        }
        perfisData = [...perfisData, novo]
        return Promise.resolve({ data: novo })
      }
      return Promise.resolve({ data: {} })
    })

    apiPutMock.mockResolvedValue({ data: [] })
    apiPatchMock.mockResolvedValue({ data: {} })
    apiDeleteMock.mockImplementation((url: string) => {
      const id = url.split('/').pop()
      perfisData = perfisData.filter((p) => p.id !== id)
      return Promise.resolve({ data: { mensagem: 'Perfil excluído com sucesso.' } })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('exibe exatamente 2 abas pílula, atalho de histórico e tabela de Colaboradores com 4 colunas sem select inline', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const tabs = Array.from(container.querySelectorAll('nav[role="tablist"] button[role="tab"]'))
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Colaboradores', 'Matriz de Acessos'])
    expect(container.textContent).not.toContain('Auditoria de Acessos')
    expect(container.textContent).toContain('Histórico de Acessos')

    const headers = Array.from(container.querySelectorAll('table.data-table thead th')).map((th) =>
      th.textContent?.trim(),
    )
    expect(headers).toEqual(['Colaborador', 'Perfil', 'Unidade / Setor', 'Status'])
    expect(container.querySelectorAll('table.data-table tbody select').length).toBe(0)
    expect(container.textContent).toContain('Santo Estêvão · Geral/Global')
  })

  it('abre modal ao clicar na linha do colaborador e salva perfil, planta, setor e status via PUT', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const row = container.querySelector('table.data-table tbody tr') as HTMLTableRowElement
    row.click()
    await flushPromises()

    const modal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Colaborador"]')
    expect(modal).toBeTruthy()

    const perfilSelect = modal!.querySelector('#modal-perfil') as HTMLSelectElement
    perfilSelect.value = 'p-mod'
    perfilSelect.dispatchEvent(new Event('change'))
    await flushPromises()

    const plantaSelect = modal!.querySelector('#modal-planta') as HTMLSelectElement
    plantaSelect.value = 'pl-2'
    plantaSelect.dispatchEvent(new Event('change'))
    await flushPromises()

    const setorSelect = modal!.querySelector('#modal-setor') as HTMLSelectElement
    setorSelect.value = 'sec-2'
    setorSelect.dispatchEvent(new Event('change'))
    await flushPromises()

    const statusSelect = modal!.querySelector('#modal-status') as HTMLSelectElement
    statusSelect.value = 'inativo'
    statusSelect.dispatchEvent(new Event('change'))
    await flushPromises()

    const form = modal!.querySelector('form') as HTMLFormElement
    form.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(apiPutMock).toHaveBeenCalledWith('/admin/usuarios/u-1/perfil', {
      perfilId: 'p-mod',
      setorId: 'sec-2',
      plantaId: 'pl-2',
      ativo: false,
    })
  })

  it('cria perfil customizado, salva permissões na matriz e exclui perfil sem vínculos', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const tabMatriz = Array.from(container.querySelectorAll('button[role="tab"]'))
      .find((b) => b.textContent?.includes('Matriz de Acessos')) as HTMLButtonElement
    tabMatriz.click()
    await flushPromises()

    const novoPerfilBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Novo Perfil')) as HTMLButtonElement
    expect(novoPerfilBtn.className).toContain('bg-blue-600')
    novoPerfilBtn.click()
    await flushPromises()

    const perfilModal = document.body.querySelector('[role="dialog"][aria-labelledby="perfil-modal-title"]')
    expect(perfilModal).toBeTruthy()
    const nomeInput = perfilModal!.querySelector('#perfil-nome') as HTMLInputElement
    nomeInput.value = 'AUDITOR_CUSTOM'
    nomeInput.dispatchEvent(new Event('input'))
    await flushPromises()

    const formPerfil = perfilModal!.querySelector('form') as HTMLFormElement
    formPerfil.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith('/admin/perfis', {
      nome: 'AUDITOR_CUSTOM',
      descricao: null,
    })

    // Alterna permissão de visualizar Gestão de Ordens e salva na revisão
    const toggleView = container.querySelector(
      'button[aria-label="Permitir visualizar Gestão de Ordens"]',
    ) as HTMLButtonElement
    toggleView.click()
    await flushPromises()

    const stepRevisao = container.querySelector('#rbac-step-heading-revisao') as HTMLButtonElement
    stepRevisao.click()
    await flushPromises()

    const salvarConfigBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Salvar configuração')) as HTMLButtonElement
    salvarConfigBtn.click()
    await flushPromises()

    expect(apiPutMock).toHaveBeenCalledWith('/admin/permissoes', [
      {
        perfilId: 'p-custom',
        setorId: null,
        acao: 'TELA_GESTAO_ORDENS',
        permitido: true,
      },
    ])

    // Abre gerenciador de perfis e exclui o perfil customizado
    const gerenciarBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Gerenciar perfis')) as HTMLButtonElement
    gerenciarBtn.click()
    await flushPromises()

    const excluirBtns = Array.from(container.querySelectorAll('#rbac-profile-manager button'))
      .filter((b) => b.textContent?.trim() === 'Excluir') as HTMLButtonElement[]
    // O último perfil é AUDITOR_CUSTOM
    excluirBtns[excluirBtns.length - 1].click()
    await flushPromises()

    const confirmarExclusao = Array.from(container.querySelectorAll('#rbac-profile-manager button'))
      .find((b) => b.textContent?.trim() === 'Confirmar exclusão') as HTMLButtonElement
    confirmarExclusao.click()
    await flushPromises()

    expect(apiDeleteMock).toHaveBeenCalledWith('/admin/perfis/p-custom')
  })
})
