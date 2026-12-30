import { Activity, AlertTriangle, AppWindow, Boxes, Braces, Camera, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Code2, Copy, ExternalLink, FlaskConical, FolderGit2, GitBranch, History, Link2, Loader2, Pencil, Play, Plus, Radio, RefreshCw, RotateCcw, RotateCw, ScrollText, Smartphone, Square, SquareTerminal, Trash2, X, ArrowUp, ArrowDown, Pause, PictureInPicture2, Minimize2 } from 'lucide-react'
import { pendingQuestions } from '@shared/questions'
import { PrBadge } from './demand/shared'
import { sortDemands, focusFirst, isOnBranch } from '@shared/order'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AccountProfile, Demand, DemandBusy, JiraSuggestion, GitInfo, OpResult, Project, ProjectRunState, RemoteSession, Script, WorkProfile } from '@shared/types'
import { EnvModal, LogModal, PortOwnerChip, ProfilesMenu, SyncLinkedMenu } from './ProjectTools'
import { ClaudeSessionsModal } from './ClaudeSessions'
import { statusInfo } from './DemandModal'
import { Button, EmptyState, IconButton } from './ui'
import { FavoriteScripts, ScriptRow, type ScriptActions } from './ScriptsPanel'
import { cn, fmtDuration, shortPath } from '../lib/utils'

export function ProjectsPanel({
  wide,
  projects,
  scripts,
  branches,
  remote,
  runStates,
  runningTabs,
  onAdd,
  onEdit,
  onDelete,
  onRefreshBranches,
  onAddScript,
  onOpenTerminal,
  onError,
  scriptActions,
  profiles,
  demands,
  demandsBusy,
  onOpenDemand,
  onNewDemand,
  accounts = [],
  gitInfos,
  onGitDiff,
  onGitResult,
  onOpenShots
}: {
  /** Ações globais contraídas: sobra largura, listas em duas colunas */
  wide?: boolean
  onOpenShots: (p: Project) => void
  demands: Demand[]
  demandsBusy: DemandBusy[]
  onOpenDemand: (d: Demand) => void
  onNewDemand: (projectId: string, preset?: Partial<Pick<Demand, 'key' | 'title' | 'noCard'>>) => void
  gitInfos: Record<string, GitInfo | null | undefined>
  onGitDiff: (p: Project, mode?: 'local' | 'log') => void
  onGitResult: (r: OpResult) => void
  projects: Project[]
  /** Todos os scripts; o card mostra os que pertencem ao projeto */
  scripts: Script[]
  branches: Record<string, string | null | undefined>
  remote: Record<string, RemoteSession | undefined>
  runStates: Record<string, ProjectRunState | undefined>
  runningTabs: Set<string>
  onAdd: () => void
  onEdit: (p: Project) => void
  onDelete: (p: Project) => void
  onRefreshBranches: () => void
  onAddScript: (projectId: string) => void
  onOpenTerminal: (projectId: string) => void
  onError: (msg: string) => void
  scriptActions: ScriptActions
  /** Grupos de projetos (sobem juntos) */
  profiles: WorkProfile[]
  /** Contas das IAs (Configurações → IAs → Contas) */
  accounts?: AccountProfile[]
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed)
  const [filter, setFilterState] = useState<string>(loadFilter)
  const suggestions = useJiraSuggestions()
  const setFilter = (v: string) => {
    setFilterState(v)
    saveFilter(v)
  }
  const accOf = (p: Project) => (accounts.some((a) => a.id === p.accountId) ? p.accountId! : '')
  // Conta apagada (ou filtro de outro PC): mostra tudo
  const activeFilter = accounts.length && (filter === '' || accounts.some((a) => a.id === filter)) ? filter : '*'
  const visible = activeFilter === '*' ? projects : projects.filter((p) => accOf(p) === activeFilter)
  // Escondidos pelo filtro, mas trabalhando: avisa no topo para não passar batido
  const hiddenBusy = projects.filter(
    (p) =>
      !visible.includes(p) &&
      (['running', 'starting'].includes(runStates[p.id]?.state ?? '') ||
        ['active', 'starting'].includes(remote[p.id]?.state ?? '') ||
        demandsBusy.some((b) => demands.find((d) => d.id === b.demandId)?.projectId === p.id))
  )
  const [envFor, setEnvFor] = useState<string | null>(null)
  const [logFor, setLogFor] = useState<string | null>(null)
  const [sessionsFor, setSessionsFor] = useState<string | null>(null)
  useEffect(() => {
    const h = (e: Event) => setLogFor(String((e as CustomEvent).detail))
    const s = (e: Event) => setSessionsFor(String((e as CustomEvent).detail))
    window.addEventListener('helice:open-log', h)
    window.addEventListener('helice:claude-sessions', s)
    return () => {
      window.removeEventListener('helice:open-log', h)
      window.removeEventListener('helice:claude-sessions', s)
    }
  }, [])
  const toolResult = (r: OpResult) => (r.ok ? onGitResult(r) : onError(r.message))
  const toggle = (id: string) =>
    setCollapsed((c) => {
      const n = new Set(c)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      saveCollapsed(n)
      return n
    })
  const allCollapsed = projects.length > 0 && projects.every((p) => collapsed.has(p.id))
  /** Recolhe só os que não estão fazendo nada (parados, sem Remote Control, sem demanda rodando) */
  const isBusy = (p: Project) =>
    ['running', 'starting', 'external'].includes(runStates[p.id]?.state ?? '') ||
    ['active', 'starting'].includes(remote[p.id]?.state ?? '') ||
    demandsBusy.some((b) => demands.find((d) => d.id === b.demandId)?.projectId === p.id)
  const idle = visible.filter((p) => !isBusy(p) && !collapsed.has(p.id))
  const collapseIdle = () => {
    const n = new Set(collapsed)
    for (const p of idle) n.add(p.id)
    saveCollapsed(n)
    setCollapsed(n)
  }
  const toggleAll = () => {
    const n = allCollapsed ? new Set<string>() : new Set(projects.map((p) => p.id))
    saveCollapsed(n)
    setCollapsed(n)
  }
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-card">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <FolderGit2 size={16} className="text-purple" />
          <h2 className="text-sm font-semibold text-zinc-100">Projetos</h2>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-zinc-500">{visible.length}</span>
          <RemoteBadge projects={projects} remote={remote} />
          {accounts.length > 0 && (
            <select
              data-testid="account-filter"
              value={activeFilter}
              onChange={(e) => setFilter(e.target.value)}
              title="Mostrar só os projetos de uma conta (não para nada do que está rodando)"
              className="h-7 cursor-pointer rounded-lg border border-line bg-card-2 px-2 text-[11px] text-zinc-300 outline-none hover:border-violet/60"
            >
              <option value="*">Todas as contas</option>
              <option value="">Padrão do PC</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          {hiddenBusy.length > 0 && (
            <button
              type="button"
              data-testid="hidden-busy"
              onClick={() => setFilter('*')}
              title={`Rodando em projetos escondidos pelo filtro:\n${hiddenBusy.map((p) => `• ${p.name}`).join('\n')}\nClique para mostrar todos.`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet/40 bg-violet/10 px-2 py-0.5 text-[11px] text-purple"
            >
              <Loader2 size={11} className="animate-spin" /> {hiddenBusy.length} em outra conta
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <ProfilesMenu profiles={profiles} projects={projects} onResult={toolResult} />
          {projects.length > 1 && idle.length > 0 && idle.length < visible.length && (
            <IconButton title={`Recolher os ${idle.length} parado(s) e deixar aberto só o que está rodando`} onClick={collapseIdle} data-testid="collapse-idle">
              <Minimize2 size={14} />
            </IconButton>
          )}
          {projects.length > 1 && (
            <IconButton title={allCollapsed ? 'Expandir todos os projetos' : 'Recolher todos os projetos'} onClick={toggleAll} data-testid="collapse-all">
              {allCollapsed ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
            </IconButton>
          )}
          <IconButton title="Atualizar branches" onClick={onRefreshBranches}>
            <RefreshCw size={14} />
          </IconButton>
          <Button variant="primary" size="sm" onClick={onAdd}>
            <Plus size={14} /> Projeto
          </Button>
        </div>
      </div>

      <div data-testid="panel-list" className="panel-scroll min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
        {projects.length === 0 && (
          <EmptyState
            icon={<FolderGit2 size={20} />}
            title="Nenhum projeto ainda"
            text="Cadastre as pastas onde você trabalha, como executar cada uma e os scripts de cada projeto."
          />
        )}

        <JiraSuggestBox list={suggestions.filter((x) => !x.projectId || !projects.some((p) => p.id === x.projectId))} projects={projects} onCreate={onNewDemand} />

        {projects.length > 0 && visible.length === 0 && (
          <EmptyState icon={<FolderGit2 size={20} />} title="Nenhum projeto nesta conta" text="Troque o filtro de contas no topo do painel para ver os outros." />
        )}

        {visible.map((p) => (
          <ProjectCard
            key={p.id}
            p={p}
            wide={wide}
            accountName={accounts.find((a) => a.id === accOf(p))?.name}
            suggestions={suggestions.filter((x) => x.projectId === p.id)}
            unassigned={suggestions.filter((x) => !x.projectId)}
            branch={branches[p.id]}
            session={remote[p.id]}
            run={runStates[p.id]}
            scripts={scripts.filter((s) => s.target.kind === 'project' && s.target.projectId === p.id)}
            projects={projects}
            runningTabs={runningTabs}
            onEdit={onEdit}
            onDelete={onDelete}
            onAddScript={onAddScript}
            onOpenTerminal={onOpenTerminal}
            onError={onError}
            scriptActions={scriptActions}
            demands={demands.filter((d) => d.projectId === p.id && !d.archived && !d.hidden)}
            demandsBusy={demandsBusy}
            onOpenDemand={onOpenDemand}
            onNewDemand={onNewDemand}
            git={gitInfos[p.id]}
            onGitDiff={onGitDiff}
            onGitResult={onGitResult}
            onOpenShots={onOpenShots}
            collapsed={collapsed.has(p.id)}
            onToggleCollapse={() => toggle(p.id)}
            onOpenEnv={() => setEnvFor(p.id)}
            onOpenLog={() => setLogFor(p.id)}
            onToolResult={toolResult}
          />
        ))}
        <EnvModal p={projects.find((x) => x.id === envFor) ?? null} onClose={() => setEnvFor(null)} onResult={toolResult} />
        <LogModal p={projects.find((x) => x.id === logFor) ?? null} onClose={() => setLogFor(null)} onResult={toolResult} />
        <ClaudeSessionsModal
          open={!!sessionsFor}
          onClose={() => setSessionsFor(null)}
          projectId={sessionsFor ?? ''}
          projectName={projects.find((x) => x.id === sessionsFor)?.name ?? ''}
          demands={demands}
        />
      </div>
    </section>
  )
}

const COLLAPSED_KEY = 'helice.projetosRecolhidos'

/** Liga/desliga lembrado neste PC (localStorage) */
function usePersistentBool(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : raw === '1'
    } catch {
      return initial
    }
  })
  const set = (next: boolean) => {
    setV(next)
    try {
      localStorage.setItem(key, next ? '1' : '0')
    } catch {
      /* só não lembra */
    }
  }
  return [v, set]
}
const FILTER_KEY = 'helice.filtroConta'

/** Filtro de contas do painel (só neste PC): '*' = todas, '' = padrão, ou o id da conta */
function loadFilter(): string {
  try {
    return localStorage.getItem(FILTER_KEY) ?? '*'
  } catch {
    return '*'
  }
}

function saveFilter(v: string) {
  try {
    localStorage.setItem(FILTER_KEY, v)
  } catch {
    /* sem armazenamento: só não lembra */
  }
}

/** Quais cards estão recolhidos (só neste PC; não vai para a sincronização) */
function loadCollapsed(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]')
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function saveCollapsed(s: Set<string>) {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...s]))
  } catch {
    /* sem armazenamento: só não lembra */
  }
}

function useTick(active: boolean) {
  const [, setN] = useState(0)
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setN((n) => n + 1), 15_000)
    return () => clearInterval(t)
  }, [active])
}

/** small: na linha das etiquetas (branch, alterados…), do mesmo tamanho delas; sem small: ao lado do botão Executar */
function RunChip({ p, run, small }: { p: Project; run: ProjectRunState | undefined; small?: boolean }) {
  const state = run?.state ?? 'stopped'
  useTick(state === 'running')
  if (!p.runCommand && state !== 'external' && run?.healthy === undefined) return null
  const port = p.port ? `:${p.port}` : ''
  const look = {
    stopped: { cls: 'border-line text-zinc-500', dot: 'bg-zinc-600', label: 'Parado' },
    starting: { cls: 'border-violet/40 text-purple', dot: 'bg-violet animate-pulse', label: 'Subindo…' },
    stopping: { cls: 'border-rose-400/40 text-rose-300', dot: 'bg-rose-400 animate-pulse', label: 'Parando…' },
    running: {
      cls: 'border-violet/40 bg-violet/10 text-purple',
      dot: 'bg-violet',
      label: `Rodando${run?.startedAt ? ' há ' + fmtDuration(Date.now() - run.startedAt) : ''}${port ? ' · ' + port : ''}`
    },
    crashed: {
      cls: 'border-red-500/40 bg-red-500/10 text-red-300',
      dot: 'bg-red-400',
      label: `Caiu (código ${run?.exitCode ?? '?'})`
    },
    external: {
      cls: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
      dot: 'bg-sky-400',
      label: `Rodando fora do app${port ? ' · ' + port : ''}`
    }
  }[state]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 border',
        small ? 'rounded-md px-1.5 py-0.5 text-[11px]' : 'h-7 rounded-lg px-2.5 text-xs',
        look.cls
      )}
      data-testid="run-chip"
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', look.dot)} />
      {look.label}
      {run?.healthy !== undefined && (
        <span title={p.healthUrl} className={run.healthy ? 'text-purple' : 'text-red-300'}>
          · {run.healthy ? 'respondendo' : 'sem resposta'}
        </span>
      )}
    </span>
  )
}

function ProjectCard({
  p,
  branch,
  session,
  run,
  scripts,
  projects,
  runningTabs,
  onEdit,
  onDelete,
  onAddScript,
  onOpenTerminal,
  onError,
  scriptActions,
  demands,
  demandsBusy,
  onOpenDemand,
  onNewDemand,
  git,
  onGitDiff,
  onGitResult,
  onOpenShots,
  collapsed,
  onToggleCollapse,
  onOpenEnv,
  onOpenLog,
  onToolResult,
  accountName,
  wide,
  suggestions = [],
  unassigned = []
}: {
  wide?: boolean
  /** Cards do Jira atribuídos a você, sem demanda, que parecem deste projeto */
  suggestions?: JiraSuggestion[]
  /** Cards do Jira que não casaram com nenhum projeto (aparecem recolhidos em todos) */
  unassigned?: JiraSuggestion[]
  /** Conta das IAs do projeto (vazio = a padrão do PC) */
  accountName?: string
  collapsed: boolean
  onToggleCollapse: () => void
  onOpenEnv: () => void
  onOpenLog: () => void
  onToolResult: (r: OpResult) => void
  demands: Demand[]
  demandsBusy: DemandBusy[]
  onOpenDemand: (d: Demand) => void
  onNewDemand: (projectId: string, preset?: Partial<Pick<Demand, 'key' | 'title' | 'noCard'>>) => void
  git: GitInfo | null | undefined
  onGitDiff: (p: Project, mode?: 'local' | 'log') => void
  onGitResult: (r: OpResult) => void
  onOpenShots: (p: Project) => void
  p: Project
  branch: string | null | undefined
  session: RemoteSession | undefined
  run: ProjectRunState | undefined
  scripts: Script[]
  projects: Project[]
  runningTabs: Set<string>
  onEdit: (p: Project) => void
  onDelete: (p: Project) => void
  onAddScript: (projectId: string) => void
  onOpenTerminal: (projectId: string) => void
  onError: (msg: string) => void
  scriptActions: ScriptActions
}) {
  // Scripts recolhidos por padrão (cartão mais limpo); lembra o que você abriu, por projeto
  const [showScripts, setShowScriptsRaw] = useState(() => {
    try {
      return localStorage.getItem(`helice.projScripts.${p.id}`) === '1'
    } catch {
      return false
    }
  })
  const setShowScripts = (v: boolean) => {
    setShowScriptsRaw(v)
    try {
      localStorage.setItem(`helice.projScripts.${p.id}`, v ? '1' : '0')
    } catch {
      /* só nesta sessão */
    }
  }
  // Aberto/fechado lembrado por projeto
  const [showDemands, setShowDemands] = usePersistentBool(`helice.demandas.${p.id}`, true)
  const [showDone, setShowDone] = useState(false)
  const [syncingJira, setSyncingJira] = useState(false)
  // Mesma ordem do quadro: alta primeiro, pausadas no fim
  // A da branch atual (em foco) vem primeiro
  const openDemands = focusFirst(sortDemands(demands.filter((d) => d.status !== 'feita')), branch)
  const doneCount = demands.length - openDemands.length
  /** Clique em andamento: mostra "Iniciando…/Parando…" até o estado mudar de verdade */
  const [busy, setBusy] = useState<null | 'start' | 'stop' | 'restart' | 'remote'>(null)
  const state = run?.state ?? 'stopped'
  const alive = state === 'running' || state === 'starting'
  const rcOn = !!session && session.state !== 'stopping'

  // Libera o botão quando o estado de execução ou do Remote Control muda
  useEffect(() => {
    if (busy === 'remote') return
    setBusy((b) => (b === 'start' && state === 'stopped' ? b : null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])
  useEffect(() => {
    if (busy === 'remote') setBusy(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.state, !!session])

  const act = async (kind: 'start' | 'stop' | 'restart', fn: () => Promise<{ ok: boolean; message: string } | void>) => {
    setBusy(kind)
    try {
      const r = await fn()
      if (r && !r.ok) onError(`${p.name}: ${r.message}`)
      else if (kind !== 'stop') {
        if (r && /Atenção:/.test(r.message)) onError(`${p.name}: ${r.message}`)
        onOpenTerminal(p.id)
      }
    } finally {
      // Segurança: nunca deixa o botão preso
      setTimeout(() => setBusy((b) => (b === kind ? null : b)), 1500)
    }
  }

  const toggleRemote = () => {
    setBusy('remote')
    window.api.remoteSetManual(p.id, !rcOn)
    setTimeout(() => setBusy((b) => (b === 'remote' ? null : b)), 8000)
  }

  const links = (p.linkedProjectIds ?? []).map((id) => projects.find((o) => o.id === id)?.name).filter(Boolean) as string[]
  const external = state === 'external'
  const stopping = state === 'stopping'
  const canStop = alive || stopping || (external && !!p.stopCommand)
  const runButton = p.runCommand || (external && p.stopCommand) ? (
    canStop ? (
      <>
        <Button
          size="sm"
          variant="danger"
          disabled={stopping || (!!busy && busy !== 'remote')}
          title={p.stopCommand ? `Para o processo e roda: ${p.stopCommand}` : 'Para este projeto'}
          onClick={() => act('stop', () => window.api.projectStop(p.id))}
        >
          {busy === 'stop' || stopping ? <Loader2 size={11} className="animate-spin" /> : <Square size={10} fill="currentColor" />}
          {busy === 'stop' || stopping ? 'Parando…' : 'Parar'}
        </Button>
        {alive && run?.runId && !collapsed && (
          <IconButton title="Acompanhar o terminal deste projeto numa janela flutuante (fica por cima das outras)" onClick={() => void window.api.miniOpen(`run:${run.runId}`)}>
            <PictureInPicture2 size={13} />
          </IconButton>
        )}
        {links.length > 0 && !stopping && (
          <Button
            size="sm"
            disabled={!!busy && busy !== 'remote'}
            data-testid="stop-group"
            title={`Para ${p.name} e ${links.join(', ')}`}
            onClick={() => act('stop', () => window.api.projectStop(p.id, { group: true }))}
          >
            <Square size={10} fill="currentColor" /> {collapsed ? `+${links.length}` : `Parar os ${links.length + 1}`}
          </Button>
        )}
      </>
    ) : (
      <>
        <Button
          size="sm"
          variant="primary"
          disabled={busy === 'start' || !p.runCommand}
          onClick={() => act('start', () => window.api.projectStart(p.id))}
          title={links.length ? `Só ${p.name}: ${p.runCommand}` : p.runCommand}
        >
          {busy === 'start' ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
          {busy === 'start' ? 'Iniciando…' : p.runExternal ? 'Executar ↗' : 'Executar'}
        </Button>
        {!p.runExternal && !collapsed && p.runCommand && (
          <IconButton
            title="Executar num terminal do sistema (não para quando o Hélice fecha ou atualiza). Para sempre ser assim, marque no cadastro do projeto."
            data-testid="start-external"
            onClick={() => act('start', () => window.api.projectStart(p.id, { external: true }))}
          >
            <ExternalLink size={13} />
          </IconButton>
        )}
        {links.length > 0 && !collapsed && p.runCommand && (
          <Button
            size="sm"
            disabled={busy === 'start'}
            data-testid="start-group"
            title={`Sobe ${links.join(', ')} primeiro (esperando responder) e depois ${p.name}`}
            onClick={() => act('start', () => window.api.projectStart(p.id, { group: true }))}
          >
            <Link2 size={12} /> Executar os {links.length + 1}
          </Button>
        )}
      </>
    )
  ) : null

  if (collapsed) {
    return (
      <div data-testid="project-card" data-collapsed="true" className="group flex min-w-0 items-center gap-2 rounded-xl border border-line bg-card-2 px-2.5 py-2 transition-colors hover:border-violet/40">
        <IconButton title="Expandir o projeto" onClick={onToggleCollapse} data-testid="project-collapse">
          <ChevronRight size={14} />
        </IconButton>
        <button type="button" onClick={onToggleCollapse} className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-medium text-zinc-100">
          {p.name}
          {branch && <span className="ml-2 font-mono text-[11px] font-normal text-purple">{branch}</span>}
        </button>
        {links.length > 0 && (
          <span title={`Ligado a: ${links.join(', ')}`} className="text-zinc-500">
            <Link2 size={12} />
          </span>
        )}
        <RunChip p={p} run={run} />
        {runButton}
      </div>
    )
  }

  return (
    <div data-testid="project-card" className="group min-w-0 rounded-xl border border-line bg-card-2 p-3 transition-colors hover:border-violet/40">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-1">
          <IconButton title="Recolher o projeto" onClick={onToggleCollapse} data-testid="project-collapse">
            <ChevronDown size={14} />
          </IconButton>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-medium text-zinc-100">{p.name}</span>
              {accountName && (
                <span
                  data-testid="project-account-chip"
                  title={`As IAs deste projeto rodam com a conta "${accountName}"`}
                  className="shrink-0 rounded-md border border-violet/40 px-1.5 py-px text-[10px] text-purple"
                >
                  {accountName}
                </span>
              )}
            </div>
            <div className="selectable mt-0.5 truncate font-mono text-[11px] text-zinc-500" title={p.path}>
              {shortPath(p.path, 52)}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center">
          {p.kind !== 'outro' && (
            <IconButton
              title={
                p.kind === 'back'
                  ? 'Checar a API: chama as rotas do projeto e confere o status de cada uma'
                  : p.kind === 'fullstack'
                    ? 'Telas e API: prints, erros do navegador e checagem das rotas'
                    : 'Telas: prints e erros do navegador'
              }
              tone="accent"
              data-testid="project-shots"
              onClick={() => onOpenShots(p)}
            >
              {p.kind === 'back' ? <Activity size={13} /> : <Camera size={13} />}
            </IconButton>
          )}
          <IconButton title="Abrir o terminal do sistema nesta pasta" tone="accent" onClick={() => window.api.openSystemTerminal(p.path).then((r) => !r.ok && onError(r.message))}>
            <AppWindow size={13} />
          </IconButton>
          <IconButton title="Editar projeto (nome, pasta, como executar, variáveis)" tone="accent" onClick={() => onEdit(p)}>
            <Pencil size={13} />
          </IconButton>
          <IconButton title="Excluir projeto" tone="danger" onClick={() => onDelete(p)}>
            <Trash2 size={13} />
          </IconButton>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {!p.path && (
          <span title="Veio da sincronização de outro PC: edite o projeto e escolha a pasta aqui" className="rounded-md border border-amber-400/50 px-1.5 py-0.5 text-[11px] text-amber-300">
            defina a pasta neste PC
          </span>
        )}
        <GitMenu p={p} branch={branch} git={git} onDiff={() => onGitDiff(p)} onLog={() => onGitDiff(p, 'log')} onResult={onGitResult} />
        {git && git.changed > 0 && (
          <button
            type="button"
            onClick={() => onGitDiff(p)}
            title={git.conflicts ? `${git.conflicts} arquivo(s) com conflito. Clique para ver as mudanças` : 'Arquivos alterados ou novos, sem commit. Clique para ver as mudanças'}
            className={cn(
              'cursor-pointer rounded-md border px-1.5 py-0.5 text-[11px] hover:bg-white/5',
              git.conflicts ? 'border-red-500/40 text-red-300' : 'border-amber-400/40 text-amber-300'
            )}
          >
            {git.conflicts ? `⚠ ${git.conflicts} conflito(s)` : `● ${git.changed} alterado${git.changed > 1 ? 's' : ''}`}
          </button>
        )}
        {git && (git.ahead > 0 || git.behind > 0) && (
          <button
            type="button"
            onClick={() => onGitDiff(p, 'log')}
            title={`${git.ahead} commit(s) seu(s) sem push · ${git.behind} commit(s) novo(s) no remoto (${git.upstream}). Clique para ver o histórico`}
            className="cursor-pointer rounded-md border border-sky-500/40 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 hover:bg-white/5"
          >
            {git.ahead > 0 && `↑${git.ahead}`}
            {git.ahead > 0 && git.behind > 0 && ' '}
            {git.behind > 0 && `↓${git.behind}`}
          </button>
        )}
        {git && !git.upstream && git.branch && git.branch !== git.base && git.branch !== '(detached)' && (
          <span title="Esta branch ainda não existe no remoto" className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-zinc-500">
            sem push
          </span>
        )}
        <RunChip p={p} run={run} small />
        {links.length > 0 && (
          <span
            title="Projetos ligados: dá para subir, parar e sincronizar as branches juntos"
            className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11px] text-zinc-400"
          >
            <Link2 size={11} /> ligado a {links.join(', ')}
          </span>
        )}
        {links.length > 0 && p.path && <SyncLinkedMenu p={p} names={links} onResult={onToolResult} />}
        {state === 'external' && p.port && <PortOwnerChip port={p.port} onResult={onToolResult} />}
      </div>

      {/* Variáveis do projeto (clique para editar) */}
      {p.vars.length > 0 && (
        <button
          type="button"
          onClick={() => onEdit(p)}
          title="Variáveis do projeto: usadas nas ações globais como {{projeto.chave}}. Clique para editar."
          className="mt-2 flex w-full cursor-pointer flex-wrap items-center gap-1 text-left"
        >
          <Braces size={11} className="text-zinc-600" />
          {p.vars.map((v) => (
            <span key={v.key} className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              <span className="text-zinc-500">{v.key}</span>
              <span className="text-zinc-600">=</span>
              {v.value || <i className="text-zinc-600">vazio</i>}
            </span>
          ))}
        </button>
      )}

      {/* Ações do projeto */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {runButton}
        {alive && p.runCommand && (
          <Button size="sm" disabled={!!busy && busy !== 'remote'} onClick={() => act('restart', () => window.api.projectRestart(p.id))}>
            {busy === 'restart' ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
            {busy === 'restart' ? 'Reiniciando…' : 'Reiniciar'}
          </Button>
        )}
        <Button size="sm" onClick={() => onOpenTerminal(p.id)} title="Abrir o terminal deste projeto">
          <SquareTerminal size={12} /> Terminal
        </Button>
        {p.path && (
          <Button
            size="sm"
            data-testid="project-editor"
            title="Abrir o projeto no editor (escolha qual em Configurações → Geral)"
            onClick={() => void window.api.openEditor(p.id).then((r) => !r.ok && onToolResult(r))}
          >
            <Code2 size={12} /> Editor
          </Button>
        )}
        {p.path && (
          <Button size="sm" onClick={onOpenEnv} title="Contas do projeto (git e Claude), containers do Docker (shell, log, reiniciar, comandos) e troca de .env" data-testid="project-env">
            <Boxes size={12} /> Ambiente
          </Button>
        )}
        <Button
          size="sm"
          onClick={() => window.dispatchEvent(new CustomEvent('helice:claude-sessions', { detail: p.id }))}
          title="Conversas do Claude Code nesta pasta (histórico local): ler e continuar no terminal"
          data-testid="project-sessions"
        >
          <History size={12} /> Conversas
        </Button>
        {p.logSource && p.logSource.kind !== 'none' && (
          <Button size="sm" onClick={onOpenLog} title="Log da aplicação ao vivo, com filtro e análise pelo Claude" data-testid="project-log">
            <ScrollText size={12} /> Log
          </Button>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={rcOn}
          onClick={toggleRemote}
          disabled={busy === 'remote'}
          title={
            rcOn
              ? 'Desligar o Remote Control deste projeto'
              : 'Ligar o Remote Control deste projeto agora' +
                (p.remoteEnabled ? ' (ele também liga sozinho no modo Ausente)' : '')
          }
          className={cn(
            'ml-auto inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors',
            rcOn ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-line text-zinc-500 hover:text-zinc-200'
          )}
        >
          {busy === 'remote' ? <Loader2 size={12} className="animate-spin" /> : <Radio size={12} className={session?.state === 'active' ? 'animate-pulse' : ''} />}
          {busy === 'remote' ? (rcOn ? 'Desligando…' : 'Ligando…') : 'Remote'}
          <span className={cn('relative h-3.5 w-6 rounded-full transition-colors', rcOn ? 'bg-emerald-500' : 'bg-zinc-700')}>
            <span
              className={cn(
                'absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all',
                rcOn ? 'left-3' : 'left-0.5'
              )}
            />
          </span>
        </button>
      </div>

      {session && <RemotePanel session={session} projectPath={p.path} />}

      {/* Demandas do projeto */}
      <div className="mt-2.5 border-t border-line pt-2">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowDemands(!showDemands)}
            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
          >
            {showDemands ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            Demandas ({openDemands.length})
            {!showDemands && suggestions.length > 0 && <span className="normal-case tracking-normal text-purple">· {suggestions.length} novo(s) no Jira</span>}
          </button>
          {/* Recolhida: as em desenvolvimento (e as com a IA trabalhando) ficam à mão, só o número */}
          {!showDemands && (
            <div className="ml-2 mr-auto flex min-w-0 flex-wrap items-center gap-1" data-testid="demand-chips">
              {openDemands
                .filter((d) => isOnBranch(d, branch) || d.status === 'dev' || demandsBusy.some((x) => x.demandId === d.id) || d.chatPending)
                .slice(0, 6)
                .map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpenDemand(d)}
                    title={`${d.key} · ${d.title || d.jira?.summary || ''}${isOnBranch(d, branch) ? ' · em foco (branch atual)' : ''}`}
                    className={cn(
                      'flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-px font-mono text-[10px] text-purple hover:border-violet/50',
                      isOnBranch(d, branch) ? 'border-violet/60 bg-violet/15 text-white' : 'border-line bg-bg/60'
                    )}
                  >
                    {isOnBranch(d, branch) && <GitBranch size={9} />}
                    {(demandsBusy.some((x) => x.demandId === d.id) || d.chatPending) && <Loader2 size={9} className="animate-spin" />}
                    {d.key}
                  </button>
                ))}
            </div>
          )}
          <div className="flex items-center">
          {demands.length > 0 && (
            <IconButton
              title="Sincronizar com o Jira: atualiza o status das demandas e finaliza aqui as concluídas lá"
              onClick={async () => {
                setSyncingJira(true)
                try {
                  onToolResult(await window.api.jiraSync())
                } finally {
                  setSyncingJira(false)
                }
              }}
              data-testid="jira-sync"
            >
              {syncingJira ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            </IconButton>
          )}
          <IconButton title="Novo estudo (sem card ainda): analisar um fluxo, investigar algo… vira demanda depois" onClick={() => onNewDemand(p.id, { noCard: true })} data-testid="new-study">
            <FlaskConical size={13} />
          </IconButton>
          <IconButton title="Nova demanda (card do Jira)" tone="accent" onClick={() => onNewDemand(p.id)} data-testid="new-demand">
            <Plus size={13} />
          </IconButton>
          </div>
        </div>
        {showDemands && suggestions.length > 0 && (
          <div className="mt-1.5 space-y-1" data-testid="jira-suggestions">
            {suggestions.slice(0, 5).map((x) => (
              <SuggestRow key={x.key} x={x} onCreate={() => onNewDemand(p.id, { key: x.key, title: x.summary })} />
            ))}
          </div>
        )}
        {showDemands && unassigned.length > 0 && (
          <details className="mt-1.5 rounded-lg border border-dashed border-line px-2 py-1" data-testid="jira-unassigned">
            <summary className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300">
              {unassigned.length} card(s) do Jira sem projeto definido
            </summary>
            <div className="mt-1 space-y-0.5 pb-1">
              {unassigned.slice(0, 15).map((x) => (
                <div key={x.key} className="flex min-w-0 items-center gap-2 text-[11px]" title={x.jiraProject ? `Projeto no Jira: ${x.jiraProject}` : 'Sem o campo Projeto no card'}>
                  <span className="shrink-0 font-mono text-purple">{x.key}</span>
                  <span className="min-w-0 flex-1 truncate text-zinc-400">{x.summary}</span>
                  <button
                    type="button"
                    className="shrink-0 cursor-pointer text-purple hover:underline"
                    onClick={() => onNewDemand(p.id, { key: x.key, title: x.summary })}
                  >
                    criar aqui
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
        {showDemands && (
          <div className={cn('mt-1.5', wide ? 'grid grid-cols-1 gap-1 xl:grid-cols-2' : 'space-y-1')}>
            {(showDone ? demands : openDemands).map((d) => {
              const st = statusInfo(d.status)
              const b = demandsBusy.find((x) => x.demandId === d.id)
              const focus = isOnBranch(d, branch)
              return (
                <button
                  key={d.id}
                  type="button"
                  data-testid="demand-row"
                  data-focus={focus ? '1' : undefined}
                  onClick={() => onOpenDemand(d)}
                  title={focus ? 'Em foco: é a branch atual do projeto' : undefined}
                  className={cn(
                    'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left hover:border-violet/50',
                    focus ? 'col-span-full border-violet/60 border-l-[3px] border-l-violet bg-violet/10' : 'border-line bg-bg/60'
                  )}
                >
                  {focus && (
                    <span className="flex shrink-0 items-center gap-0.5 rounded bg-violet/25 px-1 text-[10px] font-medium text-white">
                      <GitBranch size={10} /> em foco
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[11px] text-purple">{d.key}</span>
                  {d.priority === 'alta' && <ArrowUp size={11} className="shrink-0 text-violet-200" aria-label="Prioridade alta" />}
                  {d.priority === 'baixa' && <ArrowDown size={11} className="shrink-0 text-zinc-500" aria-label="Deixar para depois" />}
                  <span className={cn('min-w-0 flex-1 truncate text-xs', d.paused ? 'text-zinc-500' : focus ? 'text-white' : 'text-zinc-300')}>{d.title || d.jira?.summary || ''}</span>
                  {d.paused && (
                    <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-amber-200/80" title={d.paused.note || 'Pausada'}>
                      <Pause size={10} /> pausada
                    </span>
                  )}
                  {b && <Loader2 size={12} className="shrink-0 animate-spin text-purple" />}
                  {!b && d.chatPending && (
                    <span className="flex shrink-0 items-center gap-1 text-[10px] text-purple" title="A IA está respondendo na aba Conversa">
                      <Loader2 size={11} className="animate-spin" /> conversa
                    </span>
                  )}
                  {pendingQuestions(d).length > 0 && (
                    <span className="shrink-0 rounded bg-violet/25 px-1 text-[10px] font-semibold text-white" title="O Claude fez pergunta(s) para você na Implementação">
                      ? pergunta
                    </span>
                  )}
                  <PrBadge s={d.prStatus} compact />
                  {d.hours ? <span className="shrink-0 text-[10px] text-zinc-500">{d.hours}h</span> : null}
                  <span className={cn('shrink-0 rounded border px-1.5 text-[10px]', st.cls)}>{st.label}</span>
                </button>
              )
            })}
            {doneCount > 0 && (
              <button
                type="button"
                onClick={() => setShowDone(!showDone)}
                className="col-span-full cursor-pointer text-left text-[11px] text-zinc-500 hover:text-zinc-300"
              >
                {showDone ? 'esconder feitas' : `mostrar ${doneCount} feita(s)`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scripts do projeto */}
      <div className="mt-2.5 border-t border-line pt-2">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowScripts(!showScripts)}
            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
          >
            {showScripts ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            Scripts do projeto ({scripts.length})
          </button>
          {!showScripts && (
            <div className="ml-2 mr-auto">
              <FavoriteScripts scripts={scripts} runningTabs={runningTabs} actions={scriptActions} />
            </div>
          )}
          <IconButton title="Novo script deste projeto" tone="accent" onClick={() => onAddScript(p.id)}>
            <Plus size={13} />
          </IconButton>
        </div>
        {showScripts && scripts.length > 0 && (
          <div className={cn('mt-1.5', wide ? 'grid grid-cols-1 gap-1.5 xl:grid-cols-2' : 'space-y-1.5')}>
            {scripts.map((s) => (
              <ScriptRow
                key={s.id}
                s={s}
                compact
                projects={projects}
                running={runningTabs.has(`script:${s.id}`)}
                actions={scriptActions}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Chip da branch: clique abre puxar, diferenças e troca de branch */
function GitMenu({
  p,
  branch,
  git,
  onDiff,
  onLog,
  onResult
}: {
  p: Project
  branch: string | null | undefined
  git: GitInfo | null | undefined
  onDiff: () => void
  /** Histórico de commits (tela de mudanças → Histórico) */
  onLog: () => void
  onResult: (r: OpResult) => void
}) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<string[] | null>(null)
  const [working, setWorking] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    setList(null)
    window.api.gitBranches(p.id).then(setList)
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open, p.id])
  const run = async (fn: () => Promise<OpResult>) => {
    setWorking(true)
    try {
      onResult(await fn())
    } finally {
      setWorking(false)
      setOpen(false)
    }
  }
  const last = git?.lastCommit
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        data-testid="git-chip"
        disabled={!git}
        onClick={() => setOpen(!open)}
        title={last ? `Último commit: ${last.hash} ${last.subject} (${last.when})\nClique: puxar, diferenças, trocar de branch` : 'Branch atual'}
        className={cn(
          'inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] disabled:cursor-default',
          branch ? 'border-violet/30 bg-violet/10 text-purple hover:border-violet/60' : 'border-line bg-white/[0.02] text-zinc-600'
        )}
      >
        {working ? <Loader2 size={11} className="animate-spin" /> : <GitBranch size={11} />}
        {branch === undefined ? '…' : (branch ?? 'sem git')}
        {git && <ChevronDown size={10} />}
      </button>
      {open && git && (
        <div data-testid="git-menu" className="absolute top-full left-0 z-40 mt-1 w-72 overflow-hidden rounded-xl border border-line bg-card text-xs shadow-2xl">
          {last && (
            <div className="border-b border-line px-3 py-2 text-[11px] text-zinc-500">
              <span className="font-mono text-zinc-400">{last.hash}</span> {last.subject}
              <div>{last.when}</div>
            </div>
          )}
          <button type="button" className="block w-full cursor-pointer px-3 py-2 text-left text-zinc-200 hover:bg-white/5" onClick={() => run(() => window.api.gitPull(p.id))}>
            ⬇ Puxar do remoto {git.behind ? `(${git.behind} novo${git.behind > 1 ? 's' : ''})` : ''}
          </button>
          <button
            type="button"
            className="block w-full cursor-pointer px-3 py-2 text-left text-zinc-200 hover:bg-white/5"
            onClick={() => {
              setOpen(false)
              onDiff()
            }}
          >
            ± Ver mudanças ({git.changed} alterado{git.changed === 1 ? '' : 's'})
          </button>
          <button
            type="button"
            className="block w-full cursor-pointer px-3 py-2 text-left text-zinc-200 hover:bg-white/5"
            onClick={() => {
              setOpen(false)
              onLog()
            }}
          >
            ☰ Histórico de commits {git.ahead ? `(${git.ahead} sem push)` : ''}
          </button>
          <div className="border-t border-line px-3 pt-2 pb-1 text-[10px] uppercase tracking-wide text-zinc-600">Trocar de branch</div>
          <div className="max-h-48 overflow-y-auto pb-1">
            {list === null && <div className="px-3 py-1.5 text-zinc-500">carregando…</div>}
            {list?.map((b) => (
              <button
                key={b}
                type="button"
                disabled={b === git.branch}
                onClick={() => run(() => window.api.gitCheckout(p.id, b))}
                className="block w-full cursor-pointer truncate px-3 py-1.5 text-left font-mono text-[11px] text-zinc-300 hover:bg-white/5 disabled:cursor-default disabled:text-purple"
              >
                {b === git.branch ? '● ' : ''}
                {b}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function RemotePanel({ session, projectPath }: { session: RemoteSession | undefined; projectPath: string }) {
  const [copied, setCopied] = useState(false)
  if (!session) return null

  const retry = () => window.api.remoteRestart(session.projectId)

  if (session.state === 'starting' || session.state === 'stopping') {
    return (
      <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-2 text-xs text-zinc-400">
        <Loader2 size={13} className="animate-spin text-purple" />
        {session.state === 'starting' ? 'Iniciando sessão remota…' : 'Encerrando sessão remota…'}
      </div>
    )
  }

  if (session.state === 'active' && session.url) {
    const copy = async () => {
      await window.api.copyText(session.url!)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
    return (
      <div className="mt-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          Sessão Remota Ativa
        </div>
        <div className="mt-1.5 flex items-center gap-1">
          <code className="selectable min-w-0 flex-1 truncate rounded bg-bg px-2 py-1 font-mono text-[11px] text-zinc-400" title={session.url}>
            {session.url}
          </code>
          <IconButton title={copied ? 'Copiado!' : 'Copiar link'} tone="accent" onClick={copy}>
            <Copy size={13} className={copied ? 'text-emerald-400' : ''} />
          </IconButton>
          <IconButton title="Abrir no navegador" tone="accent" onClick={() => window.api.openExternal(session.url!)}>
            <ExternalLink size={13} />
          </IconButton>
        </div>
      </div>
    )
  }

  const setup = session.state === 'needs-setup'
  return (
    <div
      className={cn(
        'mt-2.5 rounded-lg border p-2.5 text-xs',
        setup ? 'border-amber-400/30 bg-amber-400/[0.06] text-amber-200' : 'border-red-500/30 bg-red-500/[0.06] text-red-300'
      )}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={13} className="mt-0.5 shrink-0" />
        <span className="selectable min-w-0 flex-1 [overflow-wrap:anywhere]">
          {session.message ?? (session.state === 'active' ? 'Sessão ativa, aguardando URL…' : 'Falha na sessão remota.')}
        </span>
        <IconButton title="Tentar de novo" onClick={retry}>
          <RotateCw size={13} />
        </IconButton>
      </div>
      {session.other?.ours && (
        <div className="mt-2 border-t border-red-500/20 pt-2">
          <Button
            size="sm"
            onClick={async () => {
              const r = await window.api.remoteStopOther(session.projectId)
              if (!r.ok) window.alert(r.message)
            }}
          >
            <RotateCw size={12} /> Encerrar o antigo e religar
          </Button>
        </div>
      )}
      {setup && (
        <div className="mt-2 space-y-1.5 border-t border-amber-400/20 pt-2 text-[11px] text-amber-100/80">
          <div>
            1. Clique abaixo: abre o terminal do sistema nesta pasta já rodando <code>claude remote-control</code>.
            <br />
            2. Responda <b>y</b> às perguntas (confiar na pasta e ativar o Remote Control).
            <br />
            3. Quando aparecer o link, <b>feche o terminal (Ctrl+C)</b> e clique em ↻ Tentar de novo aqui. Se o terminal ficar aberto, ele ocupa a pasta e o Hélice não consegue abrir o dele.
          </div>
          <Button size="sm" onClick={() => window.api.openSystemTerminal(projectPath, 'remote-control')}>
            <AppWindow size={12} /> Fazer a configuração inicial
          </Button>
        </div>
      )}
    </div>
  )
}

/** Sessões de Remote Control abertas: só aparece quando tem alguma */
function RemoteBadge({ projects, remote }: { projects: Project[]; remote: Record<string, RemoteSession | undefined> }) {
  const active = projects.filter((p) => {
    const st = remote[p.id]?.state
    return st === 'active' || st === 'starting'
  })
  if (!active.length) return null
  return (
    <span
      data-testid="remote-badge"
      title={`Remote Control aberto (dá para usar pelo celular):\n${active.map((p) => `• ${p.name}`).join('\n')}`}
      className="inline-flex items-center gap-1 rounded-full border border-violet/40 bg-violet/10 px-2 py-0.5 text-[11px] text-purple"
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-purple opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-purple" />
      </span>
      <Smartphone size={11} />
      {active.length}
    </span>
  )
}

/** Cards do Jira atribuídos a você sem demanda (vêm da sincronização: ao abrir o app e no botão) */
export function useJiraSuggestions(): JiraSuggestion[] {
  const [list, setList] = useState<JiraSuggestion[]>([])
  useEffect(() => {
    void window.api.jiraSuggestions().then(setList)
    return window.api.onJiraSuggestions(setList)
  }, [])
  return list
}

export function SuggestRow({ x, onCreate, children }: { x: JiraSuggestion; onCreate: () => void; children?: ReactNode }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  return (
    <div
      className="flex items-center gap-2 rounded-lg border border-dashed border-violet/40 bg-violet/5 px-2.5 py-1.5 text-xs"
      title={`No Jira: ${x.status}${x.jiraProject ? ` · Projeto: ${x.jiraProject}` : ''}`}
    >
      <span className="shrink-0 rounded bg-violet/15 px-1 text-[10px] text-purple">novo</span>
      <span className="shrink-0 font-mono text-[11px] text-purple">{x.key}</span>
      <span className="min-w-0 flex-1 truncate text-zinc-300">{x.summary}</span>
      {x.jiraProject && !x.projectId && <span className="shrink-0 truncate text-[10px] text-zinc-500" title="Valor do campo Projeto no Jira que não casou com nenhum projeto daqui (ajuste em Nomes no Jira no cadastro do projeto)">{x.jiraProject}</span>}
      {children}
      <button type="button" onClick={onCreate} className="shrink-0 cursor-pointer text-[11px] text-purple hover:underline" data-testid="jira-suggest-create">
        Criar demanda
      </button>
      <button
        type="button"
        title="Não sugerir mais este card"
        onClick={() => {
          setHidden(true)
          void window.api.jiraDismiss(x.key)
        }}
        className="shrink-0 cursor-pointer text-zinc-600 hover:text-zinc-300"
      >
        <X size={12} />
      </button>
    </div>
  )
}

/** Sugestões sem projeto certo: você escolhe o projeto */
function JiraSuggestBox({
  list,
  projects,
  onCreate
}: {
  list: JiraSuggestion[]
  projects: Project[]
  onCreate: (projectId: string, preset: { key: string; title: string }) => void
}) {
  const [pick, setPick] = useState<Record<string, string>>({})
  const [open, setOpen] = usePersistentBool('helice.sugestoesJira', true)
  if (!list.length || !projects.length) return null
  return (
    <div className="space-y-1 rounded-xl border border-line bg-card-2 p-2.5" data-testid="jira-suggest-box">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-1 text-left text-[11px] text-zinc-500 hover:text-zinc-300">
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        Do Jira, atribuídos a você e ainda sem demanda ({list.length})
      </button>
      {open && list.slice(0, 8).map((x) => (
        <SuggestRow key={x.key} x={x} onCreate={() => onCreate(pick[x.key] || projects[0].id, { key: x.key, title: x.summary })}>
          <select
            value={pick[x.key] || projects[0].id}
            onChange={(e) => setPick({ ...pick, [x.key]: e.target.value })}
            className="h-6 shrink-0 cursor-pointer rounded border border-line bg-bg px-1 text-[11px] text-zinc-300 outline-none"
            title="Projeto da demanda"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </SuggestRow>
      ))}
    </div>
  )
}
