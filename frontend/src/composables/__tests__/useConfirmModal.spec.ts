import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import ConfirmModal from '../../components/common/ConfirmModal.vue'
import { useConfirmModal } from '../useConfirmModal'

function mountHost() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const { state, accept, cancel } = useConfirmModal()

  const Host = defineComponent({
    components: { ConfirmModal },
    setup() {
      return { state, accept, cancel }
    },
    template: `
      <ConfirmModal
        :show="state.show"
        :title="state.title"
        :message="state.message"
        :confirm-label="state.confirmLabel"
        :cancel-label="state.cancelLabel"
        :loading="state.loading"
        @confirm="accept"
        @cancel="cancel"
      />
    `,
  })

  const app = createApp(Host)
  app.mount(container)

  return {
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('useConfirmModal & ConfirmModal', () => {
  let unmountHost: (() => void) | null = null

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    useConfirmModal().reset()
    unmountHost?.()
    unmountHost = null
    vi.useRealTimers()
  })

  it('aplica padrão visual estrito e resolve true ao confirmar', async () => {
    const mounted = mountHost()
    unmountHost = mounted.unmount

    const { confirm } = useConfirmModal()
    const promise = confirm({
      title: 'Confirmar ação',
      message: 'Deseja prosseguir com a alteração?',
      confirmLabel: 'Confirmar agora',
      cancelLabel: 'Voltar',
    })
    await nextTick()

    const dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.className).toContain('bg-white')
    expect(dialog.className).toContain('border-slate-200')
    expect(dialog.className).toContain('rounded-xl')

    const buttons = Array.from(dialog.querySelectorAll('button'))
    const cancelBtn = buttons.find((b) => b.textContent?.trim() === 'Voltar') as HTMLButtonElement
    const confirmBtn = buttons.find((b) => b.textContent?.trim() === 'Confirmar agora') as HTMLButtonElement

    expect(cancelBtn).toBeTruthy()
    expect(cancelBtn.className).toContain('bg-white')
    expect(cancelBtn.className).toContain('border-slate-200')
    expect(cancelBtn.className).toContain('rounded-lg')

    expect(confirmBtn).toBeTruthy()
    expect(confirmBtn.className).toContain('bg-blue-600')
    expect(confirmBtn.className).toContain('hover:bg-blue-700')
    expect(confirmBtn.className).toContain('rounded-lg')
    expect(confirmBtn.className).not.toMatch(/bg-(red|orange|black)-|gradient/)

    // Simula clique duplo rápido: o segundo clique não pode quebrar nem re-resolver
    confirmBtn.click()
    confirmBtn.click()
    await nextTick()

    await expect(promise).resolves.toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    await nextTick()
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it('resolve false ao cancelar e ao pressionar Escape', async () => {
    const mounted = mountHost()
    unmountHost = mounted.unmount

    const { confirm } = useConfirmModal()
    const firstPromise = confirm({
      title: 'Descartar?',
      message: 'As alterações serão perdidas.',
    })
    await nextTick()

    const dialog = document.body.querySelector('[role="alertdialog"]') as HTMLElement
    const cancelBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancelar',
    ) as HTMLButtonElement
    cancelBtn.click()
    await nextTick()

    await expect(firstPromise).resolves.toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    await nextTick()
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull()

    const secondPromise = confirm({
      title: 'Fechar com Esc',
      message: 'Pressione Escape para cancelar.',
    })
    await nextTick()
    expect(document.body.querySelector('[role="alertdialog"]')).toBeTruthy()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()

    await expect(secondPromise).resolves.toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    await nextTick()
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull()
  })
})
