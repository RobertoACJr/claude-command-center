import type { ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { randomUUID } from 'crypto'
import { isLimitError, parseRateLimitEvent } from './limits'
import type { RunEvent, RunLineKind, RunRequest, RunPerf } from '../shared/types'
import { IS_WIN, LineSplitter, killTree, killTreeSync, spawnClaude, spawnCodex, spawnGemini, spawnShell } from './proc'

type Emit = (e: RunEvent) => void
type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type EventNoTab = DistOmit<RunEvent, 'tab'>

const VAR_RE = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Comandos de terminal: {{var}} vira referência a variável de ambiente.
 * O valor nunca é colado no texto do comando, então `main; rm -rf ~` é só uma string.
 *   bash:       "${CCC_branch}"
 *   PowerShell: $env:CCC_branch   (expande também dentro de "aspas duplas")
 */
export function buildTerminalCommand(content: string, values: Record<string, string> = {}) {
  const env: Record<string, string> = {}
  const command = content.replace(VAR_RE, (_all, name: string) => {
    const key = 'CCC_' + name.replace(/[^\w]/g, '_')
    env[key] = values[name] ?? ''
    return IS_WIN ? `$env:${key}` : `"\${${key}}"`
  })
  return { command, env }
}

export function fillPrompt(content: string, values: Record<string, string> = {}): string {
  return content.replace(VAR_RE, (_all, name: string) => values[name] ?? '')
}

function summarizeToolInput(name: string, input: Record<string, unknown> | undefined): string {
  if (!input) return name
  const pick =
    input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description
  const s = typeof pick === 'string' ? pick : ''
  return s ? `${name}: ${s.length > 140 ? s.slice(0, 140) + '…' : s}` : name
}

export class RunManager {
  private runs = new Map<string, ChildProcess>()
  private titles = new Map<string, string>()

  /** O que está rodando agora (para avisar antes de fechar o app) */
  active(): Array<{ runId: string; tab: string; title: string }> {
    return [...this.runs.keys()].map((runId) => ({ runId, tab: this.tabs.get(runId) ?? '', title: this.titles.get(runId) ?? '' }))
  }
  private stopped = new Set<string>()

  /** runId → aba do painel de Terminais */
  private tabs = new Map<string, string>()

  constructor(private emitRaw: Emit) {}

  /** Últimas linhas de cada execução (a janela flutuante mostra o terminal desde antes de abrir) */
  private recent = new Map<string, Array<{ kind: string; text: string }>>()
  tail(runId: string): Array<{ kind: string; text: string }> {
    return this.recent.get(runId) ?? []
  }

  private emit(e: EventNoTab): void {
    if (e.type === 'lines') {
      const buf = this.recent.get(e.runId) ?? []
      buf.push(...e.lines.map((l) => ({ kind: l.kind, text: l.text })))
      this.recent.set(e.runId, buf.slice(-300))
    }
    this.emitRaw({ ...e, tab: this.tabs.get(e.runId) ?? 'console' } as RunEvent)
    if (e.type === 'exit') {
      this.tabs.delete(e.runId)
      this.titles.delete(e.runId)
      // Guarda um pouco depois de terminar (para ver como acabou) e esquece
      setTimeout(() => this.recent.delete(e.runId), 10 * 60_000).unref?.()
    }
  }

  private claudeArgsProvider: ((runId: string, req: RunRequest) => string[]) | null = null
  /** Conta do projeto: id ('' = padrão) e o ambiente com a pasta de login do Claude/Codex */
  private account: (req: RunRequest) => { id: string; env: Record<string, string> } = () => ({ id: '', env: {} })

  setAccountProvider(fn: (req: RunRequest) => { id: string; env: Record<string, string> }): void {
    this.account = fn
  }

  /** Quem decide os argumentos de permissão do Claude (o servidor de aprovação, no index) */
  setClaudeArgsProvider(fn: (runId: string, req: RunRequest) => string[]): void {
    this.claudeArgsProvider = fn
  }

  isRunning(runId: string | undefined): boolean {
    return !!runId && this.runs.has(runId)
  }

  start(req: RunRequest): string {
    const runId = randomUUID()
    const cwd = req.cwd
    this.tabs.set(runId, req.tab || 'console')
    this.titles.set(runId, req.title || req.kind)
    this.emit({
      runId,
      type: 'start',
      title: req.title || req.label || 'Execução',
      kind: req.kind,
      startedAt: Date.now(),
      cwd,
      projectId: req.projectId,
      origin: req.origin ?? 'app'
    })

    if (!cwd || !existsSync(cwd)) {
      setTimeout(() => {
        this.emit({ runId, type: 'error', message: `Pasta não encontrada: ${cwd}` })
        this.emit({ runId, type: 'exit', code: 1, signal: null, killed: false })
      })
      return runId
    }

    let child: ChildProcess
    try {
      child =
        req.kind === 'terminal'
          ? this.startTerminal(runId, req)
          : req.kind === 'gemini'
            ? this.startGemini(runId, req)
            : req.kind === 'codex'
              ? this.startCodex(runId, req)
              : this.startClaude(runId, req)
    } catch (err) {
      setTimeout(() => {
        this.emit({ runId, type: 'error', message: String(err) })
        this.emit({ runId, type: 'exit', code: 1, signal: null, killed: false })
      })
      return runId
    }

    this.runs.set(runId, child)

    child.on('error', (err: NodeJS.ErrnoException) => {
      const msg =
        err.code === 'ENOENT'
          ? req.kind === 'claude'
            ? 'CLI `claude` não encontrado no PATH. Instale o Claude Code e confira com `claude --version`.'
            : req.kind === 'gemini' || req.kind === 'codex'
              ? `CLI do ${req.kind === 'gemini' ? 'Gemini' : 'Codex (ChatGPT)'} não encontrado. Veja Configurações → Começar.`
              : 'Shell não encontrado.'
          : err.message
      this.emit({ runId, type: 'error', message: msg })
    })
    child.on('close', (code, signal) => {
      this.runs.delete(runId)
      if (code === 127 && req.kind !== 'terminal') {
        const name = { claude: 'Claude Code', gemini: 'Gemini', codex: 'Codex (ChatGPT)' }[req.kind]
        this.emit({ runId, type: 'error', message: `${name} não está instalado (ou não está no PATH). Veja Configurações → Começar.` })
      }
      const killed = this.stopped.delete(runId)
      this.emit({ runId, type: 'exit', code, signal: signal ?? null, killed })
    })
    return runId
  }

  private pipeLines(runId: string, child: ChildProcess, mapStdout?: (line: string) => void) {
    // Agrupa linhas a cada 40ms para não inundar o IPC
    let pending: Array<{ kind: RunLineKind; text: string }> = []
    let timer: NodeJS.Timeout | null = null
    const flush = () => {
      timer = null
      if (pending.length) {
        this.emit({ runId, type: 'lines', lines: pending })
        pending = []
      }
    }
    const push = (kind: RunLineKind, text: string) => {
      pending.push({ kind, text })
      if (!timer) timer = setTimeout(flush, 40)
    }

    const out = new LineSplitter()
    const err = new LineSplitter()
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (d: string) =>
      out.push(d).forEach((l) => (mapStdout ? mapStdout(l) : push('stdout', l)))
    )
    child.stderr?.on('data', (d: string) => err.push(d).forEach((l) => push('stderr', l)))
    child.on('close', () => {
      out.flush().forEach((l) => (mapStdout ? mapStdout(l) : push('stdout', l)))
      err.flush().forEach((l) => push('stderr', l))
      flush()
    })
    return push
  }

  private startTerminal(runId: string, req: RunRequest): ChildProcess {
    // Sem `variables` (texto digitado no console) o comando vai literal
    const { command, env } = req.variables
      ? buildTerminalCommand(req.content, req.variables)
      : { command: req.content, env: {} }
    const child = spawnShell(command, req.cwd, env, !!req.interactive)
    child.stdin?.on('error', () => {})
    this.pipeLines(runId, child)
    return child
  }

  /** Manda uma linha para o stdin de uma execução interativa (projetos e comandos do console) */
  sendInput(runId: string, text: string): boolean {
    const child = this.runs.get(runId)
    if (!child?.stdin || child.stdin.destroyed || !child.stdin.writable) return false
    child.stdin.write(text + (IS_WIN ? '\r\n' : '\n'))
    return true
  }

  private startClaude(runId: string, req: RunRequest): ChildProcess {
    const prompt = req.variables ? fillPrompt(req.content, req.variables) : req.content
    const args = ['-p', '--output-format', 'stream-json', '--verbose']
    if (req.resumeSessionId && UUID_RE.test(req.resumeSessionId)) args.push('--resume', req.resumeSessionId)
    // Permissões: ferramenta de aprovação do app + regras/modo do projeto
    if (this.claudeArgsProvider) args.push(...this.claudeArgsProvider(runId, req))
    for (const d of req.addDirs ?? []) args.push('--add-dir', d)
    // Análise: só leitura, nada de editar arquivo; comandos só os que leem (lista em approval.ts)
    if (req.readOnly) args.push('--disallowedTools', 'Edit,Write,MultiEdit,NotebookEdit')

    // A aprovação pode esperar você responder: dá tempo de sobra para a ferramenta MCP
    const acc = this.account(req)
    const t0 = Date.now()
    const child = spawnClaude(args, req.cwd, { stdin: true, env: { MCP_TOOL_TIMEOUT: '660000', ...acc.env } })
    let sentSession = false
    const perf: RunPerf = { startupMs: null, totalMs: null, apiMs: null, contextTokens: null, turns: null, model: '', mcp: [], tools: null, resumed: !!req.resumeSessionId }

    const push = this.pipeLines(runId, child, (line) => {
      if (!line.trim()) return
      let msg: Record<string, any>
      try {
        msg = JSON.parse(line)
      } catch {
        return push('stdout', line)
      }

      if (msg.session_id && !sentSession) {
        sentSession = true
        this.emit({ runId, type: 'session', sessionId: msg.session_id })
      }

      if (msg.type === 'system' && msg.subtype === 'init' && perf.startupMs === null) {
        perf.startupMs = Date.now() - t0
        perf.model = typeof msg.model === 'string' ? msg.model : ''
        perf.tools = Array.isArray(msg.tools) ? msg.tools.length : null
        perf.mcp = Array.isArray(msg.mcp_servers) ? msg.mcp_servers.filter((s: any) => s?.status === 'connected').map((s: any) => String(s.name)) : []
      }
      if (msg.type === 'assistant' && perf.contextTokens === null && msg.message?.usage) {
        const u = msg.message.usage
        perf.contextTokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) || null
      }
      switch (msg.type) {
        case 'assistant': {
          for (const block of msg.message?.content ?? []) {
            if (block.type === 'text' && block.text?.trim()) {
              block.text.split('\n').forEach((t: string) => push('claude', t))
            } else if (block.type === 'tool_use') {
              push('tool', '⚙ ' + summarizeToolInput(block.name, block.input))
            }
          }
          break
        }
        case 'user': {
          for (const block of msg.message?.content ?? []) {
            if (block.type === 'tool_result' && block.is_error) {
              const text = typeof block.content === 'string' ? block.content : JSON.stringify(block.content)
              push('stderr', '  ↳ ' + text.split('\n')[0].slice(0, 200))
            }
          }
          break
        }
        case 'rate_limit_event': {
          for (const u of parseRateLimitEvent(msg)) this.emit({ runId, type: 'limit', account: acc.id, ...u })
          break
        }
        case 'result': {
          if (isLimitError(msg)) this.emit({ runId, type: 'limit', account: acc.id, window: null, status: 'bloqueado', resetsAt: null, pct: null })
          const secs = msg.duration_ms ? (msg.duration_ms / 1000).toFixed(1) + 's' : ''
          const cost = typeof msg.total_cost_usd === 'number' ? ` · US$ ${msg.total_cost_usd.toFixed(4)}` : ''
          const turns = msg.num_turns ? ` · ${msg.num_turns} turno(s)` : ''
          if (msg.is_error) push('stderr', `Claude terminou com erro: ${msg.result ?? msg.subtype}`)
          if (Array.isArray(msg.permission_denials) && msg.permission_denials.length) {
            push(
              'info',
              `⚠ ${msg.permission_denials.length} ação(ões) bloqueadas por permissão (modo -p não pode pedir aprovação).`
            )
          }
          push('info', `✓ concluído ${secs}${turns}${cost}`)
          const u = msg.usage ?? {}
          const tk = (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
          perf.totalMs = typeof msg.duration_ms === 'number' ? msg.duration_ms : Date.now() - t0
          perf.apiMs = typeof msg.duration_api_ms === 'number' ? msg.duration_api_ms : null
          perf.turns = typeof msg.num_turns === 'number' ? msg.num_turns : null
          if (perf.startupMs !== null && perf.startupMs > 8000) push('info', `⏱ o Claude levou ${(perf.startupMs / 1000).toFixed(0)}s só para começar${perf.mcp.length ? ` (servidores MCP carregados: ${perf.mcp.join(', ')})` : ''}`)
          this.emit({ runId, type: 'usage', costUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : null, tokens: tk || null, perf })
          break
        }
      }
    })

    child.stdin?.on('error', () => {
      /* processo morreu antes de ler o stdin */
    })
    child.stdin?.end(prompt)
    return child
  }

  /**
   * Gemini CLI em modo não interativo, com eventos em JSONL (--output-format stream-json).
   * Sem terminal, tudo que pediria aprovação (shell, editar arquivo…) é negado pelo próprio CLI.
   */
  private startGemini(runId: string, req: RunRequest): ChildProcess {
    const prompt = req.variables ? fillPrompt(req.content, req.variables) : req.content
    const args = ['--output-format', 'stream-json', '--approval-mode', 'default']
    if (req.resumeSessionId && /^[\w-]{6,80}$/.test(req.resumeSessionId)) args.push('--resume', req.resumeSessionId)
    const child = spawnGemini(args, req.cwd, { stdin: true })
    let sentSession = false
    let text = '' // pedaços (delta) da resposta até fechar uma linha

    // Emite as linhas completas; com all=true, também o resto que ficou sem \n
    const flushText = (all: boolean) => {
      const parts = text.split('\n')
      text = parts.pop() ?? ''
      for (const l of parts) push('claude', l)
      if (all && text) {
        push('claude', text)
        text = ''
      }
    }

    const push = this.pipeLines(runId, child, (line) => {
      if (!line.trim()) return
      let msg: Record<string, any>
      try {
        msg = JSON.parse(line)
      } catch {
        return push('stdout', line)
      }
      const sid = msg.session_id ?? msg.sessionId
      if (sid && !sentSession && typeof sid === 'string') {
        sentSession = true
        this.emit({ runId, type: 'session', sessionId: sid })
      }
      switch (msg.type) {
        case 'message': {
          if (msg.role === 'user') break
          const c = typeof msg.content === 'string' ? msg.content : typeof msg.text === 'string' ? msg.text : ''
          text += c
          if (!msg.delta) text += '\n'
          flushText(false)
          break
        }
        case 'tool_use': {
          flushText(true)
          const name = msg.tool_name ?? msg.name ?? 'ferramenta'
          push('tool', '⚙ ' + summarizeToolInput(String(name), msg.parameters ?? msg.args ?? msg.input))
          break
        }
        case 'tool_result':
          if (msg.status === 'error' || msg.error) {
            const t = typeof msg.error === 'string' ? msg.error : (msg.error?.message ?? msg.output ?? 'erro')
            push('stderr', '  ↳ ' + String(t).split('\n')[0].slice(0, 200))
          }
          break
        case 'error':
          push('stderr', String(msg.message ?? msg.error ?? 'erro'))
          break
        case 'result': {
          flushText(true)
          if (msg.status === 'error' || msg.error) push('stderr', `Gemini terminou com erro: ${msg.error?.message ?? msg.error ?? ''}`)
          const st = msg.stats ?? {}
          const tokens = st.total_tokens ?? st.totalTokens
          const ms = st.duration_ms ?? st.durationMs
          push('info', `✓ concluído${ms ? ` ${(ms / 1000).toFixed(1)}s` : ''}${tokens ? ` · ${tokens} tokens` : ''}`)
          this.emit({ runId, type: 'usage', costUsd: null, tokens: typeof tokens === 'number' ? tokens : null })
          break
        }
      }
    })

    child.on('close', () => {
      if (text.trim()) push('claude', text)
      text = ''
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end(prompt)
    return child
  }

  /**
   * ChatGPT via Codex CLI: `codex exec --json -` (prompt pelo stdin), no sandbox padrão SÓ DE LEITURA.
   * Cada mensagem é uma conversa nova.
   */
  private startCodex(runId: string, req: RunRequest): ChildProcess {
    const prompt = req.variables ? fillPrompt(req.content, req.variables) : req.content
    const child = spawnCodex(['exec', '--json', '--skip-git-repo-check', '-'], req.cwd, { stdin: true, env: this.account(req).env })
    const push = this.pipeLines(runId, child, (line) => {
      if (!line.trim()) return
      let msg: Record<string, any>
      try {
        msg = JSON.parse(line)
      } catch {
        return push('stdout', line)
      }
      const item = msg.item ?? {}
      switch (msg.type) {
        case 'item.completed':
          if (item.type === 'agent_message' && typeof item.text === 'string') {
            item.text.split('\n').forEach((t: string) => push('claude', t))
          } else if (item.type === 'command_execution') {
            push('tool', `⚙ ${item.command ?? 'comando'}${item.status && item.status !== 'completed' ? ` (${item.status})` : ''}`)
          } else if (item.type === 'file_change') {
            push('tool', '⚙ alteração de arquivo (bloqueada no modo só leitura)')
          } else if (item.type === 'mcp_tool_call') {
            push('tool', `⚙ ${item.server ?? 'mcp'}.${item.tool ?? ''}`)
          } else if (item.type === 'web_search') {
            push('tool', `⚙ busca: ${item.query ?? ''}`)
          }
          break
        case 'turn.failed':
          push('stderr', `ChatGPT falhou: ${msg.error?.message ?? 'erro'}`)
          break
        case 'error':
          push('stderr', String(msg.message ?? 'erro'))
          break
        case 'turn.completed': {
          const u = msg.usage ?? {}
          const tokens = (u.input_tokens ?? 0) + (u.output_tokens ?? 0)
          push('info', `✓ concluído${tokens ? ` · ${tokens} tokens` : ''}`)
          this.emit({ runId, type: 'usage', costUsd: null, tokens: tokens || null })
          break
        }
      }
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end(prompt)
    return child
  }

  /** Para a execução: pede para sair e força depois de `graceMs` */
  async stop(runId: string, graceMs?: number): Promise<void> {
    const child = this.runs.get(runId)
    if (!child) return
    this.stopped.add(runId)
    await killTree(child, graceMs)
  }

  stopAllSync(): void {
    for (const child of this.runs.values()) killTreeSync(child)
    this.runs.clear()
  }
}
