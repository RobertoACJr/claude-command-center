// Histórico local do Claude Code: as conversas ficam em <config>/projects/<pasta codificada>/<sessão>.jsonl
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { ClaudeSession, ClaudeSessionMsg } from '../shared/types'

/** Como o Claude Code nomeia a pasta de um projeto: tudo que não é letra/número vira "-" */
export function encodeCwd(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-')
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Texto de uma mensagem do jsonl (string ou blocos), sem os resultados de ferramenta */
function textOf(content: unknown): { text: string; tools: string[] } {
  if (typeof content === 'string') return { text: content, tools: [] }
  if (!Array.isArray(content)) return { text: '', tools: [] }
  const text: string[] = []
  const tools: string[] = []
  for (const b of content as Array<Record<string, any>>) {
    if (b?.type === 'text' && typeof b.text === 'string') text.push(b.text)
    else if (b?.type === 'tool_use') {
      const i = b.input ?? {}
      const arg = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.description ?? ''
      tools.push(`${b.name}${arg ? `: ${String(arg).replace(/\s+/g, ' ').slice(0, 120)}` : ''}`)
    }
  }
  return { text: text.join('\n'), tools }
}

/** Mensagens que não são do dev (avisos do sistema que o Claude Code grava como "user") */
const isNoise = (t: string) => /^<(command-|local-command|system-reminder|user-memory)/.test(t.trim()) || t.startsWith('Caveat:')

function head(file: string, bytes: number): string {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(bytes)
    const n = readSync(fd, buf, 0, bytes, 0)
    return buf.subarray(0, n).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

/** Resumo de uma sessão lendo só o começo do arquivo (arquivos podem ter vários MB) */
export function sessionInfo(file: string, configDir: string): ClaudeSession | null {
  const id = file.split(/[\\/]/).pop()!.replace(/\.jsonl$/, '')
  if (!ID.test(id)) return null
  let st
  try {
    st = statSync(file)
  } catch {
    return null
  }
  let firstPrompt = ''
  let branch = ''
  let startedAt = 0
  let cwd = ''
  let summary = ''
  const lines = head(file, 96 * 1024).split('\n')
  for (const l of lines) {
    if (!l.trim()) continue
    let o: Record<string, any>
    try {
      o = JSON.parse(l)
    } catch {
      continue
    }
    if (o.type === 'summary' && typeof o.summary === 'string' && !summary) summary = o.summary
    if (!branch && typeof o.gitBranch === 'string') branch = o.gitBranch
    if (!cwd && typeof o.cwd === 'string') cwd = o.cwd
    if (!startedAt && o.timestamp) startedAt = Date.parse(o.timestamp) || 0
    if (!firstPrompt && o.type === 'user' && !o.isSidechain) {
      const t = textOf(o.message?.content).text.trim()
      if (t && !isNoise(t)) firstPrompt = t.replace(/\s+/g, ' ').slice(0, 220)
    }
    if (firstPrompt && branch && startedAt && cwd) break
  }
  return { id, file, configDir, startedAt: startedAt || st.birthtimeMs || st.mtimeMs, updatedAt: st.mtimeMs, size: st.size, firstPrompt, summary, branch, cwd }
}

/** Pastas de configuração do Claude a olhar: a padrão e as das contas cadastradas */
export function configDirs(extra: string[] = []): string[] {
  const dirs = [process.env.CLAUDE_CONFIG_DIR, join(homedir(), '.claude'), ...extra].filter((x): x is string => !!x)
  return [...new Set(dirs)].filter((d) => existsSync(join(d, 'projects')))
}

/** Sessões de uma (ou mais) pastas de trabalho, mais recentes primeiro */
export function listSessions(cwds: string[], dirs: string[], limit = 200): ClaudeSession[] {
  const out: ClaudeSession[] = []
  const seen = new Set<string>()
  for (const dir of dirs) {
    for (const cwd of cwds) {
      const folder = join(dir, 'projects', encodeCwd(cwd))
      let files: string[] = []
      try {
        files = readdirSync(folder).filter((f) => f.endsWith('.jsonl'))
      } catch {
        continue
      }
      for (const f of files) {
        const s = sessionInfo(join(folder, f), dir)
        if (!s || seen.has(s.id)) continue
        // Sessão vazia (abriu e fechou sem conversar)
        if (!s.firstPrompt && s.size < 2000) continue
        seen.add(s.id)
        out.push(s)
      }
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit)
}

/** Conversa de uma sessão: falas do dev e do Claude, ferramentas resumidas numa linha */
export function readSession(file: string, max = 600): ClaudeSessionMsg[] {
  let raw = ''
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const out: ClaudeSessionMsg[] = []
  for (const l of raw.split('\n')) {
    if (!l.trim()) continue
    let o: Record<string, any>
    try {
      o = JSON.parse(l)
    } catch {
      continue
    }
    if ((o.type !== 'user' && o.type !== 'assistant') || o.isSidechain) continue
    const { text, tools } = textOf(o.message?.content)
    const at = Date.parse(o.timestamp ?? '') || 0
    if (o.type === 'user') {
      if (text.trim() && !isNoise(text)) out.push({ role: 'user', text: text.slice(0, 20_000), tools: [], at })
      continue
    }
    const last = out[out.length - 1]
    // O Claude grava cada bloco como uma linha: junta os seguidos numa fala só
    if (last?.role === 'assistant') {
      if (text.trim()) last.text = last.text ? `${last.text}\n\n${text}` : text
      last.tools.push(...tools)
    } else out.push({ role: 'assistant', text: text.slice(0, 40_000), tools, at })
  }
  return out.slice(-max)
}
