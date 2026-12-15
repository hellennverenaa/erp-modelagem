import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import ModeloHubModal from '../ModeloHubModal.vue'
import type { Modelo } from '../../../composables/useGestaoModelos'

const baseModelo: Modelo = {
  id: 'mod-1',
  nome: 'Tênis Runner',
  codigoProduto: '100200',
  dataCorte: null,
  status: 'CADASTRADO',
  ativo: true,
  marca: { id: 'marca-1', nome: 'Nike', ativo: true },
  marcaId: 'marca-1',
  pecasCount: 0,
  createdAt: '2026-12-01T10:00:00.000Z',
}

describe('ModeloHubModal', () => {
  it('desabilita Editar Peças e Abrir Construtor de Rota quando modelo estiver inativo', async () => {
    const onEditarPecas = vi.fn()
    const onAbrirRota = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)

    const app = createApp({
      render() {
        return h(ModeloHubModal, {
          modelValue: true,
          modelo: { ...baseModelo, ativo: false },
          podeEditarCatalogo: true,
          podeAcessarRotas: true,
          busy: false,
          onEditarPecas,
          onAbrirRota,
        })
      },
    })

    app.mount(container)
    await nextTick()

    const buttons = Array.from(document.body.querySelectorAll('button.hub-action')) as HTMLButtonElement[]
    const editarPecasBtn = buttons.find((b) => b.textContent?.includes('Editar Peças'))
    const abrirRotaBtn = buttons.find((b) => b.textContent?.includes('Abrir Construtor de Rota'))

    expect(editarPecasBtn).toBeDefined()
    expect(abrirRotaBtn).toBeDefined()
    expect(editarPecasBtn!.disabled).toBe(true)
    expect(abrirRotaBtn!.disabled).toBe(true)

    editarPecasBtn!.click()
    abrirRotaBtn!.click()
    await nextTick()

    expect(onEditarPecas).not.toHaveBeenCalled()
    expect(onAbrirRota).not.toHaveBeenCalled()

    app.unmount()
    container.remove()
  })
})
