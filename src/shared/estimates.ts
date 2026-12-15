import type { DemandTiming, DemandType } from './types'

export interface TypeAccuracy {
  type: DemandType
  /** Demandas feitas com estimativa */
  count: number
  /** Soma do real ÷ soma do estimado (1 = acertou; 1,5 = levou 50% a mais) */
  ratio: number
}

/** Quanto a estimativa erra em cada tipo (só as feitas, com estimativa e tempo real) */
export function accuracyByType(timings: DemandTiming[]): TypeAccuracy[] {
  const acc = new Map<DemandType, { est: number; real: number; n: number }>()
  for (const t of timings) {
    if (!t.done || !t.estimateHours || t.realDays === null) continue
    const k = t.type ?? 'feature'
    const a = acc.get(k) ?? { est: 0, real: 0, n: 0 }
    a.est += t.estimateHours / 8
    a.real += t.realDays
    a.n++
    acc.set(k, a)
  }
  return [...acc.entries()]
    .map(([type, a]) => ({ type, count: a.n, ratio: a.est > 0 ? a.real / a.est : 1 }))
    .sort((a, b) => b.count - a.count)
}
