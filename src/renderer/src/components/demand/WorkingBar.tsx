import { useEffect, useState } from 'react'
import { Loader2, MessageSquare, Square, SquareTerminal, X } from 'lucide-react'
import type { Demand, DemandBusy, OpResult } from '@shared/types'
import { cn } from '../../lib/utils'

const fmtElapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`
}

/**
 * Barra fixa no topo da demanda (não some quando você rola): o que a IA está fazendo, há quanto tempo,
 * a última coisa que ela escreveu ou fez, e os atalhos ver ao vivo / parar. Também mostra o retorno
 * da última ação (mensagem enviada, erro…), que antes ficava lá em cima, fora da vista.
 */
export function WorkingBar({
  d,
  busy,
  label,
  result,
  onClearResult,
  onOpenTerminal,
  onGoChat
}: {
  d: Demand
  busy?: DemandBusy
  label: string
  result: OpResult | null
  onClearResult: () => void
  onOpenTerminal: () => void
  onGoChat: () => void
}) {
  const [since, setSince] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [last, setLast] = useState('')
  const runId = busy?.runId

  // Começo: quando o trabalho aparece (ou muda de execução)
  useEffect(() => {
    setSince(busy ? Date.now() : null)
    setLast('')
  }, [runId, busy?.what])

  useEffect(() => {
    if (!busy && !d.chatPending) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [!!busy, !!d.chatPending])

  // Última linha que a IA escreveu ou ferramenta que usou (ao vivo)
  useEffect(() => {
    if (!runId) return
    return window.api.onRunEvent((e) => {
      if (e.runId !== runId) return
      if (e.type === 'start') setSince(e.startedAt)
      if (e.type !== 'lines') return
      const l = [...e.lines].reverse().find((x) => (x.kind === 'claude' || x.kind === 'tool') && x.text.trim())
      if (l) setLast(l.text.trim().slice(0, 160))
    })
  }, [runId])

  // Retorno de sucesso some sozinho; erro fica até fechar
  useEffect(() => {
    if (!result?.ok) return
    const t = setTimeout(onClearResult, 9000)
    return () => clearTimeout(t)
  }, [result])

  if (!busy && !d.chatPending && !result) return null
  return (
    <div className="sticky -top-4 z-20 -mx-5 -mt-4 space-y-1.5 border-b border-line bg-card/95 px-5 py-2 backdrop-blur" data-testid="working-bar">
      {busy && (
        <div className="flex min-w-0 items-center gap-2 rounded-lg border border-violet/40 bg-violet/10 px-3 py-2 text-xs">
          <Loader2 size={14} className="shrink-0 animate-spin text-purple" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-medium text-zinc-100">{label}</span>
              {since && <span className="text-[11px] text-zinc-500 tabular-nums">{fmtElapsed(now - since)}</span>}
            </div>
            <div className="truncate font-mono text-[11px] text-zinc-400" title={last}>
              {last || 'começando…'}
            </div>
          </div>
          {runId && (
            <>
              <button
                type="button"
                onClick={onOpenTerminal}
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-zinc-300 hover:border-violet/50"
                title="Abre a aba desta demanda nos terminais, com tudo que a IA está fazendo"
              >
                <SquareTerminal size={11} /> Acompanhar ao vivo
              </button>
              <button
                type="button"
                onClick={() => void window.api.demandStop(d.id)}
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-zinc-400 hover:border-rose-400/50 hover:text-rose-300"
              >
                <Square size={10} /> Parar
              </button>
            </>
          )}
        </div>
      )}
      {d.chatPending && (
        <button
          type="button"
          onClick={onGoChat}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-line bg-bg/60 px-3 py-1.5 text-left text-[11px] text-zinc-400 hover:border-violet/50"
        >
          <MessageSquare size={12} className="text-purple" /> Respondendo na Conversa… <span className="text-purple">abrir</span>
        </button>
      )}
      {result && (
        <div
          className={cn(
            'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs',
            result.ok ? 'border-violet/30 bg-violet/5 text-zinc-200' : 'border-rose-400/30 bg-rose-500/5 text-rose-200'
          )}
          data-testid="demand-result"
        >
          <span className="min-w-0 flex-1">
            {result.ok ? '✓ ' : ''}
            {result.message}
          </span>
          <button type="button" className="shrink-0 cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={onClearResult} title="Fechar">
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  )
}
