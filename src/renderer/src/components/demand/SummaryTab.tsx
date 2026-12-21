import type { ReactNode } from 'react'
import { CheckCircle2, Circle, CircleDashed, Clock, Layers, Loader2, ScanSearch, XCircle } from 'lucide-react'
import type { Demand, DemandBusy, OpResult, PlanPhase } from '@shared/types'
import { Button } from '../ui'
import { cn } from '../../lib/utils'
import { Collapse, Md, realDays, statusInfo, type Tab } from './shared'

const PH: Record<PlanPhase['status'], { label: string; icon: ReactNode; cls: string }> = {
  pendente: { label: 'a fazer', icon: <Circle size={13} />, cls: 'text-zinc-500' },
  agendada: { label: 'na fila', icon: <Clock size={13} />, cls: 'text-sky-300' },
  rodando: { label: 'em andamento', icon: <Loader2 size={13} className="animate-spin" />, cls: 'text-purple' },
  aguardando: { label: 'feita · esperando liberar', icon: <CircleDashed size={13} />, cls: 'text-violet-200' },
  feita: { label: 'feita', icon: <CheckCircle2 size={13} />, cls: 'text-purple' },
  falhou: { label: 'com problema', icon: <XCircle size={13} />, cls: 'text-red-300' }
}

/**
 * Primeira aba da demanda: onde ela está. Progresso do plano por fases (pelo custo estimado de cada
 * fase), o que cada fase fez, as últimas respostas da implementação e o que aconteceu por último.
 */
export function SummaryTab({
  d,
  busy,
  working,
  act,
  setTab
}: {
  d: Demand
  busy: DemandBusy | undefined
  working: boolean
  act: (fn: () => Promise<OpResult>) => Promise<void>
  setTab: (t: Tab) => void
}) {
  const plan = d.plan
  const phases = plan?.phases ?? []
  const done = phases.filter((p) => p.status === 'feita' || p.status === 'aguardando')
  // Progresso pelo peso de cada fase (custo estimado); sem custo, conta 1
  const w = (p: PlanPhase) => Math.max(1, p.estPct || 1)
  const totalW = phases.reduce((a, p) => a + w(p), 0)
  const pct = totalW ? Math.round((done.reduce((a, p) => a + w(p), 0) / totalW) * 100) : 0
  const checking = busy?.what === 'plancheck'
  const st = statusInfo(d.status)
  const days = realDays(d)
  const lastAi = [...(d.devLog ?? [])].reverse().find((m) => m.role === 'ai' && !m.failed)
  const recent = [...d.timeline].reverse().slice(0, 8)

  return (
    <div className="space-y-4" data-testid="summary-tab">
      {/* Situação */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        <span className={cn('rounded-md border px-2 py-0.5', st.cls)}>{st.label}</span>
        {d.hours || d.aiHours ? <span>estimativa {d.hours ?? d.aiHours}h</span> : null}
        {days !== null ? <span>· {days} dia(s) úteis em dev</span> : null}
        {d.analysis ? <span>· análise ✓</span> : <span>· sem análise</span>}
        {d.design ? <span>· desenho ✓</span> : <span>· sem desenho</span>}
        {d.contract?.endpoints.length ? <span>· contrato com {d.contract.endpoints.length} endpoint(s)</span> : null}
      </div>

      {/* Progresso do plano */}
      <div className="rounded-xl border border-line bg-card-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
            <Layers size={14} /> Progresso do plano
          </div>
          {phases.length > 0 && (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={working}
                data-testid="plan-check"
                title="A IA lê o código da branch (só leitura) e marca as fases que já estão prontas. Use se implementou por fora do plano."
                onClick={() => act(() => window.api.planCheck(d.id))}
              >
                {checking ? <Loader2 size={12} className="animate-spin" /> : <ScanSearch size={12} />} Conferir no código o que já foi feito
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setTab('desenho')}>
                Abrir o plano
              </Button>
            </div>
          )}
        </div>
        {phases.length === 0 ? (
          <p className="mt-2 text-xs text-zinc-500">
            Ainda sem plano por fases. Monte em{' '}
            <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => setTab('desenho')}>
              Desenho → Plano por fases
            </button>{' '}
            para acompanhar o progresso aqui.
          </p>
        ) : (
          <>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5" data-testid="plan-progress">
                <div className="h-full rounded-full bg-violet transition-all" style={{ width: `${pct}%` }} />
              </div>
              <span className="shrink-0 text-xs text-zinc-300 tabular-nums">
                {pct}% · {done.length} de {phases.length} fases
              </span>
            </div>
            <ol className="mt-3 space-y-1.5">
              {phases.map((p, i) => {
                const s = PH[p.status]
                return (
                  <li key={p.id} className="text-xs">
                    <div className="flex items-start gap-2">
                      <span className={cn('mt-px shrink-0', s.cls)}>{s.icon}</span>
                      <span className={cn('flex-1', p.status === 'feita' ? 'text-zinc-400' : 'text-zinc-200')}>
                        {i + 1}. {p.title}
                      </span>
                      <span className={cn('shrink-0 text-[11px]', s.cls)}>{s.label}</span>
                    </div>
                    {(p.summary || p.error) && (
                      <p className="mt-0.5 ml-5 line-clamp-2 text-[11px] text-zinc-500" title={p.error || p.summary}>
                        {p.error ? `Problema: ${p.error}` : p.summary}
                      </p>
                    )}
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </div>

      {/* Ajustes achados nos testes */}
      {(d.findings ?? []).some((f) => f.status !== 'resolvido' && f.status !== 'descartado') && (
        <div className="rounded-xl border border-line bg-card-2 p-3" data-testid="summary-findings">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-100">
              Ajustes em aberto ({(d.findings ?? []).filter((f) => f.status !== 'resolvido' && f.status !== 'descartado').length})
            </span>
            <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => setTab('testar')}>
              abrir em Testar
            </button>
          </div>
          <ul className="mt-1.5 space-y-0.5 text-[11px] text-zinc-400">
            {(d.findings ?? [])
              .filter((f) => f.status !== 'resolvido' && f.status !== 'descartado')
              .slice(0, 5)
              .map((f) => (
                <li key={f.id} className="truncate">
                  {f.status === 'corrigindo' ? '⟳ ' : f.status === 'conferir' ? '◐ ' : '• '}
                  {f.text}
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* Última resposta da implementação */}
      {lastAi && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-zinc-400">
            <span>Última resposta da implementação · {new Date(lastAi.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
            <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => setTab('dev')}>
              ver a conversa toda
            </button>
          </div>
          <Collapse max={220}>
            <div className="text-xs text-zinc-300">
              <Md text={lastAi.text} />
            </div>
          </Collapse>
        </div>
      )}

      {/* O que aconteceu por último */}
      {recent.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-zinc-400">
            <span>O que aconteceu por último</span>
            <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => setTab('linha')}>
              linha do tempo
            </button>
          </div>
          <div className="space-y-1">
            {recent.map((t, i) => (
              <div key={i} className="flex gap-3 text-xs">
                <span className="w-28 shrink-0 text-zinc-500">{new Date(t.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                <span className="text-zinc-300">{t.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
