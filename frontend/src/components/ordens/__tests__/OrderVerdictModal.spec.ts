import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import OrderVerdictModal from '../OrderVerdictModal.vue'
import type { OrdemTeste } from '../types'

const { apiGetMock, apiPostMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
}))

vi.mock('../../../api/axios', () => ({
  default: {
    get: apiGetMock,
    post: apiPostMock,
  },
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}

describe('OrderVerdictModal', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    apiGetMock.mockReset()
    apiPostMock.mockReset()
    document.body.innerHTML = ''
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    if (app) {
      app.unmount()
      app = null
    }
    if (container && container.parentNode) {
      container.parentNode.removeChild(container)
      container = null
    }
    document.body.innerHTML = ''
  })

  const ordemBase: OrdemTeste = {
    id: 'ord-1',
    codigoBarras: 'OP-500',
    modeloId: 'mod-1',
    plantaId: 'planta-1',
    prioridadePcp: 'ALTA',
    status: 'AGUARDANDO_RESULTADO_FINAL',
    liberadoProducao: false,
    possuiCaixaTeste: false,
    observacoes: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    rotaSnapshot: {
      versao: 1,
      plantaId: 'planta-1',
      etapas: [
        { setorId: 'set-1', nome: 'Corte', ordem: 1, obrigatorio: true },
        { setorId: 'set-2', nome: 'Costura', ordem: 2, obrigatorio: true },
        { setorId: 'set-3', nome: 'Laboratório', ordem: 3, obrigatorio: true },
      ],
    },
  }

  it('exibe as três opções de decisão e envia aprovação para produção', async () => {
    apiPostMock.mockResolvedValue({
      data: { ordem: { ...ordemBase, status: 'LIBERADO_PRODUCAO', liberadoProducao: true } },
    })

    const onSaved = vi.fn()
    const onSuccess = vi.fn()

    app = createApp(OrderVerdictModal, {
      modelValue: true,
      ordem: ordemBase,
      modeloNome: 'Runner Test',
      onSaved,
      onSuccess,
    })
    app.mount(container!)
    await flushPromises()

    expect(document.body.textContent).toContain('Aprovar para Produção')
    expect(document.body.textContent).toContain('Aprovar com Concessão')
    expect(document.body.textContent).toContain('Reprovar (Retrabalho)')

    const form = document.body.querySelector('form') as HTMLFormElement
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith('/lotes/ord-1/veredito-final', {
      resultado: 'APROVADO',
      justificativa: null,
      setorDestinoId: null,
    })
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('ao escolher Reprovar, exibe seletor de setor da rota real e envia setorDestinoId + justificativa', async () => {
    apiPostMock.mockResolvedValue({
      data: { ordem: { ...ordemBase, status: 'EM_RETRABALHO', liberadoProducao: false } },
    })

    app = createApp(OrderVerdictModal, {
      modelValue: true,
      ordem: ordemBase,
      modeloNome: 'Runner Test',
    })
    app.mount(container!)
    await flushPromises()

    const radioReprovar = document.body.querySelector('input[value="REPROVADO"]') as HTMLInputElement
    radioReprovar.checked = true
    radioReprovar.dispatchEvent(new Event('change', { bubbles: true }))
    await flushPromises()

    const selectSetor = document.body.querySelector('#vm-setor-destino') as HTMLSelectElement
    expect(selectSetor).not.toBeNull()
    expect(selectSetor.textContent).toContain('Etapa 2 — Costura')

    selectSetor.value = 'set-2'
    selectSetor.dispatchEvent(new Event('change', { bubbles: true }))

    const textarea = document.body.querySelector('#vm-justificativa') as HTMLTextAreaElement
    textarea.value = 'Falha de pesponto na lateral'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    const form = document.body.querySelector('form') as HTMLFormElement
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()

    expect(apiPostMock).toHaveBeenCalledWith('/lotes/ord-1/veredito-final', {
      resultado: 'REPROVADO',
      justificativa: 'Falha de pesponto na lateral',
      setorDestinoId: 'set-2',
    })
  })

  it('permite visualizar e baixar o Dossiê PDF dentro do modal antes de decidir o veredito', async () => {
    apiGetMock.mockResolvedValue({ data: new Blob(['%PDF-1.4'], { type: 'application/pdf' }) })
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const createUrlSpy = vi.spyOn(window.URL, 'createObjectURL').mockReturnValue('blob:http://localhost/pdf')
    const revokeUrlSpy = vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => undefined)

    app = createApp(OrderVerdictModal, {
      modelValue: true,
      ordem: ordemBase,
      modeloNome: 'Runner Test',
    })
    app.mount(container!)
    await flushPromises()

    const btnVer = document.body.querySelector('#btn-ver-dossie-modal') as HTMLButtonElement
    const btnBaixar = document.body.querySelector('#btn-baixar-dossie-modal') as HTMLButtonElement
    expect(btnVer).not.toBeNull()
    expect(btnBaixar).not.toBeNull()

    btnVer.click()
    await flushPromises()

    expect(apiGetMock).toHaveBeenCalledWith('/dossies/ordem/ord-1/pdf', { responseType: 'blob' })
    expect(openSpy).toHaveBeenCalledWith('blob:http://localhost/pdf', '_blank', 'noopener,noreferrer')

    btnBaixar.click()
    await flushPromises()
    expect(apiGetMock).toHaveBeenCalledTimes(2)

    openSpy.mockRestore()
    createUrlSpy.mockRestore()
    revokeUrlSpy.mockRestore()
  })
})
