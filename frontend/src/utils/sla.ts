export type SlaUnidade = 'h' | 'min'

export function inferirUnidadeSla(slaMin: number): { valor: number; unidade: SlaUnidade } {
  if (!Number.isFinite(slaMin) || slaMin <= 0) {
    return { valor: 1, unidade: 'h' }
  }
  if (slaMin >= 60 && slaMin % 60 === 0) {
    return { valor: slaMin / 60, unidade: 'h' }
  }
  return { valor: Math.max(1, Math.round(slaMin)), unidade: 'min' }
}

export function converterSlaParaMinutos(valor: number, unidade: SlaUnidade): number {
  const num = Number.isFinite(valor) ? Math.round(valor) : 1
  if (unidade === 'h') {
    return Math.max(1, Math.min(10080, num * 60))
  }
  return Math.max(1, Math.min(10080, num))
}

export function formatarValorSlaParaUnidade(slaMin: number, unidade: SlaUnidade): number {
  if (!Number.isFinite(slaMin) || slaMin <= 0) {
    return 1
  }
  if (unidade === 'h') {
    return Math.max(1, Math.round(slaMin / 60))
  }
  return Math.max(1, Math.round(slaMin))
}
