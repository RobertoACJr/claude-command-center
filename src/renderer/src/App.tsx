import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppConfig,
  ConsoleMode,
  DeployAlert,
  Project,
  ProjectRunState,
  ApprovalRequest,
  RemoteSession,
  RunEvent,
  Script,
  ScriptType,
  UpdateState,
  WatcherState,
  GitInfo,
  NotificationTarget,
  Demand,
  DemandBusy,
  QueueState,
  CostGuard
} from '@shared/types'
import { Header } from './components/Header'
import { ProjectsPanel } from './components/ProjectsPanel'
import { FavoriteScripts, ScriptsPanel, type ScriptActions } from './components/ScriptsPanel'
import { ProjectModal } from './components/ProjectModal'
import { ScriptModal } from './components/ScriptModal'
import { VariablesModal } from './components/VariablesModal'
import { SettingsModal, type SettingsTab } from './components/SettingsModal'
import { AlertsBar } from './components/AlertsBar'
import { AwayBanner, GoOnlineModal, VigiaBanner } from './components/Presence'
import { setEnabledAis } from './lib/ais'
import { dangerQuestion, isDangerous } from '@shared/danger'
import { searchDemands } from '@shared/search'
import { BranchJourneyPrompt, WorklogModal } from './components/Worklog'
import {
  FIXED_TABS,
  TerminalsPanel,
  type ConsoleLine,
  type LineKind,
  type TabState
} from './components/TerminalsPanel'
import { Button, ConfirmModal } from './components/ui'
import { Dictation } from './components/Dictation'
import { NearbyMode } from './components/Nearby'
import { HelixLogo } from './components/HelixLogo'
import { AskTextHost } from './components/AskText'
import { ApprovalModal } from './components/ApprovalModal'
import { HistoryModal } from './components/HistoryModal'
import { CommandPalette, type PaletteItem } from './components/CommandPalette'
import { buildPaletteItems } from './lib/paletteItems'
import { DemandModal, newDemand } from './components/DemandModal'
import { DemandBoard } from './components/DemandBoard'
import { lineStore } from './lib/lineStore'
import { QueueModal } from './components/QueueModal'
import { CostsModal } from './components/CostsModal'
import { DailyModal } from './components/DailyModal'
import { DiffModal } from './components/DiffModal'
import { ShotsModal } from './components/ShotsView'
import {
  Clock,
  Bell,
  Bot,
  ClipboardList,
  Camera,
  DollarSign,
  ListTodo,
  MessageSquareText,
  Eye,
  FolderPlus,
  Gem,
  History as HistoryIcon,
  Moon,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  Globe2,
  PanelRightOpen,
  Search,
  Square,
  SquareTerminal,
  Sun,
  Rocket,
  Unlock,
  Archive,
  Pause,
  EyeOff,
  Wand2
} from 'lucide-react'
import { parseIntent } from '@shared/intent'
import { isOnBranch, WAIT_LABEL } from '@shared/order'
import { installWithCheck, restartWithCheck } from './lib/restart'
import {
  extractUserVariables,
  fillVariables,
  missingProjectKeys,
  projectValues,
  resolveTargetPath,
  shortPath,
  uid,
  cn
} from './lib/utils'

type Confirm = { kind: 'project'; item: Project } | { kind: 'script'; item: Script } | null

const FIXED_TITLES: Record<string, string> = { console: 'Console', claude: 'Claude', gemini: 'Gemini', codex: 'ChatGPT', system: 'Sistema' }

function newTab(key: string, title: string): TabState {
  return { key, title, status: 'idle', exitCode: null, running: [], unread: false }
}

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [home, setHome] = useState('')
  const [branches, setBranches] = useState<Record<string, string | null | undefined>>({})
  const [remote, setRemote] = useState<Record<string, RemoteSession>>({})
  const [runStates, setRunStates] = useState<Record<string, ProjectRunState>>({})
  const [watcher, setWatcher] = useState<WatcherState>({ phase: 'off', reason: 'Desligado', nextAt: null, lastResult: null })

  const [projectModal, setProjectModal] = useState<{ open: boolean; item: Project | null }>({ open: false, item: null })
  const [scriptModal, setScriptModal] = useState<{ open: boolean; item: Script | null; preset?: string }>({
    open: false,
    item: null
  })
  const [runPrompt, setRunPrompt] = useState<{ script: Script; initial?: Record<string, string>; projectId?: string } | null>(null)
  /** Próximas confirmações de execução (pedido para front e back: uma por projeto) */
  const [runQueue, setRunQueue] = useState<Array<{ script: Script; initial?: Record<string, string>; projectId?: string }>>([])
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsAt, setSettingsAt] = useState<{ tab?: SettingsTab; focus?: string }>({})
  const openSettings = (tab?: SettingsTab, focus?: string) => {
    setSettingsAt({ tab, focus })
    setSettingsOpen(true)
  }
  const [goOnlineOpen, setGoOnlineOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [queueState, setQueueState] = useState<QueueState>({ tasks: [], waiting: null })
  const [queueOpen, setQueueOpen] = useState<null | { demandId?: string; projectId?: string }>(null)
  const [costGuard, setCostGuard] = useState<CostGuard | null>(null)
  const [costsOpen, setCostsOpen] = useState(false)
  const [dailyOpen, setDailyOpen] = useState(false)
  // Atualizando pelo terminal: mostra o botão de reiniciar
  const [termUpdate, setTermUpdate] = useState(false)
  const [diffFor, setDiffFor] = useState<{ projectId: string; mode: 'local' | 'base' | 'log'; key?: string; title?: string } | null>(null)
  const [shotsProject, setShotsProject] = useState<Project | null>(null)
  useEffect(() => {
    window.api.queue().then(setQueueState)
    window.api.costGuard().then(setCostGuard)
    const a = window.api.onQueue(setQueueState)
    const b = window.api.onCosts(setCostGuard)
    return () => {
      a()
      b()
    }
  }, [])
  const [demands, setDemands] = useState<Demand[]>([])
  // Trocou de branch (terminal, IDE…) para a de uma demanda com outras em dev: oferece focar nela
  const prevBranches = useRef<Record<string, string | null | undefined>>({})
  const [focusAsk, setFocusAsk] = useState<{ demand: Demand; others: Demand[] } | null>(null)
  useEffect(() => {
    for (const [pid, b] of Object.entries(branches)) {
      const before = prevBranches.current[pid]
      prevBranches.current[pid] = b
      if (before === undefined || b === undefined || before === b) continue
      const d = demands.find((x) => x.projectId === pid && !x.archived && x.status !== 'feita' && isOnBranch(x, b))
      if (!d) continue
      const others = demands.filter((x) => x.id !== d.id && x.projectId === pid && x.status === 'dev' && !x.paused && !x.archived)
      if (others.length) setFocusAsk({ demand: d, others })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches])
  const [demandsBusy, setDemandsBusy] = useState<DemandBusy[]>([])
  /** Demanda aberta: id de uma existente, ou o rascunho de uma nova */
  const [demandOpen, setDemandOpen] = useState<{ id: string } | { draft: Demand } | null>(null)
  const [boardOpen, setBoardOpen] = useState(false)
  // Ações globais: gaveta na lateral (padrão) ou coluna fixa ao lado dos projetos
  const [actionsOpen, setActionsOpen] = useState(false)
  const [actionsPinned, setActionsPinned] = useState(() => {
    try {
      return localStorage.getItem('helice.actionsPinned') === '1'
    } catch {
      return false
    }
  })
  const pinActions = (v: boolean) => {
    setActionsPinned(v)
    setActionsOpen(false)
    try {
      localStorage.setItem('helice.actionsPinned', v ? '1' : '0')
    } catch {
      /* só nesta janela */
    }
  }
  useEffect(() => {
    if (!actionsOpen) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setActionsOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [actionsOpen])
  useEffect(() => {
    const h = (e: Event) => {
      const { id, tab } = (e as CustomEvent).detail as { id: string; tab?: string }
      setDemandOpen({ id })
      if (tab) setTimeout(() => window.dispatchEvent(new CustomEvent('helice:demand-tab', { detail: tab })), 80)
    }
    window.addEventListener('helice:open-demand', h)
    return () => window.removeEventListener('helice:open-demand', h)
  }, [])
  useEffect(() => {
    const open = () => setBoardOpen(true)
    window.addEventListener('helice:open-board', open)
    return () => window.removeEventListener('helice:open-board', open)
  }, [])
  useEffect(() => {
    window.api.demands().then(setDemands)
    window.api.demandsBusy().then(setDemandsBusy)
    return window.api.onDemands((list, busy) => {
      setDemands(list)
      setDemandsBusy(busy)
    })
  }, [])
  const [paletteOpen, setPaletteOpen] = useState(false)
  // Ctrl+K (ou Cmd+K) abre a paleta de comandos de qualquer lugar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [toast, setToast] = useState<string | null>(null)
  /** Scripts que você rodou à mão (aba → nome): ao terminar, se você estiver Online, pergunta se fecha o terminal */
  const manualScripts = useRef(new Map<string, string>())
  const [scriptDone, setScriptDone] = useState<Array<{ tab: string; title: string; code: number | null }>>([])
  const onlineRef = useRef(true)
  const [toastOk, setToastOk] = useState(false)
  const [update, setUpdate] = useState<UpdateState | null>(null)
  /** Pedidos de permissão do Claude esperando resposta */
  const [approvalQueue, setApprovalQueue] = useState<ApprovalRequest[]>([])

  // ---------- terminais em abas ----------
  const [tabs, setTabs] = useState<Record<string, TabState>>(() =>
    Object.fromEntries(FIXED_TABS.map((k) => [k, newTab(k, FIXED_TITLES[k])]))
  )
  const [order, setOrder] = useState<string[]>([...FIXED_TABS])
  const [activeTab, setActiveTab] = useState('console')
  const [termOpen, setTermOpen] = useState(false)
  const [consoleTarget, setConsoleTarget] = useState('global')
  const [chatSessions, setChatSessions] = useState<Record<string, string>>({})
  /** Abas em que o usuário clicou Parar e o processo ainda não terminou */
  const [stoppingTabs, setStoppingTabs] = useState<Set<string>>(new Set())
  const activeRef = useRef(activeTab)
  activeRef.current = activeTab
  /** runId → chave da conversa ("claude:<pasta>" / "gemini:<pasta>") para continuar depois */
  const chatRuns = useRef(new Map<string, string>())
  const nextChatCwd = useRef<string | null>(null)

  const ensureTab = useCallback((key: string, title: string) => {
    setTabs((ts) => (ts[key] ? (ts[key].title === title ? ts : { ...ts, [key]: { ...ts[key], title } }) : { ...ts, [key]: newTab(key, title) }))
    setOrder((o) => (o.includes(key) ? o : [...o, key]))
  }, [])

  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  /** Saída vai para o lineStore (só o terminal redesenha); o App só muda ao marcar "não lida" */
  const append = useCallback((key: string, items: Array<{ kind: LineKind; text: string }>) => {
    const t = tabsRef.current[key]
    lineStore.append(key, items)
    if (t && key !== activeRef.current && !t.unread) {
      setTabs((ts) => (ts[key] && !ts[key].unread ? { ...ts, [key]: { ...ts[key], unread: true } } : ts))
    }
  }, [])

  const log = useCallback((kind: LineKind, text: string, tab = 'system') => append(tab, [{ kind, text }]), [append])

  /** Aviso no canto: vermelho para erro, roxo para "deu certo" (ex: commit feito) */
  const showToast = useCallback(
    (msg: string, ok = false) => {
      setToast(msg)
      setToastOk(ok)
      log(ok ? 'success' : 'error', msg)
      setTimeout(() => setToast((t) => (t === msg ? null : t)), 5000)
    },
    [log]
  )

  const activate = useCallback((key: string, open = true) => {
    setActiveTab(key)
    // Aba de projeto: o campo de baixo passa a agir na pasta daquele projeto
    if (key.startsWith('project:')) setConsoleTarget(key.slice('project:'.length))
    setTabs((ts) => (ts[key]?.unread ? { ...ts, [key]: { ...ts[key], unread: false } } : ts))
    if (open) setTermOpen(true)
  }, [])

  /** Navega até o destino de uma notificação (sino ou notificação do sistema) */
  const goTo = useCallback(
    (t: NotificationTarget) => {
      if (t === 'terminals') return activate('system')
      if (t.startsWith('tab:')) return activate(t.slice(4))
      if (t === 'settings') return openSettings('general')
      if (t.startsWith('demand:')) {
        // demand:ID#aba → abre a demanda já na aba (ex: a resposta do Claude na Implementação)
        const [id, tab] = t.slice('demand:'.length).split('#')
        setDemandOpen({ id })
        if (tab) setTimeout(() => window.dispatchEvent(new CustomEvent('helice:demand-tab', { detail: tab })), 80)
        return
      }
      if (t === 'queue') return setQueueOpen({})
      if (t === 'costs') return setCostsOpen(true)
      if (t === 'alerts') document.querySelector('[data-testid="alerts-bar"]')?.scrollIntoView({ behavior: 'smooth' })
    },
    [activate]
  )

  // ---------- bootstrap ----------
  const booted = useRef(false)
  useEffect(() => {
    if (booted.current) return
    booted.current = true
    Promise.all([
      window.api.getConfig(),
      window.api.homeDir(),
      window.api.configPath(),
      window.api.remoteList(),
      window.api.watcherState(),
      window.api.projectStates()
    ]).then(([cfg, h, cfgPath, sessions, ws, ps]) => {
      setConfig(cfg)
      setWatcher(ws)
      setHome(h)
      if (cfg.projects[0]) setConsoleTarget(cfg.projects[0].id)
      setRemote(Object.fromEntries(sessions.map((s) => [s.projectId, s])))
      setRunStates(Object.fromEntries(ps.map((s) => [s.projectId, s])))
      log('info', `Hélice pronta · config: ${cfgPath}`)
      // Primeira vez (nenhum projeto): abre o assistente de configuração
      if (cfg.projects.length === 0) openSettings('setup')
    })
  }, [log])

  // Eventos de execução: cada um vai para a aba dele
  useEffect(
    () =>
      window.api.onRunEvent((e: RunEvent) => {
        switch (e.type) {
          case 'start':
            ensureTab(e.tab, e.title)
            if ((e.tab === 'claude' || e.tab === 'gemini') && nextChatCwd.current) {
              chatRuns.current.set(e.runId, nextChatCwd.current)
              nextChatCwd.current = null
            }
            setTabs((ts) => {
              const t = ts[e.tab] ?? newTab(e.tab, e.title)
              return { ...ts, [e.tab]: { ...t, running: [...t.running, e.runId], status: 'running', exitCode: null } }
            })
            break
          case 'lines':
            append(e.tab, e.lines.map((l) => ({ kind: l.kind as LineKind, text: l.text })))
            break
          case 'session': {
            const cwd = chatRuns.current.get(e.runId)
            if (cwd) setChatSessions((s) => ({ ...s, [cwd]: e.sessionId }))
            break
          }
          case 'error':
            append(e.tab, [{ kind: 'error', text: `✖ ${e.message}` }])
            break
          case 'exit': {
            chatRuns.current.delete(e.runId)
            // Script que você rodou terminou (não foi você que parou) e você está Online: avisa e oferece fechar a aba
            const title = manualScripts.current.get(e.tab)
            if (title && !e.killed && onlineRef.current) {
              setScriptDone((list) => [...list.filter((x) => x.tab !== e.tab), { tab: e.tab, title, code: e.code ?? null }].slice(-4))
            }
            append(e.tab, [
              e.killed
                ? { kind: 'info', text: '■ Interrompido' }
                : e.code === 0
                  ? { kind: 'success', text: '✔ Finalizado (0)' }
                  : { kind: 'error', text: `✖ Saiu com código ${e.code ?? e.signal ?? '?'}` }
            ])
            setTabs((ts) => {
              const t = ts[e.tab]
              if (!t) return ts
              const running = t.running.filter((id) => id !== e.runId)
              if (!running.length)
                setStoppingTabs((st) => {
                  if (!st.has(e.tab)) return st
                  const n = new Set(st)
                  n.delete(e.tab)
                  return n
                })
              return {
                ...ts,
                [e.tab]: {
                  ...t,
                  running,
                  exitCode: e.code,
                  status: running.length ? 'running' : e.killed ? 'stopped' : e.code === 0 ? 'success' : 'error'
                }
              }
            })
            break
          }
        }
      }),
    [append, ensureTab]
  )

  useEffect(() => window.api.onConfigChanged(setConfig), [])
  useEffect(() => {
    onlineRef.current = config?.status !== 'off'
  }, [config?.status])
  useEffect(() => {
    window.api.updateState().then(setUpdate)
    return window.api.onUpdateState(setUpdate)
  }, [])
  useEffect(() => {
    window.api.pendingApprovals().then(setApprovalQueue)
    const offReq = window.api.onApprovalRequest((r) => setApprovalQueue((q) => (q.some((x) => x.id === r.id) ? q : [...q, r])))
    const offRes = window.api.onApprovalResolved((id) => setApprovalQueue((q) => q.filter((x) => x.id !== id)))
    return () => {
      offReq()
      offRes()
    }
  }, [])
  useEffect(() => window.api.onWatcherState(setWatcher), [])
  useEffect(() => window.api.onAppLog((l) => log(l.kind, l.text)), [log])
  useEffect(
    () => window.api.onRemoteUpdate((sessions) => setRemote(Object.fromEntries(sessions.map((s) => [s.projectId, s])))),
    []
  )
  useEffect(
    () => window.api.onProjectStates((ps) => setRunStates(Object.fromEntries(ps.map((s) => [s.projectId, s])))),
    []
  )
  // Pedidos vindos da bandeja / notificações
  useEffect(
    () =>
      window.api.onShowWindowRequest((what) => {
        if (what === 'go-online') setGoOnlineOpen(true)
        else goTo(what)
      }),
    [goTo]
  )

  // IAs ligadas neste PC: os seletores leem daqui
  useEffect(() => setEnabledAis(config?.ui.ais), [config?.ui.ais])
  // Histórico curto nos terminais (deste PC)
  useEffect(() => lineStore.setShort(!!config?.ui.shortHistory), [config?.ui.shortHistory])

  // Tema: azul no modo Ausente; lavanda com o Vigia ligado e você Online
  // Bloqueado (falta integração) não conta como ligado: nada de cor do Vigia nem faixa
  const vigiaOn = !!config?.watcher.enabled && (watcher.phase === 'idle' || watcher.phase === 'checking')
  useEffect(() => {
    document.documentElement.dataset.mode = config?.status === 'off' ? 'away' : config?.nearbySince ? 'perto' : 'online'
  }, [config?.status, config?.nearbySince, vigiaOn])

  // ---------- branches ----------
  const [gitInfos, setGitInfos] = useState<Record<string, GitInfo | null>>({})
  const gitLast = useRef(0)
  const gitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gitProjects = useRef<Project[]>([])
  /**
   * Lê o git de todos os projetos. Automático (foco na janela, fim de execução): no máximo a cada 15s,
   * juntando os pedidos. Pedido seu (botão, depois de mexer no git): na hora.
   */
  const refreshBranches = useCallback(async (projects: Project[], now = true) => {
    gitProjects.current = projects
    const wait = 15_000 - (Date.now() - gitLast.current)
    if (!now && wait > 0) {
      if (!gitTimer.current) {
        gitTimer.current = setTimeout(() => {
          gitTimer.current = null
          void refreshBranches(gitProjects.current, true)
        }, wait)
      }
      return
    }
    gitLast.current = Date.now()
    const entries = await Promise.all(projects.map(async (p) => [p.id, await window.api.gitInfo(p.id)] as const))
    setGitInfos(Object.fromEntries(entries))
    setBranches(Object.fromEntries(entries.map(([id, g]) => [id, g ? g.branch : null])))
  }, [])

  const projectsKey = config?.projects.map((p) => `${p.id}:${p.path}`).join('|') ?? ''
  useEffect(() => {
    if (config) refreshBranches(config.projects)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsKey])

  useEffect(() => {
    const onFocus = () => config && refreshBranches(config.projects, false)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [config, refreshBranches])

  // Quando uma execução termina, re-lê as branches (o comando pode ter feito checkout)
  const totalRunning = useMemo(() => Object.values(tabs).reduce((n, t) => n + t.running.length, 0), [tabs])
  const prevRunning = useRef(0)
  useEffect(() => {
    if (config && totalRunning < prevRunning.current) refreshBranches(config.projects, false)
    prevRunning.current = totalRunning
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalRunning])

  useEffect(() => {
    if (config && consoleTarget !== 'global' && !config.projects.some((p) => p.id === consoleTarget)) {
      setConsoleTarget(config.projects[0]?.id ?? 'global')
    }
  }, [config, consoleTarget])

  // ---------- execução ----------
  async function execute(
    kind: ScriptType,
    content: string,
    variables: Record<string, string> | undefined,
    cwd: string,
    opts: { tab: string; title: string; chat?: boolean; projectId?: string }
  ) {
    // Comando que apaga dados ou derruba coisas: confirma antes (scripts, console, aba do projeto)
    if (kind === 'terminal' && isDangerous(content) && !window.confirm(dangerQuestion(content, opts.title))) return
    ensureTab(opts.tab, opts.title)
    const fixed = (FIXED_TABS as readonly string[]).includes(opts.tab)
    append(opts.tab, [
      ...(fixed ? [] : [{ kind: 'info' as const, text: `──── ${new Date().toLocaleTimeString()} · ${cwd}` }]),
      { kind: kind === 'terminal' ? 'cmd' : 'user', text: variables ? fillVariables(content, variables) : content }
    ])
    activate(opts.tab)
    const chatKey = `${kind}:${cwd}`
    const resumeSessionId = kind !== 'terminal' && opts.chat ? chatSessions[chatKey] : undefined
    if (kind !== 'terminal' && opts.chat) nextChatCwd.current = chatKey
    await window.api.run({
      kind,
      content,
      variables,
      cwd,
      tab: opts.tab,
      title: opts.title,
      resumeSessionId,
      projectId: opts.projectId,
      // Terminal com stdin aberto: dá para responder perguntas do comando pelo campo de baixo
      interactive: kind === 'terminal'
    })
  }

  const runScript = (s: Script, initial?: Record<string, string>) => {
    if (!config) return
    const userVars = extractUserVariables(s.content)
    if (s.target.kind === 'ask' || userVars.length) return setRunPrompt({ script: s, initial })
    if (s.target.kind === 'project') {
      const p = config.projects.find((x) => x.id === (s.target as { projectId: string }).projectId)
      if (p && missingProjectKeys(s.content, p).length) return setRunPrompt({ script: s, initial })
      return doRun(s, p ? projectValues(p) : {}, undefined)
    }
    doRun(s, {}, undefined)
  }

  const doRun = (s: Script, values: Record<string, string>, askedProjectId: string | undefined) => {
    if (!config) return
    const cwd = resolveTargetPath(s.target, config.projects, home, askedProjectId)
    const projectId = s.target.kind === 'project' ? s.target.projectId : askedProjectId
    const proj = projectId ? config.projects.find((p) => p.id === projectId) : undefined
    // Aba identificada por projeto e script ("hubvendas-web · att beta"); o mesmo script em outro projeto abre outra aba
    const tab = `script:${s.id}${s.target.kind === 'ask' && askedProjectId ? `:${askedProjectId}` : ''}`
    const title = proj ? `${proj.name} · ${s.name}` : s.name
    manualScripts.current.set(tab, title)
    execute(s.type, s.content, values, cwd, { tab, title, projectId })
  }

  const stopTab = (key: string) => {
    const ids = tabs[key]?.running ?? []
    if (!ids.length) return
    setStoppingTabs((st) => new Set(st).add(key))
    for (const id of ids) window.api.stop(id)
  }

  const closeTab = (key: string) => {
    if ((FIXED_TABS as readonly string[]).includes(key)) return
    stopTab(key)
    lineStore.remove(key)
    setTabs((ts) => {
      const next = { ...ts }
      delete next[key]
      return next
    })
    setOrder((o) => {
      const i = o.indexOf(key)
      const next = o.filter((k) => k !== key)
      if (activeRef.current === key) setActiveTab(next[Math.max(0, i - 1)] ?? 'console')
      return next
    })
  }

  const clearTab = (key: string) => lineStore.clear(key)

  // ---------- ações ----------
  const save = async (p: Promise<AppConfig>) => setConfig(await p)

  const activeRemote = Object.values(remote).filter((s) => s.state === 'active' || s.state === 'starting')

  const togglePresence = async () => {
    if (!config) return
    if (config.status === 'on') {
      // Aviso: coisa sem commit ou sem push antes de sair
      const pend = config.projects
        .map((p) => ({ p, g: gitInfos[p.id] }))
        .filter(({ g }) => g && (g.changed > 0 || g.ahead > 0 || (!g.upstream && g.branch && g.branch !== g.base)))
        .map(({ p, g }) =>
          [
            `${p.name} (${g!.branch})`,
            g!.changed ? `${g!.changed} alterado(s) sem commit` : '',
            g!.ahead ? `${g!.ahead} commit(s) sem push` : '',
            !g!.upstream && g!.branch !== g!.base ? 'branch nunca teve push' : ''
          ]
            .filter(Boolean)
            .join(' · ')
        )
      if (pend.length) {
        showToast(`Atenção antes de sair: ${pend.join(' | ')}`)
        for (const l of pend) log('error', `[Git] ${l}`)
      }
      setConfig(await window.api.setPresence('off'))
      log('info', `Modo Ausente${config.watcher.autoWhenOff ? ': Vigia liga junto' : ' (Vigia não liga junto)'}`)
    } else if (activeRemote.length) {
      setGoOnlineOpen(true)
    } else {
      setConfig(await window.api.setPresence('on', { keepRemote: false }))
      log('info', 'De volta ao PC (Online)')
    }
  }

  const goOnline = async (keepRemote: boolean) => {
    setGoOnlineOpen(false)
    setConfig(await window.api.setPresence('on', { keepRemote }))
    log('info', `De volta ao PC (Online) · sessões remotas ${keepRemote ? 'mantidas' : 'encerradas'}`)
  }

  const scriptActions: ScriptActions = {
    onRun: (s) => runScript(s),
    onEdit: (s) => setScriptModal({ open: true, item: s }),
    onDuplicate: async (s) => {
      const copy: Script = { ...s, id: uid(), name: `${s.name} (cópia)`, createdAt: Date.now() }
      await save(window.api.saveScript(copy))
      setScriptModal({ open: true, item: copy })
    },
    onDelete: (s) => setConfirm({ kind: 'script', item: s }),
    onToggleFavorite: (s) => void save(window.api.saveScript({ ...s, favorite: !s.favorite }))
  }

  const openProjectTerminal = (projectId: string) => {
    const p = config?.projects.find((x) => x.id === projectId)
    if (!p) return
    ensureTab(`project:${projectId}`, p.name)
    activate(`project:${projectId}`)
  }

  // ---------- alertas do Vigia ----------
  const alertValues = (a: DeployAlert): Record<string, string> => ({
    card: a.card,
    ticket: a.card,
    issue: a.card,
    branch: a.branch,
    ambiente: a.environment,
    environment: a.environment,
    env: a.environment,
    solicitante: a.requester,
    requester: a.requester
  })
  const approveAlert = async (a: DeployAlert) => {
    setConfig(await window.api.setAlertStatus(a.id, 'approved'))
    log('success', `✔ Pedido aprovado: ${a.card || a.branch || a.summary} → ${a.environment || '?'}`)
  }
  const dismissAlert = async (a: DeployAlert) => {
    setConfig(await window.api.setAlertStatus(a.id, 'dismissed'))
    log('info', `Pedido descartado: ${a.card || a.branch || a.summary}`)
  }
  const approveAndRun = async (a: DeployAlert, s: Script, extra: Array<{ projectId: string; script: Script }> = []) => {
    await approveAlert(a)
    // Com alerta, sempre confirma (mostra a prévia com os valores sugeridos)
    // O projeto do pedido (ajustado ou do atalho) já vem escolhido; "front e back": um depois do outro
    setRunPrompt({ script: s, initial: alertValues(a), projectId: a.projectId || undefined })
    setRunQueue(extra.map((x) => ({ script: x.script, initial: alertValues(a), projectId: x.projectId })))
  }

  // ---------- console ----------
  const consoleCwd = config
    ? consoleTarget === 'global'
      ? home
      : (config.projects.find((p) => p.id === consoleTarget)?.path ?? home)
    : home

  /** Na aba ativa há um processo rodando que aceita texto? (comando do terminal ou projeto) */
  const stdinRunId = termOpen && config?.ui.consoleMode === 'terminal' ? tabs[activeTab]?.running.at(-1) : undefined

  const submitConsole = async (text: string) => {
    if (!config) return
    const mode = config.ui.consoleMode
    // 1) Processo rodando na aba ativa: o texto vai para ele (stdin)
    if (stdinRunId) {
      append(activeTab, [{ kind: 'user', text }])
      const ok = await window.api.runInput(stdinRunId, text)
      if (!ok) append(activeTab, [{ kind: 'error', text: '✖ Este processo não aceita texto.' }])
      return
    }
    // 2) Aba de uma demanda: o texto vai para a conversa da demanda (com o card, o desenho e o que já foi feito).
    //    Começando com "?" é só pergunta: o Claude responde sem mexer no código
    if (activeTab.startsWith('demand:')) {
      const id = activeTab.slice('demand:'.length)
      const ask = text.trim().startsWith('?')
      const body = ask ? text.trim().slice(1).trim() : text
      append(activeTab, [{ kind: 'user', text }])
      const r = ask ? await window.api.demandAsk(id, body) : await window.api.demandImplement(id, body)
      if (!r.ok) append(activeTab, [{ kind: 'error', text: `✖ ${r.message}` }])
      return
    }
    // 2) Aba de projeto parada: o comando roda na pasta do projeto, na própria aba
    if (mode === 'terminal' && termOpen && activeTab.startsWith('project:')) {
      const p = config.projects.find((x) => `project:${x.id}` === activeTab)
      if (p) return execute('terminal', text, undefined, p.path, { tab: activeTab, title: p.name, projectId: p.id })
    }
    if (mode === 'terminal' && /^(clear|cls)$/i.test(text)) return clearTab('console')
    // Texto literal: {{x}} não é tratado como variável (variables = undefined)
    const tab = mode === 'terminal' ? 'console' : mode
    execute(mode, text, undefined, consoleCwd, {
      tab,
      title: FIXED_TITLES[tab],
      // Codex: cada mensagem é uma conversa nova (sem retomar sessão)
      chat: mode === 'claude' || mode === 'gemini',
      projectId: consoleTarget !== 'global' ? consoleTarget : undefined
    })
  }

  const setMode = (m: ConsoleMode) => {
    save(window.api.saveUi({ consoleMode: m }))
    if (termOpen && ['console', 'claude', 'gemini', 'codex'].includes(activeTab)) activate(m === 'terminal' ? 'console' : m)
  }
  const toggleExpand = () => config && save(window.api.saveUi({ consoleExpanded: !config.ui.consoleExpanded }))

  if (!config) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 text-sm text-zinc-600">
        <HelixLogo size={96} spin bare />
        Carregando…
      </div>
    )
  }

  const away = config.status === 'off'

  // ---------- paleta de comandos ----------
  const focusConsole = () =>
    setTimeout(() => (document.querySelector('[data-testid="console-input"]') as HTMLInputElement | null)?.focus(), 60)
  const projectName = (id?: string) => config.projects.find((p) => p.id === id)?.name
  const approvingAll = (config.general.approveAllUntil ?? 0) > Date.now()
  /** Comandos em texto livre (digitados ou ditados com Ctrl+Shift+Espaço na paleta) */
  const commandItems = (q: string): PaletteItem[] =>
    parseIntent(q).flatMap((it, i): PaletteItem[] => {
      const group = 'Comando'
      if (it.kind === 'deploy')
        return [
          {
            id: `cmd:${i}`,
            group,
            label: `Criar pedido: ${it.card || '?'} em ${it.environment || '?'}${it.project ? ` (${it.project})` : ''}`,
            hint: 'vai para a barra de alertas; você aprova antes de rodar',
            icon: <Rocket size={14} />,
            run: async () => {
              const r = await window.api.alertFromCommand(it)
              showToast(r.message, r.ok)
            }
          }
        ]
      const d = demands.find((x) => x.key.toUpperCase() === it.key)
      if (!d) return [{ id: `cmd:${i}`, group, label: `Nenhuma demanda ${it.key}`, icon: <Wand2 size={14} />, run: () => showToast(`Não achei a demanda ${it.key}.`) }]
      const save = async (patch: Partial<Demand>, msg: string) => {
        await window.api.saveDemand({ ...d, ...patch })
        showToast(msg, true)
      }
      const label = `${d.key}${d.title ? ` · ${d.title}` : ''}`
      if (it.kind === 'open') return [{ id: `cmd:${i}`, group, label: `Abrir ${label}`, icon: <ClipboardList size={14} />, run: () => setDemandOpen({ id: d.id }) }]
      if (it.kind === 'archive') return [{ id: `cmd:${i}`, group, label: `Arquivar ${label}`, icon: <Archive size={14} />, run: () => save({ archived: { at: Date.now() } }, `${d.key} arquivada.`) }]
      if (it.kind === 'hide') return [{ id: `cmd:${i}`, group, label: `Ocultar ${label} do painel`, icon: <EyeOff size={14} />, run: () => save({ hidden: true }, `${d.key} oculta do painel.`) }]
      if (it.kind === 'pause') return [{ id: `cmd:${i}`, group, label: `Pausar ${label}`, icon: <Pause size={14} />, run: () => save({ paused: { at: Date.now() } }, `${d.key} pausada.`) }]
      if (it.kind !== 'wait') return []
      return [
        {
          id: `cmd:${i}`,
          group,
          label: `${label}: ${WAIT_LABEL[it.reason].toLowerCase()}`,
          icon: <Clock size={14} />,
          run: () => save({ waiting: { reason: it.reason, at: Date.now() } }, `${d.key}: ${WAIT_LABEL[it.reason].toLowerCase()}.`)
        }
      ]
    })

  const paletteItems = buildPaletteItems({
    config, away, demands, remote, runStates, activate, focusConsole, log, showToast, openProjectTerminal, openSettings,
    projectName, runScript, togglePresence, setConfig, setConsoleTarget, setMode, setProjectModal, setScriptModal,
    setShotsProject, setDemandOpen, setCostsOpen, setDailyOpen, setHistoryOpen, setQueueOpen
  }).concat(
    approvingAll
      ? [{ id: 'approve-all-off', group: 'Permissões', label: 'Parar de aprovar tudo', icon: <Unlock size={14} />, run: () => void window.api.approveAllFor(0) }]
      : [
          { id: 'approve-all-2h', group: 'Permissões', label: 'Aprovar tudo por 2h (todas as demandas)', hint: 'push, apagar e reset continuam perguntando', icon: <Unlock size={14} />, run: () => void window.api.approveAllFor(120) },
          { id: 'approve-all-8h', group: 'Permissões', label: 'Aprovar tudo por 8h (todas as demandas)', hint: 'push, apagar e reset continuam perguntando', icon: <Unlock size={14} />, run: () => void window.api.approveAllFor(480) }
        ]
  )

  const runningTabs = new Set(order.filter((k) => tabs[k]?.running.length))
  const globalScripts = config.scripts.filter((s) => s.target.kind !== 'project')

  return (
    <div className="flex h-full flex-col">
      <Header
        status={config.status}
        nearby={!!config.nearbySince}
        onNearby={async (on) => setConfig(await window.api.setNearby(on))}
        onToggle={togglePresence}
        watcher={watcher}
        watcherEnabled={config.watcher.enabled}
        onToggleWatcher={async () => {
          // Bloqueado (ex: Google Chat não configurado): desliga se estava ligado e leva ao guia que falta
          if (watcher.phase === 'blocked') {
            if (config.watcher.enabled) setConfig(await window.api.setWatcherEnabled(false))
            showToast(`Vigia não ligou: ${watcher.reason}`)
            return openSettings('setup', 'gchat')
          }
          // Sem o Google Chat configurado o Vigia não tem o que olhar: nem liga
          if (!config.watcher.enabled && !config.integrations.gchat.enabled) {
            showToast('O Vigia precisa do Google Chat configurado. Abri o guia para você.')
            return openSettings('setup', 'gchat')
          }
          // Ligado sozinho pelo Ausente também desliga (fica desligado até você voltar)
          setConfig(await window.api.setWatcherEnabled(watcher.phase === 'off'))
        }}
        onOpenSettings={() => openSettings()}
        onGo={goTo}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenQueue={() => setQueueOpen({})}
        onOpenCosts={() => setCostsOpen(true)}
        queueCount={queueState.tasks.filter((t) => t.status === 'pendente' || t.status === 'rodando').length}
        queueRunning={queueState.tasks.some((t) => t.status === 'rodando')}
        costGuard={costGuard}
        busy={queueState.tasks.some((t) => t.status === 'rodando') || watcher.phase === 'checking' || demandsBusy.length > 0}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenBoard={() => setBoardOpen(true)}
      />
      {termUpdate && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-violet/30 bg-violet/10 px-5 py-2 text-xs text-zinc-200" data-testid="update-restart">
          <span>Atualizando pelo terminal. Quando ele disser <b>Pronto!</b>, reinicie o Hélice para abrir a versão nova.</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => void restartWithCheck()} className="cursor-pointer rounded-lg bg-violet/25 px-3 py-1 font-medium text-white hover:bg-violet/35">
              Reiniciar o Hélice
            </button>
            <button type="button" onClick={() => setTermUpdate(false)} className="cursor-pointer rounded-lg px-2 py-1 text-zinc-400 hover:bg-white/5" title="Esconder">
              ✕
            </button>
          </span>
        </div>
      )}
      {update?.phase === 'available' && !termUpdate && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-violet/30 bg-violet/10 px-5 py-2 text-xs text-zinc-200" data-testid="update-available">
          <span>
            ✨ Versão <b>{update.version}</b> disponível.
            {(update.kind === 'deb' ? ' Pelo terminal é mais rápido (o apt pede sua senha lá).' : update.kind === 'mac' ? ' Pelo terminal ele baixa e troca o app em Aplicativos.' : '')}
          </span>
          <span className="flex gap-2">
            {(update.kind === 'deb' || update.kind === 'mac') && (
              <button
                type="button"
                onClick={() => void window.api.updateViaTerminal().then((r) => (r.ok ? setTermUpdate(true) : showToast(r.message)))}
                className="cursor-pointer rounded-lg bg-violet/25 px-3 py-1 font-medium text-white hover:bg-violet/35"
              >
                Atualizar pelo terminal
              </button>
            )}
            <button type="button" onClick={() => window.api.downloadUpdate()} className="cursor-pointer rounded-lg px-3 py-1 text-zinc-300 hover:bg-white/5">
              {update.kind === 'mac' ? 'Abrir a página da versão' : 'Baixar pelo app'}
            </button>
          </span>
        </div>
      )}
      {update?.phase === 'ready' && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-violet/30 bg-violet/10 px-5 py-2 text-xs text-zinc-200">
          <span>
            ✨ Versão <b>{update.version}</b> baixada e pronta.{' '}
            {away || Object.values(runStates).some((r) => r.state === 'running' || r.state === 'starting')
              ? 'Reiniciar vai parar por alguns segundos o Vigia, o Remote Control e os projetos em execução.'
              : 'Leva poucos segundos.'}
          </span>
          <button
            type="button"
            onClick={() => void installWithCheck()}
            className="cursor-pointer rounded-lg bg-violet/25 px-3 py-1 font-medium text-white hover:bg-violet/35"
          >
            Reiniciar e atualizar
          </button>
        </div>
      )}
      {!away && vigiaOn && (
        <VigiaBanner
          watcher={watcher}
          onRunNow={() => window.api.watcherRunNow()}
          onTurnOff={async () => setConfig(await window.api.setWatcherEnabled(false))}
        />
      )}
      {away && (
        <AwayBanner since={config.statusSince} watcher={watcher} remoteActive={activeRemote.length} onBack={togglePresence} />
      )}
      {!away && config.nearbySince > 0 && (
        <NearbyMode
          since={config.nearbySince}
          cfg={config.general.nearby}
          approvals={approvalQueue}
          demands={demands}
          onOpenDemand={(id) => setDemandOpen({ id })}
          onBack={async () => setConfig(await window.api.setNearby(false))}
        />
      )}

      <main className="relative flex min-h-0 min-w-0 flex-1 gap-3 overflow-x-hidden p-4">
        <div className="min-h-0 min-w-0 flex-1">
        <ProjectsPanel
          wide={!actionsPinned}
          projects={config.projects}
          accounts={config.accounts}
          scripts={config.scripts}
          branches={branches}
          remote={remote}
          runStates={runStates}
          runningTabs={runningTabs}
          onAdd={() => setProjectModal({ open: true, item: null })}
          onEdit={(p) => setProjectModal({ open: true, item: p })}
          onDelete={(p) => setConfirm({ kind: 'project', item: p })}
          onRefreshBranches={() => refreshBranches(config.projects)}
          onAddScript={(projectId) => setScriptModal({ open: true, item: null, preset: `project:${projectId}` })}
          onOpenTerminal={openProjectTerminal}
          onError={showToast}
          scriptActions={scriptActions}
          profiles={config.profiles}
          demands={demands}
          demandsBusy={demandsBusy}
          onOpenDemand={(d) => setDemandOpen({ id: d.id })}
          gitInfos={gitInfos}
          onOpenShots={setShotsProject}
          onGitDiff={(p, mode) => setDiffFor({ projectId: p.id, mode: mode ?? 'local' })}
          onGitResult={(r) => {
            if (!r.ok) showToast(r.message)
            else log('success', `[Git] ${r.message}`)
            refreshBranches(config.projects)
          }}
          onNewDemand={(projectId, preset) => setDemandOpen({ draft: { ...newDemand(projectId), ...(preset ?? {}) } })}
        />
        </div>
        {actionsPinned ? (
          <div className="min-h-0 w-[min(440px,38%)] shrink-0">
            <ScriptsPanel
              scripts={globalScripts}
              projects={config.projects}
              runningTabs={runningTabs}
              onAdd={() => setScriptModal({ open: true, item: null, preset: 'ask' })}
              actions={scriptActions}
              pinned
              onTogglePin={() => pinActions(false)}
            />
          </div>
        ) : (
          <>
            {/* Ações globais recolhidas: aba fina na lateral (nome no hover); clicar abre a gaveta com a máscara das janelas */}
            <div
              className="flex w-9 shrink-0 cursor-pointer flex-col items-center gap-2 rounded-2xl border border-line bg-card py-2 transition-colors hover:border-violet/50 hover:bg-card-2"
              onClick={() => setActionsOpen(true)}
              title={`Ações globais (${globalScripts.length}): clique para abrir`}
              data-testid="actions-rail-area"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setActionsOpen(true)
                }}
                data-testid="actions-rail"
                aria-label="Ações globais"
                data-tip={`Ações globais (${globalScripts.length})`}
                title={`Ações globais (${globalScripts.length}): scripts que servem para qualquer projeto`}
                className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-purple hover:bg-white/5"
              >
                <Globe2 size={15} />
                {globalScripts.some((s) => runningTabs.has(`script:${s.id}`)) && (
                  <span className="absolute -top-0.5 -right-0.5 h-2 w-2 animate-pulse rounded-full bg-violet" title="Tem ação rodando" />
                )}
              </button>
              {globalScripts.some((s) => s.favorite) && (
                <div className="border-t border-line pt-2">
                  <FavoriteScripts scripts={globalScripts} runningTabs={runningTabs} actions={scriptActions} vertical />
                </div>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  pinActions(true)
                }}
                title="Expandir as ações globais (coluna ao lado dos projetos)"
                data-testid="actions-expand"
                className="mt-auto flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-zinc-500 hover:bg-white/5 hover:text-zinc-200"
              >
                <PanelRightOpen size={14} />
              </button>
            </div>
            {actionsOpen && (
              <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && setActionsOpen(false)}>
                <div className="animate-drawer absolute top-3 right-3 bottom-3 w-[min(460px,calc(100vw-1.5rem))] shadow-2xl">
                  <ScriptsPanel
                    scripts={globalScripts}
                    projects={config.projects}
                    runningTabs={runningTabs}
                    onAdd={() => setScriptModal({ open: true, item: null, preset: 'ask' })}
                    actions={scriptActions}
                    onTogglePin={() => pinActions(true)}
                    onClose={() => setActionsOpen(false)}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <AlertsBar
        alerts={config.alerts}
        scripts={config.scripts}
        projects={config.projects}
        replies={config.replies}
        rules={config.rules}
        onApprove={approveAlert}
        onDismiss={dismissAlert}
        onApproveAndRun={approveAndRun}
        onEdit={async (id, patch, remember) => setConfig(await window.api.editAlert(id, patch, remember))}
        onClearResolved={async () => setConfig(await window.api.clearResolvedAlerts())}
      />

      <TerminalsPanel
        tabs={tabs}
        order={order}
        active={activeTab}
        onActivate={(k) => activate(k)}
        open={termOpen}
        onToggleOpen={() => setTermOpen((o) => !o)}
        expanded={config.ui.consoleExpanded}
        onToggleExpand={toggleExpand}
        onCloseTab={closeTab}
        onClearTab={clearTab}
        shortHistory={config.ui.shortHistory}
        onStopTab={stopTab}
        stopping={stoppingTabs.has(activeTab)}
        inputTarget={
          stdinRunId
            ? 'stdin'
            : activeTab.startsWith('demand:')
              ? 'demand'
              : termOpen && config.ui.consoleMode === 'terminal' && activeTab.startsWith('project:')
              ? 'project'
              : 'normal'
        }
        mode={config.ui.consoleMode}
        onModeChange={setMode}
        onSubmit={submitConsole}
        onNewChat={() => {
          const mode = config.ui.consoleMode
          setChatSessions((s) => {
            const next = { ...s }
            delete next[`${mode}:${consoleCwd}`]
            return next
          })
          log('info', '— nova conversa —', mode === 'terminal' ? 'console' : mode)
        }}
        hasChat={!!chatSessions[`${config.ui.consoleMode}:${consoleCwd}`]}
        targets={[
          ...config.projects.map((p) => ({ value: p.id, label: p.name })),
          { value: 'global', label: 'Global (Home)' }
        ]}
        target={consoleTarget}
        onTargetChange={setConsoleTarget}
        cwdLabel={shortPath(consoleCwd, 60)}
      />

      <AskTextHost />
      <Dictation enabled={config.ai.dictation?.enabled !== false} />
      <ApproveAllChip until={config.general.approveAllUntil ?? 0} />
      {focusAsk && (
        <div className="fixed right-4 bottom-4 z-[70] w-96 space-y-2 rounded-xl border border-violet/50 bg-card p-3 text-xs shadow-2xl" data-testid="focus-ask">
          <div className="text-zinc-100">
            Você foi para a branch de <b className="font-mono text-purple">{focusAsk.demand.key}</b>. Focar nela e pausar {focusAsk.others.map((x) => x.key).join(', ')}?
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setFocusAsk(null)}>
              Agora não
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                const f = focusAsk
                setFocusAsk(null)
                const at = Date.now()
                for (const x of f.others) await window.api.saveDemand({ ...x, paused: { at, note: `pausada para focar em ${f.demand.key}` } })
                if (f.demand.status !== 'dev' || f.demand.paused) await window.api.saveDemand({ ...f.demand, status: 'dev', paused: null })
                showToast(`Foco em ${f.demand.key}; ${f.others.length} pausada(s).`, true)
              }}
            >
              Focar e pausar
            </Button>
          </div>
        </div>
      )}
      {scriptDone.length > 0 && (
        <div className="fixed right-4 bottom-4 z-[70] flex w-80 flex-col gap-2" data-testid="script-done">
          {scriptDone.map((x) => (
            <div key={x.tab} className="animate-modal rounded-xl border border-line bg-card p-3 shadow-2xl">
              <div className="flex items-start gap-2 text-xs">
                <span className={x.code === 0 ? 'text-purple' : 'text-red-300'}>{x.code === 0 ? '✔' : '✖'}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-zinc-100" title={x.title}>
                    {x.title}
                  </div>
                  <div className="text-[11px] text-zinc-500">{x.code === 0 ? 'Script finalizado' : `Terminou com erro (código ${x.code ?? '?'})`}</div>
                </div>
              </div>
              <div className="mt-2 flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setScriptDone((l) => l.filter((y) => y.tab !== x.tab))}>
                  Manter o terminal
                </Button>
                <Button
                  size="sm"
                  variant={x.code === 0 ? 'primary' : 'outline'}
                  onClick={() => {
                    closeTab(x.tab)
                    manualScripts.current.delete(x.tab)
                    setScriptDone((l) => l.filter((y) => y.tab !== x.tab))
                  }}
                >
                  Fechar o terminal
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {toast && (
        <div
          className={cn(
            'animate-modal fixed right-4 bottom-20 z-[70] max-w-sm rounded-xl border bg-card px-4 py-3 text-sm shadow-2xl',
            toastOk ? 'border-violet/50 text-zinc-100' : 'border-red-500/40 text-red-200'
          )}
        >
          {toastOk ? '✓ ' : ''}
          {toast}
        </div>
      )}

      {(() => {
        const current = demandOpen && ('id' in demandOpen ? demands.find((x) => x.id === demandOpen.id) : demandOpen.draft)
        return (
          <DemandModal
            open={!!current}
            demand={current ?? null}
            isNew={!!demandOpen && 'draft' in demandOpen}
            busy={current ? demandsBusy.find((b) => b.demandId === current.id) : undefined}
            siblings={current ? demands.filter((x) => x.id !== current.id && !x.archived && x.key.toUpperCase() === current.key.toUpperCase()) : []}
            devOthers={current ? demands.filter((x) => x.id !== current.id && x.projectId === current.projectId && x.status === 'dev' && !x.paused && !x.archived) : []}
            projects={config.projects}
            currentBranch={current ? branches[current.projectId] : undefined}
            git={current ? gitInfos[current.projectId] : undefined}
            onGitChanged={() => refreshBranches(config.projects)}
            onClose={() => {
              setDemandOpen(null)
              refreshBranches(config.projects)
            }}
            onCreated={(d) => setDemandOpen({ id: d.id })}
            onDeleted={() => setDemandOpen(null)}
            onQueue={(d) => {
              setDemandOpen(null)
              setQueueOpen({ demandId: d.id })
            }}
            onShowDiff={(projectId, mode, dm) => setDiffFor({ projectId, mode, key: dm.key, title: dm.title })}
            onOpenTerminal={(d) => {
              setDemandOpen(null)
              ensureTab(`demand:${d.id}`, `${d.key}`)
              activate(`demand:${d.id}`)
            }}
          />
        )
      })()}
      <DiffModal
        open={!!diffFor}
        project={config?.projects.find((p) => p.id === diffFor?.projectId) ?? null}
        initialMode={diffFor?.mode ?? 'local'}
        demandKey={diffFor?.key}
        demandTitle={diffFor?.title}
        onClose={() => setDiffFor(null)}
        onResult={(r) => showToast(r.message, r.ok)}
      />
      <DailyModal open={dailyOpen} onClose={() => setDailyOpen(false)} />
      <WorklogModal onResult={(r) => showToast(r.message, r.ok)} />
      <BranchJourneyPrompt branches={branches} demands={demands} />
      <ShotsModal project={shotsProject} onClose={() => setShotsProject(null)} />
      <QueueModal
        open={!!queueOpen}
        onClose={() => setQueueOpen(null)}
        config={config}
        demands={demands}
        queue={queueState}
        preset={queueOpen}
        onSaveSettings={async (q) => setConfig(await window.api.saveSettings({ queue: q }))}
        onOpenTerminal={(t) => {
          setQueueOpen(null)
          const tab = t.demandId ? `demand:${t.demandId}` : 'fila'
          ensureTab(tab, t.demandId ? demands.find((d) => d.id === t.demandId)?.key ?? 'Demanda' : 'Fila')
          activate(tab)
        }}
      />
      <CostsModal
        open={costsOpen}
        onClose={() => setCostsOpen(false)}
        config={config}
        demands={demands}
        guard={costGuard}
        onSaveLimit={async (v) => setConfig(await window.api.saveSettings({ costs: { dailyLimitUsd: v } }))}
      />
      <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} projects={config.projects} />
      <DemandBoard
        open={boardOpen}
        onClose={() => setBoardOpen(false)}
        demands={demands}
        busy={demandsBusy}
        queued={queueState.tasks.filter((t) => t.status === 'pendente' && t.demandId).map((t) => t.demandId!)}
        branches={branches}
        projects={config.projects}
        staleDays={config.general.staleDays}
        onOpen={(id) => setDemandOpen({ id })}
        onNew={(d) => setDemandOpen({ draft: d })}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={paletteItems}
        search={(q) => [
          ...commandItems(q),
          ...searchDemands(demands, q, 15).map((h) => ({
            id: `found:${h.demandId}`,
            group: 'Achado nas demandas',
            label: `${h.key}: ${h.title}`,
            hint: h.where,
            detail: h.snippet,
            icon: <Search size={14} />,
            run: () => setDemandOpen({ id: h.demandId })
          }))
        ]}
      />

      <ProjectModal
        projects={config?.projects ?? []}
        accounts={config?.accounts ?? []}
        open={projectModal.open}
        initial={projectModal.item}
        onClose={() => setProjectModal({ open: false, item: null })}
        onSave={(p) => save(window.api.saveProject(p))}
      />
      <ScriptModal
        open={scriptModal.open}
        initial={scriptModal.item}
        presetTarget={scriptModal.preset}
        projects={config.projects}
        onClose={() => setScriptModal({ open: false, item: null })}
        onSave={(s) => save(window.api.saveScript(s))}
      />
      <VariablesModal
        script={runPrompt?.script ?? null}
        projects={config.projects}
        initialValues={runPrompt?.initial}
        initialProjectId={runPrompt?.projectId ?? (consoleTarget !== 'global' ? consoleTarget : undefined)}
        onClose={() => {
          setRunPrompt(null)
          // Tem outro projeto do mesmo pedido: abre a confirmação dele em seguida
          if (runQueue.length) {
            const [next, ...rest] = runQueue
            setRunQueue(rest)
            setTimeout(() => setRunPrompt(next), 80)
          }
        }}
        onRun={(values, projectId) => runPrompt && doRun(runPrompt.script, values, projectId)}
      />
      <ApprovalModal
        queue={approvalQueue}
        onRespond={(id, d) => {
          setApprovalQueue((q) => q.filter((x) => x.id !== id))
          window.api.respondApproval(id, d)
        }}
      />
      <SettingsModal
        open={settingsOpen}
        config={config}
        watcher={watcher}
        initialTab={settingsAt.tab}
        focus={settingsAt.focus}
        onClose={() => setSettingsOpen(false)}
      />
      <GoOnlineModal
        open={goOnlineOpen}
        sessions={activeRemote}
        onClose={() => setGoOnlineOpen(false)}
        onChoose={goOnline}
      />
      <ConfirmModal
        open={!!confirm}
        title={confirm?.kind === 'project' ? 'Excluir projeto?' : 'Excluir script?'}
        message={
          confirm?.kind === 'project' ? (
            <>
              <b className="text-zinc-200">{confirm.item.name}</b> sai da lista (a pasta no disco não é tocada). Se ele
              estiver rodando, é parado. Os scripts dele viram ações globais.
            </>
          ) : (
            <>
              <b className="text-zinc-200">{confirm?.item.name}</b> será removido.
            </>
          )
        }
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return
          if (confirm.kind === 'project') save(window.api.deleteProject(confirm.item.id))
          else save(window.api.deleteScript(confirm.item.id))
        }}
      />
    </div>
  )
}

/** Aviso "aprovando tudo até HH:MM" (some sozinho quando vence) */
function ApproveAllChip({ until }: { until: number }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (until <= Date.now()) return
    const t = setTimeout(() => setTick((x) => x + 1), until - Date.now() + 500)
    return () => clearTimeout(t)
  }, [until])
  if (until <= Date.now()) return null
  return (
    <div className="fixed bottom-3 left-3 z-[60] flex items-center gap-2 rounded-full border border-violet/50 bg-card/95 px-3 py-1.5 text-[11px] text-purple shadow-xl" data-testid="approve-all-chip">
      <Unlock size={12} /> Aprovando tudo até {new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      <span className="text-zinc-500">(menos push, apagar e reset)</span>
      <button type="button" className="cursor-pointer text-zinc-300 hover:underline" onClick={() => void window.api.approveAllFor(0)}>
        parar
      </button>
    </div>
  )
}
