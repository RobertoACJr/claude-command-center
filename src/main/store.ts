import { findRule } from '../shared/vars'
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'fs'
import { join } from 'path'
import { AI_ACTIONS } from '../shared/types'
import type {
  AccountProfile,
  ActionModel,
  AiAction,
  NotificationKind,
  NotifyPref,
  ClaudeEffort,
  ClaudeModel,
  WorkProfile,
  ClaudePerms,
  AlertStatus,
  AppConfig,
  AutomationRule,
  ReplyTemplate,
  DeployAlert,
  IntegrationId,
  Project,
  Script,
  SettingsPatch,
  UiState
} from '../shared/types'

function defaults(): AppConfig {
  return {
    version: 1,
    status: 'on',
    statusSince: Date.now(),
    nearbySince: 0,
    general: {
      nearby: { deviceId: '', deviceLabel: '', volume: 0.8, repeatSec: 60, voice: true, autoApprove: false, telegram: true },
      closeToTray: true,
      openAtLogin: false,
      trayHintShown: false,
      desktopNotifications: true,
      notifyScriptDone: true,
      idlePauseMin: 15,
      staleDays: 3,
      editor: '',
      editorCommand: '',
      notify: defaultNotify()
    },
    projects: [],
    scripts: [],
    ui: { consoleExpanded: false, consoleMode: 'terminal', ais: { claude: true, gemini: true, codex: true }, shortHistory: true, histV: 2 },
    integrations: {
      github: { enabled: false, readOnly: true },
      jira: { enabled: false, url: '', email: '', projectField: 'Projeto' },
      gchat: { enabled: false, mode: 'official', clientId: '', callbackPort: 8765, readTools: '', sendTool: '' },
      lastApplied: {}
    },
    telegram: {
      chatId: '',
      interactive: true,
      forwardNotifications: true,
      transcribeCommand: '',
      weeklyReport: false,
      dayEndAt: '',
      call: { enabled: false, user: '', lang: 'pt-BR-Standard-A', onUrgent: true, onImportant: true, onlyAway: true }
    },
    watcher: {
      enabled: false,
      autoWhenOff: true,
      intervalMin: 3,
      focus: '',
      model: '',
      provider: 'claude',
      lastCheckAt: null,
      seen: [],
      questions: false,
      myName: '',
      important: '',
      extraReadTools: [],
      shortcuts: [],
      cardBranch: '{{card}}',
      dmPeople: []
    },
    alerts: [],
    ai: {
      geminiCommand: 'gemini',
      codexCommand: 'codex',
      claudeModel: '',
      claudeEffort: '',
      economy: false,
      lightModel: 'sonnet',
      lightEffort: 'low',
      sessionCapPct: 90,
      paceWarnPct: 80,
      statusLine: false,
      actionModels: {},
      dictation: { enabled: true, engine: 'local', command: 'whisper-cli -m ~/whisper/ggml-base.bin -l {idioma} -nt -f {arquivo}', language: 'pt' }
    },
    claudeGlobal: { claudeMode: 'ask', allowedTools: [] },
    replies: [
      {
        id: 'recebido',
        name: 'Recebido',
        text: 'Oi {{solicitante}}! Recebi o pedido de {{card}} em {{ambiente}}. Assim que eu subir, aviso aqui. 👍',
        autoOnDetect: false
      },
      {
        id: 'feito',
        name: 'Feito',
        text: '{{card}} já está em {{ambiente}}, {{solicitante}}. ✅',
        autoOnDetect: false
      }
    ],
    rules: [],
    profiles: [],
    accounts: [],
    queue: { onlyAway: true, paused: false, useWorktree: true },
    costs: { dailyLimitUsd: 0 },
    sync: { enabled: false, repoUrl: '' }
  }
}

/** Nome de ferramenta que só lê (list/get/search/read/find/fetch/describe…): o único tipo que dá para liberar no Vigia */
export function isReadToolName(name: string): boolean {
  const t = name.replace(/^mcp__[^_]+(?:_[^_]+)*__/, '').toLowerCase()
  return /^[\w.-]{2,80}$/.test(t) && /^(list|get|search|read|find|fetch|describe|query|lookup|show)/.test(t) && !/(send|write|create|update|delete|remove|mark|set|post|edit|react|patch|add|modify|move)/.test(t)
}

export function configFilePath(): string {
  return join(app.getPath('userData'), 'config.json')
}

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d)
const NOTIFY_KINDS: NotificationKind[] = ['pedido', 'permissao', 'projeto', 'script', 'atualizacao', 'vigia', 'remote', 'demanda', 'fila', 'custos', 'sistema']
/** Padrão: o que já ia para o Telegram no Ausente continua indo; demanda e fila passam a ir também */
export function defaultNotify(): Record<NotificationKind, NotifyPref> {
  const away = new Set<NotificationKind>(['projeto', 'script', 'atualizacao', 'vigia', 'demanda', 'fila', 'custos'])
  return Object.fromEntries(NOTIFY_KINDS.map((k) => [k, { desktop: true, telegram: away.has(k) ? 'ausente' : 'nunca' }])) as Record<NotificationKind, NotifyPref>
}
function normNotify(raw: unknown): Record<NotificationKind, NotifyPref> {
  const d = defaultNotify()
  const r = raw && typeof raw === 'object' ? (raw as Record<string, Partial<NotifyPref>>) : {}
  for (const k of NOTIFY_KINDS) {
    const v = r[k]
    if (!v) continue
    d[k] = {
      desktop: typeof v.desktop === 'boolean' ? v.desktop : d[k].desktop,
      telegram: v.telegram === 'nunca' || v.telegram === 'ausente' || v.telegram === 'sempre' ? v.telegram : d[k].telegram
    }
  }
  return d
}
const MODELS: ClaudeModel[] = ['', 'opus', 'sonnet', 'haiku', 'fable']
const EFFORTS: ClaudeEffort[] = ['', 'low', 'medium', 'high', 'xhigh', 'max']

function normActionModels(v: unknown): Partial<Record<AiAction, ActionModel>> {
  const out: Partial<Record<AiAction, ActionModel>> = {}
  if (!v || typeof v !== 'object') return out
  for (const [k] of AI_ACTIONS) {
    const x = (v as Record<string, { model?: unknown; effort?: unknown }>)[k]
    if (!x || typeof x !== 'object') continue
    const m = { model: oneOf(x.model, MODELS, ''), effort: oneOf(x.effort, EFFORTS, '') }
    if (m.model || m.effort) out[k] = m
  }
  return out
}
function oneOf<T extends string>(v: unknown, list: T[], d: T): T {
  return list.includes(v as T) ? (v as T) : d
}
/** Porcentagem inteira entre min e 100 */
function pctOr(v: unknown, d: number, min: number): number {
  const n = Number(v)
  return Number.isFinite(n) && v !== null && v !== '' ? Math.max(min, Math.min(100, Math.round(n))) : d
}
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const num = (v: unknown, d: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d

function normalize(raw: unknown): AppConfig {
  const d = defaults()
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppConfig>
  const gi = r.integrations?.github
  const ji = r.integrations?.jira
  const ci = r.integrations?.gchat
  const w = r.watcher
  return {
    version: 1,
    status: r.status === 'off' ? 'off' : 'on',
    statusSince: typeof r.statusSince === 'number' ? r.statusSince : Date.now(),
    nearbySince: r.status !== 'off' && typeof r.nearbySince === 'number' ? r.nearbySince : 0,
    general: {
      closeToTray: bool(r.general?.closeToTray, true),
      openAtLogin: bool(r.general?.openAtLogin, false),
      trayHintShown: bool(r.general?.trayHintShown, false),
      displaysOffOnAway: bool(r.general?.displaysOffOnAway, false),
      worklogFollowBranch: bool(r.general?.worklogFollowBranch, false),
      nearby: {
        deviceId: typeof r.general?.nearby?.deviceId === 'string' ? r.general.nearby.deviceId : '',
        deviceLabel: typeof r.general?.nearby?.deviceLabel === 'string' ? r.general.nearby.deviceLabel : '',
        volume: typeof r.general?.nearby?.volume === 'number' ? Math.max(0.05, Math.min(1, r.general.nearby.volume)) : 0.8,
        repeatSec: typeof r.general?.nearby?.repeatSec === 'number' ? Math.max(20, Math.min(600, Math.round(r.general.nearby.repeatSec))) : 60,
        voice: bool(r.general?.nearby?.voice, true),
        autoApprove: bool(r.general?.nearby?.autoApprove, false),
        telegram: bool(r.general?.nearby?.telegram, true)
      },
      approveAllUntil: typeof r.general?.approveAllUntil === 'number' && r.general.approveAllUntil > Date.now() ? r.general.approveAllUntil : 0,
      lockOnDisplaysOff: bool(r.general?.lockOnDisplaysOff, false),
      miniBounds:
        r.general?.miniBounds && ['x', 'y', 'width', 'height'].every((k) => typeof (r.general!.miniBounds as Record<string, unknown>)[k] === 'number')
          ? r.general.miniBounds
          : undefined,
      desktopNotifications: bool(r.general?.desktopNotifications, true),
      notifyScriptDone: bool(r.general?.notifyScriptDone, true),
      idlePauseMin: num(r.general?.idlePauseMin, 15, 0, 240),
      editor: str(r.general?.editor).trim(),
      editorCommand: str(r.general?.editorCommand).trim(),
      notify: normNotify(r.general?.notify),
      staleDays: num(r.general?.staleDays, 3, 0, 60)
    },
    projects: Array.isArray(r.projects) ? (r.projects as Project[]).filter((p) => p && p.id).map(normProject) : [],
    scripts: Array.isArray(r.scripts) ? (r.scripts as Script[]).filter((s) => s && s.id).map(normScript) : [],
    ui: {
      consoleExpanded: Boolean(r.ui?.consoleExpanded),
      consoleMode: ['claude', 'gemini', 'codex'].includes(r.ui?.consoleMode as string) ? r.ui!.consoleMode : 'terminal',
      ais: {
        claude: r.ui?.ais?.claude !== false,
        gemini: r.ui?.ais?.gemini !== false,
        codex: r.ui?.ais?.codex !== false
      },
      // Curto passou a ser o padrão (v2): quem vinha do padrão antigo ganha o curto uma vez
      shortHistory: r.ui?.histV === 2 ? bool(r.ui?.shortHistory, true) : true,
      histV: 2
    },
    integrations: {
      github: { enabled: bool(gi?.enabled, false), readOnly: bool(gi?.readOnly, true) },
      jira: { enabled: bool(ji?.enabled, false), url: str(ji?.url).trim(), email: str(ji?.email).trim(), projectField: typeof ji?.projectField === 'string' ? ji.projectField.trim().slice(0, 80) : 'Projeto' },
      gchat: {
        enabled: bool(ci?.enabled, false),
        mode: ci?.mode === 'custom' ? 'custom' : 'official',
        clientId: str(ci?.clientId).trim(),
        callbackPort: num(ci?.callbackPort, 8765, 1024, 65535),
        readTools: str(ci?.readTools),
        sendTool: str(ci?.sendTool).trim()
      },
      lastApplied: r.integrations?.lastApplied && typeof r.integrations.lastApplied === 'object'
        ? r.integrations.lastApplied
        : {}
    },
    telegram: {
      transcribeCommand: str(r.telegram?.transcribeCommand).trim(),
      chatId: str(r.telegram?.chatId).trim(),
      interactive: bool(r.telegram?.interactive, true),
      forwardNotifications: bool(r.telegram?.forwardNotifications, true),
      weeklyReport: bool(r.telegram?.weeklyReport, false),
      dayEndAt: /^([01]\d|2[0-3]):[0-5]\d$/.test(str(r.telegram?.dayEndAt).trim()) ? str(r.telegram?.dayEndAt).trim() : '',
      call: {
        enabled: bool(r.telegram?.call?.enabled, false),
        user: str(r.telegram?.call?.user).trim().slice(0, 60),
        lang: /^[a-z]{2}-[A-Z]{2}-[\w-]+$/.test(str(r.telegram?.call?.lang)) ? str(r.telegram?.call?.lang) : 'pt-BR-Standard-A',
        onUrgent: bool(r.telegram?.call?.onUrgent, true),
        onImportant: bool(r.telegram?.call?.onImportant, true),
        onlyAway: bool(r.telegram?.call?.onlyAway, true)
      }
    },
    watcher: {
      enabled: bool(w?.enabled, d.watcher.enabled),
      autoWhenOff: bool(w?.autoWhenOff, d.watcher.autoWhenOff),
      awayOff: w?.awayOff === true,
      dmPeople: Array.isArray(w?.dmPeople)
        ? (w.dmPeople as unknown[]).filter((x): x is string => typeof x === 'string' && /^[^\s@]+@[^\s@]+$/.test(x.trim())).map((x) => x.trim().toLowerCase()).slice(0, 30)
        : [],
      intervalMin: num(w?.intervalMin, 3, 1, 120),
      focus: str(w?.focus),
      model: str(w?.model).trim(),
      provider: w?.provider === 'gemini' ? 'gemini' : 'claude',
      lastCheckAt: typeof w?.lastCheckAt === 'number' ? w.lastCheckAt : null,
      seen: Array.isArray(w?.seen) ? w.seen.filter((x) => typeof x === 'string').slice(-500) : [],
      questions: bool(w?.questions, false),
      myName: str(w?.myName).trim().slice(0, 120),
      important: str(w?.important).trim().slice(0, 500),
      extraReadTools: Array.isArray(w?.extraReadTools) ? w.extraReadTools.filter((x: unknown) => typeof x === 'string' && isReadToolName(x)).slice(0, 30) : [],
      shortcuts: Array.isArray(w?.shortcuts)
        ? (w.shortcuts as unknown[])
            .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
            .map((x) => ({
              id: str(x.id) || Math.random().toString(36).slice(2, 10),
              phrase: str(x.phrase).trim().slice(0, 80),
              projectId: str(x.projectId).trim(),
              environment: str(x.environment).trim().slice(0, 80)
            }))
            .filter((x) => x.phrase)
            .slice(0, 50)
        : [],
      cardBranch: typeof w?.cardBranch === 'string' ? w.cardBranch.trim().slice(0, 120) : '{{card}}'
    },
    alerts: Array.isArray(r.alerts) ? (r.alerts as DeployAlert[]).filter((a) => a && a.id).map(normAlert).slice(-200) : [],
    ai: {
      geminiCommand: str(r.ai?.geminiCommand, 'gemini').trim() || 'gemini',
      codexCommand: str(r.ai?.codexCommand, 'codex').trim() || 'codex',
      claudeModel: oneOf(r.ai?.claudeModel, MODELS, ''),
      claudeEffort: oneOf(r.ai?.claudeEffort, EFFORTS, ''),
      economy: r.ai?.economy === true,
      lightModel: oneOf(r.ai?.lightModel, MODELS, 'sonnet'),
      lightEffort: oneOf(r.ai?.lightEffort, EFFORTS, 'low'),
      sessionCapPct: pctOr(r.ai?.sessionCapPct, 90, 10),
      paceWarnPct: pctOr(r.ai?.paceWarnPct, 80, 0),
      statusLine: r.ai?.statusLine === true,
      actionModels: normActionModels(r.ai?.actionModels),
      dictation: {
        enabled: r.ai?.dictation?.enabled !== false,
        engine: r.ai?.dictation?.engine === 'openai' ? 'openai' : 'local',
        command: typeof r.ai?.dictation?.command === 'string' && r.ai.dictation.command.trim() ? r.ai.dictation.command.trim().slice(0, 500) : 'whisper-cli -m ~/whisper/ggml-base.bin -l {idioma} -nt -f {arquivo}',
        language: typeof r.ai?.dictation?.language === 'string' && /^[a-z]{2}$/.test(r.ai.dictation.language) ? r.ai.dictation.language : 'pt'
      }
    },
    claudeGlobal: normPerms(r.claudeGlobal),
    replies: Array.isArray(r.replies) ? (r.replies as ReplyTemplate[]).filter((x) => x && x.id).map(normReply) : d.replies,
    rules: Array.isArray(r.rules) ? (r.rules as AutomationRule[]).filter((x) => x && x.id).map(normRule) : [],
    accounts: Array.isArray(r.accounts)
      ? (r.accounts as AccountProfile[])
          .filter((x) => x && typeof x.id === 'string' && x.id)
          .map((x) => ({ id: x.id, name: str(x.name).trim() || 'Conta', claudeDir: str(x.claudeDir).trim(), codexDir: str(x.codexDir).trim() }))
          .slice(0, 10)
      : [],
    profiles: Array.isArray(r.profiles)
      ? (r.profiles as WorkProfile[])
          .filter((x) => x && typeof x.id === 'string' && x.id)
          .map((x) => ({
            id: x.id,
            name: str(x.name).trim() || 'Perfil',
            projectIds: Array.isArray(x.projectIds) ? x.projectIds.filter((y) => typeof y === 'string').slice(0, 20) : [],
            withLinked: bool(x.withLinked, true)
          }))
          .slice(0, 20)
      : [],
    queue: { onlyAway: bool(r.queue?.onlyAway, true), paused: bool(r.queue?.paused, false), useWorktree: bool(r.queue?.useWorktree, true) },
    costs: { dailyLimitUsd: num(r.costs?.dailyLimitUsd, 0, 0, 10_000) },
    sync: { enabled: bool(r.sync?.enabled, false), repoUrl: str(r.sync?.repoUrl).trim() }
  }
}

function normAlert(a: DeployAlert): DeployAlert {
  return {
    ...a,
    missing: Array.isArray(a.missing) ? a.missing.filter((m) => typeof m === 'string') : [],
    urgency: a.urgency === 'alta' || a.urgency === 'baixa' ? a.urgency : 'normal',
    projectHint: str(a.projectHint),
    projectId: str(a.projectId),
    spaceId: str(a.spaceId),
    threadId: str(a.threadId),
    ruleId: str(a.ruleId),
    telegramMessageId: typeof a.telegramMessageId === 'number' ? a.telegramMessageId : null,
    history: Array.isArray(a.history) ? a.history.filter((h) => typeof h === 'string').slice(-30) : [],
    kind: a.kind === 'pergunta' ? 'pergunta' : 'deploy',
    draft: str(a.draft),
    important: a.important === true
  }
}

function normReply(x: ReplyTemplate): ReplyTemplate {
  return { id: x.id, name: str(x.name), text: str(x.text), autoOnDetect: bool(x.autoOnDetect, false) }
}

function normRule(x: AutomationRule): AutomationRule {
  return {
    id: x.id,
    name: str(x.name),
    enabled: bool(x.enabled, true),
    environments: str(x.environments),
    projectId: str(x.projectId),
    scriptId: str(x.scriptId),
    mode: x.mode === 'auto' || x.mode === 'telegram' ? x.mode : 'suggest',
    replyOnApproveId: str(x.replyOnApproveId)
  }
}

const RULE_RE = /^[\w.-]+(\(.{1,300}\))?$/

function normPerms(x: Partial<ClaudePerms> | undefined): ClaudePerms {
  return {
    claudeMode: x?.claudeMode === 'edits' || x?.claudeMode === 'readonly' || x?.claudeMode === 'all' ? x.claudeMode : 'ask',
    allowedTools: Array.isArray(x?.allowedTools)
      ? [...new Set(x!.allowedTools.filter((t): t is string => typeof t === 'string' && RULE_RE.test(t.trim())).map((t) => t.trim()))]
      : []
  }
}

function normProject(p: Project): Project {
  const port = Number(p.port)
  return {
    ...normPerms(p),
    id: p.id,
    name: str(p.name),
    path: str(p.path),
    remoteEnabled: bool(p.remoteEnabled, false),
    createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
    runCommand: str(p.runCommand).trim(),
    runExternal: p.runExternal === true,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : null,
    vars: Array.isArray(p.vars)
      ? p.vars
          .filter((v) => v && typeof v.key === 'string')
          .map((v) => ({ key: v.key.trim().replace(/[^\w.-]/g, '_'), value: str(v.value) }))
          .filter((v) => v.key)
      : [],
    checkCommand: str(p.checkCommand).trim(),
    testCommand: str(p.testCommand).trim(),
    jiraNames: str(p.jiraNames).trim().slice(0, 300),
    testRelatedCommand: str(p.testRelatedCommand).trim(),
    kind: (['front', 'back', 'fullstack', 'outro'] as const).includes(p.kind as never) ? p.kind : 'outro',
    localUrl: str(p.localUrl).trim().replace(/\/+$/, ''),
    routes: Array.isArray(p.routes) ? p.routes.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, 30) : [],
    mobileShots: bool(p.mobileShots, false),
    memoryFile: str(p.memoryFile).trim() || 'CLAUDE.md',
    linkedProjectIds: Array.isArray(p.linkedProjectIds)
      ? [...new Set(p.linkedProjectIds.filter((x) => typeof x === 'string' && x && x !== p.id))].slice(0, 10)
      : [],
    guides: Array.isArray(p.guides)
      ? [...new Set(p.guides.filter((g) => typeof g === 'string').map((g) => g.trim().replace(/\\/g, '/')).filter(Boolean))].slice(0, 10)
      : [],
    stopCommand: str(p.stopCommand).trim(),
    stopTimeoutSec: num(p.stopTimeoutSec, 10, 1, 300),
    awayStop: bool(p.awayStop, false),
    healthUrl: str(p.healthUrl).trim(),
    dockerCommand: str(p.dockerCommand).trim() || 'docker compose',
    dockerCommands: Array.isArray(p.dockerCommands)
      ? p.dockerCommands
          .filter((c) => c && typeof c.command === 'string' && c.command.trim())
          .map((c) => ({
            id: str(c.id) || Math.random().toString(36).slice(2, 10),
            name: str(c.name).trim() || c.command.trim().slice(0, 40),
            service: str(c.service).trim(),
            command: c.command.trim()
          }))
          .slice(0, 30)
      : [],
    logSource: {
      kind: (['none', 'docker', 'file', 'command'] as const).includes(p.logSource?.kind as never) ? p.logSource.kind : 'none',
      service: str(p.logSource?.service).trim(),
      path: str(p.logSource?.path).trim(),
      command: str(p.logSource?.command).trim()
    },
    logAlerts: bool(p.logAlerts, false),
    accountId: str(p.accountId)
  }
}

function normScript(s: Script): Script {
  const t = s.target as Script['target'] | undefined
  const target: Script['target'] =
    t?.kind === 'project' && typeof t.projectId === 'string'
      ? { kind: 'project', projectId: t.projectId }
      : t?.kind === 'custom' && typeof t.path === 'string'
        ? { kind: 'custom', path: t.path }
        : t?.kind === 'ask'
          ? { kind: 'ask' }
          : { kind: 'global' }
  return {
    ...s,
    type: ['claude', 'gemini', 'codex'].includes(s.type) ? s.type : 'terminal',
    target,
    icon: typeof s.icon === 'string' && /^[a-z0-9-]{1,30}$/.test(s.icon) ? s.icon : '',
    favorite: s.favorite === true
  }
}

type Listener = (cfg: AppConfig) => void

class ConfigStore {
  private data: AppConfig = defaults()
  private listeners: Listener[] = []

  /** Avisado a cada mudança (Remote Control, Vigia e renderer acompanham) */
  onChange(fn: Listener): void {
    this.listeners.push(fn)
  }

  load(): AppConfig {
    const file = configFilePath()
    if (!existsSync(file)) {
      this.data = defaults()
      this.persist()
      return this.get()
    }
    try {
      this.data = normalize(JSON.parse(readFileSync(file, 'utf-8')))
    } catch (err) {
      const backup = `${file}.corrupt-${Date.now()}`
      try {
        copyFileSync(file, backup)
      } catch {
        /* ignore */
      }
      console.error('[store] config.json inválido, backup salvo em', backup, err)
      this.data = defaults()
      this.persist()
    }
    return this.get()
  }

  get(): AppConfig {
    return structuredClone(this.data)
  }

  private persist(): void {
    const file = configFilePath()
    mkdirSync(app.getPath('userData'), { recursive: true })
    const tmp = `${file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8')
    renameSync(tmp, file) // escrita atômica
  }

  update(mutator: (draft: AppConfig) => void): AppConfig {
    const draft = structuredClone(this.data)
    mutator(draft)
    this.data = normalize(draft)
    this.persist()
    const snapshot = this.get()
    for (const fn of this.listeners) fn(snapshot)
    return snapshot
  }

  setStatus(status: AppConfig['status']): AppConfig {
    return this.update((d) => {
      // Voltou (ou saiu de novo): o "desliguei durante o Ausente" vale só para aquele Ausente
      if (d.status !== status) {
        d.statusSince = Date.now()
        d.watcher.awayOff = false
      }
      d.status = status
      if (status === 'off') d.nearbySince = 0
    })
  }

  setNearby(on: boolean): AppConfig {
    return this.update((d) => {
      d.status = 'on'
      d.nearbySince = on ? Date.now() : 0
    })
  }

  /** "Sempre permitir": grava a regra no projeto (ou no Global) */
  addAllowedTool(projectId: string, rule: string): AppConfig {
    return this.update((d) => {
      const target = d.projects.find((p) => p.id === projectId) ?? d.claudeGlobal
      if (!target.allowedTools.includes(rule)) target.allowedTools.push(rule)
    })
  }

  /** Para exportar: tudo menos dados de execução (pedidos, mensagens vistas). Tokens nunca estão aqui. */
  exportable(): Partial<AppConfig> {
    const c = this.get()
    return {
      version: 1,
      general: c.general,
      projects: c.projects,
      scripts: c.scripts,
      ui: c.ui,
      integrations: { ...c.integrations, lastApplied: {} },
      telegram: c.telegram,
      watcher: { ...c.watcher, seen: [], lastCheckAt: null },
      ai: c.ai,
      claudeGlobal: c.claudeGlobal,
      replies: c.replies,
      rules: c.rules,
      profiles: c.profiles,
      accounts: c.accounts
    }
  }

  /** Importa de outro PC: troca a configuração, mantém o status atual e os pedidos daqui */
  importFrom(raw: unknown): { projects: number; scripts: number; rules: number } {
    if (!raw || typeof raw !== 'object') throw new Error('não é uma configuração')
    const incoming = normalize(raw)
    this.update((d) => {
      const keep = { status: d.status, statusSince: d.statusSince, nearbySince: d.nearbySince, alerts: d.alerts, watcher: d.watcher }
      Object.assign(d, incoming, keep, {
        watcher: { ...incoming.watcher, seen: keep.watcher.seen, lastCheckAt: keep.watcher.lastCheckAt }
      })
    })
    return { projects: incoming.projects.length, scripts: incoming.scripts.length, rules: incoming.rules.length }
  }

  /** Aplica o que veio da sincronização: mantém pastas deste PC, segredos, status e pedidos */
  applySynced(merged: Record<string, unknown>, paths: Record<string, string>): AppConfig {
    const cur = this.get()
    const localPath = new Map(cur.projects.map((p) => [p.id, p.path]))
    const incoming = normalize({ ...cur, ...merged })
    return this.update((d) => {
      for (const k of ['projects', 'scripts', 'replies', 'rules', 'profiles', 'accounts', 'general', 'integrations', 'telegram', 'ai', 'claudeGlobal', 'queue', 'costs'] as const) {
        ;(d as unknown as Record<string, unknown>)[k] = incoming[k]
      }
      d.projects = incoming.projects.map((p) => ({ ...p, path: localPath.get(p.id) || paths[p.id] || '' }))
      d.general = { ...incoming.general, trayHintShown: cur.general.trayHintShown, openAtLogin: cur.general.openAtLogin, miniBounds: cur.general.miniBounds }
      d.integrations = { ...incoming.integrations, lastApplied: cur.integrations.lastApplied }
      d.watcher = { ...incoming.watcher, seen: cur.watcher.seen, lastCheckAt: cur.watcher.lastCheckAt }
    })
  }

  /** Onde a janela flutuante ficou (abre no mesmo lugar) */
  setMiniBounds(b: { x: number; y: number; width: number; height: number }): void {
    this.update((d) => {
      d.general.miniBounds = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
    })
  }

  markTrayHintShown(): AppConfig {
    return this.update((d) => {
      d.general.trayHintShown = true
    })
  }

  saveProject(p: Project): AppConfig {
    return this.update((d) => {
      const i = d.projects.findIndex((x) => x.id === p.id)
      if (i >= 0) d.projects[i] = p
      else d.projects.push(p)
    })
  }

  deleteProject(id: string): AppConfig {
    return this.update((d) => {
      d.projects = d.projects.filter((x) => x.id !== id)
      // Scripts do projeto viram ações globais (perguntam o projeto na hora)
      d.scripts = d.scripts.map(
        (s): Script =>
          s.target.kind === 'project' && s.target.projectId === id ? { ...s, target: { kind: 'ask' } } : s
      )
    })
  }

  saveScript(s: Script): AppConfig {
    return this.update((d) => {
      const i = d.scripts.findIndex((x) => x.id === s.id)
      if (i >= 0) d.scripts[i] = s
      else d.scripts.push(s)
    })
  }

  deleteScript(id: string): AppConfig {
    return this.update((d) => {
      d.scripts = d.scripts.filter((x) => x.id !== id)
    })
  }

  saveUi(ui: Partial<UiState>): AppConfig {
    return this.update((d) => {
      d.ui = { ...d.ui, ...ui, ais: { ...d.ui.ais, ...(ui.ais ?? {}) } }
      // Console num modo de IA que foi desligada: volta para o Terminal
      if (d.ui.consoleMode !== 'terminal' && !d.ui.ais[d.ui.consoleMode]) d.ui.consoleMode = 'terminal'
    })
  }

  // ---------- Fase 3 ----------

  saveSettings(patch: SettingsPatch): AppConfig {
    return this.update((d) => {
      if (patch.general) d.general = { ...d.general, ...patch.general }
      if (patch.integrations?.github) d.integrations.github = { ...d.integrations.github, ...patch.integrations.github }
      if (patch.integrations?.jira) d.integrations.jira = { ...d.integrations.jira, ...patch.integrations.jira }
      if (patch.integrations?.gchat) d.integrations.gchat = { ...d.integrations.gchat, ...patch.integrations.gchat }
      if (patch.telegram) d.telegram = { ...d.telegram, ...patch.telegram, call: { ...d.telegram.call, ...(patch.telegram.call ?? {}) } }
      if (patch.watcher) d.watcher = { ...d.watcher, ...patch.watcher }
      if (patch.ai)
        d.ai = {
          ...d.ai,
          ...patch.ai,
          actionModels: patch.ai.actionModels ? normActionModels(patch.ai.actionModels) : d.ai.actionModels,
          dictation: patch.ai.dictation ? { ...d.ai.dictation, ...patch.ai.dictation } : d.ai.dictation
        }
      if (patch.claudeGlobal) d.claudeGlobal = { ...d.claudeGlobal, ...patch.claudeGlobal }
      if (patch.replies) d.replies = patch.replies
      if (patch.rules) d.rules = patch.rules
      if (patch.profiles) d.profiles = patch.profiles
      if (patch.accounts) d.accounts = patch.accounts
      if (patch.queue) d.queue = { ...d.queue, ...patch.queue }
      if (patch.costs) d.costs = { ...d.costs, ...patch.costs }
      if (patch.sync) d.sync = { ...d.sync, ...patch.sync }
    })
  }

  setApplied(id: IntegrationId, ok: boolean, message: string): AppConfig {
    return this.update((d) => {
      d.integrations.lastApplied[id] = { ok, at: Date.now(), message: message.slice(0, 500) }
    })
  }

  setWatcherEnabled(enabled: boolean): AppConfig {
    return this.update((d) => {
      d.watcher.enabled = enabled
      // Desligar no Ausente com "ligar junto" vale até você voltar; ligar tira a trava
      d.watcher.awayOff = !enabled && d.status === 'off' && d.watcher.autoWhenOff
    })
  }

  /** Grava resultado de um ciclo do Vigia: novos alertas + mensagens vistas + horário */
  recordWatcherCycle(checkedAt: number, newAlerts: DeployAlert[], seenIds: string[]): AppConfig {
    return this.update((d) => {
      d.watcher.lastCheckAt = checkedAt
      d.watcher.seen = [...new Set([...d.watcher.seen, ...seenIds])].slice(-500)
      d.alerts = [...d.alerts, ...newAlerts].slice(-200)
    })
  }

  setApproveAllUntil(at: number): AppConfig {
    return this.update((d) => {
      d.general.approveAllUntil = at
    })
  }

  /** Pedido criado por você (comando na paleta): entra na barra de alertas como os do Vigia */
  addAlert(a: DeployAlert): AppConfig {
    return this.update((d) => {
      d.alerts = [...d.alerts, a].slice(-200)
    })
  }

  patchAlert(
    id: string,
    patch: Partial<Pick<DeployAlert, 'status' | 'telegram' | 'telegramMessageId' | 'draft'>>,
    historyLine?: string
  ): AppConfig {
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    return this.update((d) => {
      d.alerts = d.alerts.map((a) =>
        a.id === id
          ? { ...a, ...patch, ...(patch.status && patch.status !== 'pending' && patch.status !== a.status ? { resolvedAt: Date.now() } : {}), history: historyLine ? [...a.history, `${stamp} ${historyLine}`].slice(-30) : a.history }
          : a
      )
    })
  }

  /**
   * Corrige o que o Vigia entendeu do pedido (projeto, ambiente, card, branch) antes de aprovar.
   * Tira de "faltou" o que foi preenchido e recalcula a regra. `remember` grava um atalho
   * com a frase que o time usou (ex: "beta hub") apontando para o projeto/ambiente escolhidos.
   */
  editAlert(
    id: string,
    patch: { projectId?: string; environment?: string; card?: string; branch?: string; alsoProjectIds?: string[] },
    remember?: string
  ): AppConfig {
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    return this.update((d) => {
      d.alerts = d.alerts.map((a) => {
        if (a.id !== id) return a
        const n = { ...a }
        const cut = (re: RegExp) => (n.missing = n.missing.filter((m) => !re.test(m)))
        if (typeof patch.projectId === 'string' && (!patch.projectId || d.projects.some((p) => p.id === patch.projectId))) {
          n.projectId = patch.projectId
          if (n.projectId) cut(/projet|repo/i)
        }
        if (typeof patch.environment === 'string') {
          n.environment = patch.environment.trim().slice(0, 80)
          if (n.environment) cut(/ambiente|environment/i)
        }
        if (typeof patch.card === 'string') {
          n.card = patch.card.trim().slice(0, 120)
          if (n.card) cut(/\bcard\b|ticket/i)
        }
        if (typeof patch.branch === 'string') {
          n.branch = patch.branch.trim().slice(0, 200)
          if (n.branch) cut(/branch/i)
        }
        if (Array.isArray(patch.alsoProjectIds)) n.alsoProjectIds = patch.alsoProjectIds.filter((x) => x !== n.projectId && d.projects.some((p) => p.id === x))
        n.ruleId = findRule(n, d.rules)?.id ?? ''
        const what = [n.card || n.branch, n.environment && `→ ${n.environment}`, d.projects.find((p) => p.id === n.projectId)?.name].filter(Boolean).join(' ')
        n.history = [...a.history, `${stamp} ajustado no app: ${what}`].slice(-30)
        return n
      })
      const phrase = (remember ?? '').trim().slice(0, 80)
      const edited = d.alerts.find((a) => a.id === id)
      if (phrase && edited && (edited.projectId || edited.environment)) {
        const others = d.watcher.shortcuts.filter((s) => s.phrase.toLowerCase() !== phrase.toLowerCase())
        d.watcher.shortcuts = [
          ...others,
          { id: Math.random().toString(36).slice(2, 10), phrase, projectId: edited.projectId, environment: edited.environment }
        ].slice(-50)
      }
    })
  }

  getAlert(id: string): DeployAlert | undefined {
    return this.data.alerts.find((a) => a.id === id)
  }

  setAlertStatus(id: string, status: AlertStatus, via = 'no app'): AppConfig {
    return this.patchAlert(id, { status }, `${status === 'approved' ? 'aprovado' : status === 'dismissed' ? 'descartado' : 'reaberto'} ${via}`)
  }

  clearResolvedAlerts(): AppConfig {
    return this.update((d) => {
      d.alerts = d.alerts.filter((a) => a.status === 'pending')
    })
  }
}

export const store = new ConfigStore()
