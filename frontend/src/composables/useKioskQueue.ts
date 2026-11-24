import { computed, onMounted, onUnmounted, ref } from 'vue'
import api, { isTransientApiFailure } from '../api/axios'

export interface KioskQueueItem {
  id: string
  endpoint: string
  payload: Record<string, any>
  idempotencyKey: string
  criadoEm: string
  tentativas: number
  ultimoErro?: string
}

export interface EnviarResilienciaResult<T = any> {
  status: 'sent' | 'queued'
  data?: T
  queueItem?: KioskQueueItem
  idempotencyKey: string
}

const STORAGE_KEY = 'erp_modelagem_kiosk_queue_v1'

const filaPendente = ref<KioskQueueItem[]>(carregarFilaDoStorage())
const isOnline = ref<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true)
const isSyncing = ref<boolean>(false)
let activeConsumers = 0
let syncPromise: Promise<{ enviadas: number; falhasPermanentes: number; pendentes: number }> | null = null

function carregarFilaDoStorage(): KioskQueueItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function persistirFila(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(filaPendente.value))
  } catch {
    // Falha silenciosa em ambientes com storage restrito
  }
}

export function gerarUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

async function dispararRequisicao(
  endpoint: string,
  payload: Record<string, any>,
  idempotencyKey: string
) {
  const corpo = payload.chaveIdempotencia
    ? payload
    : { ...payload, chaveIdempotencia: idempotencyKey }

  return api.post(endpoint, corpo, {
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
  })
}

export function useKioskQueue(options?: {
  onSyncedItem?: (item: KioskQueueItem, data: any) => void
  onPermanentError?: (item: KioskQueueItem, errorMessage: string) => void
}) {
  const totalPendentes = computed(() => filaPendente.value.length)

  async function sincronizarFilaPendente(): Promise<{
    enviadas: number
    falhasPermanentes: number
    pendentes: number
  }> {
    if (syncPromise) return syncPromise

    syncPromise = (async () => {
      if (filaPendente.value.length === 0) {
        return { enviadas: 0, falhasPermanentes: 0, pendentes: 0 }
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        isOnline.value = false
        return { enviadas: 0, falhasPermanentes: 0, pendentes: filaPendente.value.length }
      }

      isSyncing.value = true
      let enviadas = 0
      let falhasPermanentes = 0

      try {
        while (filaPendente.value.length > 0) {
          const item = filaPendente.value[0]
          try {
            const { data } = await dispararRequisicao(
              item.endpoint,
              item.payload,
              item.idempotencyKey
            )
            filaPendente.value = filaPendente.value.slice(1)
            persistirFila()
            enviadas += 1
            options?.onSyncedItem?.(item, data)
          } catch (error: any) {
            const semConexao = typeof navigator !== 'undefined' && !navigator.onLine
            if (semConexao || isTransientApiFailure(error)) {
              item.tentativas += 1
              item.ultimoErro = error?.message || 'Falha transitória de rede'
              persistirFila()
              break
            }

            // Erro 4xx definitivo: descarta item para evitar travamento da fila FIFO
            const msg = error?.response?.data?.error || error?.message || 'Erro de validação na fila'
            filaPendente.value = filaPendente.value.slice(1)
            persistirFila()
            falhasPermanentes += 1
            options?.onPermanentError?.(item, msg)
          }
        }
      } finally {
        isSyncing.value = false
        syncPromise = null
      }

      return {
        enviadas,
        falhasPermanentes,
        pendentes: filaPendente.value.length,
      }
    })()

    return syncPromise
  }

  async function enviarComResiliencia<T = any>(params: {
    endpoint: string
    payload: Record<string, any>
    idempotencyKey?: string
  }): Promise<EnviarResilienciaResult<T>> {
    const idempotencyKey =
      params.idempotencyKey || params.payload.chaveIdempotencia || gerarUuidV4()

    const payloadNormalizado = {
      ...params.payload,
      chaveIdempotencia: idempotencyKey,
    }

    const offlineAgora = typeof navigator !== 'undefined' && !navigator.onLine
    if (offlineAgora) {
      isOnline.value = false
      const item: KioskQueueItem = {
        id: idempotencyKey,
        endpoint: params.endpoint,
        payload: payloadNormalizado,
        idempotencyKey,
        criadoEm: new Date().toISOString(),
        tentativas: 0,
      }
      filaPendente.value = [...filaPendente.value, item]
      persistirFila()
      return { status: 'queued', queueItem: item, idempotencyKey }
    }

    try {
      const { data } = await dispararRequisicao(
        params.endpoint,
        payloadNormalizado,
        idempotencyKey
      )
      return { status: 'sent', data, idempotencyKey }
    } catch (error: any) {
      const semConexao = typeof navigator !== 'undefined' && !navigator.onLine
      if (semConexao || isTransientApiFailure(error)) {
        if (semConexao) isOnline.value = false
        const item: KioskQueueItem = {
          id: idempotencyKey,
          endpoint: params.endpoint,
          payload: payloadNormalizado,
          idempotencyKey,
          criadoEm: new Date().toISOString(),
          tentativas: 1,
          ultimoErro: error?.message || 'Timeout ou rede indisponível',
        }
        filaPendente.value = [...filaPendente.value, item]
        persistirFila()
        return { status: 'queued', queueItem: item, idempotencyKey }
      }
      throw error
    }
  }

  function limparFila(): void {
    filaPendente.value = []
    persistirFila()
  }

  function handleOnline() {
    isOnline.value = true
    void sincronizarFilaPendente()
  }

  function handleOffline() {
    isOnline.value = false
  }

  onMounted(() => {
    if (typeof window === 'undefined') return
    if (activeConsumers === 0) {
      window.addEventListener('online', handleOnline)
      window.addEventListener('offline', handleOffline)
    }
    activeConsumers += 1
    if (isOnline.value && filaPendente.value.length > 0) {
      void sincronizarFilaPendente()
    }
  })

  onUnmounted(() => {
    if (typeof window === 'undefined') return
    activeConsumers = Math.max(0, activeConsumers - 1)
    if (activeConsumers === 0) {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  })

  return {
    filaPendente,
    totalPendentes,
    isOnline,
    isSyncing,
    gerarUuidV4,
    enviarComResiliencia,
    sincronizarFilaPendente,
    limparFila,
  }
}
