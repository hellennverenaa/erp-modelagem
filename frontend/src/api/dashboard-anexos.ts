import api from './axios'

export function criarCarregadorAnexosDashboard() {
  const pendentes = new Map<string, { controller: AbortController; resposta: Promise<string[]> }>()

  function carregar(plantaId: string, ocorrenciaId: string): Promise<string[]> {
    const chave = JSON.stringify([plantaId, ocorrenciaId])
    const existente = pendentes.get(chave)
    if (existente) return existente.resposta

    const controller = new AbortController()
    const resposta = api.get<{ anexos: string[] }>(
      `/dashboard/ocorrencias/${encodeURIComponent(ocorrenciaId)}/anexos`,
      { signal: controller.signal },
    ).then(({ data }) => data.anexos).finally(() => {
      if (pendentes.get(chave)?.controller === controller) pendentes.delete(chave)
    })
    pendentes.set(chave, { controller, resposta })
    return resposta
  }

  function cancelar() {
    for (const { controller } of pendentes.values()) controller.abort()
    pendentes.clear()
  }

  return { carregar, cancelar }
}
