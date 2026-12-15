import type { Demand } from './types'

export interface DemandHit {
  demandId: string
  key: string
  title: string
  /** Onde achou (rótulo para a tela) */
  where: string
  /** Trecho em volta do que achou */
  snippet: string
  score: number
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** Campos pesquisados, do mais ao menos importante */
const FIELDS: Array<[string, (d: Demand) => string, number]> = [
  ['título', (d) => `${d.key} ${d.title} ${d.jira?.summary ?? ''}`, 6],
  ['card', (d) => `${d.jira?.description ?? ''}\n${(d.jira?.comments ?? []).map((c) => c.body).join('\n')}`, 3],
  ['contexto', (d) => d.context, 3],
  ['análise', (d) => d.analysis, 2],
  ['desenho', (d) => d.design, 2],
  ['respostas', (d) => d.doubtsAnswers ?? '', 2],
  ['revisão', (d) => d.review?.text ?? '', 1],
  ['linha do tempo', (d) => d.timeline.map((t) => t.text).join('\n'), 1],
  ['transcrição', (d) => d.transcript, 1]
]

function snippetAround(text: string, at: number, len: number): string {
  const start = Math.max(0, at - 50)
  const end = Math.min(text.length, at + len + 70)
  return ((start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')).replace(/\s+/g, ' ').trim()
}

/**
 * Procura em tudo que a demanda tem (card, contexto, análise, desenho, revisão, linha do tempo).
 * Todas as palavras precisam aparecer na demanda; o trecho mostrado é o da primeira palavra no campo mais importante.
 */
export function searchDemands(demands: Demand[], q: string, limit = 20): DemandHit[] {
  const words = norm(q).split(/\s+/).filter((w) => w.length >= 2)
  if (!words.length || norm(q).trim().length < 3) return []
  const hits: DemandHit[] = []
  for (const d of demands) {
    const texts = FIELDS.map(([label, get, weight]) => {
      const raw = get(d) || ''
      return { label, raw, n: norm(raw), weight }
    })
    const all = texts.map((t) => t.n).join('\n')
    if (!words.every((w) => all.includes(w))) continue
    let score = 0
    let best: { label: string; raw: string; at: number; len: number; weight: number } | null = null
    for (const t of texts) {
      for (const w of words) {
        const at = t.n.indexOf(w)
        if (at < 0) continue
        score += t.weight
        if (!best || t.weight > best.weight) best = { label: t.label, raw: t.raw, at, len: w.length, weight: t.weight }
      }
    }
    if (d.status === 'feita') score -= 1
    hits.push({
      demandId: d.id,
      key: d.key,
      title: d.title || d.jira?.summary || '',
      where: best?.label ?? '',
      snippet: best ? snippetAround(best.raw, best.at, best.len) : '',
      score
    })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}
