import { io, type Socket } from 'socket.io-client'
import { getApiOrigin, getApiSocketPath, getSelectedPlantaId } from './axios'

let sharedSocket: Socket | null = null
let activeToken: string | null = null
let activePlantaId: string | null = null

function getAuthToken(): string {
  if (typeof localStorage === 'undefined') return ''
  return localStorage.getItem('erp_token') || localStorage.getItem('token') || ''
}

/**
 * Retorna a instância singleton do Socket.IO autenticada para a planta ativa.
 * Retorna null quando não há token autenticado disponível.
 */
export function getProductionSocket(): Socket | null {
  const token = getAuthToken()
  if (!token) {
    disconnectProductionSocket()
    return null
  }

  const plantaId = getSelectedPlantaId() || null

  if (sharedSocket && activeToken === token && activePlantaId === plantaId) {
    if (!sharedSocket.connected) {
      sharedSocket.connect()
    }
    return sharedSocket
  }

  disconnectProductionSocket()

  activeToken = token
  activePlantaId = plantaId

  sharedSocket = io(getApiOrigin(), {
    path: getApiSocketPath(),
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1500,
    withCredentials: true,
    auth: plantaId ? { token, plantaId } : { token },
  })

  return sharedSocket
}

/**
 * Inscreve um handler em uma lista de eventos usando o Socket.IO singleton
 * e devolve uma função de limpeza que remove apenas esses listeners.
 */
export function subscribeSocketEvents(
  events: string[],
  handler: (...args: any[]) => void,
): () => void {
  const socket = getProductionSocket()
  if (!socket) {
    return () => undefined
  }

  for (const event of events) {
    socket.on(event, handler)
  }

  return () => {
    for (const event of events) {
      socket.off(event, handler)
    }
  }
}

export function disconnectProductionSocket(): void {
  if (sharedSocket) {
    sharedSocket.disconnect()
    sharedSocket = null
  }
  activeToken = null
  activePlantaId = null
}
