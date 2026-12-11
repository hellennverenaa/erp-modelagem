import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { apiGetMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
}))

vi.mock('../axios', () => ({
  default: {
    get: apiGetMock,
  },
}))

import { configStore } from '../config.store'

describe('configStore cache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:00:00.000Z'))
    vi.clearAllMocks()
    configStore.invalidateAll(true)
    apiGetMock.mockResolvedValue({ data: [] })
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('mantém uma resposta vazia em cache durante o TTL de cinco minutos', async () => {
    expect(await configStore.getSetores()).toEqual([])
    expect(await configStore.getSetores()).toEqual([])

    expect(apiGetMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(5 * 60 * 1000)
    expect(await configStore.getSetores()).toEqual([])

    expect(apiGetMock).toHaveBeenCalledTimes(2)
  })

  it('invalida o cache de setores quando a planta ativa muda, mesmo se estava vazio', async () => {
    await configStore.getSetores()
    await configStore.getSetores()
    expect(apiGetMock).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('erp:planta-changed'))
    await configStore.getSetores()

    expect(apiGetMock).toHaveBeenCalledTimes(2)
  })
})
