/**
 * Markdown simples para o que o Claude escreve (análise, desenho, revisão): vira blocos que a tela desenha.
 * Sem HTML cru: tudo vira texto, então não há como injetar nada.
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'b'; v: Inline[] }
  | { t: 'i'; v: Inline[] }
  | { t: 's'; v: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; v: Inline[]; href: string }

export type Block =
  | { t: 'h'; level: number; v: Inline[] }
  | { t: 'p'; v: Inline[] }
  | { t: 'li'; depth: number; v: Inline[]; num?: string; check?: boolean }
  | { t: 'code'; v: string; lang: string }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][]; align: Array<'l' | 'c' | 'r'> }
  | { t: 'quote'; v: Inline[] }
  | { t: 'hr' }
  | { t: 'gap' }

const PAIRS: Array<[string, 'b' | 'i' | 's']> = [
  ['**', 'b'],
  ['__', 'b'],
  ['~~', 's'],
  ['*', 'i'],
  ['_', 'i']
]

export function parseInline(s: string): Inline[] {
  const out: Inline[] = []
  let buf = ''
  const flush = () => {
    if (buf) out.push({ t: 'text', v: buf })
    buf = ''
  }
  let i = 0
  outer: while (i < s.length) {
    const c = s[i]
    if (c === '\\' && i + 1 < s.length && /[\\`*_~[\]|#-]/.test(s[i + 1])) {
      buf += s[i + 1]
      i += 2
      continue
    }
    if (c === '`') {
      let n = 1
      while (s[i + n] === '`') n++
      const fence = '`'.repeat(n)
      const end = s.indexOf(fence, i + n)
      if (end > i) {
        flush()
        out.push({ t: 'code', v: s.slice(i + n, end).trim() || s.slice(i + n, end) })
        i = end + n
        continue
      }
    }
    if (c === '[') {
      const m = s.slice(i).match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/)
      if (m) {
        flush()
        out.push({ t: 'link', v: parseInline(m[1]), href: m[2] })
        i += m[0].length
        continue
      }
    }
    for (const [mark, t] of PAIRS) {
      if (!s.startsWith(mark, i)) continue
      const after = s[i + mark.length]
      if (!after || after === ' ') continue
      // "_" no meio de palavra (nome_de_variavel) não é itálico
      if (mark[0] === '_' && i > 0 && /\w/.test(s[i - 1])) continue
      let end = s.indexOf(mark, i + mark.length + 1)
      while (end > 0 && (s[end - 1] === ' ' || (mark.length === 1 && s[end + 1] === mark))) end = s.indexOf(mark, end + 2)
      if (end < 0) continue
      if (mark[0] === '_' && /\w/.test(s[end + mark.length] ?? '')) continue
      flush()
      out.push({ t, v: parseInline(s.slice(i + mark.length, end)) })
      i = end + mark.length
      continue outer
    }
    buf += c
    i++
  }
  flush()
  return out
}

/** Separa as células de uma linha de tabela (respeita \| e `a|b`) */
export function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  let inCode = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
      continue
    }
    if (c === '`') inCode = !inCode
    if (c === '|' && !inCode) {
      cells.push(cur.trim())
      cur = ''
      continue
    }
    cur += c
  }
  cells.push(cur.trim())
  return cells
}

const isSep = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-')
const isRow = (line: string) => line.trim().includes('|')

export function parseMd(text: string): Block[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const out: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = line.match(/^\s*(```+|~~~+)\s*([\w+-]*)/)
    if (fence) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++])
      out.push({ t: 'code', v: code.join('\n'), lang: fence[2] })
      continue
    }
    // Tabela: cabeçalho + linha separadora (|---|---|)
    if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = splitRow(line)
      const align = splitRow(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'c' : c.endsWith(':') ? 'r' : 'l')) as Array<'l' | 'c' | 'r'>
      const rows: Inline[][][] = []
      i += 2
      while (i < lines.length && isRow(lines[i]) && lines[i].trim()) {
        const cells = splitRow(lines[i])
        while (cells.length < head.length) cells.push('')
        rows.push(cells.slice(0, Math.max(head.length, 1)).map(parseInline))
        i++
      }
      i--
      out.push({ t: 'table', head: head.map(parseInline), rows, align })
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ t: 'hr' })
      continue
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (h) {
      out.push({ t: 'h', level: h[1].length, v: parseInline(h[2]) })
      continue
    }
    const q = line.match(/^\s*>\s?(.*)/)
    if (q) {
      out.push({ t: 'quote', v: parseInline(q[1]) })
      continue
    }
    const cb = line.match(/^(\s*)[-*+]\s+\[( |x)\]\s+(.*)/i)
    if (cb) {
      out.push({ t: 'li', depth: Math.floor(cb[1].length / 2), check: cb[2].trim() !== '', v: parseInline(cb[3]) })
      continue
    }
    const ol = line.match(/^(\s*)(\d+)[.)]\s+(.*)/)
    if (ol) {
      out.push({ t: 'li', depth: Math.floor(ol[1].length / 2), num: ol[2], v: parseInline(ol[3]) })
      continue
    }
    const li = line.match(/^(\s*)[-*+]\s+(.*)/)
    if (li) {
      out.push({ t: 'li', depth: Math.floor(li[1].length / 2), v: parseInline(li[2]) })
      continue
    }
    if (!line.trim()) {
      if (out.length && out[out.length - 1].t !== 'gap') out.push({ t: 'gap' })
      continue
    }
    out.push({ t: 'p', v: parseInline(line) })
  }
  return out
}
