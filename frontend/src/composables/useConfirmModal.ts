import { reactive } from 'vue'

export interface ConfirmModalOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
}

interface ConfirmModalState {
  show: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  loading: boolean
}

const state = reactive<ConfirmModalState>({
  show: false,
  title: '',
  message: '',
  confirmLabel: 'Confirmar',
  cancelLabel: 'Cancelar',
  loading: false,
})

let pendingResolver: ((confirmed: boolean) => void) | null = null

/**
 * Abre o modal global de confirmação e resolve com a escolha do usuário.
 */
function confirm(options: ConfirmModalOptions): Promise<boolean> {
  if (pendingResolver) {
    const previousResolve = pendingResolver
    pendingResolver = null
    previousResolve(false)
  }

  state.title = options.title
  state.message = options.message
  state.confirmLabel = options.confirmLabel ?? 'Confirmar'
  state.cancelLabel = options.cancelLabel ?? 'Cancelar'
  state.loading = false
  state.show = true

  return new Promise<boolean>((resolve) => {
    pendingResolver = resolve
  })
}

/**
 * Confirma a ação atual e resolve a promise pendente com `true`.
 */
function acceptConfirm(): void {
  if (!state.show && !pendingResolver) return
  const resolve = pendingResolver
  pendingResolver = null
  state.show = false
  resolve?.(true)
}

/**
 * Cancela a ação atual e resolve a promise pendente com `false`.
 */
function cancelConfirm(): void {
  if (!state.show && !pendingResolver) return
  const resolve = pendingResolver
  pendingResolver = null
  state.show = false
  resolve?.(false)
}

/**
 * Restaura o estado do modal de confirmação para limpeza entre testes.
 */
function resetConfirmModal(): void {
  cancelConfirm()
  state.title = ''
  state.message = ''
  state.confirmLabel = 'Confirmar'
  state.cancelLabel = 'Cancelar'
  state.loading = false
}

export function useConfirmModal() {
  return {
    state,
    confirm,
    accept: acceptConfirm,
    cancel: cancelConfirm,
    reset: resetConfirmModal,
  }
}
