import { useEffect, useState } from 'react'
import { GitBranch, Loader2, RefreshCw } from 'lucide-react'
import type { Demand, OpResult, RelatedBranch } from '@shared/types'
import { cn } from '../../lib/utils'

/**
 * Projetos relacionados (ex: o back) e a branch do card em cada um. A IA já lê o relacionado na branch do card
 * sozinha (cópia só leitura); o botão é para quando VOCÊ quer a pasta do back nessa branch.
 */
export function RelatedBranchesBox({ d, onResult }: { d: Demand; onResult: (r: OpResult) => void }) {
  const [list, setList] = useState<RelatedBranch[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = () => void window.api.demandRelated(d.id).then(setList)
  useEffect(load, [d.id, d.key])
  if (!list || !list.length) return null
  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-bg/50 p-3" data-testid="related-branches">
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
        <GitBranch size={13} /> Projetos relacionados na branch {d.key}
        <button type="button" title="Atualizar" className="ml-auto cursor-pointer text-zinc-500 hover:text-zinc-300" onClick={load}>
          <RefreshCw size={11} />
        </button>
      </div>
      {list.map((r) => {
        const here = r.current === d.key
        return (
          <div key={r.projectId} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-zinc-300">{r.name}</span>
            <span className="font-mono text-[11px] text-zinc-500">{r.isGit ? r.current ?? '(sem branch)' : 'sem git'}</span>
            <span className={cn('text-[11px]', here ? 'text-purple' : r.exists ? 'text-zinc-400' : 'text-zinc-600')}>
              {here
                ? '✔ já está na branch do card'
                : r.exists
                  ? `a ${d.key} existe ${r.where === 'remoto' ? 'no remoto' : 'local'}: a IA lê ela numa cópia, sem mexer na sua pasta`
                  : `ainda não tem a ${d.key}: a IA lê como está`}
            </span>
            {r.exists && !here && (
              <button
                type="button"
                disabled={!!busy}
                className="ml-auto flex cursor-pointer items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[11px] text-zinc-300 hover:border-violet/50 disabled:opacity-50"
                title={r.changed ? `Tem ${r.changed} arquivo(s) sem commit lá: o git pode recusar` : 'Troca a pasta do projeto para a branch do card (busca do remoto se precisar)'}
                onClick={async () => {
                  if (r.changed && !window.confirm(`${r.name} tem ${r.changed} arquivo(s) sem commit. Tentar trocar para a ${d.key} mesmo assim? (o git recusa se for perder algo)`)) return
                  setBusy(r.projectId)
                  const res = await window.api.demandRelatedCheckout(d.id, r.projectId)
                  setBusy(null)
                  onResult(res)
                  load()
                }}
              >
                {busy === r.projectId ? <Loader2 size={11} className="animate-spin" /> : <GitBranch size={11} />} Pôr {r.name} na {d.key}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
