import { useMemo, useState } from 'react'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Clock, Columns3, EyeOff, GitBranch, GitPullRequest, Hourglass, Loader2, Pause, Plus, Trash2, X } from 'lucide-react'
import type { Demand, DemandBusy, DemandStatus, DemandType, Project } from '@shared/types'
import { Modal } from './ui'
import { DEMAND_STATUS, newDemand, PrBadge } from './demand/shared'
import { cn } from '../lib/utils'
import { lastActivity } from '@shared/stale'
import { isOnBranch, reorder, sortDemands, TYPE_LABEL, WAIT_LABEL, type DemandSort } from '@shared/order'
import { useJiraSuggestions } from './ProjectsPanel'

export { TYPE_LABEL }

const DAY = 86_400_000

/** Quadro com todas as demandas por etapa; arrastar um card muda a etapa (como mudar no select da demanda) */
export function DemandBoard({
  open,
  onClose,
  demands,
  busy,
  queued = [],
  branches = {},
  projects,
  staleDays,
  onOpen,
  onNew
}: {
  open: boolean
  onClose: () => void
  demands: Demand[]
  busy: DemandBusy[]
  /** Demandas com tarefa esperando na fila do app */
  queued?: string[]
  /** Branch atual de cada projeto: a demanda dela fica em destaque (em foco) */
  branches?: Record<string, string | null | undefined>
  projects: Project[]
  staleDays: number
  onOpen: (id: string) => void
  onNew: (d: Demand) => void
}) {
  const [project, setProject] = useState('')
  const [type, setType] = useState<DemandType | ''>('')
  const [q, setQ] = useState('')
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<DemandStatus | null>(null)
  const [showOld, setShowOld] = useState(false)
  const [sortBy, setSortBy] = useState<DemandSort>(() => {
    try {
      return (localStorage.getItem('helice.boardSort') as DemandSort) || 'prioridade'
    } catch {
      return 'prioridade'
    }
  })
  const [overCard, setOverCard] = useState<string | null>(null)
  const [showPaused, setShowPaused] = useState(true)
  const [view, setView] = useState<'quadro' | 'arquivadas'>('quadro')
  const [prRef, setPrRef] = useState('')
  const [prBusy, setPrBusy] = useState(false)
  const [prMsg, setPrMsg] = useState('')
  const suggestions = useJiraSuggestions()
  const [pick, setPick] = useState<Record<string, string>>({})
  const [gone, setGone] = useState<string[]>([])
  const shownSugg = suggestions.filter((x) => !gone.includes(x.key) && (!project || x.projectId === project || !x.projectId))

  const name = (id: string) => projects.find((p) => p.id === id)?.name ?? '?'
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return demands.filter(
      (d) =>
        !d.archived &&
        (!project || d.projectId === project) &&
        (!type || d.type === type) &&
        (!n || `${d.key} ${d.title} ${d.jira?.summary ?? ''}`.toLowerCase().includes(n))
    )
  }, [demands, project, type, q])

  const move = async (id: string, status: DemandStatus) => {
    const d = demands.find((x) => x.id === id)
    if (!d || d.status === status) return
    await window.api.saveDemand({ ...d, status })
  }
  /** Arrastou para cima de outro card da mesma coluna: muda a ordem (vale na ordem por prioridade) */
  const reorderTo = async (id: string, beforeId: string, col: Demand[]) => {
    for (const ch of reorder(col, id, beforeId)) {
      const d = demands.find((x) => x.id === ch.id)
      if (d) await window.api.saveDemand({ ...d, rank: ch.rank })
    }
  }

  const archivedList = demands.filter((d) => d.archived && (!project || d.projectId === project) && (!q.trim() || `${d.key} ${d.title} ${d.jira?.summary ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())))
  const archivedCount = demands.filter((d) => d.archived).length
  const now = Date.now()
  return (
    <Modal open={open} onClose={onClose} title="Quadro de demandas" icon={<Columns3 size={16} />} width="max-w-[min(1500px,96vw)]" maxKey="quadro">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-lg border border-line text-xs" role="tablist">
          <button type="button" role="tab" aria-selected={view === 'quadro'} onClick={() => setView('quadro')} className={cn('cursor-pointer px-2.5 py-1.5', view === 'quadro' ? 'bg-violet/20 text-white' : 'text-zinc-400 hover:text-white')}>
            Quadro
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'arquivadas'}
            data-testid="board-archived"
            onClick={() => setView('arquivadas')}
            className={cn('flex cursor-pointer items-center gap-1 px-2.5 py-1.5', view === 'arquivadas' ? 'bg-violet/20 text-white' : 'text-zinc-400 hover:text-white')}
          >
            <Archive size={12} /> Arquivadas{archivedCount ? ` (${archivedCount})` : ''}
          </button>
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filtrar por card ou título"
          className="h-8 w-56 rounded-lg border border-line bg-bg px-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-violet/60"
        />
        <select value={project} onChange={(e) => setProject(e.target.value)} className="h-8 rounded-lg border border-line bg-bg px-2 text-xs text-zinc-200">
          <option value="">Todos os projetos</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value as DemandType | '')} className="h-8 rounded-lg border border-line bg-bg px-2 text-xs text-zinc-200">
          <option value="">Todos os tipos</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => {
            const v = e.target.value as DemandSort
            setSortBy(v)
            try {
              localStorage.setItem('helice.boardSort', v)
            } catch {
              /* só nesta sessão */
            }
          }}
          className="h-8 rounded-lg border border-line bg-bg px-2 text-xs text-zinc-200"
          title="Ordem dentro de cada coluna"
          data-testid="board-sort"
        >
          <option value="prioridade">Ordem: prioridade (arrastar reordena)</option>
          <option value="recentes">Ordem: mexidas por último</option>
          <option value="card">Ordem: número do card</option>
        </select>
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <input type="checkbox" checked={showPaused} onChange={(e) => setShowPaused(e.target.checked)} /> pausadas
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> feitas há mais de 2 semanas
        </label>
        <form
          className="ml-auto flex items-center gap-1.5"
          onSubmit={async (e) => {
            e.preventDefault()
            const pid = project || projects[0]?.id
            if (!pid || !prRef.trim()) return
            setPrBusy(true)
            const r = await window.api.demandReviewPr(pid, prRef)
            setPrBusy(false)
            setPrMsg(r.ok ? '' : r.message)
            if (r.ok && r.id) {
              setPrRef('')
              onOpen(r.id)
            }
          }}
          title="Revisão com IA do PR de outra pessoa, sem trocar de branch (usa o gh). Escolha o projeto no filtro ao lado."
        >
          <input
            value={prRef}
            onChange={(e) => setPrRef(e.target.value)}
            placeholder="Revisar PR: nº ou link"
            data-testid="board-review-pr"
            className="h-8 w-44 rounded-lg border border-line bg-bg px-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-violet/60"
          />
          <button
            type="submit"
            disabled={prBusy || !prRef.trim()}
            className="flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-line px-2.5 text-xs text-zinc-300 hover:border-violet/50 disabled:opacity-50"
          >
            {prBusy ? <Loader2 size={12} className="animate-spin" /> : <GitPullRequest size={12} />} Revisar
          </button>
        </form>
      </div>
      {prMsg && <p className="text-[11px] text-rose-300">{prMsg}</p>}
      {view === 'arquivadas' ? (
        <ArchivedList list={archivedList} name={name} onOpen={onOpen} doneOld={demands.filter((d) => !d.archived && d.status === 'feita' && now - d.updatedAt > 14 * DAY)} />
      ) : (
      <>
      <p className="hint -mt-2 text-[11px] text-zinc-600">
        Arraste um card para outra coluna para mudar a etapa{sortBy === 'prioridade' ? ', ou para cima de outro card da mesma coluna para mudar a ordem' : ''}. Prioridade e pausa ficam no topo da demanda.
      </p>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${DEMAND_STATUS.length}, minmax(170px, 1fr))` }} data-testid="demand-board">
        {DEMAND_STATUS.map((st) => {
          let list = shown.filter((d) => d.status === st.id)
          const hidden = st.id === 'feita' && !showOld ? list.filter((d) => now - d.updatedAt > 14 * DAY).length : 0
          if (hidden) list = list.filter((d) => now - d.updatedAt <= 14 * DAY)
          if (!showPaused) list = list.filter((d) => !d.paused)
          list = sortDemands(list, sortBy)
          return (
            <div
              key={st.id}
              onDragOver={(e) => {
                if (!dragging) return
                e.preventDefault()
                setOver(st.id)
              }}
              onDragLeave={() => setOver((o) => (o === st.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault()
                if (dragging) void move(dragging, st.id)
                setDragging(null)
                setOver(null)
              }}
              className={cn(
                'flex min-h-[50vh] flex-col gap-1.5 rounded-xl border bg-bg/40 p-1.5 transition-colors',
                over === st.id ? 'border-violet/60 bg-violet/[0.06]' : 'border-line'
              )}
            >
              <div className="flex items-center justify-between px-1.5 pt-0.5 pb-1">
                <span className={cn('rounded-md border px-1.5 py-px text-[11px] font-medium', st.cls)}>{st.label}</span>
                <span className="text-[11px] text-zinc-600 tabular-nums">{list.length}</span>
              </div>
              {list.map((d) => {
                const working = busy.some((b) => b.demandId === d.id) || !!d.chatPending
                const idle = Math.floor((now - lastActivity(d)) / DAY)
                const stale = staleDays > 0 && d.status !== 'feita' && d.status !== 'nova' && idle >= staleDays
                return (
                  <button
                    key={d.id}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move'
                      setDragging(d.id)
                    }}
                    onDragEnd={() => {
                      setDragging(null)
                      setOver(null)
                      setOverCard(null)
                    }}
                    onDragOver={(e) => {
                      if (!dragging || dragging === d.id || sortBy !== 'prioridade') return
                      const from = demands.find((x) => x.id === dragging)
                      if (from?.status !== d.status) return
                      e.preventDefault()
                      e.stopPropagation()
                      setOverCard(d.id)
                    }}
                    onDragLeave={() => setOverCard((o) => (o === d.id ? null : o))}
                    onDrop={(e) => {
                      const from = demands.find((x) => x.id === dragging)
                      if (!dragging || sortBy !== 'prioridade' || from?.status !== d.status) return
                      e.preventDefault()
                      e.stopPropagation()
                      void reorderTo(dragging, d.id, list)
                      setDragging(null)
                      setOver(null)
                      setOverCard(null)
                    }}
                    onClick={() => onOpen(d.id)}
                    data-testid={`board-card-${d.key}`}
                    className={cn(
                      'cursor-pointer rounded-lg border border-line bg-card p-2 text-left transition-colors hover:border-violet/50',
                      dragging === d.id && 'opacity-40',
                      d.paused && 'opacity-55',
                      overCard === d.id && 'border-t-2 border-t-violet',
                      isOnBranch(d, branches[d.projectId]) && 'border-violet/70 border-l-[3px] border-l-violet bg-violet/10'
                    )}
                    title={isOnBranch(d, branches[d.projectId]) ? 'Em foco: é a branch atual do projeto' : undefined}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[11px] text-purple">{d.key}</span>
                      {isOnBranch(d, branches[d.projectId]) && (
                        <span className="flex shrink-0 items-center gap-0.5 rounded bg-violet/25 px-1 text-[9px] font-medium text-white">
                          <GitBranch size={9} /> em foco
                        </span>
                      )}
                      {d.priority === 'alta' && <ArrowUp size={11} className="shrink-0 text-violet-200" aria-label="Prioridade alta" />}
                      {d.priority === 'baixa' && <ArrowDown size={11} className="shrink-0 text-zinc-500" aria-label="Deixar para depois" />}
                      {d.paused && <Pause size={10} className="shrink-0 text-amber-200" aria-label="Pausada" />}
                      {d.hidden && <EyeOff size={10} className="shrink-0 text-zinc-500" aria-label="Oculta do painel" />}
                      {queued.includes(d.id) && <Hourglass size={10} className="shrink-0 text-sky-300" aria-label="Na fila do app" />}
                      {working && <Loader2 size={11} className="shrink-0 animate-spin text-purple" />}
                      <span className="ml-auto shrink-0 text-[10px] text-zinc-500">{TYPE_LABEL[d.type]}</span>
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-zinc-200">{d.title || d.jira?.summary || 'Sem título'}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[10px] text-zinc-500">
                      <span className="truncate">{name(d.projectId)}</span>
                      {d.hours ? <span>{d.hours}h</span> : null}
                      <PrBadge s={d.prStatus} compact />
                      {d.waiting && (
                        <span className="inline-flex items-center gap-0.5 text-sky-300" title={d.waiting.note || WAIT_LABEL[d.waiting.reason]}>
                          <Clock size={9} /> {WAIT_LABEL[d.waiting.reason].replace(/^Aguardando /, '')}
                        </span>
                      )}
                      {stale && (
                        <span className="text-rose-300" title="Sem nada novo na linha do tempo">
                          parada há {idle}d
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
              {hidden > 0 && (
                <button type="button" className="cursor-pointer px-1.5 text-left text-[11px] text-zinc-600 hover:text-zinc-400" onClick={() => setShowOld(true)}>
                  + {hidden} mais antiga(s)
                </button>
              )}
              {st.id === 'nova' && shownSugg.length > 0 && (
                <div className="space-y-1" data-testid="board-suggestions">
                  <div className="px-1 text-[10px] text-zinc-500">Do Jira, atribuídos a você ({shownSugg.length})</div>
                  {shownSugg.map((x) => {
                    const pid = x.projectId || pick[x.key] || project || projects[0]?.id || ''
                    return (
                      <div key={x.key} className="space-y-1">
                        <div className="rounded-lg border border-dashed border-violet/40 bg-violet/5 p-2" title={`No Jira: ${x.status}${x.jiraProject ? ` · Projeto: ${x.jiraProject}` : ''}`}>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-violet/15 px-1 text-[10px] text-purple">novo</span>
                            <span className="truncate font-mono text-[11px] text-purple">{x.key}</span>
                            <button
                              type="button"
                              title="Não sugerir mais este card"
                              className="ml-auto cursor-pointer text-zinc-600 hover:text-zinc-300"
                              onClick={() => void window.api.jiraDismiss(x.key).then(() => setGone((g) => [...g, x.key]))}
                            >
                              <X size={11} />
                            </button>
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-xs text-zinc-300">{x.summary}</div>
                          <button
                            type="button"
                            className="mt-1 cursor-pointer text-[11px] text-purple hover:underline"
                            data-testid="board-suggest-create"
                            onClick={() => pid && onNew({ ...newDemand(pid), key: x.key, title: x.summary })}
                          >
                            Criar demanda
                          </button>
                        </div>
                        {!x.projectId && projects.length > 1 && (
                          <select
                            value={pid}
                            onChange={(e) => setPick({ ...pick, [x.key]: e.target.value })}
                            className="h-6 w-full cursor-pointer rounded border border-line bg-bg px-1 text-[11px] text-zinc-300 outline-none"
                            title="Projeto da demanda"
                          >
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        )}
                        {x.projectId && !project && <div className="px-1 text-[10px] text-zinc-600">{name(x.projectId)}</div>}
                      </div>
                    )
                  })}
                </div>
              )}
              {st.id === 'nova' && projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNew(newDemand(project || projects[0].id))}
                  className="flex cursor-pointer items-center gap-1 rounded-lg border border-dashed border-line px-2 py-1.5 text-[11px] text-zinc-500 hover:border-violet/50 hover:text-zinc-300"
                >
                  <Plus size={12} /> Nova demanda
                </button>
              )}
            </div>
          )
        })}
      </div>
      </>
      )}
    </Modal>
  )
}

/** Arquivadas: voltar para o quadro, abrir ou excluir de vez */
function ArchivedList({ list, name, onOpen, doneOld }: { list: Demand[]; name: (id: string) => string; onOpen: (id: string) => void; doneOld: Demand[] }) {
  const sorted = [...list].sort((a, b) => (b.archived?.at ?? 0) - (a.archived?.at ?? 0))
  const archiveOld = async () => {
    if (!confirm(`Arquivar ${doneOld.length} demanda(s) feita(s) há mais de 2 semanas? Dá para desarquivar depois.`)) return
    const at = Date.now()
    for (const d of doneOld) await window.api.saveDemand({ ...d, archived: { at } })
  }
  const bulk = doneOld.length > 0 && (
    <button type="button" data-testid="archive-old-done" onClick={archiveOld} className="flex cursor-pointer items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-zinc-300 hover:border-violet/50">
      <Archive size={12} /> Arquivar as {doneOld.length} feita(s) há mais de 2 semanas
    </button>
  )
  if (!sorted.length)
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-xs text-zinc-500">
        Nenhuma demanda arquivada. Arquive pelo menu ⋯ no topo da demanda.
        {bulk}
      </div>
    )
  return (
    <div className="space-y-2">
    {bulk && <div className="flex justify-end">{bulk}</div>}
    <div className="divide-y divide-line overflow-hidden rounded-xl border border-line" data-testid="archived-list">
      {sorted.map((d) => (
        <div key={d.id} className="flex items-center gap-3 px-3 py-2 text-xs hover:bg-white/[0.02]">
          <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => onOpen(d.id)}>
            <span className="font-mono text-purple">{d.key}</span> <span className="text-zinc-200">{d.title || d.jira?.summary || 'Sem título'}</span>
            <div className="text-[11px] text-zinc-500">
              {name(d.projectId)} · {DEMAND_STATUS.find((s) => s.id === d.status)?.label} · {TYPE_LABEL[d.type]} · arquivada em {new Date(d.archived!.at).toLocaleDateString()}
            </div>
          </button>
          <button
            type="button"
            title="Volta para o quadro"
            className="flex cursor-pointer items-center gap-1 rounded-md border border-line px-2 py-1 text-zinc-300 hover:border-violet/50"
            onClick={() => void window.api.saveDemand({ ...d, archived: null })}
          >
            <ArchiveRestore size={12} /> Desarquivar
          </button>
          <button
            type="button"
            title="Excluir de vez (não dá para desfazer)"
            className="cursor-pointer rounded-md p-1.5 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-300"
            onClick={() => confirm(`Excluir a demanda ${d.key} de vez? A análise, o desenho e as conversas dela somem. A branch e o código não são tocados.`) && void window.api.deleteDemand(d.id)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      ))}
    </div>
    </div>
  )
}
