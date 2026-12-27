import type { Demand } from './types'

const DAY = 86_400_000

/** Último movimento da demanda: o que entrou por último na linha do tempo (ou a criação) */
export function lastActivity(d: Demand): number {
  const t = d.timeline.length ? d.timeline[d.timeline.length - 1].at : 0
  const st = d.statusLog.length ? d.statusLog[d.statusLog.length - 1].at : 0
  return Math.max(t, st, d.createdAt || 0)
}

/** Demandas abertas paradas há `days` dias ou mais (as mais antigas primeiro) */
export function staleDemands(demands: Demand[], days: number, now = Date.now()): Array<{ d: Demand; idle: number }> {
  if (days <= 0) return []
  return demands
    // Pausada de propósito não é "parada"
    .filter((d) => d.status !== 'feita' && d.status !== 'nova' && !d.paused && !d.waiting && !d.archived)
    .map((d) => ({ d, idle: Math.floor((now - lastActivity(d)) / DAY) }))
    .filter((x) => x.idle >= days)
    .sort((a, b) => b.idle - a.idle)
}
