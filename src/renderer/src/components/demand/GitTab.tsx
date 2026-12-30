import { useCallback, useEffect, useState } from 'react'
import { Bandage, Archive, ArchiveRestore, ArrowDownToLine, ArrowUpFromLine, CircleDot, FileDiff, GitBranch, GitCommitHorizontal, GitMerge, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import type { DiffFile, GitInfo, GitLogEntry, LocalPatch, OpResult, Project } from '@shared/types'
import { Button } from '../ui'
import { cn } from '../../lib/utils'
import { PrBox, PrCommentsBox } from './boxes'
import type { DemandTabProps } from './tabProps'

/**
 * Aba Git da demanda: a branch em cada projeto (este e os vinculados: front e back), o que mudou,
 * os commits, e as ações do dia a dia (ir para a branch, puxar, ver/commitar, enviar), uma a uma ou
 * em todos de uma vez. Push vai sempre para o seu fork (o remoto da empresa só por ação sua, no PR).
 */
export function GitTab(props: DemandTabProps & { onShowDiff?: (projectId: string, mode: 'local' | 'base') => void }) {
  const { d, projects, working, setResult, goBranch, setSyncLinked, linkedProjects, onGitChanged, setConflicts, flush, onShowDiff } = props
  const main = projects.find((p) => p.id === d.projectId)
  const all = [main, ...linkedProjects].filter((p): p is Project => !!p)
  const [info, setInfo] = useState<Record<string, GitInfo | null>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const out: Record<string, GitInfo | null> = {}
    await Promise.all(all.map(async (p) => (out[p.id] = await window.api.gitInfo(p.id).catch(() => null))))
    setInfo(out)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.map((p) => p.id).join(',')])
  useEffect(() => {
    void load()
    const t = setInterval(load, 15_000)
    return () => clearInterval(t)
  }, [load])

  /** Roda uma ação em um ou em vários projetos e junta o resultado */
  const run = async (label: string, list: Project[], fn: (p: Project) => Promise<OpResult>) => {
    setBusy(label)
    const res: string[] = []
    let ok = true
    for (const p of list) {
      const r = await fn(p).catch((e) => ({ ok: false, message: String(e) }))
      ok = ok && r.ok
      res.push(`${p.name}: ${r.message || (r.ok ? 'ok' : 'falhou')}`)
    }
    setBusy(null)
    setResult({ ok, message: res.join(' · ') })
    await load()
    onGitChanged()
  }

  const offBranch = all.filter((p) => info[p.id]?.branch && info[p.id]!.branch !== d.key)
  const behind = all.filter((p) => (info[p.id]?.behind ?? 0) > 0 && info[p.id]?.branch === d.key)
  const ahead = all.filter((p) => ((info[p.id]?.ahead ?? 0) > 0 || !info[p.id]?.upstream) && info[p.id]?.branch === d.key)

  return (
    <div className="space-y-3" data-testid="git-tab">
      {/* Tudo de uma vez (front e back) */}
      {all.length > 1 && (
        <div className="sticky z-[5] flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card-2 px-3 py-2.5" style={{ top: 'calc(var(--demand-tabs-h, 0px) - 1rem)', boxShadow: '0 -10px 0 0 var(--color-card)' }}>
          <span className="text-xs font-semibold text-zinc-200">{all.map((p) => p.name).join(' + ')}</span>
          <span className="text-[11px] text-zinc-500">na branch {d.key}</span>
          <div className="ml-auto flex flex-wrap gap-1.5">
            {offBranch.length > 0 && (
              <Button
                size="sm"
                variant="primary"
                disabled={working || !!busy}
                title="Troca para a branch da demanda em todos (só onde ela já existe; nada é criado nos vinculados)"
                onClick={async () => {
                  setBusy('branch')
                  setSyncLinked(true)
                  await goBranch({})
                  setBusy(null)
                  await load()
                }}
              >
                <GitBranch size={12} /> Ir para {d.key} em todos
              </Button>
            )}
            <Button size="sm" disabled={working || !!busy || !behind.length} title="git pull na branch da demanda, em cada projeto que está atrás do remoto" onClick={() => run('pull', behind, (p) => window.api.gitPull(p.id))}>
              <ArrowDownToLine size={12} /> Puxar todos{behind.length ? ` (${behind.length})` : ''}
            </Button>
            <Button size="sm" disabled={working || !!busy || !ahead.length} title="Envia os commits de cada projeto para o seu fork" onClick={() => run('push', ahead, (p) => window.api.pushBranch(p.id))}>
              <ArrowUpFromLine size={12} /> Enviar todos{ahead.length ? ` (${ahead.length})` : ''}
            </Button>
            <Button size="sm" variant="ghost" title="Atualizar" onClick={() => void load()}>
              <RefreshCw size={12} className={cn(busy && 'animate-spin')} />
            </Button>
          </div>
        </div>
      )}

      {/* Pull request da demanda (o mesmo da aba Fazer): push da branch + PR pelo gh, só depois de você confirmar */}
      <PrBox d={d} onResult={setResult} />
      {d.prUrl && <PrCommentsBox d={d} working={working} onResult={setResult} />}

      {all.map((p) => (
        <ProjectGit
          key={p.id}
          p={p}
          isMain={p.id === d.projectId}
          g={info[p.id]}
          demandKey={d.key}
          disabled={working || !!busy}
          busy={busy}
          onRun={(label, fn) => run(label, [p], fn)}
          onDiff={onShowDiff ? (mode) => onShowDiff(p.id, mode) : undefined}
          onGoBranch={
            p.id === d.projectId
              ? async () => {
                  setBusy('branch')
                  await goBranch({})
                  setBusy(null)
                  await load()
                }
              : () => run('checkout', [p], (x) => window.api.gitCheckout(x.id, d.key))
          }
          onUpdateBase={
            p.id === d.projectId
              ? async () => {
                  setBusy('base')
                  await flush(d)
                  const r = (await window.api.demandUpdateBase(d.id)) as OpResult & { conflicts?: string[] }
                  setBusy(null)
                  setResult(r)
                  setConflicts(r.conflicts ?? [])
                  await load()
                  onGitChanged()
                }
              : undefined
          }
        />
      ))}
    </div>
  )
}

function ProjectGit({
  p,
  isMain,
  g,
  demandKey,
  disabled,
  busy,
  onRun,
  onDiff,
  onGoBranch,
  onUpdateBase
}: {
  p: Project
  isMain: boolean
  g: GitInfo | null | undefined
  demandKey: string
  disabled: boolean
  busy: string | null
  onRun: (label: string, fn: (p: Project) => Promise<OpResult>) => Promise<void>
  onDiff?: (mode: 'local' | 'base') => void
  onGoBranch: () => void
  onUpdateBase?: () => void
}) {
  const [log, setLog] = useState<GitLogEntry[] | null>(null)
  const [more, setMore] = useState(false)
  const [stashes, setStashes] = useState<Array<{ ref: string; branch: string; message: string; when: string }>>([])
  const [allStashes, setAllStashes] = useState(false)
  const [branches, setBranches] = useState<string[] | null>(null)
  const [target, setTarget] = useState('')
  useEffect(() => {
    let alive = true
    void window.api.gitStashList(p.id).then((s) => alive && setStashes(s))
    return () => {
      alive = false
    }
  }, [p.id, g?.branch, g?.changed])
  useEffect(() => {
    let alive = true
    void window.api.gitLog(p.id).then((r) => alive && setLog(r.entries ?? []))
    return () => {
      alive = false
    }
  }, [p.id, g?.lastCommit?.hash, g?.branch])
  const onBranch = g?.branch === demandKey
  const commits = (log ?? []).slice(0, more ? 30 : 6)
  return (
    <div className="rounded-xl border border-line bg-bg/50 p-3" data-testid="git-project">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-zinc-100">{p.name}</span>
        {!isMain && <span className="text-[10px] text-zinc-500">vinculado</span>}
        {g === undefined ? (
          <Loader2 size={12} className="animate-spin text-zinc-500" />
        ) : !g ? (
          <span className="text-zinc-500">sem git</span>
        ) : (
          <>
            <span className={cn('flex items-center gap-1 font-mono', onBranch ? 'text-purple' : 'text-amber-200')} title={onBranch ? 'Na branch da demanda' : `Está em ${g.branch}, não na ${demandKey}`}>
              <GitBranch size={12} /> {g.branch ?? '(sem branch)'}
            </span>
            {g.upstream ? (
              <span className="text-zinc-500" title={`Acompanha ${g.upstream}`}>
                {g.ahead ? `↑${g.ahead} ` : ''}
                {g.behind ? `↓${g.behind} ` : ''}
                {!g.ahead && !g.behind ? 'em dia com o remoto' : ''}
              </span>
            ) : (
              <span className="text-zinc-500">nunca enviada</span>
            )}
            {g.changed > 0 && (
              <span className="flex items-center gap-1 text-zinc-300">
                <CircleDot size={11} className="text-amber-200/80" /> {g.changed} sem commit
              </span>
            )}
            {g.conflicts > 0 && <span className="text-red-300">{g.conflicts} conflito(s)</span>}
          </>
        )}
      </div>

      {g && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {!onBranch && !g.changed && (
            <Button size="sm" variant="primary" disabled={disabled} onClick={onGoBranch}>
              {busy === 'branch' || busy === 'checkout' ? <Loader2 size={12} className="animate-spin" /> : <GitBranch size={12} />} Ir para {demandKey}
            </Button>
          )}
          {!onBranch && g.changed > 0 && (
            <Button
              size="sm"
              variant="primary"
              disabled={disabled}
              title={`Guarda as ${g.changed} alteração(ões) de ${g.branch} (stash, com os arquivos novos) e troca para ${demandKey}. Depois dá para recuperar na lista de guardados.`}
              onClick={() => onRun('stash', (x) => window.api.gitStashCheckout(x.id, demandKey))}
            >
              <Archive size={12} /> Guardar e ir para {demandKey}
            </Button>
          )}
          {onDiff && (
            <Button size="sm" variant={g.changed ? 'primary' : undefined} disabled={disabled} title="Ver o que mudou e commitar (com mensagem sugerida)" onClick={() => onDiff('local')}>
              <FileDiff size={12} /> {g.changed ? `Ver e commitar (${g.changed})` : 'Alterações'}
            </Button>
          )}
          {onDiff && (
            <Button size="sm" disabled={disabled} title={`Tudo o que a branch mudou desde a ${g.base}`} onClick={() => onDiff('base')}>
              Diff da branch
            </Button>
          )}
          <Button size="sm" disabled={disabled || !g.upstream} title="git pull" onClick={() => onRun('pull', (x) => window.api.gitPull(x.id))}>
            <ArrowDownToLine size={12} /> Puxar{g.behind ? ` (${g.behind})` : ''}
          </Button>
          <Button size="sm" disabled={disabled || (!!g.upstream && !g.ahead)} title="Envia para o seu fork" onClick={() => onRun('push', (x) => window.api.pushBranch(x.id))}>
            <ArrowUpFromLine size={12} /> Enviar{g.ahead ? ` (${g.ahead})` : ''}
          </Button>
          {/* Trocar para qualquer branch (guarda as alterações antes, se tiver) */}
          {branches === null ? (
            <Button size="sm" variant="ghost" disabled={disabled} title="Trocar para outra branch" onClick={() => void window.api.gitBranches(p.id).then(setBranches)}>
              <GitBranch size={12} /> Trocar…
            </Button>
          ) : (
            <span className="flex items-center gap-1">
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="h-7 max-w-[180px] cursor-pointer rounded-md border border-line bg-bg px-2 font-mono text-xs text-zinc-300"
                autoFocus
              >
                <option value="">branch…</option>
                {branches
                  .filter((b) => b !== g.branch)
                  .map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
              </select>
              <Button
                size="sm"
                disabled={disabled || !target}
                title={g.changed ? 'Guarda as alterações (stash) e troca' : 'Troca de branch'}
                onClick={async () => {
                  const t = target
                  setBranches(null)
                  setTarget('')
                  await onRun('checkout', (x) => (g.changed ? window.api.gitStashCheckout(x.id, t) : window.api.gitCheckout(x.id, t)))
                }}
              >
                {g.changed ? 'Guardar e trocar' : 'Trocar'}
              </Button>
              <button type="button" className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => setBranches(null)}>
                cancelar
              </button>
            </span>
          )}
          {onUpdateBase && onBranch && (
            <Button size="sm" disabled={disabled} title={`Traz o que entrou na ${g.base} para a branch (merge)`} onClick={onUpdateBase}>
              <GitMerge size={12} /> Atualizar com a {g.base}
            </Button>
          )}
        </div>
      )}

      {stashes.length > 0 && (
        <div className="mt-3 space-y-1 border-t border-line pt-2" data-testid="git-stashes">
          <div className="text-[11px] text-zinc-500">Guardados (stash){stashes.length > 5 ? ` · ${stashes.length}` : ''}</div>
          {(allStashes ? stashes : stashes.slice(0, 5)).map((s) => {
            const here = s.branch === g?.branch
            return (
              <div key={s.ref} className="flex items-center gap-2 text-[11px]">
                <Archive size={11} className={here ? 'text-amber-200/80' : 'text-zinc-600'} />
                <span className="min-w-0 flex-1 truncate text-zinc-300" title={`${s.ref} · guardado em ${s.branch}`}>
                  {s.message.replace(/^helice:\s*/, '')}
                  {here && <span className="ml-1 text-amber-200/80">· desta branch</span>}
                </span>
                <span className="shrink-0 text-zinc-600">{s.when}</span>
                <button
                  type="button"
                  disabled={disabled}
                  title="Trazer de volta para a branch atual e tirar da lista"
                  className="flex shrink-0 cursor-pointer items-center gap-0.5 text-purple hover:underline disabled:opacity-40"
                  onClick={() => onRun('stash', (x) => window.api.gitStashApply(x.id, s.ref, true))}
                >
                  <ArchiveRestore size={11} /> recuperar
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  title="Aplicar e continuar guardado (para usar em mais de uma branch)"
                  className="shrink-0 cursor-pointer text-zinc-500 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => onRun('stash', (x) => window.api.gitStashApply(x.id, s.ref, false))}
                >
                  aplicar
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  title="Apagar este guardado (as alterações somem)"
                  className="shrink-0 cursor-pointer text-zinc-600 hover:text-zinc-300 disabled:opacity-40"
                  onClick={() => {
                    if (window.confirm(`Apagar o guardado "${s.message}"? As alterações dele somem.`)) void onRun('stash', (x) => window.api.gitStashDrop(x.id, s.ref))
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            )
          })}
          {stashes.length > 5 && (
            <button type="button" className="cursor-pointer text-[11px] text-purple hover:underline" onClick={() => setAllStashes(!allStashes)} data-testid="stash-more">
              {allStashes ? 'mostrar menos' : `mostrar mais ${stashes.length - 5}`}
            </button>
          )}
        </div>
      )}

      <PatchesBox p={p} changed={g?.changed ?? 0} disabled={disabled} onRun={onRun} />

      {commits.length > 0 && (
        <div className="mt-3 space-y-0.5 border-t border-line pt-2" data-testid="git-commits">
          {commits.map((c) => (
            <div key={c.hash} className="flex items-center gap-2 text-[11px]">
              <GitCommitHorizontal size={12} className={c.pushed ? 'text-zinc-600' : 'text-amber-200/80'} />
              <span className="font-mono text-zinc-500">{c.short}</span>
              <span className="min-w-0 flex-1 truncate text-zinc-300" title={c.subject}>
                {c.subject}
              </span>
              {!c.pushed && <span className="shrink-0 text-[10px] text-amber-200/80">não enviado</span>}
              <span className="shrink-0 text-zinc-600">{c.when}</span>
            </div>
          ))}
          {(log?.length ?? 0) > 6 && (
            <button type="button" className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => setMore(!more)}>
              {more ? 'menos' : `ver mais (${Math.min(30, log!.length) - 6})`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Patches locais: ajustes só seus (API local, login desligado…) guardados fora do git.
 * Tire antes de commitar e ponha de volta depois, sem misturar com a demanda.
 */
function PatchesBox({ p, changed, disabled, onRun }: { p: Project; changed: number; disabled: boolean; onRun: (label: string, fn: (p: Project) => Promise<OpResult>) => Promise<void> }) {
  const [list, setList] = useState<LocalPatch[]>([])
  const [form, setForm] = useState<{ name: string; files: DiffFile[]; pick: string[]; remove: boolean } | null>(null)
  const load = useCallback(() => void window.api.patchList(p.id).then(setList), [p.id])
  useEffect(() => load(), [load, changed])
  const run = async (fn: (x: Project) => Promise<OpResult>) => {
    await onRun('patch', fn)
    load()
  }
  const openForm = async () => {
    const s = await window.api.diffSummary(p.id, 'local')
    const files = (s.files ?? []).filter((f) => f.status !== '?')
    setForm({ name: '', files, pick: [], remove: true })
  }
  if (!list.length && !changed) return null
  return (
    <div className="mt-3 space-y-1 border-t border-line pt-2" data-testid="git-patches">
      <div className="flex items-center gap-2 text-[11px] text-zinc-500">
        <Bandage size={11} /> Patches locais (ajustes só seus, fora do git)
        {changed > 0 && !form && (
          <button type="button" disabled={disabled} className="ml-auto cursor-pointer text-purple hover:underline disabled:opacity-40" onClick={() => void openForm()} data-testid="patch-new">
            guardar mudanças como patch
          </button>
        )}
      </div>
      {form && (
        <div className="space-y-2 rounded-lg border border-line bg-card p-2 text-[11px]">
          <input
            autoFocus
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Nome (ex: api local)"
            className="h-7 w-full rounded-md border border-line bg-bg px-2 text-xs text-zinc-200 outline-none focus:border-violet/60"
          />
          <div className="max-h-32 space-y-0.5 overflow-y-auto">
            {form.files.length === 0 && <div className="text-zinc-500">Só há arquivos novos (sem git add); eles não entram em patch.</div>}
            {form.files.map((f) => (
              <label key={f.path} className="flex cursor-pointer items-center gap-1.5 font-mono text-zinc-300">
                <input
                  type="checkbox"
                  checked={form.pick.includes(f.path)}
                  onChange={(e) => setForm({ ...form, pick: e.target.checked ? [...form.pick, f.path] : form.pick.filter((x) => x !== f.path) })}
                />
                {f.path}
              </label>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-zinc-400">
            <input type="checkbox" checked={form.remove} onChange={(e) => setForm({ ...form, remove: e.target.checked })} /> tirar do código depois de guardar
          </label>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={disabled || !form.name.trim() || !form.pick.length}
              onClick={async () => {
                const f = form
                setForm(null)
                await run((x) => window.api.patchSave(x.id, f.name, f.pick, f.remove))
              }}
            >
              Guardar {form.pick.length ? `${form.pick.length} arquivo(s)` : ''}
            </Button>
            <button type="button" className="cursor-pointer text-zinc-500 hover:text-zinc-300" onClick={() => setForm(null)}>
              cancelar
            </button>
          </div>
        </div>
      )}
      {list.map((x) => (
        <div key={x.name} className="flex items-center gap-2 text-[11px]">
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', x.applied ? 'bg-violet' : 'bg-zinc-600')} />
          <span className="min-w-0 flex-1 truncate text-zinc-300" title={x.files.join('\n')}>
            {x.name} <span className="text-zinc-600">· {x.files.length} arquivo(s){x.applied ? ' · aplicado' : ''}</span>
          </span>
          <button
            type="button"
            disabled={disabled}
            data-testid="patch-toggle"
            title={x.applied ? 'Tira do código (continua guardado). Bom antes de commitar.' : 'Põe de volta no código'}
            className="shrink-0 cursor-pointer text-purple hover:underline disabled:opacity-40"
            onClick={() => void run((pp) => window.api.patchToggle(pp.id, x.name, !x.applied))}
          >
            {x.applied ? 'tirar' : 'aplicar'}
          </button>
          <button
            type="button"
            disabled={disabled}
            title="Apagar o patch guardado"
            className="shrink-0 cursor-pointer text-zinc-600 hover:text-zinc-300 disabled:opacity-40"
            onClick={() => window.confirm(`Apagar o patch "${x.name}"? ${x.applied ? 'O que está no código fica.' : 'O ajuste some.'}`) && void run((pp) => window.api.patchDelete(pp.id, x.name))}
          >
            <Trash2 size={11} />
          </button>
        </div>
      ))}
    </div>
  )
}
