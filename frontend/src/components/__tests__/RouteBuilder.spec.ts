import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import RouteBuilder from '../RouteBuilder.vue'

const { apiGetMock, apiPutMock, hasPermissionMock, getSetoresMock, getPlantasMock, isAdminAutomacaoMock } = vi.hoisted(
  () => ({
    apiGetMock: vi.fn(),
    apiPutMock: vi.fn(),
    hasPermissionMock: vi.fn(),
    getSetoresMock: vi.fn(),
    getPlantasMock: vi.fn(),
    isAdminAutomacaoMock: { value: false },
  }),
)

vi.mock('../../api/axios', () => ({
  default: {
    get: apiGetMock,
    put: apiPutMock,
  },
}))

const PLANTA_1_ID = '11111111-1111-4111-8111-111111111111'
const MODELO_1_ID = 'aaaa1111-1111-4111-8111-111111111111'

vi.mock('../../api/auth.store', () => ({
  authStore: {
    user: { value: { id: 'user-1', plantaId: '11111111-1111-4111-8111-111111111111', setorId: '22222222-2222-4222-8222-222222222222' } },
    plantaAtivaId: { value: '11111111-1111-4111-8111-111111111111' },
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

const SETORES_PLANTA_1 = [
  { id: '44444444-4444-4444-8444-444444444401', nome: 'Almoxarifado da Modelagem', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'ALMOXARIFADO_MODELAGEM', slaPadraoMin: 90, ativo: true },
  { id: '44444444-4444-4444-8444-444444444402', nome: 'Navalha', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'NAVALHA', slaPadraoMin: 90, ativo: true },
  { id: '44444444-4444-4444-8444-444444444403', nome: 'Corte Lectra', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'CORTE_LECTRA', slaPadraoMin: 180, ativo: true },
  { id: '44444444-4444-4444-8444-444444444404', nome: 'Costura', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'COSTURA', slaPadraoMin: 240, ativo: true },
  { id: '44444444-4444-4444-8444-444444444405', nome: 'Montagem', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'MONTAGEM', slaPadraoMin: 300, ativo: true },
  { id: '44444444-4444-4444-8444-444444444406', nome: 'Laboratório', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'LABORATORIO', slaPadraoMin: 60, ativo: true },
  { id: '44444444-4444-4444-8444-444444444407', nome: 'Costura Programada', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'COSTURA_PROGRAMADA', slaPadraoMin: 120, ativo: true },
  { id: '44444444-4444-4444-8444-444444444408', nome: 'Bordado', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'BORDADO', slaPadraoMin: 120, ativo: true },
  { id: '44444444-4444-4444-8444-444444444409', nome: 'Pré-Fabricado', plantaId: PLANTA_1_ID, tipoOpcaoValor: 'PRE_FABRICADO', slaPadraoMin: 120, ativo: true },
]

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}

describe('RouteBuilder.vue - Modais de confirmação', () => {
  let container: HTMLDivElement | null = null
  let app: ReturnType<typeof createApp> | null = null

  beforeEach(() => {
    apiGetMock.mockReset()
    apiPutMock.mockReset()
    isAdminAutomacaoMock.value = false
    hasPermissionMock.mockReturnValue(true)
    getSetoresMock.mockResolvedValue(SETORES_PLANTA_1)
    getPlantasMock.mockResolvedValue([{ id: PLANTA_1_ID, nome: 'Santo Estêvão', ativo: true }])
    apiPutMock.mockResolvedValue({ status: 200, data: { message: 'ok' } })

    apiGetMock.mockImplementation((url: string) => {
      if (url === '/rotas/modelos') {
        return Promise.resolve({
          data: [{ id: MODELO_1_ID, nome: 'Tênis Runner', codigoProduto: '502698' }],
        })
      }
      if (url === `/rotas/${MODELO_1_ID}`) {
        return Promise.resolve({
          data: {
            modeloId: MODELO_1_ID,
            plantaId: PLANTA_1_ID,
            slaCorteAutomaticoMin: 180,
            pecas: [{ id: 'p1', nome: 'Gáspea', setorCorteOpcao: { valor: 'LECTRA', label: 'Lectra' } }],
            setores: SETORES_PLANTA_1,
            rota: [
              { setorId: SETORES_PLANTA_1[0].id, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETORES_PLANTA_1[1].id, ordem: 1, slaAlvoMin: 90, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETORES_PLANTA_1[2].id, ordem: 2, slaAlvoMin: 180, obrigatorio: true, tipoExecucao: 'PARALELO', bipagemApenasSaida: false },
              { setorId: SETORES_PLANTA_1[3].id, ordem: 3, slaAlvoMin: 240, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETORES_PLANTA_1[4].id, ordem: 4, slaAlvoMin: 300, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
              { setorId: SETORES_PLANTA_1[5].id, ordem: 5, slaAlvoMin: 60, obrigatorio: true, tipoExecucao: 'SEQUENCIAL', bipagemApenasSaida: false },
            ],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })
  })

  afterEach(() => {
    app?.unmount()
    container?.remove()
    app = null
    container = null
  })

  it('exige confirmação no modal antes de disparar PUT /rotas/:modeloId ao clicar em Salvar Rota', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(RouteBuilder)
    app.mount(container)
    await flushPromises()

    const select = container.querySelector('#modelo-select') as HTMLSelectElement
    select.value = MODELO_1_ID
    select.dispatchEvent(new Event('change'))
    await flushPromises()

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Salvar Rota'),
    ) as HTMLButtonElement
    expect(saveBtn).toBeTruthy()
    saveBtn.click()
    await flushPromises()

    expect(apiPutMock).not.toHaveBeenCalled()
    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toContain('Confirmar salvamento da rota')
    expect(dialog.textContent).toContain('Tênis Runner (502698)')
    expect(dialog.textContent).toContain('Santo Estêvão')
    expect(dialog.textContent).toContain('5 etapas')

    const cancelBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Cancelar',
    ) as HTMLButtonElement
    expect(cancelBtn.className).toContain('bg-white')
    expect(cancelBtn.className).toContain('border-slate-200')
    expect(cancelBtn.className).toContain('text-slate-700')
    expect(cancelBtn.className).toContain('hover:bg-slate-50')
    expect(cancelBtn.className).toContain('rounded-lg')

    const confirmBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirmar e Salvar'),
    ) as HTMLButtonElement
    expect(confirmBtn.className).toContain('bg-blue-600')
    expect(confirmBtn.className).toContain('hover:bg-blue-700')
    expect(confirmBtn.className).toContain('text-white')
    expect(confirmBtn.className).toContain('rounded-lg')
    expect(confirmBtn.className).not.toMatch(/bg-gradient-to-|bg-amber-600|bg-orange-600|rb-btn-warning/)

    confirmBtn.click()
    await flushPromises()

    expect(apiPutMock).toHaveBeenCalledTimes(1)
    const [putUrl, putBody] = apiPutMock.mock.calls[0]
    expect(putUrl).toBe(`/rotas/${MODELO_1_ID}`)
    expect(putBody).toEqual(
      expect.objectContaining({
        plantaId: PLANTA_1_ID,
        slasPorSetor: expect.objectContaining({
          CORTE_AUTOMATICO: 180,
        }),
      }),
    )
    expect('slaCorteAutomaticoMin' in putBody).toBe(false)
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    // Ícones das etapas e badges usam superfície neutra limpa (sem multicolorido)
    const stepIcons = Array.from(container.querySelectorAll('.tl-block-icon'))
    expect(stepIcons.length).toBeGreaterThan(0)
    for (const iconWrap of stepIcons) {
      expect(iconWrap.className).toContain('bg-slate-50')
      expect(iconWrap.className).toContain('border-slate-200')
      expect(iconWrap.className).toContain('text-slate-600')
    }
  })

  it('exige confirmação no modal antes de redefinir a rota ao clicar em Redefinir', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(RouteBuilder)
    app.mount(container)
    await flushPromises()

    const select = container.querySelector('#modelo-select') as HTMLSelectElement
    select.value = MODELO_1_ID
    select.dispatchEvent(new Event('change'))
    await flushPromises()

    const resetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Redefinir',
    ) as HTMLButtonElement
    expect(resetBtn).toBeTruthy()
    resetBtn.click()
    await flushPromises()

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toContain('Redefinir rota')
    expect(dialog.textContent).toContain('Santo Estêvão')

    const cancelResetBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Cancelar',
    ) as HTMLButtonElement
    expect(cancelResetBtn.className).toContain('bg-white')
    expect(cancelResetBtn.className).toContain('border-slate-200')
    expect(cancelResetBtn.className).toContain('text-slate-700')
    expect(cancelResetBtn.className).toContain('hover:bg-slate-50')
    expect(cancelResetBtn.className).toContain('rounded-lg')

    const confirmResetBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirmar Redefinição'),
    ) as HTMLButtonElement
    expect(confirmResetBtn.className).toContain('bg-blue-600')
    expect(confirmResetBtn.className).toContain('hover:bg-blue-700')
    expect(confirmResetBtn.className).toContain('text-white')
    expect(confirmResetBtn.className).toContain('rounded-lg')
    expect(confirmResetBtn.className).not.toMatch(/bg-gradient-to-|bg-amber-600|bg-orange-600|rb-btn-warning/)

    confirmResetBtn.click()
    await flushPromises()

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.textContent).toContain('Rota redefinida para o layout padrão.')
  })

  it('não renderiza campo PLANTA DA ROTA mesmo para ADMIN_AUTOMACAO', async () => {
    isAdminAutomacaoMock.value = true
    container = document.createElement('div')
    document.body.appendChild(container)
    app = createApp(RouteBuilder)
    app.mount(container)
    await flushPromises()

    expect(container.querySelector('#modelo-select')).toBeTruthy()
    expect(container.querySelector('#planta-select')).toBeNull()
    expect(container.textContent).not.toContain('Planta da Rota')
  })
})
