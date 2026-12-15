import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../axios'
import { criarCarregadorAnexosDashboard } from '../dashboard-anexos'

vi.mock('../axios', () => ({ default: { get: vi.fn() } }))

describe('carregamento de anexos do Dashboard', () => {
  const get = vi.mocked(api.get)

  beforeEach(() => {
    get.mockReset()
  })

  it('carrega apenas sob demanda e compartilha a requisição por planta e ocorrência', async () => {
    const carregador = criarCarregadorAnexosDashboard()
    expect(get).not.toHaveBeenCalled()
    get.mockResolvedValueOnce({ data: { anexos: ['uploads/foto.jpg'] } })
      .mockResolvedValueOnce({ data: { anexos: [] } })

    const primeira = carregador.carregar('p1', 'oc1')
    expect(carregador.carregar('p1', 'oc1')).toBe(primeira)
    const outraPlanta = carregador.carregar('p2', 'oc1')
    expect(outraPlanta).not.toBe(primeira)
    expect(get).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenNthCalledWith(1, '/dashboard/ocorrencias/oc1/anexos', {
      signal: expect.any(AbortSignal),
    })
    await expect(primeira).resolves.toEqual(['uploads/foto.jpg'])
    await expect(outraPlanta).resolves.toEqual([])
  })

  it('libera nova tentativa após falha e cancela pedidos pendentes ao sair do contexto', async () => {
    const carregador = criarCarregadorAnexosDashboard()
    get.mockRejectedValueOnce(new Error('Erro de rede'))
      .mockResolvedValueOnce({ data: { anexos: [] } })

    await expect(carregador.carregar('p1', 'oc1')).rejects.toThrow('Erro de rede')
    const segunda = carregador.carregar('p1', 'oc1')
    carregador.cancelar()

    expect(get).toHaveBeenCalledTimes(2)
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(true)
    await segunda
  })
})
