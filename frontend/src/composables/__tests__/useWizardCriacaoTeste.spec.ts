import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModeloDetalhe } from '../../api/modelos.types'
import { useWizardCriacaoTeste } from '../useWizardCriacaoTeste'

const {
  apiGetMock,
  apiPostMock,
  apiPutMock,
  hasPermissionMock,
  isAdminAutomacaoMock,
  plantaAtivaIdMock,
  getModelosMock,
  getMaquinasCorteMock,
  getSetoresMock,
  invalidateModelosMock,
} = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  hasPermissionMock: vi.fn(),
  isAdminAutomacaoMock: { value: false },
  plantaAtivaIdMock: { value: 'planta-1' as string | null },
  getModelosMock: vi.fn(),
  getMaquinasCorteMock: vi.fn(),
  getSetoresMock: vi.fn(),
  invalidateModelosMock: vi.fn(),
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
    plantaAtivaId: plantaAtivaIdMock,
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
    getSetores: getSetoresMock,
    invalidateModelos: invalidateModelosMock,
  },
}))

describe('useWizardCriacaoTeste', () => {
  beforeEach(() => {
    apiGetMock.mockReset()
    apiPostMock.mockReset()
    apiPutMock.mockReset()
    invalidateModelosMock.mockReset()
    getModelosMock.mockReset().mockResolvedValue([])
    getMaquinasCorteMock.mockReset().mockResolvedValue([])
    getSetoresMock.mockReset().mockResolvedValue([])
    isAdminAutomacaoMock.value = false
    plantaAtivaIdMock.value = 'planta-1'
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
    expect(apiPutMock).not.toHaveBeenCalled()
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

  it('carrega peças, sub-setores de corte e rota/SLAs reais do banco ao abrir ordem pendente na Modelagem', async () => {
    const wizard = useWizardCriacaoTeste()
    getMaquinasCorteMock.mockResolvedValueOnce([
      { id: 'op-lectra', label: 'Lectra', valor: 'LECTRA' },
      { id: 'op-ponte', label: 'Ponte', valor: 'PONTE' },
    ])
    getSetoresMock.mockResolvedValueOnce([
      { id: 'set-lectra', nome: 'Corte Lectra', plantaId: 'planta-1', tipoOpcaoValor: 'CORTE_LECTRA', slaPadraoMin: 360, ordemFluxo: 2, isCondicional: false, ativo: true },
      { id: 'set-ponte', nome: 'Corte Ponte', plantaId: 'planta-1', tipoOpcaoValor: 'CORTE_PONTE', slaPadraoMin: 420, ordemFluxo: 2, isCondicional: false, ativo: true },
      { id: 'set-costura', nome: 'Costura', plantaId: 'planta-1', tipoOpcaoValor: 'COSTURA', slaPadraoMin: 540, ordemFluxo: 3, isCondicional: false, ativo: true },
    ])
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/modelos/modelo-1') {
        return Promise.resolve({
          data: {
            id: 'modelo-1',
            nome: 'AIR MAX TEST',
            codigoProduto: '123456',
            pecas: [
              { id: 'p-1', catalogoPecaId: 'cat-1', setorCorteOpcaoId: 'op-lectra', catalogoPeca: { numero: '01', nome: 'Gáspea' } },
              { id: 'p-2', catalogoPecaId: 'cat-2', setorCorteOpcaoId: 'op-lectra', catalogoPeca: { numero: '02', nome: 'Talon' } },
            ],
          },
        })
      }
      if (url === '/rotas/modelo-1') {
        return Promise.resolve({
          data: {
            rota: [
              { setorId: 'set-lectra', ordem: 2, slaAlvoMin: 360, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'set-costura', ordem: 3, slaAlvoMin: 540, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      return Promise.resolve({ data: [] })
    })

    await wizard.selecionarOrdemPendente({
      id: 'ordem-1',
      modeloId: 'modelo-1',
      plantaId: 'planta-1',
      codigoBarras: 'OT-001',
      status: 'AGUARDANDO_MODELAGEM',
      possuiCaixaTeste: null,
    })

    expect(wizard.pecasSelecionadas.value).toHaveLength(2)
    expect(wizard.rotaAgrupadaModelagem.value).toHaveLength(2)
    expect(wizard.rotaAgrupadaModelagem.value[0].slaHoras).toBe(6)
    expect(wizard.rotaAgrupadaModelagem.value[1].slaHoras).toBe(9)
    expect(wizard.slasConfiguradosNaImportacao.value).toBe(true)

    // Vincula individualmente cada peça e verifica atualização dinâmica da rota e resumo
    wizard.atualizarSetorPeca(0, 'op-ponte')
    wizard.atualizarSetorPeca(1, 'op-ponte')
    expect(wizard.pecasSelecionadas.value.every((p) => p.setorCorteOpcaoId === 'op-ponte')).toBe(true)
    expect(wizard.resumoSubsetoresCorte.value).toEqual([
      { id: 'op-ponte', label: 'Ponte', count: 2 },
    ])
    expect(wizard.rotaAgrupadaModelagem.value[0].setorIds).toEqual(['set-ponte'])

    wizard.atualizarSlaGrupoModelagem(['set-costura'], '5', 'min')
    expect(wizard.rotaAgrupadaModelagem.value[1].slaAlvoMin).toBe(5)

    wizard.atualizarSlaGrupoModelagem(['set-costura'], '12', 'h')
    expect(wizard.rotaAgrupadaModelagem.value[1].slaHoras).toBe(12)
    expect(wizard.rotaAgrupadaModelagem.value[1].slaAlvoMin).toBe(720)

    // Exige Caixa Teste antes de liberar
    await wizard.salvarVinculosELiberarProducao()
    expect(wizard.errorModelagem.value).toBe('Informe se o modelo possui Caixa Teste.')
    expect(apiPutMock).not.toHaveBeenCalled()

    wizard.caixaTeste.value = true
    apiPutMock.mockResolvedValueOnce({
      data: {
        ordem: {
          id: 'ordem-1',
          codigoBarras: 'OT-001',
          status: 'AGUARDANDO_MATERIAL',
          possuiCaixaTeste: true,
        },
      },
    })

    await wizard.salvarVinculosELiberarProducao()
    expect(apiPutMock).toHaveBeenCalledWith(
      '/ordens-teste/ordem-1/modelagem/finalizar',
      expect.objectContaining({
        possuiCaixaTeste: true,
        pecas: [
          { id: 'p-1', catalogoPecaId: 'cat-1', setorCorteOpcaoId: 'op-ponte' },
          { id: 'p-2', catalogoPecaId: 'cat-2', setorCorteOpcaoId: 'op-ponte' },
        ],
        rota: expect.arrayContaining([
          expect.objectContaining({ setorId: 'set-ponte', ordem: 1 }),
          expect.objectContaining({ setorId: 'set-costura', ordem: 2 }),
        ]),
        slasPorSetor: expect.objectContaining({
          'set-ponte': 360,
          CORTE_AUTOMATICO: 360,
          'set-costura': 720,
        }),
      }),
    )
    expect(wizard.completedOrder.value?.status).toBe('AGUARDANDO_MATERIAL')
    expect(wizard.selectedOrder.value).toBeNull()
  })

  it('vincula formOrdem.plantaId e submitOrdem exclusivamente a authStore.plantaAtivaId sem fallback para plantas[0]', async () => {
    plantaAtivaIdMock.value = 'planta-2'
    const wizard = useWizardCriacaoTeste()
    await wizard.carregarDadosIniciais()
    expect(wizard.formOrdem.value.plantaId).toBe('planta-2')

    wizard.activeModelId.value = 'modelo-1'
    wizard.formModelo.value.dataCorte = '2026-12-10'
    apiPostMock.mockResolvedValueOnce({
      data: {
        ordem: { id: 'ordem-2', codigoBarras: 'OT-002', status: 'AGUARDANDO_MODELAGEM', possuiCaixaTeste: null },
      },
    })
    await wizard.submitOrdem()
    expect(apiPostMock).toHaveBeenCalledWith(
      '/ordens-teste/wizard/ordem',
      expect.objectContaining({ plantaId: 'planta-2' }),
      expect.any(Object),
    )

    plantaAtivaIdMock.value = null
    const wizardSemPlanta = useWizardCriacaoTeste()
    wizardSemPlanta.iniciarNovaOrdem()
    expect(wizardSemPlanta.formOrdem.value.plantaId).toBe('')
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

  it('usarModeloExistenteDaImportacao fecha modal e carrega modelo existente direto no Passo 2', async () => {
    const wizard = useWizardCriacaoTeste()
    wizard.showImportModal.value = true
    wizard.formOrdem.value.plantaId = 'planta-1'

    const detalhe: ModeloDetalhe = {
      id: 'modelo-exist-1',
      nome: 'TENIS EXISTENTE',
      codigoProduto: '554433',
      marcaId: 'marca-1',
      marca: { id: 'marca-1', nome: 'FILA', ativo: true },
      dataCorte: null,
      status: 'CADASTRADO',
      ativo: true,
      createdAt: '2026-11-01T10:00:00.000Z',
      rotas: [],
      pecas: [{
        id: 'p-1',
        nome: 'Gáspea',
        codigoBarras: null,
        descricao: null,
        catalogoPecaId: 'cat-1',
        catalogoPeca: { id: 'cat-1', numero: '01', nome: 'Gáspea', codigoOriginal: null },
        setorCorteOpcaoId: null,
        setorCorteOpcao: null,
      }],
    }

    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/modelos/modelo-exist-1') {
        return Promise.resolve({ data: detalhe })
      }
      if (url === '/rotas/modelo-exist-1') {
        return Promise.resolve({ data: { rota: [] } })
      }
      return Promise.resolve({ data: [] })
    })

    await wizard.usarModeloExistenteDaImportacao('modelo-exist-1')

    expect(wizard.showImportModal.value).toBe(false)
    expect(wizard.activeModelId.value).toBe('modelo-exist-1')
    expect(wizard.currentStep.value).toBe(2)
    expect(wizard.modeloPecasResumo.value).toEqual([{
      id: 'p-1',
      numero: '01',
      nome: 'Gáspea',
      setorCorteLabel: 'A definir na Modelagem',
    }])
  })

  it('exibe Corte Automático após Conferência Inicial antes mesmo de vincular peças, agrupa Lectra/Atom/Ponte/CN sem colidir com Pré-Fabricado e envia SLA único', async () => {
    const wizard = useWizardCriacaoTeste()
    getMaquinasCorteMock.mockResolvedValueOnce([
      { id: 'op-lectra', label: 'Corte Lectra', valor: 'LECTRA' },
      { id: 'op-atom', label: 'Corte Atom', valor: 'ATOM' },
      { id: 'op-ponte', label: 'Corte Ponte', valor: 'PONTE' },
      { id: 'op-cn', label: 'Corte CN', valor: 'CN' },
    ])
    getSetoresMock.mockResolvedValueOnce([
      { id: 'set-almox', nome: 'Almoxarifado da Modelagem', plantaId: 'planta-1', tipoOpcaoValor: 'ALMOXARIFADO_MODELAGEM', slaPadraoMin: 95, ordemFluxo: 1, isCondicional: false, ativo: true },
      { id: 'set-nav', nome: 'Navalha', plantaId: 'planta-1', tipoOpcaoValor: 'NAVALHA', slaPadraoMin: 210, ordemFluxo: 1, isCondicional: false, ativo: true },
      { id: 'set-lectra', nome: 'Corte Lectra', plantaId: 'planta-1', tipoOpcaoValor: 'CORTE_LECTRA', slaPadraoMin: 240, ordemFluxo: 5, isCondicional: false, ativo: true },
      { id: 'set-atom', nome: 'Corte Atom', plantaId: 'planta-1', tipoOpcaoValor: 'CORTE_ATOM', slaPadraoMin: 240, ordemFluxo: 5, isCondicional: true, ativo: true },
      { id: 'set-ponte', nome: 'Corte Ponte', plantaId: 'planta-1', tipoOpcaoValor: 'CORTE_PONTE', slaPadraoMin: 240, ordemFluxo: 5, isCondicional: false, ativo: true },
      { id: 'set-cn', nome: 'Corte CN', plantaId: 'planta-1', tipoOpcaoValor: 'CORTE_CN', slaPadraoMin: 240, ordemFluxo: 5, isCondicional: true, ativo: true },
      { id: 'set-costura', nome: 'Costura', plantaId: 'planta-1', tipoOpcaoValor: 'COSTURA', slaPadraoMin: 510, ordemFluxo: 9, isCondicional: false, ativo: true },
      { id: 'set-prefab', nome: 'Pré-Fabricado', plantaId: 'planta-1', tipoOpcaoValor: 'PRE_FABRICADO', slaPadraoMin: 490, ordemFluxo: 10, isCondicional: true, ativo: true },
      { id: 'set-montagem', nome: 'Montagem', plantaId: 'planta-1', tipoOpcaoValor: 'MONTAGEM', slaPadraoMin: 530, ordemFluxo: 11, isCondicional: false, ativo: true },
      { id: 'set-lab', nome: 'Laboratório', plantaId: 'planta-1', tipoOpcaoValor: 'LABORATORIO', slaPadraoMin: 360, ordemFluxo: 12, isCondicional: false, ativo: true },
    ])
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/admin/modelos/modelo-pf') {
        return Promise.resolve({
          data: {
            id: 'modelo-pf',
            nome: 'TENIS PREFAB',
            codigoProduto: 'PF-01',
            pecas: [
              { id: 'p-1', catalogoPecaId: 'cat-1', setorCorteOpcaoId: null, catalogoPeca: { numero: '026', nome: 'Gáspea' } },
              { id: 'p-2', catalogoPecaId: 'cat-2', setorCorteOpcaoId: null, catalogoPeca: { numero: '027', nome: 'Forro' } },
              { id: 'p-3', catalogoPecaId: 'cat-3', setorCorteOpcaoId: null, catalogoPeca: { numero: '050', nome: 'Lingueta' } },
              { id: 'p-4', catalogoPecaId: 'cat-4', setorCorteOpcaoId: null, catalogoPeca: { numero: '080', nome: 'Traseiro' } },
            ],
          },
        })
      }
      if (url === '/rotas/modelo-pf') {
        return Promise.resolve({
          data: {
            rota: [
              { setorId: 'set-almox', ordem: 1, slaAlvoMin: 95, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'set-nav', ordem: 1, slaAlvoMin: 210, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'set-costura', ordem: 2, slaAlvoMin: 510, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'set-prefab', ordem: 3, slaAlvoMin: 490, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'set-montagem', ordem: 4, slaAlvoMin: 530, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'set-lab', ordem: 5, slaAlvoMin: 360, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
            slasPorSetor: { CORTE_AUTOMATICO: 300 },
            slaCorteAutomaticoMin: 300,
          },
        })
      }
      return Promise.resolve({ data: [] })
    })

    await wizard.selecionarOrdemPendente({
      id: 'ordem-pf',
      modeloId: 'modelo-pf',
      plantaId: 'planta-1',
      codigoBarras: 'OT-PF',
      status: 'AGUARDANDO_MODELAGEM',
      possuiCaixaTeste: null,
      slasPorSetor: { CORTE_AUTOMATICO: 300 },
    })

    // Antes de vincular qualquer peça, Corte Automático já aparece logo após Conferência Inicial com 300 min
    expect(wizard.rotaAgrupadaModelagem.value.map((g) => g.label)).toEqual([
      'Almoxarifado da Modelagem · Navalha',
      'Corte Automático',
      'Costura',
      'Pré-Fabricado',
      'Montagem',
      'Laboratório',
    ])
    expect(wizard.rotaAgrupadaModelagem.value[1].slaAlvoMin).toBe(300)

    // Vincula as 4 peças em Lectra, Atom, Ponte e CN
    wizard.atualizarSetorPeca(0, 'op-lectra')
    wizard.atualizarSetorPeca(1, 'op-atom')
    wizard.atualizarSetorPeca(2, 'op-ponte')
    wizard.atualizarSetorPeca(3, 'op-cn')

    expect(wizard.rotaAgrupadaModelagem.value.map((g) => g.label)).toEqual([
      'Almoxarifado da Modelagem · Navalha',
      'Corte Automático · Corte Lectra · Corte Atom · Corte Ponte · Corte CN',
      'Costura',
      'Pré-Fabricado',
      'Montagem',
      'Laboratório',
    ])
    const corteGrupo = wizard.rotaAgrupadaModelagem.value[1]
    const prefabGrupo = wizard.rotaAgrupadaModelagem.value[3]
    expect(corteGrupo.ordem).toBe(2)
    expect(prefabGrupo.ordem).toBe(4)
    expect(corteGrupo.setorIds).toEqual(['set-lectra', 'set-atom', 'set-ponte', 'set-cn'])

    // Edita o SLA único do Corte Automático para 6h (360 min)
    wizard.atualizarSlaGrupoModelagem(corteGrupo.setorIds, '6', 'h')
    expect(wizard.rotaAgrupadaModelagem.value[1].slaAlvoMin).toBe(360)

    wizard.caixaTeste.value = true
    apiPutMock.mockResolvedValueOnce({
      data: {
        ordem: { id: 'ordem-pf', codigoBarras: 'OT-PF', status: 'AGUARDANDO_MATERIAL', possuiCaixaTeste: true },
      },
    })

    await wizard.salvarVinculosELiberarProducao()
    expect(apiPutMock).toHaveBeenCalledWith(
      '/ordens-teste/ordem-pf/modelagem/finalizar',
      expect.objectContaining({
        rota: expect.arrayContaining([
          expect.objectContaining({ setorId: 'set-lectra', ordem: 2, slaAlvoMin: 360 }),
          expect.objectContaining({ setorId: 'set-atom', ordem: 2, slaAlvoMin: 360 }),
          expect.objectContaining({ setorId: 'set-ponte', ordem: 2, slaAlvoMin: 360 }),
          expect.objectContaining({ setorId: 'set-cn', ordem: 2, slaAlvoMin: 360 }),
          expect.objectContaining({ setorId: 'set-prefab', ordem: 4, slaAlvoMin: 490 }),
        ]),
        slasPorSetor: expect.objectContaining({
          'set-lectra': 360,
          'set-atom': 360,
          'set-ponte': 360,
          'set-cn': 360,
          CORTE_AUTOMATICO: 360,
        }),
      }),
    )
  })
})
