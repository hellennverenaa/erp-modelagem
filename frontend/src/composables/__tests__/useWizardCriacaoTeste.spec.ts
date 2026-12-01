import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWizardCriacaoTeste } from '../useWizardCriacaoTeste'

const { apiGetMock, apiPostMock, apiPutMock, invalidateModelosMock, invalidateMarcasMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  invalidateModelosMock: vi.fn(),
  invalidateMarcasMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    post: apiPostMock,
    put: apiPutMock,
  },
  isTransientApiFailure: (error: any) => {
    const status = error?.response?.status
    return error?.isAxiosError === true && (status === undefined || status === 408 || status === 429 || status >= 500)
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'user-1', plantaId: 'planta-1', setorId: 'setor-1' } },
    hasPermission: (perm: string) =>
      ['EDITAR_TELA_NOVA_ORDEM_TESTE', 'CONFIGURAR_MODELO_ORDEM', 'EDITAR_ROTA', 'ACESSAR_TODAS_PLANTAS'].includes(perm),
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getMarcas: vi.fn().mockResolvedValue([]),
    getPlantas: vi.fn().mockResolvedValue([{ id: 'planta-1', nome: 'Planta 1', cidade: null }]),
    getModelos: vi.fn().mockResolvedValue([]),
    invalidateModelos: invalidateModelosMock,
    invalidateMarcas: invalidateMarcasMock,
  },
}))

describe('useWizardCriacaoTeste', () => {
  beforeEach(() => {
    apiGetMock.mockReset()
    apiPostMock.mockReset()
    apiPutMock.mockReset()
    invalidateModelosMock.mockReset()
    invalidateMarcasMock.mockReset()
    apiGetMock.mockResolvedValue({ data: [] })
  })

  it('envia Idempotency-Key na criação da ordem e reutiliza a mesma chave após falha transitória', async () => {
    const wizard = useWizardCriacaoTeste()
    wizard.activeModelId.value = 'modelo-1'
    wizard.formModelo.value = {
      nome: 'AIR MAX TESTE',
      codigoProduto: '123456',
      marcaId: 'marca-1',
      dataCorte: '2026-12-01',
    }
    wizard.formOrdem.value = {
      plantaId: 'planta-1',
      prioridadePcp: 'ALTA',
      permitirAvancoParcial: true,
      observacoes: 'Teste idempotência',
    }

    apiPostMock.mockRejectedValueOnce({ isAxiosError: true })
    await wizard.submitOrdem()

    expect(apiPostMock).toHaveBeenCalledTimes(1)
    const primeiraChave = apiPostMock.mock.calls[0][2]?.headers?.['Idempotency-Key']
    expect(primeiraChave).toMatch(/^[0-9a-f-]{36}$/i)
    expect(wizard.completedOrder.value).toBeNull()

    apiPostMock.mockResolvedValueOnce({
      data: {
        ordem: {
          id: 'ordem-1',
          codigoBarras: 'OT-001',
          status: 'AGUARDANDO_MODELAGEM',
          prioridadePcp: 'ALTA',
          possuiCaixaTeste: null,
        },
      },
    })
    await wizard.submitOrdem()

    expect(apiPostMock).toHaveBeenCalledTimes(2)
    expect(apiPostMock.mock.calls[1][2]?.headers?.['Idempotency-Key']).toBe(primeiraChave)
    expect(wizard.completedOrder.value?.id).toBe('ordem-1')
    expect(invalidateModelosMock).toHaveBeenCalled()
  })

  it('gera nova Idempotency-Key ao iniciar uma nova ordem após sucesso', async () => {
    const wizard = useWizardCriacaoTeste()
    wizard.activeModelId.value = 'modelo-1'
    wizard.formModelo.value = {
      nome: 'MODELO A',
      codigoProduto: '111',
      marcaId: 'marca-1',
      dataCorte: '2026-12-01',
    }
    wizard.formOrdem.value.plantaId = 'planta-1'

    apiPostMock.mockResolvedValue({
      data: {
        ordem: {
          id: 'ordem-1',
          codigoBarras: 'OT-001',
          status: 'AGUARDANDO_MODELAGEM',
          prioridadePcp: 'MEDIA',
          possuiCaixaTeste: null,
        },
      },
    })

    await wizard.submitOrdem()
    const primeiraChave = apiPostMock.mock.calls[0][2]?.headers?.['Idempotency-Key']

    wizard.iniciarNovaOrdem()
    wizard.activeModelId.value = 'modelo-2'
    wizard.formModelo.value.dataCorte = '2026-12-02'
    wizard.formOrdem.value.plantaId = 'planta-1'
    await wizard.submitOrdem()

    const segundaChave = apiPostMock.mock.calls[1][2]?.headers?.['Idempotency-Key']
    expect(segundaChave).toBeTruthy()
    expect(segundaChave).not.toBe(primeiraChave)
  })

  it('valida Lectra, Ponte e Caixa Teste antes de avançar para a etapa de rota', async () => {
    const wizard = useWizardCriacaoTeste()
    wizard.selectedOrder.value = {
      id: 'ordem-1',
      modeloId: 'modelo-1',
      plantaId: 'planta-1',
      codigoBarras: 'OT-001',
      status: 'AGUARDANDO_MODELAGEM',
      prioridadePcp: 'MEDIA',
      possuiCaixaTeste: null,
    }
    wizard.maquinasCorte.value = [
      { id: 'op-lectra', label: 'Lectra', valor: 'LECTRA' },
      { id: 'op-ponte', label: 'Ponte', valor: 'PONTE' },
    ]
    wizard.addPeca({ id: 'cat-1', numero: '01', nome: 'Gáspea', codigoOriginal: null })
    wizard.addPeca({ id: 'cat-2', numero: '02', nome: 'Talon', codigoOriginal: null })
    wizard.atualizarSetorPeca(0, 'op-lectra')
    wizard.atualizarSetorPeca(1, 'op-ponte')

    await wizard.salvarPecasEAvancar()
    expect(wizard.errorPecas.value).toBe('Informe se o modelo possui Caixa Teste.')
    expect(apiPutMock).not.toHaveBeenCalled()

    wizard.caixaTeste.value = true
    apiPutMock.mockResolvedValueOnce({
      data: {
        pecas: [
          { id: 'p-1', catalogoPecaId: 'cat-1' },
          { id: 'p-2', catalogoPecaId: 'cat-2' },
        ],
      },
    })

    await wizard.salvarPecasEAvancar()
    expect(apiPutMock).toHaveBeenCalledWith('/ordens-teste/ordem-1/modelagem/pecas', {
      possuiCaixaTeste: true,
      pecas: [
        { catalogoPecaId: 'cat-1', setorCorteOpcaoId: 'op-lectra' },
        { catalogoPecaId: 'cat-2', setorCorteOpcaoId: 'op-ponte' },
      ],
    })
    expect(wizard.currentStep.value).toBe(4)
  })
})
