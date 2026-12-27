import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Loader2, Square } from 'lucide-react'
import type { Demand, DemandBusy } from '@shared/types'
import { cn } from '../lib/utils'

const BUSY: Record<DemandBusy['what'], string> = {
  jira: 'Buscando o card…',
  analysis: 'Analisando…',
  design: 'Desenhando…',
  dev: 'Implementando…',
  branch: 'Preparando a branch…',
  review: 'Revisando…',
  plan: 'Dividindo em fases…',
  ask: 'Respondendo…',
  contract: 'Montando o contrato…',
  plancheck: 'Conferindo as fases…',
  browsertest: 'Testando no navegador…',
  compact: 'Compactando a conversa…'
}

/**
 * Janela flutuante (fica por cima das outras): acompanha uma demanda enquanto você trabalha em
 * outro lugar. Mostra o que está rodando ao vivo, o progresso do plano, ajustes e a última resposta.
 */
export function MiniWindow() {
  const initial = decodeURIComponent((location.hash.match(/^#mini=?(.*)$/)?.[1] ?? '').trim())
  const [demands, setDemands] = useState<Demand[]>([])
  const [busy, setBusy] = useState<DemandBusy[]>([])
  const [id, setId] = useState(initial)
  const [lines, setLines] = useState<Array<{ kind: string; text: string }>>([])
  const tailEnd = useRef<HTMLDivElement>(null)
  // Também dá para acompanhar um terminal rodando (o projeto, um script…) em vez de uma demanda
  const [active, setActive] = useState<Array<{ runId: string; tab: string; title: string }>>([])
  const [runSel, setRunSel] = useState<string>(initial.startsWith('run:') ? initial.slice(4) : '')
  const [runLines, setRunLines] = useState<Array<{ kind: string; text: string }>>([])
  useEffect(() => {
    const load = () => void window.api.runActive().then(setActive)
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    setRunLines([])
    if (!runSel) return
    let alive = true
    void window.api.runTail(runSel).then((l) => alive && setRunLines(l.slice(-200)))
    const off = window.api.onRunEvent((ev) => {
      if (ev.runId !== runSel) return
      if (ev.type === 'lines') setRunLines((x) => [...x, ...ev.lines].slice(-200))
      if (ev.type === 'exit') setRunLines((x) => [...x, { kind: 'info', text: ev.killed ? '■ Interrompido' : `■ Terminou (código ${ev.code ?? '?'})` }])
    })
    return () => {
      alive = false
      off()
    }
  }, [runSel])
  const runEnd = useRef<HTMLDivElement>(null)
  useEffect(() => runEnd.current?.scrollIntoView({ block: 'end' }), [runLines.length])

  useEffect(() => {
    void window.api.demands().then(setDemands)
    void window.api.demandsBusy().then(setBusy)
    const offD = window.api.onDemands((list, b) => {
      setDemands([...list])
      setBusy(b)
    })
    const offM = window.api.onMiniDemand((x) => {
      if (!x) return
      if (x.startsWith('run:')) setRunSel(x.slice(4))
      else {
        setRunSel('')
        setId(x)
      }
    })
    return () => {
      offD()
      offM()
    }
  }, [])

  // Sem demanda escolhida: a que está rodando, senão a mexida por último
  const open = demands.filter((d) => d.status !== 'feita' && !d.archived && !d.hidden)
  const d = demands.find((x) => x.id === id) ?? demands.find((x) => busy.some((b) => b.demandId === x.id)) ?? [...open].sort((a, b) => b.updatedAt - a.updatedAt)[0]
  const b = d ? busy.find((x) => x.demandId === d.id) : undefined

  // Saída ao vivo da execução da demanda
  useEffect(() => {
    setLines([])
    if (!b?.runId) return
    return window.api.onRunEvent((ev) => {
      if (ev.runId !== b.runId || ev.type !== 'lines') return
      setLines((l) => [...l, ...ev.lines.filter((x) => x.text.trim())].slice(-40))
    })
  }, [b?.runId])
  useEffect(() => tailEnd.current?.scrollIntoView({ block: 'end' }), [lines.length])

  useEffect(() => {
    document.title = d ? `${d.key} · Hélice` : 'Hélice · acompanhar'
  }, [d?.key])

  const picker = (
    <select
      value={runSel ? `run:${runSel}` : (d?.id ?? '')}
      onChange={(e) => {
        const v = e.target.value
        if (v.startsWith('run:')) setRunSel(v.slice(4))
        else {
          setRunSel('')
          setId(v)
        }
      }}
      className="min-w-0 flex-1 truncate rounded-md border border-line bg-card px-2 py-1 text-xs text-zinc-200"
      title="O que esta janela acompanha: uma demanda ou um terminal rodando"
      data-testid="mini-picker"
    >
      <optgroup label="Demandas">
        {open.map((x) => (
          <option key={x.id} value={x.id}>
            {busy.some((y) => y.demandId === x.id) ? '● ' : ''}
            {x.key} · {x.title || x.jira?.summary || ''}
          </option>
        ))}
      </optgroup>
      {active.length > 0 && (
        <optgroup label="Terminais rodando">
          {active.map((r) => (
            <option key={r.runId} value={`run:${r.runId}`}>
              ▸ {r.title || r.tab}
            </option>
          ))}
        </optgroup>
      )}
      {runSel && !active.some((r) => r.runId === runSel) && <option value={`run:${runSel}`}>▸ (terminou)</option>}
    </select>
  )

  // Acompanhando um terminal: só a saída dele, ao vivo
  if (runSel)
    return (
      <div className="flex h-screen flex-col gap-2 bg-bg p-3 text-zinc-200" data-testid="mini-window">
        <div className="flex items-center gap-2">
          {picker}
          {active.some((r) => r.runId === runSel) && (
            <button type="button" title="Parar" className="flex cursor-pointer items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-200" onClick={() => window.api.stop(runSel)}>
              <Square size={10} /> parar
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-line bg-[#0c0c10] p-2 font-mono text-[11px] leading-relaxed">
          {runLines.length ? (
            runLines.map((l, i) => (
              <div key={i} className={cn('whitespace-pre-wrap break-words', l.kind === 'error' || l.kind === 'stderr' ? 'text-red-300' : l.kind === 'info' ? 'text-zinc-500' : 'text-zinc-300')}>
                {l.text}
              </div>
            ))
          ) : (
            <span className="font-sans text-zinc-600">Esperando a saída…</span>
          )}
          <div ref={runEnd} />
        </div>
      </div>
    )

  if (!d)
    return (
      <div className="flex h-screen flex-col gap-2 bg-bg p-3">
        {picker}
        <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">Nenhuma demanda em aberto.</div>
      </div>
    )

  const phases = d.plan?.phases ?? []
  const done = phases.filter((p) => p.status === 'feita' || p.status === 'aguardando')
  const w = (p: { estPct: number }) => Math.max(1, p.estPct || 1)
  const totalW = phases.reduce((a, p) => a + w(p), 0)
  const pct = totalW ? Math.round((done.reduce((a, p) => a + w(p), 0) / totalW) * 100) : 0
  const now = phases.find((p) => p.status === 'rodando') ?? phases.find((p) => p.status === 'agendada' || p.status === 'pendente' || p.status === 'falhou')
  const openF = (d.findings ?? []).filter((f) => f.status !== 'resolvido' && f.status !== 'descartado')
  const lastAi = [...(d.devLog ?? [])].reverse().find((m) => m.role === 'ai' && !m.failed)

  return (
    <div className="flex h-screen flex-col gap-2.5 bg-bg p-3 text-zinc-200" data-testid="mini-window">
      <div className="flex items-center gap-2">
        {picker}
        <button type="button" title="Abrir no app" className="cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => window.api.miniShowMain(`demand:${d.id}`)}>
          <ExternalLink size={14} />
        </button>
      </div>

      {/* Rodando agora */}
      <div className={cn('rounded-lg border px-2.5 py-2 text-xs', b ? 'border-violet/40 bg-violet/[0.06]' : 'border-line bg-card')}>
        {b ? (
          <div className="flex items-center gap-2">
            <Loader2 size={13} className="animate-spin text-purple" />
            <span className="flex-1">{BUSY[b.what] ?? 'Trabalhando…'}</span>
            {b.runId && (
              <button type="button" title="Parar" className="flex cursor-pointer items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-200" onClick={() => window.api.stop(b.runId!)}>
                <Square size={10} /> parar
              </button>
            )}
          </div>
        ) : (
          <span className="text-zinc-500">Nada rodando nesta demanda agora.</span>
        )}
      </div>

      {/* Plano */}
      {phases.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/5">
              <div className="h-full rounded-full bg-violet transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-[11px] text-zinc-400 tabular-nums">
              {pct}% · {done.length}/{phases.length}
            </span>
          </div>
          {now && (
            <div className="truncate text-[11px] text-zinc-400" title={now.title}>
              {now.status === 'rodando' ? 'Fazendo: ' : now.status === 'falhou' ? 'Com problema: ' : 'Próxima: '}
              <span className="text-zinc-200">{now.title}</span>
            </div>
          )}
        </div>
      )}

      {openF.length > 0 && (
        <div className="text-[11px] text-zinc-400">
          {openF.length} ajuste(s) em aberto
          {openF.some((f) => f.status === 'conferir') ? ` · ${openF.filter((f) => f.status === 'conferir').length} para conferir` : ''}
        </div>
      )}

      {/* Ao vivo, ou a última resposta */}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-line bg-card/60 p-2 font-mono text-[11px] leading-relaxed">
        {b && lines.length > 0 ? (
          <>
            {lines.map((l, i) => (
              <div key={i} className={cn('whitespace-pre-wrap break-words', l.kind === 'tool' ? 'text-zinc-500' : 'text-zinc-300')}>
                {l.text}
              </div>
            ))}
            <div ref={tailEnd} />
          </>
        ) : lastAi ? (
          <div className="font-sans whitespace-pre-wrap text-zinc-300">
            <div className="mb-1 text-[10px] text-zinc-500">Última resposta · {new Date(lastAi.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            {lastAi.text.slice(-3000)}
          </div>
        ) : (
          <span className="font-sans text-zinc-600">{b ? 'Esperando a saída…' : 'Sem respostas ainda.'}</span>
        )}
      </div>
    </div>
  )
}
