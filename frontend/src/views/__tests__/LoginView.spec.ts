import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import LoginView from '../LoginView.vue'

const { apiGetMock, apiPostMock, routerPushMock, authStoreLoginMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  routerPushMock: vi.fn(),
  authStoreLoginMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    post: apiPostMock,
  },
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: routerPushMock,
  }),
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    login: authStoreLoginMock,
  },
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('LoginView', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()

    apiGetMock.mockResolvedValue({
      data: {
        unidades: [
          { id: 'planta-sest', codigo: 'SEST', nome: 'Santo Estêvão' },
          { id: 'planta-vdc', codigo: 'VDC', nome: 'Vitória da Conquista' },
        ],
        externalCatalogUnavailable: false,
      },
    })
  })

  afterEach(() => {
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  async function mountLoginView() {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(LoginView)
    app.mount(container)
    await flushPromises()
    return container
  }

  it('carrega as unidades no seletor e inicia com SEST exibindo Usuário Unix e link do Portal Unix', async () => {
    const root = await mountLoginView()

    expect(apiGetMock).toHaveBeenCalledWith('/auth/unidades', { skipPlantaContext: true })

    const select = root.querySelector('#unidade') as HTMLSelectElement
    const options = Array.from(select.options).map((option) => option.textContent?.trim())
    expect(options).toContain('SEST — Santo Estêvão')
    expect(options).toContain('VDC — Vitória da Conquista')
    expect(select.value).toBe('SEST')

    const userLabel = root.querySelector('label[for="usuario"]')
    expect(userLabel?.textContent?.trim()).toBe('Usuário Unix')

    const links = Array.from(root.querySelectorAll('.login-links a')) as HTMLAnchorElement[]
    expect(links).toHaveLength(1)
    expect(links[0].textContent).toContain('Gerenciar acesso no Portal Unix')
    expect(links[0].getAttribute('href')).toBe('http://10.100.1.43/unix/')
  })

  it('altera rótulo para Usuário e rodapé para DASS Identidades com ?unidade=VDC ao selecionar VDC', async () => {
    const root = await mountLoginView()

    const select = root.querySelector('#unidade') as HTMLSelectElement
    select.value = 'VDC'
    select.dispatchEvent(new Event('change'))
    await flushPromises()

    const userLabel = root.querySelector('label[for="usuario"]')
    expect(userLabel?.textContent?.trim()).toBe('Usuário')

    const links = Array.from(root.querySelectorAll('.login-links a')) as HTMLAnchorElement[]
    expect(links).toHaveLength(2)
    expect(links[0].textContent).toContain('Criar cadastro no DASS Identidades')
    expect(links[0].getAttribute('href')).toBe('http://10.100.1.43/identities/register?unidade=VDC')
    expect(links[1].textContent).toContain('Recuperar senha')
    expect(links[1].getAttribute('href')).toBe('http://10.100.1.43/identities/recover?unidade=VDC')
  })

  it('envia a unidade selecionada no POST /auth/login e repassa o usuário com plantaId para authStore.login', async () => {
    const root = await mountLoginView()

    const select = root.querySelector('#unidade') as HTMLSelectElement
    select.value = 'VDC'
    select.dispatchEvent(new Event('change'))
    await flushPromises()

    const userInput = root.querySelector('#usuario') as HTMLInputElement
    userInput.value = 'maria.vdc'
    userInput.dispatchEvent(new Event('input'))

    const passInput = root.querySelector('#senha') as HTMLInputElement
    passInput.value = 'SenhaSegura123'
    passInput.dispatchEvent(new Event('input'))
    await flushPromises()

    const usuarioPayload = {
      id: 'usr-vdc-1',
      nomeCompleto: 'Maria VDC',
      usuario: 'maria.vdc',
      plantaId: 'planta-vdc',
      plantaCodigo: 'VDC',
    }
    apiPostMock.mockResolvedValueOnce({
      data: {
        token: 'jwt-vdc-123',
        usuario: usuarioPayload,
      },
    })

    const form = root.querySelector('form') as HTMLFormElement
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith(
      '/auth/login',
      {
        unidade: 'VDC',
        usuario: 'maria.vdc',
        senha: 'SenhaSegura123',
      },
      { skipPlantaContext: true },
    )
    expect(authStoreLoginMock).toHaveBeenCalledWith('jwt-vdc-123', usuarioPayload)
    expect(routerPushMock).toHaveBeenCalledWith({ name: 'dashboard' })
  })

  it('exibe link de alteração de senha no DASS Identidades quando backend retorna PASSWORD_CHANGE_REQUIRED', async () => {
    const root = await mountLoginView()

    const select = root.querySelector('#unidade') as HTMLSelectElement
    select.value = 'VDC'
    select.dispatchEvent(new Event('change'))
    await flushPromises()

    const userInput = root.querySelector('#usuario') as HTMLInputElement
    userInput.value = 'maria.vdc'
    userInput.dispatchEvent(new Event('input'))

    const passInput = root.querySelector('#senha') as HTMLInputElement
    passInput.value = 'Temp1234'
    passInput.dispatchEvent(new Event('input'))
    await flushPromises()

    apiPostMock.mockRejectedValueOnce({
      response: {
        status: 403,
        data: { code: 'PASSWORD_CHANGE_REQUIRED' },
      },
    })

    const form = root.querySelector('form') as HTMLFormElement
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    const bannerLink = root.querySelector('.error-banner a') as HTMLAnchorElement
    expect(bannerLink?.textContent).toContain('Alterar senha no DASS Identidades')
    expect(bannerLink?.getAttribute('href')).toBe('http://10.100.1.43/identities/recover?unidade=VDC')
  })
})
