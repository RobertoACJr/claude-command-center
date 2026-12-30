import type { Demand } from './types'

/** Vai no fim de toda mensagem da implementação: resposta curta, perguntas separadas */
export const REPLY_RULES = `

## Formato da sua resposta final (obrigatório)
- Curta: no máximo ~8 linhas. Só o essencial: o que mudou (arquivos) e como conferir. Sem repetir o pedido, sem explicar o óbvio, sem listar tudo que leu.
- Se precisar que eu decida ou responda algo, termine com uma seção exatamente assim (só se houver pergunta):
### Perguntas para você
1. pergunta objetiva (com as opções, se houver)`

const HEAD = /^\s*(#{1,4}\s*|\*\*)\s*(perguntas?|d[uú]vidas?|preciso que voc[eê])[^\n]*$/i

/**
 * Separa as perguntas da resposta: a seção "Perguntas para você" (ou "Dúvidas"); sem ela, as linhas
 * que terminam com "?" no fim da resposta (fora de blocos de código).
 */
export function extractQuestions(text: string): { questions: string[]; body: string } {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => HEAD.test(l))
  if (start >= 0) {
    let end = lines.length
    for (let i = start + 1; i < lines.length; i++) if (/^\s*#{1,4}\s/.test(lines[i]) || /^\s*---\s*$/.test(lines[i])) {
      end = i
      break
    }
    const qs = lines
      .slice(start + 1, end)
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
      .filter((l) => l.length > 3)
    if (qs.length) return { questions: qs.slice(0, 8), body: [...lines.slice(0, start), ...lines.slice(end)].join('\n').trim() }
  }
  // Sem seção: perguntas soltas nas últimas linhas
  let inCode = false
  const tail: string[] = []
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) inCode = !inCode
    else if (!inCode && i >= lines.length - 15 && /\?\s*\**\s*$/.test(l) && l.trim().length > 10) tail.push(l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim())
  })
  return { questions: tail.slice(0, 5), body: text }
}

/** Perguntas da última resposta do Claude na implementação que você ainda não respondeu */
export function pendingQuestions(d: Pick<Demand, 'devLog'>): string[] {
  const log = d.devLog ?? []
  const last = log[log.length - 1]
  if (!last || last.role !== 'ai' || last.failed) return []
  return extractQuestions(last.text).questions
}

/** Perguntas prontas para colar no chat do supervisor: card, título e a lista numerada */
export function questionsForSharing(d: Pick<Demand, 'key' | 'title' | 'jira'>, questions: string[]): string {
  const title = (d.title || d.jira?.summary || '').trim()
  const plain = questions.map((q) => q.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim())
  return `${[d.key, title].filter(Boolean).join(' · ')}\n\n${plain.length === 1 ? plain[0] : plain.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
}
