import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import AdminRBAC from '../AdminRBAC.vue'
import ConfirmModal from '../common/ConfirmModal.vue'
import { useConfirmModal } from '../../composables/useConfirmModal'

const { apiGetMock, apiPostMock, apiPutMock, apiPatchMock, apiDeleteMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiPatchMock: vi.fn(),
  apiDeleteMock: vi.fn(),
}))

let beforeRouteLeaveGuard: (() => Promise<boolean> | boolean) | null = null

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
  onBeforeRouteLeave: vi.fn((cb: () => Promise<boolean> | boolean) => {
    beforeRouteLeaveGuard = cb
  }),
}))

const RouterLinkStub = defineComponent({
  name: 'RouterLink',
  props: {
    to: {
      type: [String, Object],
      required: true,
    },
  },
  computed: {
    href(): string {
      const target = this.to as string | { path?: string; query?: Record<string, string> }
      if (typeof target === 'string') return target
      const path = target?.path || ''
      const query = target?.query ? new URLSearchParams(target.query).toString() : ''
      return query ? `${path}?${query}` : path
    },
  },
  template: '<a :href="href"><slot /></a>',
})

function mountAdminRbac(el: HTMLElement) {
  const { state, accept, cancel } = useConfirmModal()
  const Host = defineComponent({
    components: { AdminRBAC, ConfirmModal },
    setup() {
      return { state, accept, cancel }
    },
    template: `
      <AdminRBAC />
      <ConfirmModal
        :show="state.show"
        :title="state.title"
        :message="state.message"
        :confirm-label="state.confirmLabel"
        :cancel-label="state.cancelLabel"
        :loading="state.loading"
        @confirm="accept"
        @cancel="cancel"
      />
    `,
  })
  const application = createApp(Host)
  application.component('RouterLink', RouterLinkStub)
  application.mount(el)
  return application
}

async function flushPromises() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('AdminRBAC', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null
  let perfisData: any[]

  beforeEach(() => {
    beforeRouteLeaveGuard = null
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
    useConfirmModal().reset()
    vi.restoreAllMocks()
    app?.unmount()
    container?.remove()
    document.body.innerHTML = ''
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
    const historicoLink = Array.from(container.querySelectorAll('a')).find((a) =>
      a.textContent?.includes('Histórico de Acessos'),
    )
    expect(historicoLink?.getAttribute('href')).toBe('/dashboard/historico?categoria=RBAC')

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

  it('usa ConfirmModal próprio (sem window.confirm) ao trocar de perfil, trocar de aba e sair da rota com alterações pendentes', async () => {
    const originalConfirm = window.confirm
    const windowConfirmMock = vi.fn()
    window.confirm = windowConfirmMock
    try {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const tabMatriz = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Matriz de Acessos'),
    ) as HTMLButtonElement
    tabMatriz.click()
    await flushPromises()

    // Cria pendência na matriz
    const toggleView = container.querySelector(
      'button[aria-label="Permitir visualizar Gestão de Ordens"]',
    ) as HTMLButtonElement
    toggleView.click()
    await flushPromises()

    // 1. Troca de perfil com pendência: cancelar mantém p-vis
    const perfilSelect = container.querySelector('#perfil-select') as HTMLSelectElement
    expect(perfilSelect.value).toBe('p-vis')
    perfilSelect.value = 'p-mod'
    perfilSelect.dispatchEvent(new Event('change'))
    await flushPromises()

    expect(windowConfirmMock).not.toHaveBeenCalled()
    expect(perfilSelect.value).toBe('p-vis')
    let dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toContain('Descartar as alterações não salvas deste perfil?')

    const cancelTrocaBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancelar',
    ) as HTMLButtonElement
    cancelTrocaBtn.click()
    await flushPromises()
    expect(perfilSelect.value).toBe('p-vis')

    // 2. Troca de aba com pendência: cancelar mantém na aba Matriz; confirmar descarta e vai para Colaboradores
    const tabUsuarios = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Colaboradores'),
    ) as HTMLButtonElement
    tabUsuarios.click()
    await flushPromises()

    dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toContain('Existem alterações de permissões não salvas.')

    const continuarEditandoBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Continuar editando',
    ) as HTMLButtonElement
    continuarEditandoBtn.click()
    await flushPromises()
    expect(tabMatriz.getAttribute('aria-selected')).toBe('true')

    // 3. Guard de rota (onBeforeRouteLeave) aguarda resposta assíncrona do ConfirmModal
    expect(beforeRouteLeaveGuard).toBeTypeOf('function')
    const leaveDeniedPromise = Promise.resolve(beforeRouteLeaveGuard!())
    await flushPromises()

    dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toContain(
      'Existem alterações de permissões não salvas. Deseja sair e descartá-las?',
    )
    const permanecerBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Permanecer',
    ) as HTMLButtonElement
    permanecerBtn.click()
    await flushPromises()
    await expect(leaveDeniedPromise).resolves.toBe(false)

    const leaveAllowedPromise = Promise.resolve(beforeRouteLeaveGuard!())
    await flushPromises()
    dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    const sairDescartarBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Sair e descartar',
    ) as HTMLButtonElement
    sairDescartarBtn.click()
    await flushPromises()
    await expect(leaveAllowedPromise).resolves.toBe(true)

    // 4. Confirmar troca de aba descarta alterações e muda para Colaboradores
    tabUsuarios.click()
    await flushPromises()
    dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    const confirmarAbaBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Sair e descartar',
    ) as HTMLButtonElement
    confirmarAbaBtn.click()
    await flushPromises()
    expect(tabUsuarios.getAttribute('aria-selected')).toBe('true')
    expect(windowConfirmMock).not.toHaveBeenCalled()
    } finally {
      window.confirm = originalConfirm
    }
  })

  it('exibe aviso de Superadministrador e trava todos os switches como ativos quando ADMIN_AUTOMACAO está selecionado na Matriz de Acessos', async () => {
    perfisData = [
      ...perfisData,
      { id: 'p-auto', nome: 'ADMIN_AUTOMACAO', descricao: 'Superadministrador', ativo: true },
    ]
    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const tabMatriz = Array.from(container.querySelectorAll('nav[role="tablist"] button[role="tab"]')).find(
      (btn) => btn.textContent?.includes('Matriz de Acessos'),
    ) as HTMLButtonElement
    tabMatriz.click()
    await flushPromises()

    const selectPerfil = container.querySelector('#perfil-select') as HTMLSelectElement
    selectPerfil.value = 'p-auto'
    selectPerfil.dispatchEvent(new Event('change'))
    await flushPromises()

    const banner = container.querySelector('[role="note"]')
    expect(banner).toBeTruthy()
    expect(banner?.className).toContain('bg-blue-50')
    expect(banner?.className).toContain('border-blue-200')
    expect(banner?.className).toContain('text-slate-700')
    expect(banner?.textContent).toContain(
      'Perfil Superadministrador: possui acesso irrestrito a todas as telas, ações globais, setores e unidades do sistema.',
    )

    const switches = Array.from(container.querySelectorAll('button.matrix-toggle')) as HTMLButtonElement[]
    expect(switches.length).toBeGreaterThan(0)
    for (const toggle of switches) {
      expect(toggle.disabled).toBe(true)
      expect(toggle.classList.contains('matrix-toggle--active')).toBe(true)
      expect(toggle.getAttribute('aria-pressed')).toBe('true')
    }
  })

  it('permite que ADMIN_AUTOMACAO atribua o perfil ADMIN_AUTOMACAO a outro colaborador na aba Colaboradores', async () => {
    perfisData = [
      ...perfisData,
      { id: 'p-auto', nome: 'ADMIN_AUTOMACAO', descricao: 'Superadministrador', ativo: true },
    ]
    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const mariaRow = Array.from(container.querySelectorAll('tbody tr')).find((tr) =>
      tr.textContent?.includes('Maria Silva'),
    ) as HTMLTableRowElement
    mariaRow.click()
    await flushPromises()

    const modal = document.body.querySelector('[role="dialog"][aria-label="Gerenciar Colaborador"]') as HTMLElement
    expect(modal).toBeTruthy()

    const selectPerfil = modal.querySelector('#modal-perfil') as HTMLSelectElement
    const optionAuto = Array.from(selectPerfil.querySelectorAll('option')).find(
      (opt) => opt.textContent?.trim() === 'ADMIN_AUTOMACAO',
    )
    expect(optionAuto).toBeTruthy()
    expect(selectPerfil.disabled).toBe(false)

    selectPerfil.value = optionAuto!.value
    selectPerfil.dispatchEvent(new Event('change'))
    await flushPromises()

    const submitBtn = modal.querySelector('button[type="submit"]') as HTMLButtonElement
    submitBtn.click()
    await flushPromises()

    expect(apiPutMock).toHaveBeenCalledWith(
      '/admin/usuarios/u-1/perfil',
      expect.objectContaining({ perfilId: 'p-auto' }),
    )
  })

  it('permite pré-cadastrar colaborador pelo botão discreto, atualiza a tabela e exibe erro inline em caso de 409', async () => {
    let usuariosLista: any[] = [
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
    ]

    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/usuarios') return Promise.resolve({ data: usuariosLista })
      if (url === '/admin/perfis') return Promise.resolve({ data: perfisData })
      if (url === '/admin/setores') {
        return Promise.resolve({
          data: [{ id: 'sec-1', nome: 'Modelagem', plantaId: 'pl-1', isCondicional: false, ativo: true }],
        })
      }
      if (url === '/admin/plantas') {
        return Promise.resolve({
          data: [{ id: 'pl-1', nome: 'Santo Estêvão', ativo: true }],
        })
      }
      return Promise.resolve({ data: [] })
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    app = mountAdminRbac(container)
    await flushPromises()

    const preCadastrarBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pré-cadastrar Colaborador'),
    ) as HTMLButtonElement
    expect(preCadastrarBtn).toBeTruthy()
    preCadastrarBtn.click()
    await flushPromises()

    const modal = document.body.querySelector(
      '[role="dialog"][aria-label="Pré-cadastrar Colaborador"]',
    ) as HTMLElement
    expect(modal).toBeTruthy()

    const usuarioInput = modal.querySelector('#create-usuario') as HTMLInputElement
    const nomeInput = modal.querySelector('#create-nome') as HTMLInputElement
    const perfilSelect = modal.querySelector('#create-perfil') as HTMLSelectElement
    const form = modal.querySelector('form') as HTMLFormElement

    usuarioInput.value = 'maria.silva'
    usuarioInput.dispatchEvent(new Event('input'))
    await flushPromises()
    nomeInput.value = 'Maria Silva'
    nomeInput.dispatchEvent(new Event('input'))
    await flushPromises()
    perfilSelect.value = 'p-mod'
    perfilSelect.dispatchEvent(new Event('change'))
    await flushPromises()

    apiPostMock.mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'USUARIO_JA_EXISTE',
          error: 'Já existe um colaborador cadastrado com este login corporativo.',
        },
      },
    })

    form.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(modal.textContent).toContain('Já existe um colaborador cadastrado com este login corporativo.')
    expect(
      document.body.querySelector('[role="dialog"][aria-label="Pré-cadastrar Colaborador"]'),
    ).toBeTruthy()

    usuarioInput.value = 'joao.novo'
    usuarioInput.dispatchEvent(new Event('input'))
    await flushPromises()
    nomeInput.value = 'João Novo'
    nomeInput.dispatchEvent(new Event('input'))
    await flushPromises()

    apiPostMock.mockImplementationOnce((url: string, body: any) => {
      expect(url).toBe('/admin/usuarios')
      usuariosLista = [
        ...usuariosLista,
        {
          id: 'u-2',
          nomeCompleto: body.nomeCompleto,
          usuario: body.usuario,
          cargo: 'Pré-cadastrado',
          email: null,
          ativo: true,
          ultimoAcesso: null,
          perfil: { id: 'p-mod', nome: 'MODELISTA', descricao: 'Equipe de modelagem' },
          planta: { id: 'pl-1', nome: 'Santo Estêvão' },
          setorId: null,
          setor: null,
          podeInterromperSla: false,
        },
      ]
      return Promise.resolve({ data: { message: 'Colaborador pré-cadastrado com sucesso.' } })
    })

    form.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith('/admin/usuarios', {
      usuario: 'joao.novo',
      nomeCompleto: 'João Novo',
      perfilId: 'p-mod',
      plantaId: 'pl-1',
    })
    expect(container.textContent).toContain('João Novo')
    expect(container.textContent).toContain('Colaborador pré-cadastrado com sucesso.')
  })
})
