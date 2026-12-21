import type { Demand, DemandPriority } from './types'

export const PRIORITY_LABEL: Record<DemandPriority, string> = { alta: 'Alta', normal: 'Normal', baixa: 'Depois' }
const PRI: Record<DemandPriority, number> = { alta: 0, normal: 1, baixa: 2 }

export type DemandSort = 'prioridade' | 'recentes' | 'card'

/**
 * Ordem das demandas. "prioridade": pausadas no fim; depois alta → normal → depois; dentro de cada
 * uma, a ordem que você arrastou (rank) e por último as mexidas mais recentemente.
 */
export function sortDemands<T extends Pick<Demand, 'key' | 'updatedAt' | 'priority' | 'rank' | 'paused'>>(list: T[], by: DemandSort = 'prioridade'): T[] {
  const out = [...list]
  if (by === 'recentes') return out.sort((a, b) => b.updatedAt - a.updatedAt)
  if (by === 'card') return out.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
  return out.sort(
    (a, b) =>
      Number(!!a.paused) - Number(!!b.paused) ||
      PRI[a.priority ?? 'normal'] - PRI[b.priority ?? 'normal'] ||
      (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
      b.updatedAt - a.updatedAt
  )
}

/**
 * Arrastou `id` para antes de `beforeId` (null = fim): nova ordem manual da lista.
 * Devolve só as que mudaram de rank (para salvar só essas).
 */
export function reorder<T extends Pick<Demand, 'id' | 'rank'>>(list: T[], id: string, beforeId: string | null): Array<{ id: string; rank: number }> {
  const moving = list.find((x) => x.id === id)
  if (!moving) return []
  const rest = list.filter((x) => x.id !== id)
  const at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length
  rest.splice(at < 0 ? rest.length : at, 0, moving)
  return rest.map((x, i) => ({ id: x.id, rank: (i + 1) * 10, old: x.rank })).filter((x) => x.old !== x.rank).map(({ id, rank }) => ({ id, rank }))
}
