import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import {
  CONFERENCIA_INICIAL_SLA_KEY,
  CORTE_AUTOMATICO_SLA_KEY,
  fixedMiddle,
  fixedStart,
  useRouteBuilder,
} from '../useRouteBuilder'

const { apiGetMock, apiPutMock, hasPermissionMock, getSetoresMock, getPlantasMock } = vi.hoisted(
  () => ({
    apiGetMock: vi.fn(),
    apiPutMock: vi.fn(),
    hasPermissionMock: vi.fn(),
    getSetoresMock: vi.fn(),
    getPlantasMock: vi.fn(),
  }),
)

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    put: apiPutMock,
  },
}))

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'user-1', plantaId: 'planta-1', setorId: 'setor-1' } },
    isAdminAutomacao: { value: false },
    hasPermission: hasPermissionMock,
  },
}))

vi.mock('../../api/config.store', () => ({
  configStore: {
    getSetores: getSetoresMock,
    getPlantas: getPlantasMock,
  },
}))

const SETORES_PLANTA_1 = [
  {
    id: 'setor-almox',
    nome: 'Almoxarifado da Modelagem',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'ALMOXARIFADO_MODELAGEM',
    slaPadraoMin: 90,
    ativo: true,
  },
  {
    id: 'setor-navalha',
    nome: 'Navalha',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'NAVALHA',
    slaPadraoMin: 90,
    ativo: true,
  },
  {
    id: 'setor-telas',
    nome: 'Telas',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'TELAS',
    slaPadraoMin: 90,
    ativo: true,
  },
  {
    id: 'setor-dublagem',
    nome: 'Corte Dublagem',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'CORTE_DUBLAGEM',
    slaPadraoMin: 60,
    ativo: true,
  },
  {
    id: 'setor-ponte',
    nome: 'Corte Ponte',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'CORTE_PONTE',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: 'setor-lectra',
    nome: 'Corte Lectra',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'CORTE_LECTRA',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: 'setor-balancim',
    nome: 'Corte Balancim',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'CORTE_BALANCIM',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: 'setor-serigrafia',
    nome: 'Serigrafia',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'SERIGRAFIA',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: 'setor-apoio',
    nome: 'Apoio',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'APOIO',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: 'setor-costura',
    nome: 'Costura',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'COSTURA',
    slaPadraoMin: 240,
    ativo: true,
  },
  {
    id: 'setor-montagem',
    nome: 'Montagem',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'MONTAGEM',
    slaPadraoMin: 300,
    ativo: true,
  },
  {
    id: 'setor-vulcanizado',
    nome: 'Vulcanizado',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'VULCANIZADO',
    slaPadraoMin: 180,
    ativo: true,
  },
  {
    id: 'setor-lab',
    nome: 'Laboratório',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'LABORATORIO',
    slaPadraoMin: 60,
    ativo: true,
  },
  {
    id: 'setor-costura-programada',
    nome: 'Costura Programada',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'COSTURA_PROGRAMADA',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: 'setor-bordado',
    nome: 'Bordado',
    plantaId: 'planta-1',
    tipoOpcaoValor: 'BORDADO',
    slaPadraoMin: 120,
    ativo: true,
  },
  {
    id: 'setor-pre-fabricado',
    nome: 'Pré-Fabricado',
    plantaId: 'planta-1',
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
    hasPermissionMock.mockReturnValue(true)
    getSetoresMock.mockResolvedValue(SETORES_PLANTA_1)
    getPlantasMock.mockResolvedValue([{ id: 'planta-1', nome: 'Santo Estêvão', ativo: true }])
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
        return Promise.resolve({ data: [{ id: 'modelo-1', nome: 'Runner', codigoProduto: '502698' }] })
      }
      if (url === '/rotas/modelo-1') {
        return Promise.resolve({
          data: {
            modeloId: 'modelo-1',
            plantaId: 'planta-1',
            slaCorteAutomaticoMin: 180,
            pecas: [
              { id: 'p1', nome: 'Gáspea', setorCorteOpcao: { id: 'o1', valor: 'BALANCIM', label: 'Balancim' } },
              { id: 'p2', nome: 'Lingueta', setorCorteOpcao: { id: 'o2', valor: 'LECTRA', label: 'Lectra' } },
            ],
            setores: SETORES_PLANTA_1,
            slasPorSetor: {
              'setor-almox': 90,
              'setor-navalha': 90,
              'setor-serigrafia': 120,
              'setor-costura': 240,
              'setor-montagem': 300,
              'setor-lab': 60,
              [CORTE_AUTOMATICO_SLA_KEY]: 180,
            },
            rota: [
              { setorId: 'setor-almox', ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-navalha', ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-telas', ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-lectra', ordem: 2, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-balancim', ordem: 2, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-serigrafia', ordem: 3, slaAlvoMin: 120, obrigatorio: false, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-costura', ordem: 4, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-montagem', ordem: 5, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-lab', ordem: 6, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    const mounted = mountRouteBuilder({ modeloId: 'modelo-1', plantaId: 'planta-1' })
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

  it('salva slaCorteAutomaticoMin e SLA de Conferência Inicial sincronizados com os setores reais do banco', async () => {
    apiGetMock.mockResolvedValue({
      data: {
        modeloId: 'modelo-2',
        plantaId: 'planta-1',
        slaCorteAutomaticoMin: 240,
        pecas: [
          { id: 'p1', nome: 'Peça 1', setorCorteOpcao: { id: 'o1', valor: 'PONTE', label: 'Ponte' } },
          { id: 'p2', nome: 'Peça 2', setorCorteOpcao: { id: 'o2', valor: 'BALANCIM', label: 'Balancim' } },
        ],
        setores: SETORES_PLANTA_1,
        slasPorSetor: { [CORTE_AUTOMATICO_SLA_KEY]: 240 },
        rota: [
          { setorId: 'setor-almox', ordem: 1, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: 'setor-navalha', ordem: 1, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: 'setor-ponte', ordem: 2, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: 'setor-balancim', ordem: 2, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
          { setorId: 'setor-costura', ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
          { setorId: 'setor-montagem', ordem: 4, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
          { setorId: 'setor-lab', ordem: 5, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
        ],
      },
    })

    const mounted = mountRouteBuilder({ modeloId: 'modelo-2', plantaId: 'planta-1' })
    activeUnmount = mounted.unmount
    await flushPromises()

    mounted.builder.updateSlaValor(fixedStart, 45)
    mounted.builder.updateSlaUnidade(fixedStart, 'min')
    mounted.builder.updateSlaValor('corte-automatico', 5)
    mounted.builder.updateSlaUnidade('corte-automatico', 'h')

    await mounted.builder.salvarRota()

    expect(apiPutMock).toHaveBeenCalledTimes(1)
    const [, body] = apiPutMock.mock.calls[0]
    expect(body.slaCorteAutomaticoMin).toBe(300)
    expect(body.slasPorSetor[CORTE_AUTOMATICO_SLA_KEY]).toBe(300)
    expect(body.slasPorSetor['setor-ponte']).toBe(300)
    expect(body.slasPorSetor['setor-balancim']).toBe(300)
    expect(body.slasPorSetor['setor-almox']).toBe(45)
    expect(body.slasPorSetor['setor-navalha']).toBe(45)
    expect(body.rota.some((etapa: any) => etapa.setorId === 'setor-balancim')).toBe(true)
    expect(mounted.onRotaSalva).toHaveBeenCalledWith(
      expect.objectContaining({
        slaCorteAutomaticoMin: 300,
      }),
    )
    expect(CONFERENCIA_INICIAL_SLA_KEY).toBe('CONFERENCIA_INICIAL')
  })

  it('recarrega rota, condicionais e peças ao trocar selectedModeloId', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url === '/rotas/modelos') {
        return Promise.resolve({
          data: [
            { id: 'modelo-a', nome: 'Modelo A', codigoProduto: '1001' },
            { id: 'modelo-b', nome: 'Modelo B', codigoProduto: '1002' },
          ],
        })
      }
      if (url === '/rotas/modelo-a') {
        return Promise.resolve({
          data: {
            slaCorteAutomaticoMin: 120,
            pecas: [{ id: 'pa', nome: 'P1', setorCorteOpcao: { valor: 'LECTRA', label: 'Lectra' } }],
            setores: SETORES_PLANTA_1,
            rota: [
              { setorId: 'setor-almox', ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-navalha', ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-lectra', ordem: 2, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-costura', ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-montagem', ordem: 4, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-lab', ordem: 5, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      if (url === '/rotas/modelo-b') {
        return Promise.resolve({
          data: {
            slaCorteAutomaticoMin: 360,
            pecas: [{ id: 'pb', nome: 'P2', setorCorteOpcao: { valor: 'PONTE', label: 'Ponte' } }],
            setores: SETORES_PLANTA_1,
            rota: [
              { setorId: 'setor-almox', ordem: 1, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-navalha', ordem: 1, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-dublagem', ordem: 2, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-ponte', ordem: 3, slaAlvoMin: 360, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-apoio', ordem: 4, slaAlvoMin: 120, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: true },
              { setorId: 'setor-costura', ordem: 5, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-montagem', ordem: 6, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: 'setor-vulcanizado', ordem: 6, slaAlvoMin: 180, obrigatorio: false, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: 'setor-lab', ordem: 7, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    const mounted = mountRouteBuilder()
    activeUnmount = mounted.unmount
    await flushPromises()

    mounted.builder.selectedModeloId.value = 'modelo-a'
    await flushPromises()
    expect(mounted.builder.toggleCorteDublagem.value).toBe(false)
    expect(mounted.builder.maquinasAtivasLista.value.map((m) => m.label)).toEqual(['Lectra'])

    mounted.builder.selectedModeloId.value = 'modelo-b'
    await flushPromises()
    expect(mounted.builder.toggleCorteDublagem.value).toBe(true)
    expect(mounted.builder.toggleApoio.value).toBe(true)
    expect(mounted.builder.toggleVulcanizado.value).toBe(true)
    expect(mounted.builder.maquinasAtivasLista.value.map((m) => m.label)).toEqual(['Ponte'])
    expect(mounted.builder.getSlaConfigForBlock(fixedMiddle[0])).toEqual({ valor: 6, unidade: 'h' })
  })
})
