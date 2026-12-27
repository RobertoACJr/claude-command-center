import type { DemandWaitReason } from './types'

/**
 * Comandos em texto livre (digitados ou ditados na paleta Ctrl+K).
 * Nada roda sozinho: cada comando vira um item da paleta que você escolhe, e o deploy
 * vira um pedido na barra de alertas (com a aprovação de sempre antes de rodar o script).
 */
export type Intent =
  | { kind: 'deploy'; card: string; environment: string; project: string; summary: string }
  | { kind: 'open' | 'archive' | 'pause' | 'hide'; key: string }
  | { kind: 'wait'; key: string; reason: DemandWaitReason }

const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Número do card (aceita "mas 7667" e "mas-7667", como sai do ditado) */
function cardOf(text: string): string {
  const m = text.match(/\b([A-Za-z][A-Za-z0-9_]*)-(\d+)\b/) ?? text.match(/\b([A-Za-z]{2,10})\s+(\d{2,})\b/)
  return m ? `${m[1].toUpperCase()}-${m[2]}` : ''
}

const WAIT: Array<[RegExp, DemandWaitReason]> = [
  [/\bfila\b/, 'fila'],
  [/\b(resposta|retorno|po)\b/, 'resposta'],
  [/\b(review|revisao|code review|pr)\b/, 'review'],
  [/\b(deploy|publicacao|release)\b/, 'deploy'],
  [/\b(outro time|dependencia|depende)\b/, 'dependencia'],
  [/\bbloquead[ao]\b/, 'bloqueada']
]

export function parseIntent(text: string): Intent[] {
  const raw = text.trim().replace(/[.!?]+$/, '')
  if (raw.length < 4) return []
  const t = fold(raw)
  const key = cardOf(raw)
  const out: Intent[] = []

  // "sobe o card MAS-7667 em HMG hub, front e back"
  const dep = t.match(/\b(sob[ea]|subir|suba|deploy|deployar|publica|publicar|manda|mandar|joga|jogar)\b(.*)\bem\s+(.+)$/)
  if (dep) {
    const idx = t.lastIndexOf(' em ')
    const envPart = raw.slice(idx + 4).trim()
    // "HMG hub, front e back" → ambiente "HMG hub"; o resto (front e back) fica no resumo
    const [environment] = envPart.split(/,|\s+(?:no|na|nos|nas)\s+/i)
    const before = raw.slice(0, idx)
    const project = before
      .replace(/^\s*\S+\s*/, '')
      .replace(/\b(o|a|os|as)?\s*(card|branch|demanda)\b/gi, '')
      .replace(/\b[A-Za-z][A-Za-z0-9_]*-\d+\b/, '')
      .replace(/\b[A-Za-z]{2,10}\s+\d{2,}\b/, '')
      .replace(/\b(do|da|no|na)\b/gi, ' ')
      .trim()
    if (key || environment.trim()) out.push({ kind: 'deploy', card: key, environment: environment.trim(), project, summary: raw })
  }
  if (key && !dep) {
    if (/\b(arquiv)/.test(t)) out.push({ kind: 'archive', key })
    if (/\b(paus)/.test(t)) out.push({ kind: 'pause', key })
    if (/\b(ocult|escond)/.test(t)) out.push({ kind: 'hide', key })
    if (/\b(aguard|esperando|espera)/.test(t)) {
      const r = WAIT.find(([re]) => re.test(t))
      out.push({ kind: 'wait', key, reason: r ? r[1] : 'resposta' })
    }
    if (/\b(abr|abre|abrir|ver|mostra)/.test(t) || !out.length) out.push({ kind: 'open', key })
  }
  return out
}
