import { createServer, type Server } from 'http'
import { isClaudeAiRead } from '../shared/claudeai'
import { app } from 'electron'
import { randomBytes, randomUUID } from 'crypto'
import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { ApprovalDecision, ApprovalRequest, AppConfig, RunRequest } from '../shared/types'

/**
 * Aprovação de permissões do Claude dentro do app.
 *
 * Em `claude -p` não há terminal para perguntar "posso rodar git status?". O Claude Code aceita uma ferramenta MCP
 * que responde por ele (--permission-prompt-tool). Este módulo:
 *   1. escreve um mini servidor MCP (stdio) em userData, executado pelo próprio Electron como Node;
 *   2. abre um HTTP só em 127.0.0.1, com token aleatório, por onde esse servidor pergunta ao app;
 *   3. mostra a janela "Permitir / Negar / Sempre permitir" (e manda para o Telegram no modo Ausente).
 * Sem resposta em 10 minutos, nega.
 */

const MCP_NAME = 'ccc-approval'
const TOOL = `mcp__${MCP_NAME}__approve`
const TIMEOUT_MS = 10 * 60_000

/** Código do servidor MCP (CommonJS, só módulos do Node, sem dependências) */
const MCP_SCRIPT = String.raw`
const http = require('http')
const URL_ = process.env.CCC_APPROVAL_URL
const TOKEN = process.env.CCC_APPROVAL_TOKEN
const RUN = process.env.CCC_RUN_ID || ''
let buf = ''
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n')
function ask(params) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ run: RUN, tool_name: params.tool_name, input: params.input || {} })
    const req = http.request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN } }, (res) => {
      let data = ''
      res.on('data', (d) => (data += d))
      res.on('end', () => { try { resolve(JSON.parse(data)) } catch { resolve({ decision: 'deny' }) } })
    })
    req.on('error', () => resolve({ decision: 'deny', message: 'App indisponível' }))
    req.end(body)
  })
}
async function handle(m) {
  if (m.method === 'initialize') return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ccc-approval', version: '1.0.0' } } })
  if (m.method === 'ping') return send({ jsonrpc: '2.0', id: m.id, result: {} })
  if (m.method === 'tools/list') return send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'approve', description: 'Pede permissão ao usuário no Claude Command Center', inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } }] } })
  if (m.method === 'tools/call') {
    const args = (m.params && m.params.arguments) || {}
    const r = await ask(args)
    const out = r.decision === 'allow' ? { behavior: 'allow', updatedInput: args.input || {} } : { behavior: 'deny', message: r.message || 'Negado pelo usuário no Claude Command Center.' }
    return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } })
  }
  if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Método desconhecido' } })
}
process.stdin.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    if (!line) continue
    try { handle(JSON.parse(line)) } catch {}
  }
})
`

interface Pending {
  req: ApprovalRequest
  resolve: (d: { decision: 'allow' | 'deny'; message?: string }) => void
  timer: NodeJS.Timeout
}

/** Resumo legível + regra "sempre permitir" no formato do Claude Code */
/** Comandos que só leem: valem em toda execução só leitura */
const GIT_READ = ['diff', 'log', 'show', 'status', 'branch', 'blame', 'rev-parse', 'ls-files', 'grep', 'merge-base', 'remote -v', 'config --get', 'shortlog', 'describe']

/** Ferramentas de LEITURA do Jira/Confluence: o ccc-jira (mcp-atlassian) e o conector Atlassian da conta claude.ai */
const JIRA_READ = [
  ...[
    'jira_get_issue',
    'jira_search',
    'jira_get_project_issues',
    'jira_get_epic_issues',
    'jira_get_transitions',
    'jira_get_worklog',
    'jira_get_link_types',
    'jira_get_agile_boards',
    'jira_get_board_issues',
    'jira_get_sprints_from_board',
    'jira_get_sprint_issues',
    'jira_search_fields',
    'jira_get_user_profile',
    'jira_batch_get_changelogs',
    'confluence_search',
    'confluence_get_page',
    'confluence_get_page_children',
    'confluence_get_comments',
    'confluence_get_labels'
  ].map((t) => `mcp__ccc-jira__${t}`),
  ...['claude_ai_Atlassian', 'atlassian', 'Atlassian'].flatMap((srv) =>
    [
      'getJiraIssue',
      'searchJiraIssuesUsingJql',
      'listJiraIssueComments',
      'getJiraIssueRemoteIssueLinks',
      'getTransitionsForJiraIssue',
      'getVisibleJiraProjects',
      'getJiraProjectIssueTypesMetadata',
      'lookupJiraAccountId',
      'getConfluencePage',
      'searchConfluenceUsingCql',
      'getConfluenceSpaces',
      'getPagesInConfluenceSpace',
      'getConfluencePageDescendants',
      'getConfluencePageFooterComments',
      'getConfluencePageInlineComments',
      'atlassianUserInfo',
      'getAccessibleAtlassianResources',
      'search',
      'fetch'
    ].map((t) => `mcp__${srv}__${t}`)
  )
]

/**
 * Leitura de links do claude.ai (artefatos e docs) pelos conectores da conta. Só as que leem:
 * publicar, editar e apagar continuam pedindo (ou negadas no só leitura). O nome do servidor
 * muda conforme o conector, então cobre as variações conhecidas.
 */
export const CLAUDE_AI_READ = [
  ...['claude_ai_Claude_Docs', 'claude_ai_Docs', 'Claude_Docs'].flatMap((srv) => ['read', 'query', 'guide'].map((t) => `mcp__${srv}__${t}`)),
  ...['claude_ai_Claude_Artifacts', 'claude_ai_Artifacts', 'claude_ai_claude-artifacts', 'claude-artifacts'].flatMap((srv) =>
    ['read_artifact', 'get_artifact', 'list_files', 'read_file', 'list_artifacts', 'read_comments', 'read_all_comments', 'read_shared_artifact', 'guide'].map(
      (t) => `mcp__${srv}__${t}`
    )
  )
]

export const READONLY_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'LS',
  // "git log" e "git --no-pager log" (o Claude costuma usar o segundo)
  ...GIT_READ.flatMap((c) => [`Bash(git ${c}:*)`, `Bash(git --no-pager ${c}:*)`]),
  ...JIRA_READ,
  ...CLAUDE_AI_READ,
  ...['ls', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'pwd', 'tree', 'file', 'stat'].map((c) => `Bash(${c}:*)`)
]

export function describeTool(toolName: string, input: Record<string, unknown>): { summary: string; rule: string } {
  const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : '')
  if (toolName === 'Bash') {
    const cmd = str('command').trim()
    // Regra pelas duas primeiras palavras do comando (ex: "git status" → Bash(git status:*))
    const words = cmd.split(/\s+/).filter((w) => /^[\w./@:=-]+$/.test(w)).slice(0, 2)
    return { summary: cmd, rule: words.length ? `Bash(${words.join(' ')}:*)` : 'Bash' }
  }
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read'].includes(toolName)) {
    return { summary: str('file_path') || str('notebook_path'), rule: toolName }
  }
  if (toolName === 'WebFetch') {
    let host = ''
    try {
      host = new URL(str('url')).hostname
    } catch {
      /* ignore */
    }
    return { summary: str('url'), rule: host ? `WebFetch(domain:${host})` : 'WebFetch' }
  }
  return { summary: JSON.stringify(input).slice(0, 300), rule: toolName }
}

/** Comando com mais de um comando dentro (;, &&, |, $(…), redirecionamento): regra por prefixo não vale */
const COMPOUND = /[;&|`<>]|\$\(/

/**
 * A regra "sempre permitir" cobre este pedido? Mesmo formato do Claude Code:
 * Bash(git status:*) = começa com "git status" · Bash(npm test) = exatamente · WebFetch(domain:x) · Read · mcp__servidor(__*)
 */
export function ruleMatches(rule: string, toolName: string, input: Record<string, unknown>): boolean {
  const r = rule.trim()
  const m = r.match(/^([\w-]+(?:__[\w-]+)*(?:__\*)?)(?:\((.*)\))?$/)
  if (!m) return false
  const [, tool, arg] = m
  if (tool.endsWith('__*')) return toolName.startsWith(tool.slice(0, -1))
  if (tool.startsWith('mcp__') && !tool.slice(5).includes('__')) return toolName === tool || toolName.startsWith(tool + '__')
  if (tool !== toolName) return false
  if (arg === undefined) return true
  if (toolName === 'Bash') {
    const cmd = String(input.command ?? '').trim()
    if (COMPOUND.test(cmd)) return false
    if (arg.endsWith(':*')) {
      const prefix = arg.slice(0, -2).trim()
      return cmd === prefix || cmd.startsWith(prefix + ' ')
    }
    return cmd === arg.trim()
  }
  if (toolName === 'WebFetch' && arg.startsWith('domain:')) {
    try {
      return new URL(String(input.url ?? '')).hostname === arg.slice(7)
    } catch {
      return false
    }
  }
  return false
}

export class ApprovalServer {
  private server: Server | null = null
  private url = ''
  private token = randomBytes(24).toString('hex')
  private scriptPath = ''
  private pending = new Map<string, Pending>()
  /** runId → projeto (para nome e regras) */
  private runs = new Map<string, { projectId: string; scopeName: string; configPath: string; readOnly?: boolean; demandId?: string }>()
  /** Execuções em que você mandou "permitir tudo até terminar" */
  private runAllowAll = new Set<string>()
  /** Demandas com plano rodando em que você mandou "tudo até terminar": vale para as próximas fases também */
  private demandAllowAll = new Set<string>()

  constructor(
    private hooks: {
      onRequest: (r: ApprovalRequest) => void
      onResolved: (id: string) => void
      /** Regras "sempre permitir" atuais do projeto (o Claude só lê as dele ao começar; estas valem na hora) */
      allowedRules?: (projectId: string) => string[]
      /** A demanda está com o plano por fases rodando? ("tudo até terminar" vale até o plano acabar) */
      planRunning?: (demandId: string) => boolean
      /** "Aprovar tudo" ligado nesta demanda ou no geral? */
      autoApprove?: (demandId: string | undefined) => boolean
      /** Você escolheu "tudo nesta demanda" / "tudo por 2h" num pedido */
      onDemandAll?: (demandId: string) => void
      onAllFor?: (ms: number) => void
    }
  ) {}

  async start(): Promise<void> {
    const dir = join(app.getPath('userData'), 'approval')
    mkdirSync(dir, { recursive: true })
    this.scriptPath = join(dir, 'approval-mcp.cjs')
    writeFileSync(this.scriptPath, MCP_SCRIPT, 'utf-8')

    this.server = createServer((req, res) => {
      if (req.method !== 'POST' || req.headers.authorization !== `Bearer ${this.token}`) {
        res.writeHead(403).end()
        return
      }
      let body = ''
      req.on('data', (d) => {
        body += d
        if (body.length > 1_000_000) req.destroy()
      })
      req.on('end', () => {
        let msg: { run?: string; tool_name?: string; input?: Record<string, unknown> }
        try {
          msg = JSON.parse(body)
        } catch {
          res.writeHead(400).end()
          return
        }
        void this.ask(String(msg.run ?? ''), String(msg.tool_name ?? '?'), msg.input ?? {}).then((d) => {
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(d))
        })
      })
    })
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', () => resolve()))
    const addr = this.server.address()
    this.url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/approve`
  }

  /**
   * Argumentos extras para um `claude -p`: liga a ferramenta de aprovação e aplica o modo do projeto.
   * Chamado pelo RunManager antes de iniciar cada execução do Claude.
   */
  claudeArgs(runId: string, req: RunRequest, cfg: AppConfig): string[] {
    // Só leitura (análise, desenho, conversa, revisão): sem pedir nada; libera os comandos que só leem
    // (git diff/log/show…, grep, ls). Edição e qualquer outro comando ficam negados.
    if (req.readOnly) {
      // GitHub no modo só leitura do app: o servidor inteiro só lê, então libera todo ele
      const gh = cfg.integrations?.github?.enabled && cfg.integrations.github.readOnly ? ['mcp__ccc-github'] : []
      const args = ['--allowedTools', [...READONLY_TOOLS, ...gh, ...(req.extraAllowedTools ?? [])].join(',')]
      // Ferramenta de aprovação em modo silencioso: só responde "pode" para ler artefato/doc do
      // claude.ai (que ignora o --allowedTools); todo o resto que pedir permissão é negado sem perguntar
      if (this.server) args.push(...this.approvalArgs(runId, req, cfg, true))
      return args
    }
    const project = cfg.projects.find((p) => p.id === req.projectId)
    const perms = project ?? cfg.claudeGlobal
    const args: string[] = []
    // Ler um artefato/doc do claude.ai citado no card ou no contexto extra não precisa pedir
    args.push('--allowedTools', [...perms.allowedTools, ...CLAUDE_AI_READ].join(','))
    if (perms.claudeMode === 'edits') args.push('--permission-mode', 'acceptEdits')
    // Liberado: o Claude não pergunta nada (você escolheu isso no projeto)
    if (perms.claudeMode === 'all') {
      args.push('--permission-mode', 'bypassPermissions')
      return args
    }
    if (perms.claudeMode === 'readonly' || !this.server) return args
    args.push(...this.approvalArgs(runId, req, cfg, false))
    return args
  }

  private approvalArgs(runId: string, req: RunRequest, cfg: AppConfig, readOnly: boolean): string[] {
    const project = cfg.projects.find((p) => p.id === req.projectId)
    const configPath = join(app.getPath('userData'), 'approval', `run-${runId}.json`)
    writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: {
          [MCP_NAME]: {
            type: 'stdio',
            command: process.execPath,
            args: [this.scriptPath],
            env: { ELECTRON_RUN_AS_NODE: '1', CCC_APPROVAL_URL: this.url, CCC_APPROVAL_TOKEN: this.token, CCC_RUN_ID: runId }
          }
        }
      }),
      { encoding: 'utf-8', mode: 0o600 }
    )
    const demandId = typeof req.tab === 'string' && req.tab.startsWith('demand:') ? req.tab.slice(7) : undefined
    this.runs.set(runId, { projectId: project?.id ?? '', scopeName: project?.name ?? 'Global', configPath, readOnly, demandId })
    return ['--mcp-config', configPath, '--permission-prompt-tool', TOOL]
  }

  /** Fim da execução: apaga o arquivo temporário e nega o que ficou pendente dela */
  runEnded(runId: string): void {
    const info = this.runs.get(runId)
    if (info) {
      try {
        rmSync(info.configPath, { force: true })
      } catch {
        /* ignore */
      }
      this.runs.delete(runId)
    }
    this.runAllowAll.delete(runId)
    for (const [id, p] of this.pending) if (p.req.runId === runId) this.finish(id, { decision: 'deny', message: 'Execução encerrada.' })
  }

  /** Tira o "tudo até terminar" do plano desta demanda (você pausou ou cancelou o plano) */
  clearDemand(demandId: string): void {
    this.demandAllowAll.delete(demandId)
  }

  /** O "tudo até terminar" vale para o plano desta demanda? */
  demandAllowed(demandId: string): boolean {
    return this.demandAllowAll.has(demandId) && !!this.hooks.planRunning?.(demandId)
  }

  list(): ApprovalRequest[] {
    return [...this.pending.values()].map((p) => p.req)
  }

  get(id: string): ApprovalRequest | undefined {
    return this.pending.get(id)?.req
  }

  private ask(runId: string, toolName: string, input: Record<string, unknown>): Promise<{ decision: 'allow' | 'deny'; message?: string }> {
    const info = this.runs.get(runId)
    // Ler artefato/doc do claude.ai: sempre pode (só lê; o --allowedTools não vale para esses conectores)
    if (isClaudeAiRead(toolName)) return Promise.resolve({ decision: 'allow' })
    // Só leitura: qualquer outra coisa que pediu permissão é negada sem perguntar
    if (info?.readOnly) return Promise.resolve({ decision: 'deny', message: 'Esta execução é só leitura (análise, conversa, revisão): essa ferramenta não está liberada.' })
    // Já liberado: "permitir tudo nesta execução" ou uma regra gravada depois que o Claude começou
    if (this.runAllowAll.has(runId)) return Promise.resolve({ decision: 'allow' })
    // "Tudo até terminar" numa fase do plano vale para as fases seguintes, enquanto o plano estiver rodando
    if (info?.demandId && this.demandAllowAll.has(info.demandId)) {
      if (this.hooks.planRunning?.(info.demandId)) return Promise.resolve({ decision: 'allow' })
      this.demandAllowAll.delete(info.demandId)
    }
    const rules = this.hooks.allowedRules?.(info?.projectId ?? '') ?? []
    if (rules.some((r) => ruleMatches(r, toolName, input))) return Promise.resolve({ decision: 'allow' })
    const risky = isRisky(toolName, input)
    // "Aprovar tudo" (na demanda ou no geral): libera, menos o arriscado (push, apagar, reset), que sempre pergunta
    if (!risky && this.hooks.autoApprove?.(info?.demandId)) return Promise.resolve({ decision: 'allow' })
    const { summary, rule } = describeTool(toolName, input)
    const req: ApprovalRequest = {
      id: randomUUID(),
      runId,
      projectId: info?.projectId ?? '',
      scopeName: info?.scopeName ?? 'Global',
      toolName,
      summary,
      detail: JSON.stringify(input, null, 2).slice(0, 4000),
      rule,
      createdAt: Date.now(),
      demandId: info?.demandId,
      risky
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.finish(req.id, { decision: 'deny', message: 'Sem resposta em 10 minutos.' }), TIMEOUT_MS)
      this.pending.set(req.id, { req, resolve, timer })
      this.hooks.onRequest(req)
    })
  }

  /** Resposta do usuário (app ou Telegram). "always" permite e grava a regra (quem grava é o chamador). */
  respond(id: string, decision: ApprovalDecision): ApprovalRequest | undefined {
    const p = this.pending.get(id)
    if (!p) return undefined
    this.finish(id, decision === 'deny' ? { decision: 'deny' } : { decision: 'allow' })
    if (decision === 'run') {
      this.runAllowAll.add(p.req.runId)
      const dm = this.runs.get(p.req.runId)?.demandId
      if (dm && this.hooks.planRunning?.(dm)) this.demandAllowAll.add(dm)
      // Os outros pedidos da mesma execução (ou do mesmo plano) que estavam esperando também passam
      for (const [other, q] of [...this.pending])
        if (q.req.runId === p.req.runId || (dm && this.runs.get(q.req.runId)?.demandId === dm && this.demandAllowAll.has(dm))) this.finish(other, { decision: 'allow' })
    }
    if (decision === 'demand' || decision === 'all') {
      const dm = this.runs.get(p.req.runId)?.demandId ?? p.req.demandId
      if (decision === 'demand' && dm) this.hooks.onDemandAll?.(dm)
      if (decision === 'all') this.hooks.onAllFor?.(2 * 3600_000)
      // Os pedidos não arriscados que estavam esperando (desta demanda, ou todos) passam junto
      for (const [other, q] of [...this.pending])
        if (!q.req.risky && (decision === 'all' || (dm && (this.runs.get(q.req.runId)?.demandId ?? q.req.demandId) === dm))) this.finish(other, { decision: 'allow' })
    }
    if (decision === 'always') {
      // Pedidos parecidos já na fila passam junto
      for (const [other, q] of [...this.pending]) if (q.req.projectId === p.req.projectId && q.req.rule === p.req.rule) this.finish(other, { decision: 'allow' })
    }
    return p.req
  }

  /** Quanto tempo cada execução ficou parada esperando você aprovar (ms) */
  private waited = new Map<string, number>()
  waitedMs(runId: string): number {
    const v = this.waited.get(runId) ?? 0
    this.waited.delete(runId)
    return v
  }

  private finish(id: string, d: { decision: 'allow' | 'deny'; message?: string }): void {
    const p = this.pending.get(id)
    if (!p) return
    this.waited.set(p.req.runId, (this.waited.get(p.req.runId) ?? 0) + (Date.now() - p.req.createdAt))
    clearTimeout(p.timer)
    this.pending.delete(id)
    p.resolve(d)
    this.hooks.onResolved(id)
  }

  stop(): void {
    for (const id of [...this.pending.keys()]) this.finish(id, { decision: 'deny', message: 'App fechado.' })
    this.server?.close()
  }
}

/** Pedidos que sempre perguntam, mesmo com "aprovar tudo": enviar código, apagar, desfazer o histórico */
export function isRisky(toolName: string, input: Record<string, unknown>): boolean {
  if (toolName !== 'Bash') return false
  const cmd = String(input?.command ?? '')
  return /\bgit\s+(push\b|reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s|branch\s+-D\b|rebase\b|filter-branch\b)|\brm\s+-[a-z]*[rf]|\b(drop|truncate)\s+(table|database)\b|\bsudo\b|\bnpm\s+publish\b|\bmkfs\b|\bdd\s+if=/i.test(cmd)
}
