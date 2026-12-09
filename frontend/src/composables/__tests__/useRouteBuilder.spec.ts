import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import {
  CONFERENCIA_INICIAL_SLA_KEY,
  CORTE_AUTOMATICO_SLA_KEY,
  fixedMiddle,
  fixedStart,
  useRouteBuilder,
} from '../useRouteBuilder'

const {
  apiGetMock,
  apiPutMock,
  hasPermissionMock,
  isAdminAutomacaoMock,
  plantaAtivaIdMock,
  userRefMock,
  getSetoresMock,
  getPlantasMock,
} = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPutMock: vi.fn(),
  hasPermissionMock: vi.fn(),
  isAdminAutomacaoMock: { value: false },
  plantaAtivaIdMock: { value: '11111111-1111-4111-8111-111111111111' as string | null },
  userRefMock: {
    value: {
      id: 'user-1',
      plantaId: '11111111-1111-4111-8111-111111111111',
      setorId: '22222222-2222-4222-8222-222222222222',
    },
  },
  getSetoresMock: vi.fn(),
  getPlantasMock: vi.fn(),
}))

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    put: apiPutMock,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: userRefMock,
    plantaAtivaId: plantaAtivaIdMock,
    isAdminAutomacao: isAdminAutomacaoMock,
    hasPermission: hasPermissionMock,
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getSetores: getSetoresMock,
    getPlantas: getPlantasMock,
  },
}))

const PLANTA_1_ID = '11111111-1111-4111-8111-111111111111'
const MODELO_1_ID = 'aaaa1111-1111-4111-8111-111111111111'
const MODELO_2_ID = 'aaaa2222-2222-4222-8222-222222222222'
const MODELO_A_ID = 'aaaa3333-3333-4333-8333-333333333333'
const MODELO_B_ID = 'aaaa4444-4444-4444-8444-444444444444'

const SETOR_IDS = {
  almox: '44444444-4444-4444-8444-444444444401',
  navalha: '44444444-4444-4444-8444-444444444402',
  telas: '44444444-4444-4444-8444-444444444403',
  dublagem: '44444444-4444-4444-8444-444444444404',
  ponte: '44444444-4444-4444-8444-444444444405',
  lectra: '44444444-4444-4444-8444-444444444406',
  balancim: '44444444-4444-4444-8444-444444444407',
  serigrafia: '44444444-4444-4444-8444-444444444408',
  apoio: '44444444-4444-4444-8444-444444444409',
  costura: '44444444-4444-4444-8444-444444444410',
  montagem: '44444444-4444-4444-8444-444444444411',
  vulcanizado: '44444444-4444-4444-8444-444444444412',
  lab: '44444444-4444-4444-8444-444444444413',
  costuraProgramada: '44444444-4444-4444-8444-444444444414',
  bordado: '44444444-4444-4444-8444-444444444415',
  preFabricado: '44444444-4444-4444-8444-444444444416',
}

const SETORES_PLANTA_1 = [
  {
    id: SETOR_IDS.almox,
    nome: 'Almoxarifado da Modelagem',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'ALMOXARIFADO_MODELAGEM',
    slaPadraoMin: 90,
    ativo: true,
  },
  {
    id: SETOR_IDS.navalha,
    nome: 'Navalha',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'NAVALHA',
    slaPadraoMin: 90,
    ativo: true,
  },
  {
    id: SETOR_IDS.telas,
    nome: 'Telas',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'TELAS',
    slaPadraoMin: 90,
    ativo: true,
  },
  {
    id: SETOR_IDS.dublagem,
    nome: 'Corte Dublagem',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'CORTE_DUBLAGEM',
    slaPadraoMin: 60,
    ativo: true,
  },
  {
    id: SETOR_IDS.ponte,
    nome: 'Corte Ponte',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'CORTE_PONTE',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: SETOR_IDS.lectra,
    nome: 'Corte Lectra',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'CORTE_LECTRA',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: SETOR_IDS.balancim,
    nome: 'Corte Balancim',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'CORTE_BALANCIM',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: SETOR_IDS.serigrafia,
    nome: 'Serigrafia',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'SERIGRAFIA',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: SETOR_IDS.apoio,
    nome: 'Apoio',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'APOIO',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: SETOR_IDS.costura,
    nome: 'Costura',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'COSTURA',
    slaPadraoMin: 240,
    ativo: true,
  },
  {
    id: SETOR_IDS.montagem,
    nome: 'Montagem',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'MONTAGEM',
    slaPadraoMin: 300,
    ativo: true,
  },
  {
    id: SETOR_IDS.vulcanizado,
    nome: 'Vulcanizado',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'VULCANIZADO',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: SETOR_IDS.lab,
    nome: 'Laboratório',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'LABORATORIO',
    slaPadraoMin: 60,
    ativo: true,
  },
  {
    id: SETOR_IDS.costuraProgramada,
    nome: 'Costura Programada',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'COSTURA_PROGRAMADA',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: SETOR_IDS.bordado,
    nome: 'Bordado',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'BORDADO',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: SETOR_IDS.preFabricado,
    nome: 'Pré-Fabricado',
    plantaId: PLANTA_1_ID,
    tipoOpcaoValor: 'PRE_FABRICADO',
    slaPadraoMin: 120,
    ativo: true,
  },
]

function mountRouteBuilder(props: { modeloId?: string; plantaId?: string; isWizardMode?: boolean } = {}) {
  const onRotaSalva = vi.fn()
  let builder!: ReturnType<typeof useRouteBuilder>

  const Comp = defineComponent({
    setup() {
      builder = useRouteBuilder(props, onRotaSalva)
      return {}
    },
    template: '<div />',
  })

  const container = document.createElement('div')
  document.body.appendChild(container)
  const app = createApp(Comp)
  app.mount(container)

  return {
    builder,
    onRotaSalva,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}

describe('useRouteBuilder', () => {
  let activeUnmount: (() => void) | null = null

  beforeEach(() => {
    apiGetMock.mockReset()
    apiPutMock.mockReset()
    isAdminAutomacaoMock.value = false
    plantaAtivaIdMock.value = PLANTA_1_ID
    userRefMock.value = {
      id: 'user-1',
      plantaId: PLANTA_1_ID,
      setorId: '22222222-2222-4222-8222-222222222222',
    }
    hasPermissionMock.mockReturnValue(true)
    getSetoresMock.mockResolvedValue(SETORES_PLANTA_1)
    getPlantasMock.mockResolvedValue([{ id: PLANTA_1_ID, nome: 'Santo Estêvão', ativo: true }])
    apiPutMock.mockResolvedValue({ status: 200, data: { message: 'ok' } })
  })

  afterEach(() => {
    activeUnmount?.()
    activeUnmount = null
    vi.restoreAllMocks()
  })

  it('mapeia Conferência Inicial aos setores reais do banco sem warning e carrega SLA real', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/rotas/modelos') {
        return Promise.resolve({ data: [{ id: MODELO_1_ID, nome: 'Runner', codigoProduto: '502698' }] })
      }
      if (url === `/rotas/${MODELO_1_ID}`) {
        return Promise.resolve({
          data: {
            modeloId: MODELO_1_ID,
            plantaId: PLANTA_1_ID,
            slaCorteAutomaticoMin: 180,
            pecas: [
              { id: 'p1', nome: 'Gáspea', setorCorteOpcao: { id: 'o1', valor: 'BALANCIM', label: 'Balancim' } },
              { id: 'p2', nome: 'Lingueta', setorCorteOpcao: { id: 'o2', valor: 'LECTRA', label: 'Lectra' } },
            ],
            setores: SETORES_PLANTA_1,
            slasPorSetor: {
              [SETOR_IDS.almox]: 90,
              [SETOR_IDS.navalha]: 90,
              [SETOR_IDS.serigrafia]: 120,
              [SETOR_IDS.costura]: 240,
              [SETOR_IDS.montagem]: 300,
              [SETOR_IDS.lab]: 60,
              [CORTE_AUTOMATICO_SLA_KEY]: 180,
            },
            rota: [
              { setorId: SETOR_IDS.almox, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.navalha, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.telas, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.lectra, ordem: 2, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.balancim, ordem: 2, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.serigrafia, ordem: 3, slaAlvoMin: 120, obrigatorio: false, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.costura, ordem: 4, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.montagem, ordem: 5, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.lab, ordem: 6, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    const mounted = mountRouteBuilder({ modeloId: MODELO_1_ID, plantaId: PLANTA_1_ID })
    activeUnmount = mounted.unmount
    await flushPromises()

    expect(warnSpy).not.toHaveBeenCalled()
    expect(mounted.builder.toggleSerigrafia.value).toBe(true)
    expect(mounted.builder.fixedStartDescription.value).toBe(
      'Almoxarifado da Modelagem · Navalha · Telas',
    )
    expect(mounted.builder.getSlaConfigForBlock(fixedStart)).toEqual({ valor: 90, unidade: 'min' })
    expect(mounted.builder.getSlaConfigForBlock(fixedMiddle[0])).toEqual({ valor: 3, unidade: 'h' })
    expect(mounted.builder.maquinasAtivasLista.value.map((m) => m.label)).toEqual([
      'Lectra',
      'Balancim',
    ])
  })

  it('envia payload estrito com UUIDs válidos e SLAs inteiros em [1, 10080] no PUT /rotas/:modeloId', async () => {
    getPlantasMock.mockResolvedValue([])
    apiGetMock.mockResolvedValue({
      data: {
        modeloId: MODELO_2_ID,
        plantaId: PLANTA_1_ID,
        slaCorteAutomaticoMin: 240,
        pecas: [
          { id: 'p1', nome: 'Peça 1', setorCorteOpcao: { id: 'o1', valor: 'PONTE', label: 'Ponte' } },
          { id: 'p2', nome: 'Peça 2', setorCorteOpcao: { id: 'o2', valor: 'BALANCIM', label: 'Balancim' } },
        ],
        setores: SETORES_PLANTA_1,
        slasPorSetor: { [CORTE_AUTOMATICO_SLA_KEY]: 240 },
        rota: [
          { setorId: SETOR_IDS.almox, ordem: 1, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.navalha, ordem: 1, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.ponte, ordem: 2, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.balancim, ordem: 2, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.costura, ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.montagem, ordem: 4, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.lab, ordem: 5, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
        ],
      },
    })

    const mounted = mountRouteBuilder({ modeloId: MODELO_2_ID })
    activeUnmount = mounted.unmount
    await flushPromises()

    mounted.builder.updateSlaValor(fixedStart, 45)
    mounted.builder.updateSlaUnidade(fixedStart, 'min')
    mounted.builder.updateSlaValor('corte-automatico', 10)
    mounted.builder.updateSlaUnidade('corte-automatico', 'd')

    await mounted.builder.salvarRota()

    expect(apiPutMock).toHaveBeenCalledTimes(1)
    const [url, body] = apiPutMock.mock.calls[0]
    expect(url).toBe(`/rotas/${MODELO_2_ID}`)
    expect(body.plantaId).toBe(PLANTA_1_ID)
    expect('slaCorteAutomaticoMin' in body).toBe(false)
    expect(body.slasPorSetor[CORTE_AUTOMATICO_SLA_KEY]).toBe(10080)
    expect(body.slasPorSetor[SETOR_IDS.ponte]).toBe(10080)
    expect(body.slasPorSetor[SETOR_IDS.balancim]).toBe(10080)
    expect(body.slasPorSetor[SETOR_IDS.almox]).toBe(45)
    expect(body.slasPorSetor[SETOR_IDS.navalha]).toBe(45)
    for (const item of body.rota) {
      expect(Object.keys(item).sort()).toEqual([
        'bipagemApenasSaida',
        'obrigatorio',
        'ordem',
        'setorId',
        'tipoExecucao',
      ])
    }
    expect(mounted.onRotaSalva).toHaveBeenCalledWith(
      expect.objectContaining({
        slaCorteAutomaticoMin: 10080,
      }),
    )
    expect(CONFERENCIA_INICIAL_SLA_KEY).toBe('CONFERENCIA_INICIAL')
  })

  it('exibe os detalhes reais de validação retornados pelo backend no toast em caso de erro 400', async () => {
    apiGetMock.mockResolvedValue({
      data: {
        modeloId: MODELO_2_ID,
        plantaId: PLANTA_1_ID,
        slaCorteAutomaticoMin: 120,
        pecas: [
          { id: 'p1', nome: 'Peça 1', setorCorteOpcao: { id: 'o1', valor: 'LECTRA', label: 'Lectra' } },
        ],
        setores: SETORES_PLANTA_1,
        rota: [
          { setorId: SETOR_IDS.almox, ordem: 1, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.navalha, ordem: 1, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.lectra, ordem: 2, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.costura, ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.montagem, ordem: 4, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
          { setorId: SETOR_IDS.lab, ordem: 5, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
        ],
      },
    })
    apiPutMock.mockRejectedValue({
      response: {
        status: 400,
        data: {
          error: 'Dados de entrada inválidos.',
          code: 'VALIDATION_ERROR',
          detalhes: [
            { campo: 'plantaId', mensagem: 'plantaId deve ser um UUID válido.' },
          ],
        },
      },
    })

    const mounted = mountRouteBuilder({ modeloId: MODELO_2_ID, plantaId: PLANTA_1_ID })
    activeUnmount = mounted.unmount
    await flushPromises()

    await mounted.builder.salvarRota()

    expect(mounted.builder.toastType.value).toBe('error')
    expect(mounted.builder.toastMsg.value).toContain('plantaId: plantaId deve ser um UUID válido.')
  })

  it('recarrega rota, condicionais e peças ao trocar selectedModeloId', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/rotas/modelos') {
        return Promise.resolve({
          data: [
            { id: MODELO_A_ID, nome: 'Modelo A', codigoProduto: '1001' },
            { id: MODELO_B_ID, nome: 'Modelo B', codigoProduto: '1002' },
          ],
        })
      }
      if (url === `/rotas/${MODELO_A_ID}`) {
        return Promise.resolve({
          data: {
            slaCorteAutomaticoMin: 120,
            pecas: [{ id: 'pa', nome: 'P1', setorCorteOpcao: { valor: 'LECTRA', label: 'Lectra' } }],
            setores: SETORES_PLANTA_1,
            rota: [
              { setorId: SETOR_IDS.almox, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.navalha, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.lectra, ordem: 2, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.costura, ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.montagem, ordem: 4, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.lab, ordem: 5, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      if (url === `/rotas/${MODELO_B_ID}`) {
        return Promise.resolve({
          data: {
            slaCorteAutomaticoMin: 360,
            pecas: [{ id: 'pb', nome: 'P2', setorCorteOpcao: { valor: 'PONTE', label: 'Ponte' } }],
            setores: SETORES_PLANTA_1,
            rota: [
              { setorId: SETOR_IDS.almox, ordem: 1, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.navalha, ordem: 1, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.dublagem, ordem: 2, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.ponte, ordem: 3, slaAlvoMin: 360, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.apoio, ordem: 4, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: true },
              { setorId: SETOR_IDS.costura, ordem: 5, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.montagem, ordem: 6, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.vulcanizado, ordem: 6, slaAlvoMin: 180, obrigatorio: false, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETOR_IDS.lab, ordem: 7, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    const mounted = mountRouteBuilder()
    activeUnmount = mounted.unmount
    await flushPromises()

    mounted.builder.selectedModeloId.value = MODELO_A_ID
    await flushPromises()
    expect(mounted.builder.toggleCorteDublagem.value).toBe(false)
    expect(mounted.builder.maquinasAtivasLista.value.map((m) => m.label)).toEqual(['Lectra'])

    mounted.builder.selectedModeloId.value = MODELO_B_ID
    await flushPromises()
    expect(mounted.builder.toggleCorteDublagem.value).toBe(true)
    expect(mounted.builder.toggleApoio.value).toBe(true)
    expect(mounted.builder.toggleVulcanizado.value).toBe(true)
    expect(mounted.builder.maquinasAtivasLista.value.map((m) => m.label)).toEqual(['Ponte'])
    expect(mounted.builder.getSlaConfigForBlock(fixedMiddle[0])).toEqual({ valor: 6, unidade: 'h' })
  })

  it('persiste SLAs customizados em minutos e preserva valores ao sair e voltar para a tela mesmo com slaPadraoMin 1440', async () => {
    const setores1440 = SETORES_PLANTA_1.map((s) => ({ ...s, slaPadraoMin: 1440 }))
    getSetoresMock.mockResolvedValue(setores1440)

    let persistedResponse = {
      modeloId: MODELO_2_ID,
      plantaId: PLANTA_1_ID,
      slaCorteAutomaticoMin: 1440,
      pecas: [
        { id: 'p1', nome: 'Peça 1', setorCorteOpcao: { id: 'o1', valor: 'LECTRA', label: 'Lectra' } },
      ],
      setores: setores1440,
      slasPorSetor: {
        [SETOR_IDS.almox]: 1440,
        [SETOR_IDS.navalha]: 1440,
        [SETOR_IDS.lectra]: 1440,
        [SETOR_IDS.costura]: 1440,
        [SETOR_IDS.montagem]: 1440,
        [SETOR_IDS.lab]: 1440,
        [CORTE_AUTOMATICO_SLA_KEY]: 1440,
      } as Record<string, number>,
      rota: [
        { setorId: SETOR_IDS.almox, ordem: 1, slaAlvoMin: 1440, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
        { setorId: SETOR_IDS.navalha, ordem: 1, slaAlvoMin: 1440, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
        { setorId: SETOR_IDS.lectra, ordem: 2, slaAlvoMin: 1440, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
        { setorId: SETOR_IDS.costura, ordem: 3, slaAlvoMin: 1440, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
        { setorId: SETOR_IDS.montagem, ordem: 4, slaAlvoMin: 1440, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
        { setorId: SETOR_IDS.lab, ordem: 5, slaAlvoMin: 1440, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
      ],
    }

    let resolveGet: ((value: { data: typeof persistedResponse }) => void) | undefined
    let isFirstRouteGet = true
    apiGetMock.mockImplementation((url: string) => {
      if (url === `/rotas/${MODELO_2_ID}` && isFirstRouteGet) {
        isFirstRouteGet = false
        return new Promise((resolve) => {
          resolveGet = resolve
        })
      }
      if (url === `/rotas/${MODELO_2_ID}`) {
        return Promise.resolve({ data: persistedResponse })
      }
      return Promise.resolve({ data: [] })
    })

    apiPutMock.mockImplementation(async (_url: string, body: any) => {
      persistedResponse = {
        ...persistedResponse,
        slaCorteAutomaticoMin: body.slasPorSetor[CORTE_AUTOMATICO_SLA_KEY],
        slasPorSetor: { ...body.slasPorSetor },
        rota: persistedResponse.rota.map((etapa) => ({
          ...etapa,
          slaAlvoMin: body.slasPorSetor[etapa.setorId] ?? etapa.slaAlvoMin,
        })),
      }
      return {
        status: 200,
        data: {
          message: 'ok',
          slaCorteAutomaticoMin: persistedResponse.slaCorteAutomaticoMin,
          slasPorSetor: persistedResponse.slasPorSetor,
          rota: persistedResponse.rota,
        },
      }
    })

    const mounted1 = mountRouteBuilder({ modeloId: MODELO_2_ID, plantaId: PLANTA_1_ID })
    await flushPromises()

    // Simula a renderização do template chamando getSlaConfigForBlock enquanto o GET ainda está em voo
    expect(resolveGet).toBeTypeOf('function')
    expect(mounted1.builder.getSlaConfigForBlock('Costura')).toEqual({ valor: 1, unidade: 'd' })

    resolveGet!({ data: persistedResponse })
    await flushPromises()

    // Altera para 1 min, 5 min, 30 min e 2 h
    mounted1.builder.updateSlaUnidade(fixedStart, 'min')
    mounted1.builder.updateSlaValor(fixedStart, 1)
    mounted1.builder.updateSlaUnidade('corte-automatico', 'min')
    mounted1.builder.updateSlaValor('corte-automatico', 5)
    mounted1.builder.updateSlaUnidade('Costura', 'min')
    mounted1.builder.updateSlaValor('Costura', 30)
    mounted1.builder.updateSlaUnidade('Montagem', 'h')
    mounted1.builder.updateSlaValor('Montagem', 2)

    await mounted1.builder.salvarRota()
    mounted1.unmount()

    // Simula sair da tela e voltar (novo mount buscando GET /rotas/:modeloId)
    const mounted2 = mountRouteBuilder({ modeloId: MODELO_2_ID, plantaId: PLANTA_1_ID })
    activeUnmount = mounted2.unmount
    await flushPromises()

    expect(mounted2.builder.getSlaConfigForBlock(fixedStart)).toEqual({ valor: 1, unidade: 'min' })
    expect(mounted2.builder.getSlaConfigForBlock('corte-automatico')).toEqual({ valor: 5, unidade: 'min' })
    expect(mounted2.builder.getSlaConfigForBlock('Costura')).toEqual({ valor: 30, unidade: 'min' })
    expect(mounted2.builder.getSlaConfigForBlock('Montagem')).toEqual({ valor: 2, unidade: 'h' })
  })

  it('respeita permissões RBAC e ADMIN_AUTOMACAO para podeSalvarRota', async () => {
    hasPermissionMock.mockReturnValue(false)
    const mountedSemPerm = mountRouteBuilder()
    await flushPromises()
    expect(mountedSemPerm.builder.podeSalvarRota.value).toBe(false)
    mountedSemPerm.unmount()

    isAdminAutomacaoMock.value = true
    const mountedAdmin = mountRouteBuilder()
    activeUnmount = mountedAdmin.unmount
    await flushPromises()
    expect(mountedAdmin.builder.podeSalvarRota.value).toBe(true)
  })

  it('vincula plantaEfetivaId exclusivamente a authStore.plantaAtivaId sem fallback para plantas[0]', async () => {
    const PLANTA_2_ID = '22222222-2222-4222-8222-222222222222'
    getPlantasMock.mockResolvedValue([
      { id: PLANTA_1_ID, nome: 'Santo Estêvão', ativo: true },
      { id: PLANTA_2_ID, nome: 'Itaberaba', ativo: true },
    ])

    plantaAtivaIdMock.value = null
    const mountedSemPlanta = mountRouteBuilder()
    await flushPromises()
    expect(mountedSemPlanta.builder.plantaEfetivaId.value).toBe('')
    mountedSemPlanta.unmount()

    isAdminAutomacaoMock.value = true
    plantaAtivaIdMock.value = PLANTA_2_ID
    const mountedPlanta2 = mountRouteBuilder()
    activeUnmount = mountedPlanta2.unmount
    await flushPromises()
    expect(mountedPlanta2.builder.plantaEfetivaId.value).toBe(PLANTA_2_ID)
    expect(mountedPlanta2.builder.plantaSelecionadaNome.value).toBe('Itaberaba')
  })

  it('usa cache do configStore ao montar e recarrega setoresData e modelos ao disparar erp:planta-changed', async () => {
    const PLANTA_2_ID = '22222222-2222-4222-8222-222222222222'
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/rotas/modelos') {
        return Promise.resolve({
          data: [{ id: MODELO_1_ID, nome: 'Modelo Unidade 1', codigoProduto: '1001' }],
        })
      }
      return Promise.resolve({ data: {} })
    })

    const mounted = mountRouteBuilder()
    activeUnmount = mounted.unmount
    await flushPromises()

    expect(getSetoresMock).toHaveBeenCalledWith(false)
    expect(getPlantasMock).toHaveBeenCalledWith(false)
    expect(mounted.builder.modelos.value).toHaveLength(1)

    const setoresPlanta2 = [
      {
        id: '99999999-9999-4999-8999-999999999901',
        nome: 'Costura Unidade 2',
        plantaId: PLANTA_2_ID,
        tipoOpcaoValor: 'COSTURA',
        slaPadraoMin: 480,
        ativo: true,
      },
    ]
    getSetoresMock.mockResolvedValueOnce(setoresPlanta2)
    apiGetMock.mockImplementationOnce((url: string) => {
      if (url === '/rotas/modelos') {
        return Promise.resolve({
          data: [{ id: MODELO_2_ID, nome: 'Modelo Unidade 2', codigoProduto: '2002' }],
        })
      }
      return Promise.resolve({ data: {} })
    })

    window.dispatchEvent(new CustomEvent('erp:planta-changed', { detail: PLANTA_2_ID }))
    await flushPromises()

    expect(getSetoresMock).toHaveBeenLastCalledWith(true)
    expect(mounted.builder.maquinasAtivasLista.value.length).toBe(0)
    expect(mounted.builder.modelos.value).toEqual([
      { id: MODELO_2_ID, nome: 'Modelo Unidade 2', codigoProduto: '2002' },
    ])
  })
})
