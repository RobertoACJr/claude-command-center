import { homedir } from 'os'
import { claudeTierArgs } from './limits'
import { createHash, randomUUID } from 'crypto'
import { MCP_NAMES, type AppConfig, type AppLog, type DeployAlert, type OpResult, type WatcherCycle, type WatcherScanItem, type WatcherState } from '../shared/types'
import { alsoProjects, applyShortcuts, findRule, matchProject } from '../shared/vars'
import { GCHAT_OFFICIAL_READ_TOOLS, GCHAT_OFFICIAL_WRITE_TOOLS, gchatSecretEnv } from './mcp'
import { runClaudeCapture, runGeminiCapture } from './proc'
import { costs } from './costs'
import { store } from './store'
import { ensureWatcherPolicy, geminiReadTools, geminiWatcherArgs } from './gemini'

const CYCLE_TIMEOUT_MS = 4 * 60_000
/** Ferramentas embutidas do Claude Code que o Vigia nunca usa (ele só lê o Chat pelo MCP) */
export const BUILTIN_DENY = ['Bash', 'BashOutput', 'KillShell', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'LS', 'WebFetch', 'WebSearch', 'Task', 'Agent', 'TodoWrite', 'PowerShell']
const FIRST_LOOKBACK_MS = 6 * 60 * 60_000
const OVERLAP_MS = 2 * 60_000

/**
 * Modo Vigia: a cada N minutos pede ao Claude Code (claude -p) para LER o Google Chat
 * e listar pedidos de deploy. Regra de segurança garantida por permissão, não só por prompt:
 *   --tools ""                → nenhuma ferramenta embutida (sem Bash, Edit, Write, WebFetch…)
 *   --allowedTools            → só as ferramentas de leitura do MCP do Google Chat
 *   --disallowedTools         → bloqueio explícito das de escrita (deny vence allow)
 *   --permission-mode default → ignora um "bypassPermissions" que esteja nas suas configs
 * O Claude só devolve JSON; quem manda o Telegram é o app.
 *
 * Com o provedor Gemini (poupa os tokens do Claude), a trava vem do próprio Gemini CLI:
 * só o servidor ccc-gchat carregado + política que libera só a leitura (ver gemini.ts).
 */
export class Watcher {
  private timer: NodeJS.Timeout | null = null
  private active = false
  private intervalMin = 0
  private running = false
  private state: WatcherState = { phase: 'off', reason: 'Desligado', nextAt: null, lastResult: null }

  constructor(
    private notify: (s: WatcherState) => void,
    private log: (l: AppLog) => void,
    /** O que fazer com cada pedido novo (Telegram, respostas, regras) */
    private onNewAlert: (a: DeployAlert) => Promise<void>
  ) {}

  getState(): WatcherState {
    return { ...this.state }
  }

  private set(patch: Partial<WatcherState>) {
    this.state = { ...this.state, ...patch }
    this.notify(this.getState())
  }

  /** Chamado a cada mudança de config */
  evaluate(cfg: AppConfig): void {
    const w = cfg.watcher
    const wants = w.enabled || (w.autoWhenOff && cfg.status === 'off' && !w.awayOff)
    const why = w.enabled ? 'Ligado manualmente' : 'Ligado automaticamente (status OFF)'

    const blocked = wants ? blockedReason(cfg) : null

    if (!wants || blocked) {
      if (this.active) this.log({ kind: 'info', text: '[Vigia] desligado' })
      this.active = false
      this.clearTimer()
      this.set({ phase: blocked ? 'blocked' : 'off', reason: blocked ?? 'Desligado', nextAt: null })
      return
    }

    const intervalChanged = this.intervalMin !== w.intervalMin
    this.intervalMin = w.intervalMin
    if (!this.active) {
      this.active = true
      this.log({ kind: 'info', text: `[Vigia] ligado · a cada ${w.intervalMin} min · ${why.toLowerCase()}` })
      this.schedule(2000)
    } else if (intervalChanged && !this.running) {
      this.schedule(w.intervalMin * 60_000)
    }
    if (!this.running) this.set({ phase: 'idle', reason: why })
  }

  /** Uma verificação avulsa com o Vigia desligado (você pediu): roda uma vez e não agenda a próxima */
  private oneShot = false

  /** Verifica agora. Desligado: roda uma vez só (não liga o Vigia). */
  runNow(): OpResult {
    if (this.running) return { ok: false, message: 'Já está verificando; espere terminar.' }
    if (!this.active) {
      const why = blockedReason(store.get())
      if (why) return { ok: false, message: why }
      this.oneShot = true
      this.clearTimer()
      this.timer = setTimeout(() => void this.cycle(), 0)
      return { ok: true, message: 'Verificando o chat uma vez (o Vigia continua desligado).' }
    }
    this.schedule(0)
    return { ok: true, message: 'Verificando agora.' }
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private schedule(ms: number) {
    this.clearTimer()
    this.set({ nextAt: Date.now() + ms })
    this.timer = setTimeout(() => void this.cycle(), ms)
  }

  private async cycle(): Promise<void> {
    const cfg = store.get()
    if (this.running || (!this.active && !this.oneShot)) return
    const manual = !this.active
    this.oneShot = false
    // Limite diário de gastos: pula este ciclo (volta sozinho amanhã ou se você liberar)
    if (!costs.allowsAutomation()) {
      this.latestDone?.(null)
      const g = costs.guard()
      this.set({ lastResult: `${new Date().toLocaleTimeString()} · pausado: limite diário de US$ ${g.limitUsd.toFixed(2)} atingido` })
      if (!manual) this.schedule(cfg.watcher.intervalMin * 60_000)
      return
    }
    this.running = true
    this.set({ phase: 'checking', nextAt: null })
    const startedAt = Date.now()
    let cycleSince = startedAt
    let scanned: WatcherScanItem[] = []
    let denied: string[] = []
    let notes = ''

    try {
      let since = this.forceSince ?? (cfg.watcher.lastCheckAt ? cfg.watcher.lastCheckAt - OVERLAP_MS : startedAt - FIRST_LOOKBACK_MS)
      // Avulsa com o Vigia parado há dias: olha no máximo as últimas 24h
      if (manual && this.forceSince === null) since = Math.max(since, startedAt - 24 * 3600_000)
      const rescan = this.forceSince !== null
      const latest = this.latestMode
      this.forceSince = null
      this.latestMode = false
      cycleSince = since
      const prompt = buildPrompt(cfg, startedAt, since, rescan, latest)
      const provider = cfg.watcher.provider
      let resultText: string
      let costLabel = ''

      if (provider === 'gemini') {
        const policy = ensureWatcherPolicy(cfg)
        if (!policy.ok) throw new Error(policy.message)
        const r = await runGeminiCapture(geminiWatcherArgs(cfg), { cwd: homedir(), stdin: prompt, timeoutMs: CYCLE_TIMEOUT_MS })
        if (r.spawnError || r.timedOut) throw new Error(r.spawnError ?? 'Tempo esgotado (4 min).')
        const envelope = parseLastJson(r.stdout) as { response?: string; error?: { message?: string } | string; stats?: Record<string, any> } | null
        if (!envelope) throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-2).join(' ') || `código ${r.code}`)
        if (envelope.error) {
          const em = typeof envelope.error === 'string' ? envelope.error : (envelope.error.message ?? 'erro')
          throw new Error(`Gemini: ${String(em).slice(0, 300)}`)
        }
        resultText = String(envelope.response ?? '')
        costLabel = ' · Gemini'
        const tk = envelope.stats?.total_tokens ?? envelope.stats?.totalTokens
        costs.record({ source: 'vigia', ai: 'gemini', title: 'Vigia', usd: null, tokens: typeof tk === 'number' ? tk : null })
      } else {
        const { allowed, disallowed } = toolList(cfg)
        // Sem "--tools ''": em versões novas do Claude Code isso pode deixar as ferramentas do MCP de fora.
        // As embutidas (arquivos, terminal, web) ficam negadas uma a uma; do Chat, só as de leitura liberadas.
        const args = [
          '-p',
          '--output-format',
          'json',
          '--permission-mode',
          'default',
          '--allowedTools',
          allowed.join(','),
          '--disallowedTools',
          [...BUILTIN_DENY, ...disallowed].join(','),
          '--max-budget-usd',
          '1'
        ]
        // Economia automática: o Vigia é tarefa leve
        args.push(...claudeTierArgs(cfg.ai, 'light', 'watcher'))
        if (cfg.watcher.model && /^[\w.-]+$/.test(cfg.watcher.model)) args.push('--model', cfg.watcher.model)

        // Ferramentas do MCP carregadas de cara (sem busca de ferramentas) e mais tempo para o servidor do Chat conectar
        const r = await runClaudeCapture(args, {
          cwd: homedir(),
          stdin: prompt,
          timeoutMs: CYCLE_TIMEOUT_MS,
          env: { ENABLE_TOOL_SEARCH: 'false', MCP_TIMEOUT: '60000', ...gchatSecretEnv() }
        })
        if (r.spawnError || r.timedOut) throw new Error(r.spawnError ?? 'Tempo esgotado (4 min).')

        const envelope = parseLastJson(r.stdout) as
          | { result?: string; is_error?: boolean; total_cost_usd?: number; permission_denials?: unknown[] }
          | null
        if (!envelope) throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-2).join(' ') || `código ${r.code}`)
        if (envelope.is_error) throw new Error(`Claude: ${String(envelope.result ?? 'erro').slice(0, 300)}`)
        if (Array.isArray(envelope.permission_denials) && envelope.permission_denials.length) {
          denied = [
            ...new Set(
              (envelope.permission_denials as Array<{ tool_name?: unknown }>).map((x) => String(x?.tool_name ?? '')).filter(Boolean)
            )
          ].slice(0, 20)
          this.log({
            kind: 'tool',
            text: `[Vigia] ${envelope.permission_denials.length} tentativa(s) de ferramenta bloqueada(s) pela regra de só-leitura.`
          })
        }
        resultText = String(envelope.result ?? '')
        costLabel = typeof envelope.total_cost_usd === 'number' ? ` · US$ ${envelope.total_cost_usd.toFixed(4)}` : ''
        costs.record({ source: 'vigia', ai: 'claude', title: 'Vigia', usd: envelope.total_cost_usd ?? null, tokens: null })
      }

      const payload = parseLastJson(resultText) as { requests?: unknown[]; scanned?: unknown[]; notes?: unknown } | null
      if (!payload || !Array.isArray(payload.requests)) throw new Error('Resposta da IA sem o JSON esperado.')
      scanned = normScanned(payload.scanned)
      notes = typeof payload.notes === 'string' ? payload.notes.replace(/\s+/g, ' ').trim().slice(0, 400) : ''
      // A IA não viu o servidor do Chat: confere o estado dele no Claude e anexa (para saber se é login, servidor fora…)
      if (!scanned.length && /(nenhuma ferramenta|não (est[áa]|há) dispon|not available|no tools|sem acesso)/i.test(notes) && provider !== 'gemini') {
        const st = await runClaudeCapture(['mcp', 'get', MCP_NAMES.gchat], { cwd: homedir(), timeoutMs: 30_000, env: gchatSecretEnv() }).catch(() => null)
        const out = st ? (st.stdout + ' ' + st.stderr).replace(/\s+/g, ' ').trim() : ''
        const status = out.match(/Status:\s*([^·]+?)(?:\s{2,}|Type:|Command:|URL:|$)/i)?.[1]?.trim() || out.slice(0, 200)
        if (status) notes += ` · Estado do ${MCP_NAMES.gchat} no Claude: ${status}`
      }

      const seen = new Set(cfg.watcher.seen)
      const fresh: DeployAlert[] = []
      const relisted: DeployAlert[] = []
      const seenIds: string[] = []
      for (const raw of payload.requests) {
        const a = toAlert(raw, cfg)
        if (!a) continue
        seenIds.push(a.messageId)
        // "Pegar o último pedido": vale mesmo que ele já tenha visto (você pediu explicitamente);
        // se já existe aviso pendente da mesma mensagem, não duplica: reavisa esse
        if (latest) {
          const prev = cfg.alerts.find((x) => x.messageId === a.messageId && x.status === 'pending')
          if (prev) {
            relisted.push(prev)
            continue
          }
          fresh.push(a)
          continue
        }
        if (seen.has(a.messageId)) continue
        seen.add(a.messageId)
        fresh.push(a)
      }

      const cost = costLabel
      store.recordWatcherCycle(startedAt, fresh, seenIds)
      this.pushCycle({ at: startedAt, since: cycleSince, ok: true, found: fresh.length, scanned, denied, notes })
      const summary = fresh.length ? `${fresh.length} pedido(s) novo(s)` : 'nenhum pedido novo'
      this.log({ kind: fresh.length ? 'success' : 'info', text: `[Vigia] verificado: ${summary}${cost}` })
      this.set({ lastResult: `${new Date().toLocaleTimeString()} · ${summary}` })

      if (latest) this.latestDone?.(fresh[0] ?? relisted[0] ?? null)
      for (const a of relisted) {
        try {
          await this.onNewAlert(a)
        } catch (err) {
          this.log({ kind: 'error', text: `[Vigia] erro ao tratar pedido: ${(err as Error).message}` })
        }
      }
      for (const a of fresh) {
        try {
          await this.onNewAlert(a)
        } catch (err) {
          this.log({ kind: 'error', text: `[Vigia] erro ao tratar pedido: ${(err as Error).message}` })
        }
      }
    } catch (err) {
      const msg = (err as Error).message
      this.log({ kind: 'error', text: `[Vigia] falha: ${msg}` })
      this.pushCycle({ at: startedAt, since: cycleSince, ok: false, error: msg.slice(0, 300), found: 0, scanned, denied, notes })
      this.latestDone?.(null)
      this.set({ lastResult: `${new Date().toLocaleTimeString()} · falha: ${msg.slice(0, 120)}` })
    } finally {
      this.running = false
      if (this.active) {
        this.set({ phase: 'idle' })
        this.schedule(store.get().watcher.intervalMin * 60_000)
      } else if (manual) {
        // Verificação avulsa: volta ao estado de desligado, sem próxima agendada
        this.set({ phase: 'off', nextAt: null })
      }
    }
  }

  stop(): void {
    this.active = false
    this.clearTimer()
  }

  /** Próxima verificação olha a partir daqui (null = desde a última) */
  private forceSince: number | null = null
  /** Próxima verificação: só o pedido mais recente (você pediu "pegar o último") */
  private latestMode = false
  private latestDone: ((a: DeployAlert | null) => void) | null = null

  /**
   * Pega o pedido mais recente agora, sem esperar o intervalo e mesmo que ele já tenha sido visto:
   * lê as últimas mensagens (24h) e trata o último pedido como novo (Telegram, regras, "aprovar e rodar").
   */
  async latest(): Promise<OpResult & { alert?: DeployAlert | null }> {
    if (this.running) return { ok: false, message: 'O Vigia está verificando agora; espere terminar e tente de novo.' }
    if (!this.active) {
      const why = blockedReason(store.get())
      if (why) return { ok: false, message: why }
    }
    this.forceSince = Date.now() - 24 * 3600_000
    this.latestMode = true
    const found = await new Promise<DeployAlert | null>((resolve) => {
      const t = setTimeout(() => {
        this.latestDone = null
        resolve(null)
      }, 5 * 60_000)
      this.latestDone = (a) => {
        clearTimeout(t)
        this.latestDone = null
        resolve(a)
      }
      this.runNow()
    })
    if (!found) return { ok: false, message: 'Não achei pedido nas últimas 24h (veja "O que ele leu" em Configurações → Vigia).' }
    return { ok: true, message: `Último pedido: ${found.requester || '?'} · ${found.summary}`, alert: found }
  }
  private cyclesList: WatcherCycle[] = []

  private pushCycle(c: WatcherCycle): void {
    this.cyclesList = [c, ...this.cyclesList].slice(0, 15)
  }

  cycles(): WatcherCycle[] {
    return this.cyclesList
  }

  /** Olha de novo as últimas N horas (mensagem que passou batido); o que já virou aviso não repete */
  async rescan(hours: number): Promise<OpResult> {
    if (this.running) return { ok: false, message: 'O Vigia já está verificando; espere terminar.' }
    const h = Math.max(1, Math.min(72, Math.round(hours) || 6))
    this.forceSince = Date.now() - h * 3600_000
    const r = this.runNow()
    if (!r.ok) {
      this.forceSince = null
      return r
    }
    return { ok: true, message: `Verificando de novo as últimas ${h}h…` }
  }
}

/** "scanned" da resposta da IA → lista curta e segura */
export function normScanned(v: unknown): WatcherScanItem[] {
  if (!Array.isArray(v)) return []
  const s = (x: unknown, n: number) => (typeof x === 'string' ? x : x == null ? '' : String(x)).replace(/\s+/g, ' ').trim().slice(0, n)
  return v
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .slice(0, 60)
    .map((x) => ({ space: s(x.space, 80), from: s(x.from ?? x.requester, 60), time: s(x.time ?? x.messageTime, 40), text: s(x.text ?? x.summary, 200), verdict: s(x.verdict ?? x.reason, 120) }))
    .filter((x) => x.text || x.from)
}

function toolList(cfg: AppConfig): { allowed: string[]; disallowed: string[] } {
  const prefix = `mcp__${MCP_NAMES.gchat}__`
  // As de leitura que você liberou (nomes que o servidor usa e o app não conhecia)
  const extra = (cfg.watcher.extraReadTools ?? []).map((t) => (t.startsWith('mcp__') ? t : prefix + t)).filter((t) => t.startsWith(prefix))
  if (cfg.integrations.gchat.mode === 'official') {
    return {
      allowed: [...new Set([...GCHAT_OFFICIAL_READ_TOOLS.map((t) => prefix + t), ...extra])],
      disallowed: GCHAT_OFFICIAL_WRITE_TOOLS.map((t) => prefix + t)
    }
  }
  const allowed = cfg.integrations.gchat.readTools
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => /^[\w.-]+$/.test(t))
    .map((t) => (t.startsWith('mcp__') ? t : prefix + t))
    // Nunca liberar o servidor inteiro nem ferramentas embutidas
    .filter((t) => t.startsWith(prefix) && t.length > prefix.length)
  return { allowed: [...new Set([...allowed, ...extra])], disallowed: [] }
}

function projectAliases(cfg: AppConfig): string {
  return cfg.projects
    .map((p) => [p.name, p.vars.find((v) => v.key === 'apelidos')?.value.trim()] as const)
    .filter(([, a]) => a)
    .map(([n, a]) => `${n} = ${a}`)
    .join('; ')
}

function shortcutLines(cfg: AppConfig): string {
  return (cfg.watcher.shortcuts ?? [])
    .map((s) => {
      const p = cfg.projects.find((x) => x.id === s.projectId)
      const parts = [p ? `projeto ${p.name}` : '', s.environment ? `ambiente ${s.environment}` : ''].filter(Boolean)
      return parts.length ? `"${s.phrase}" = ${parts.join(', ')}` : ''
    })
    .filter(Boolean)
    .join('; ')
}

/** Por que não dá para ler o chat agora (null = pode) */
export function blockedReason(cfg: AppConfig): string | null {
  if (!cfg.integrations.gchat.enabled) return 'Configure o Google Chat em Configurações → Integrações.'
  if (cfg.integrations.gchat.mode === 'custom' && toolList(cfg).allowed.length === 0) return 'Modo personalizado: informe as ferramentas de leitura permitidas.'
  if (cfg.watcher.provider === 'gemini' && geminiReadTools(cfg).length === 0) return 'Gemini: informe as ferramentas de leitura do Google Chat.'
  return null
}

export function buildPrompt(cfg: AppConfig, now: number, sinceArg?: number, rescan = false, latest = false): string {
  const since = sinceArg ?? (cfg.watcher.lastCheckAt ? cfg.watcher.lastCheckAt - OVERLAP_MS : now - FIRST_LOOKBACK_MS)
  const sinceIso = new Date(since).toISOString()
  // Olhar de novo: não manda ignorar as já vistas (o app filtra o que já virou aviso)
  const recentSeen = rescan ? [] : cfg.watcher.seen.slice(-80)
  const projectNames = cfg.projects.map((p) => p.name).join(', ')
  return [
    'Você é um vigia somente-leitura do Google Chat.',
    `Use APENAS as ferramentas de leitura do servidor MCP "${MCP_NAMES.gchat}". NUNCA envie mensagens, nunca marque nada como lido, nunca altere configurações, nunca altere código.`,
    '',
    `Procure mensagens enviadas a partir de ${sinceIso} (UTC) que peçam deploy, subida de card/branch/versão para algum ambiente (dev, qa, homolog, staging, produção…) ou atualização de ambiente.`,
    cfg.watcher.focus.trim() ? `Foque nestes espaços/pessoas: ${cfg.watcher.focus.trim()}` : '',
    recentSeen.length ? `Ignore mensagens com estes IDs (já tratadas): ${recentSeen.join(', ')}` : '',
    '',
    projectNames ? `Projetos/repos que eu conheço (use o nome exato se o pedido citar um deles): ${projectNames}` : '',
    projectAliases(cfg) ? `Apelidos dos projetos: ${projectAliases(cfg)}` : '',
    shortcutLines(cfg) ? `Atalhos que o time usa (quando aparecerem, preencha projeto e ambiente assim e não liste como faltando): ${shortcutLines(cfg)}` : '',
    cfg.watcher.cardBranch?.trim()
      ? 'Se o pedido citar só o card (ex: MAS-123), a branch sai do card: não liste "branch" como faltando.'
      : '',
    '',
    'Para cada pedido, faça um resumo de uma frase (o que, onde, para quando) e liste o que ficou faltando para executar',
    '(ex: "ambiente não informado", "não diz qual card", "não diz qual projeto"). Urgência: "alta" se pedirem pressa/urgente/agora, "baixa" se disserem sem pressa, senão "normal".',
    'Para dar para responder depois, informe o identificador do espaço (ex: spaces/AAAA) e da thread, se houver.',
    cfg.watcher.questions
      ? [
          '',
          `Procure também mensagens que me façam uma PERGUNTA ou me mencionem${cfg.watcher.myName.trim() ? ` (me chamam de: ${cfg.watcher.myName.trim()})` : ''} e que ainda estejam sem resposta minha.`,
          'Para essas use "kind":"pergunta", resuma em "summary" o que querem e escreva em "draft" um rascunho curto de resposta em português, informal e educado,',
          'sem prometer prazos e sem inventar informação (se não der para saber, diga que vou verificar e já retorno). Pedidos de deploy usam "kind":"deploy".'
        ].join('\n')
      : '',
    '',
    latest
      ? 'ATENÇÃO: o dev pediu SÓ O PEDIDO MAIS RECENTE. Leia as mensagens mais novas primeiro e devolva em "requests" no máximo 1 item: o pedido de deploy (ou pergunta) mais recente, mesmo que já tenha sido visto antes.'
      : '',
    'Leia também as conversas diretas (DMs) e os grupos, não só os espaços. Se não conseguir listar ou ler alguma conversa, diga em "notes".',
    cfg.integrations.gchat.mode === 'official'
      ? [
          'Como ler com o servidor oficial do Google Chat:',
          '1) Comece por search_messages SEM texto e SEM espaço (só o período, se a ferramenta aceitar): ela traz as mensagens recentes de TODAS as conversas, inclusive DMs e grupos. Percorra as páginas (nextPageToken) até passar do começo do período.',
          '2) ATENÇÃO: search_conversations sem "participants" só lista espaços nomeados e NUNCA traz DMs nem grupos. Para achar a DM com alguém, chame search_conversations com participants=[e-mail da pessoa].',
          '3) Para ler uma conversa em ordem, use list_messages com o id (spaces/…) e startTime do período.',
          '4) Se a busca geral vier vazia, não conclua que não há nada: tente de novo sem filtro de data e filtre você mesmo pelo horário.'
        ].join('\n')
      : '',
    (cfg.watcher.dmPeople ?? []).length
      ? `Confira SEMPRE as DMs com estas pessoas (search_conversations com participants=[e-mail], depois list_messages): ${cfg.watcher.dmPeople.join(', ')}`
      : '',
    'Em "scanned" liste TODAS as mensagens que você leu nesse período (até 40, as mais recentes), inclusive as que ignorou, com o veredito curto',
    '(ex: "pedido", "pergunta", "ignorada: conversa sem pedido", "ignorada: já respondida", "ignorada: fora do foco"). Isso serve para o dev conferir o que você viu.',
    'Responda SOMENTE com um JSON neste formato, sem texto antes ou depois e sem bloco de código:',
    '{"notes":"uma frase: o que você conseguiu ler e o que não conseguiu (ex: ferramenta negada, sem acesso às conversas diretas)","scanned":[{"space":"nome do espaço","from":"quem","time":"data/hora","text":"começo da mensagem (até 150 caracteres)","verdict":"pedido|pergunta|ignorada: motivo"}],"requests":[{"kind":"deploy|pergunta","draft":"rascunho de resposta (só perguntas) ou vazio","messageId":"identificador único da mensagem","requester":"quem pediu","card":"card/ticket (ex: PROJ-123) ou vazio","branch":"branch ou vazio","environment":"ambiente ou vazio","project":"projeto/repo citado ou vazio (se pedirem front e back, ou os dois, escreva isso aqui junto, ex: hub front e back)","summary":"resumo de uma frase","missing":["o que faltou"],"urgency":"baixa|normal|alta","space":"nome do espaço/conversa","spaceId":"spaces/…","threadId":"spaces/…/threads/… ou vazio","link":"link da mensagem ou vazio","messageTime":"data/hora da mensagem"}]}',
    'Se não houver pedidos, responda {"scanned":[…],"requests":[]}.'
  ]
    .filter((l) => l !== '')
    .join('\n')
}

/** Acha o último objeto JSON válido num texto (tolerante a texto/```json ao redor) */
export function parseLastJson(text: string): unknown {
  const trimmed = text.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    /* continua */
  }
  // Linhas JSON (o envelope --output-format json vem numa linha)
  const lines = trimmed.split('\n').reverse()
  for (const l of lines) {
    const s = l.trim()
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        return JSON.parse(s)
      } catch {
        /* continua */
      }
    }
  }
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1))
    } catch {
      /* nada */
    }
  }
  return null
}

export function toAlert(raw: unknown, cfg: AppConfig): DeployAlert | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const s = (k: string, max = 300) => (typeof r[k] === 'string' ? (r[k] as string).trim().slice(0, max) : '')
  const requester = s('requester', 120)
  const card = s('card', 120)
  const branch = s('branch', 200)
  const environment = s('environment', 80)
  const summary = s('summary', 500)
  if (!summary && !card && !branch) return null
  const messageId =
    s('messageId', 300) ||
    'h:' + createHash('sha1').update([requester, card, branch, environment, summary].join('|')).digest('hex').slice(0, 16)
  const projectHint = s('project', 120)
  const project = matchProject(projectHint, cfg.projects)
  const urgency = s('urgency', 10).toLowerCase()
  const kind = s('kind', 20).toLowerCase() === 'pergunta' ? 'pergunta' : 'deploy'
  const alert: DeployAlert = {
    id: randomUUID(),
    kind,
    draft: kind === 'pergunta' ? s('draft', 1500) : '',
    important: isImportant(cfg.watcher.important, requester, s('space', 120)),
    createdAt: Date.now(),
    messageId,
    missing: Array.isArray(r.missing)
      ? (r.missing as unknown[]).filter((m): m is string => typeof m === 'string' && !!m.trim()).map((m) => m.trim().slice(0, 120)).slice(0, 5)
      : [],
    urgency: urgency === 'alta' || urgency === 'baixa' ? urgency : 'normal',
    projectHint,
    projectId: project?.id ?? '',
    // Só identificadores (sem espaços); servidores diferentes usam formatos diferentes
    spaceId: /^[\w/.:@-]+$/.test(s('spaceId', 200)) ? s('spaceId', 200) : '',
    threadId: /^[\w/.:@-]+$/.test(s('threadId', 200)) ? s('threadId', 200) : '',
    ruleId: '',
    telegramMessageId: null,
    history: [],
    requester,
    card,
    branch,
    environment,
    summary,
    space: s('space', 120),
    link: /^https:\/\//.test(s('link', 500)) ? s('link', 500) : '',
    messageTime: s('messageTime', 60),
    status: 'pending',
    telegram: 'off'
  }
  // Atalhos do time ("beta hub" = projeto + ambiente) e branch deduzida do card
  if (kind === 'deploy') {
    Object.assign(alert, applyShortcuts(alert, cfg.watcher.shortcuts ?? [], cfg.projects, cfg.watcher.cardBranch ?? '{{card}}'))
    // "front e back": roda também nos projetos vinculados
    const also = alsoProjects(alert, cfg.projects)
    if (also.length) alert.alsoProjectIds = also
  }
  // Perguntas não passam pelas regras de deploy
  alert.ruleId = kind === 'deploy' ? findRule(alert, cfg.rules)?.id ?? '' : ''
  return alert
}

const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/** Quem escreveu (ou o espaço) está na lista de importantes? (sem acento e sem maiúsculas; "ana" não casa com "mariana") */
export function isImportant(list: string, requester: string, space: string): boolean {
  const names = list
    .split(/[,;\n]/)
    .map(fold)
    .filter((x) => x.length >= 2)
  if (!names.length) return false
  const hay = [fold(requester), fold(space)].filter(Boolean)
  return names.some((n) => hay.some((h) => h === n || new RegExp(`(^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(h)))
}
