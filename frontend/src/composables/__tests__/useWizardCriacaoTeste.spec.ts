import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWizardCriacaoTeste } from '../useWizardCriacaoTeste'

const {
  apiGetMock,
  apiPostMock,
  apiPutMock,
  hasPermissionMock,
  isAdminAutomacaoMock,
  getModelosMock,
  getMaquinasCorteMock,
  invalidateModelosMock,
  invalidateMarcasMock,
} = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  hasPermissionMock: vi.fn(),
  isAdminAutomacaoMock: { value: false },
  getModelosMock: vi.fn(),
  getMaquinasCorteMock: vi.fn(),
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
    isAdminAutomacao: isAdminAutomacaoMock,
    hasPermission: hasPermissionMock,
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getMarcas: vi.fn().mockResolvedValue([]),
    getPlantas: vi.fn().mockResolvedValue([
      { id: 'planta-1', nome: 'Planta 1', cidade: null },
      { id: 'planta-2', nome: 'Planta 2', cidade: null },
    ]),
    getModelos: getModelosMock,
    getMaquinasCorte: getMaquinasCorteMock,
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
    getModelosMock.mockReset().mockResolvedValue([])
    getMaquinasCorteMock.mockReset().mockResolvedValue([])
    isAdminAutomacaoMock.value = false
    hasPermissionMock.mockImplementation((perm: string) =>
      [
        'EDITAR_TELA_NOVA_ORDEM_TESTE',
        'CONFIGURAR_MODELO_ORDEM',
        'EDITAR_ROTA',
        'ADMINISTRAR_MODELOS',
      ].includes(perm),
    )
    apiGetMock.mockResolvedValue({ data: [] })
  })

  it('envia Idempotency-Key na criação da ordem sem prioridadePcp e reutiliza a mesma chave após falha transitória', async () => {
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
      permitirAvancoParcial: true,
      observacoes: 'Teste idempotência',
    }

    apiPostMock.mockRejectedValueOnce({ isAxiosError: true })
    await wizard.submitOrdem()

    expect(apiPostMock).toHaveBeenCalledTimes(1)
    expect(apiPostMock.mock.calls[0][1]).not.toHaveProperty('prioridadePcp')
    const primeiraChave = apiPostMock.mock.calls[0][2]?.headers?.['Idempotency-Key']
    expect(primeiraChave).toMatch(/^[0-9a-f-]{36}$/i)
    expect(wizard.completedOrder.value).toBeNull()

    apiPostMock.mockResolvedValueOnce({
      data: {
        ordem: {
          id: 'ordem-1',
          codigoBarras: 'OT-001',
          status: 'AGUARDANDO_MODELAGEM',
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

  it('bloqueia adição e remoção manual de peças livres quando usuário não possui ADMINISTRAR_MODELOS', () => {
    hasPermissionMock.mockImplementation((perm: string) =>
      ['EDITAR_TELA_NOVA_ORDEM_TESTE', 'CONFIGURAR_MODELO_ORDEM', 'EDITAR_ROTA'].includes(perm),
    )

    const wizard = useWizardCriacaoTeste()
    expect(wizard.podeAdministrarModelos.value).toBe(false)

    wizard.addPeca({ id: 'cat-1', numero: '01', nome: 'Gáspea', codigoOriginal: null })
    expect(wizard.pecasSelecionadas.value).toHaveLength(0)
    expect(wizard.toasts.value.some((t) => t.type === 'error')).toBe(true)
  })

  it('isola plantas permitidas para usuário comum e libera todas apenas para ADMIN_AUTOMACAO', async () => {
    const wizardComum = useWizardCriacaoTeste()
    await wizardComum.carregarDadosIniciais()
    expect(wizardComum.podeTrocarPlanta.value).toBe(false)
    expect(wizardComum.plantasPermitidas.value.map((p) => p.id)).toEqual(['planta-1'])

    isAdminAutomacaoMock.value = true
    const wizardAdmin = useWizardCriacaoTeste()
    await wizardAdmin.carregarDadosIniciais()
    expect(wizardAdmin.podeTrocarPlanta.value).toBe(true)
    expect(wizardAdmin.plantasPermitidas.value.map((p) => p.id)).toEqual(['planta-1', 'planta-2'])
  })

  it('abre modal de importação CTORE002 carregando máquinas apenas com ADMINISTRAR_MODELOS ou ADMIN_AUTOMACAO', async () => {
    hasPermissionMock.mockImplementation((perm: string) => perm === 'EDITAR_TELA_NOVA_ORDEM_TESTE')
    const wizardSemPerm = useWizardCriacaoTeste()
    await wizardSemPerm.abrirImportacaoFichaTecnica()
    expect(wizardSemPerm.showImportModal.value).toBe(false)
    expect(getMaquinasCorteMock).not.toHaveBeenCalled()

    hasPermissionMock.mockImplementation((perm: string) =>
      ['EDITAR_TELA_NOVA_ORDEM_TESTE', 'ADMINISTRAR_MODELOS'].includes(perm),
    )
    getMaquinasCorteMock.mockResolvedValueOnce([
      { id: 'op-lectra', label: 'Lectra', valor: 'LECTRA' },
    ])
    const wizardComPerm = useWizardCriacaoTeste()
    await wizardComPerm.abrirImportacaoFichaTecnica()
    expect(wizardComPerm.showImportModal.value).toBe(true)
    expect(getMaquinasCorteMock).toHaveBeenCalledTimes(1)
    expect(wizardComPerm.maquinasCorte.value).toHaveLength(1)
  })

  it('seleciona modelo recém-importado com peças e rota e avança para etapa da ordem ao concluir CTORE002', async () => {
    const wizard = useWizardCriacaoTeste()
    wizard.formOrdem.value.plantaId = 'planta-1'

    getModelosMock.mockResolvedValueOnce([
      {
        id: 'modelo-imp-1',
        nome: 'TENIS IMPORTADO',
        codigoProduto: '998877',
        marcaId: 'marca-1',
        dataCorte: null,
      },
    ])
    getMaquinasCorteMock.mockResolvedValueOnce([
      { id: 'op-lectra', label: 'Lectra', valor: 'LECTRA' },
    ])
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/modelos/modelo-imp-1') {
        return Promise.resolve({
          data: {
            id: 'modelo-imp-1',
            nome: 'TENIS IMPORTADO',
            codigoProduto: '998877',
            marcaId: 'marca-1',
            dataCorte: null,
            pecas: [
              {
                id: 'peca-1',
                catalogoPecaId: 'cat-1',
                setorCorteOpcaoId: 'op-lectra',
                catalogoPeca: { numero: '01', nome: 'Gáspea' },
              },
            ],
          },
        })
      }
      if (url === '/rotas/modelo-imp-1') {
        return Promise.resolve({
          data: {
            rota: [
              {
                setorId: 'setor-corte',
                ordem: 1,
                slaAlvoMin: 120,
                obrigatorio: true,
                tipoExecucao: 'SEQUENCIAL',
                bipagemApenasSaida: false,
                setor: { id: 'setor-corte', nome: 'Corte' },
              },
            ],
          },
        })
      }
      return Promise.resolve({ data: [] })
    })

    await wizard.handleFichaTecnicaImported({
      operacao: 'CRIADO',
      modelo: {
        id: 'modelo-imp-1',
        codigoProduto: '998877',
        nome: 'TENIS IMPORTADO',
        marcaId: 'marca-1',
        marcaNome: 'FILA',
      },
      plantaId: 'planta-1',
      totalPecas: 1,
      totalEtapasRota: 1,
      rotaVersao: 1,
      alertas: [],
    })

    expect(invalidateModelosMock).toHaveBeenCalledTimes(1)
    expect(getModelosMock).toHaveBeenCalledTimes(1)
    expect(wizard.activeModelId.value).toBe('modelo-imp-1')
    expect(wizard.modeloPecasResumo.value).toHaveLength(1)
    expect(wizard.modeloRotaResumo.value).toHaveLength(1)
    expect(wizard.currentStep.value).toBe(2)
  })
})
