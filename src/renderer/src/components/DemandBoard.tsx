import { useMemo, useState } from 'react'
import { Columns3, GitPullRequest, Loader2, Plus, X } from 'lucide-react'
import type { Demand, DemandBusy, DemandStatus, DemandType, Project } from '@shared/types'
import { Modal } from './ui'
import { DEMAND_STATUS, newDemand } from './demand/shared'
import { cn } from '../lib/utils'
import { lastActivity } from '@shared/stale'
import { useJiraSuggestions } from './ProjectsPanel'

export const TYPE_LABEL: Record<DemandType, string> = {
  feature: 'Funcionalidade',
  melhoria: 'Melhoria',
  bug: 'Bug',
  refatoracao: 'Refatoração',
  tarefa: 'Tarefa técnica'
}

const DAY = 86_400_000

/** Quadro com todas as demandas por etapa; arrastar um card muda a etapa (como mudar no select da demanda) */
export function DemandBoard({
  open,
  onClose,
  demands,
  busy,
  projects,
  staleDays,
  onOpen,
  onNew
}: {
  open: boolean
  onClose: () => void
  demands: Demand[]
  busy: DemandBusy[]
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

  const now = Date.now()
  return (
    <Modal open={open} onClose={onClose} title="Quadro de demandas" icon={<Columns3 size={16} />} width="max-w-[min(1500px,96vw)]" maxKey="quadro">
      <div className="flex flex-wrap items-center gap-2">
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
      <p className="-mt-2 text-[11px] text-zinc-600">Arraste um card para mudar a etapa.</p>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${DEMAND_STATUS.length}, minmax(170px, 1fr))` }} data-testid="demand-board">
        {DEMAND_STATUS.map((st) => {
          let list = shown.filter((d) => d.status === st.id)
          const hidden = st.id === 'feita' && !showOld ? list.filter((d) => now - d.updatedAt > 14 * DAY).length : 0
          if (hidden) list = list.filter((d) => now - d.updatedAt <= 14 * DAY)
          list = [...list].sort((a, b) => b.updatedAt - a.updatedAt)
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
                    }}
                    onClick={() => onOpen(d.id)}
                    data-testid={`board-card-${d.key}`}
                    className={cn(
                      'cursor-pointer rounded-lg border border-line bg-card p-2 text-left transition-colors hover:border-violet/50',
                      dragging === d.id && 'opacity-40'
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[11px] text-purple">{d.key}</span>
                      {working && <Loader2 size={11} className="shrink-0 animate-spin text-purple" />}
                      <span className="ml-auto shrink-0 text-[10px] text-zinc-500">{TYPE_LABEL[d.type]}</span>
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-zinc-200">{d.title || d.jira?.summary || 'Sem título'}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[10px] text-zinc-500">
                      <span className="truncate">{name(d.projectId)}</span>
                      {d.hours ? <span>{d.hours}h</span> : null}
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
    </Modal>
  )
}
