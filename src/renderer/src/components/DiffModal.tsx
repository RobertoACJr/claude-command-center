// Tela de mudanças: arquivos alterados à esquerda e o diff à direita, sem abrir o editor.
// Clicar no número da linha abre o arquivo no editor, naquela linha.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Code2, FileDiff, Folder, Loader2, RefreshCw, Sparkles, GitCommitHorizontal, Upload } from 'lucide-react'
import type { DiffFile, DiffSummary, DiffText, GitLogEntry, Project } from '@shared/types'
import { parseUnified } from '@shared/diff'
import { Button, Modal } from './ui'
import { cn } from '../lib/utils'

const STATUS: Record<DiffFile['status'], { label: string; cls: string; tip: string }> = {
  M: { label: 'M', cls: 'text-purple', tip: 'Alterado' },
  A: { label: 'A', cls: 'text-sky-300', tip: 'Novo' },
  '?': { label: 'N', cls: 'text-sky-300', tip: 'Novo (ainda sem git add)' },
  D: { label: 'D', cls: 'text-red-300', tip: 'Apagado' },
  R: { label: 'R', cls: 'text-violet-200', tip: 'Renomeado' }
}
const MAX_LINES = 3000

export function DiffModal({
  project,
  open,
  onClose,
  initialMode = 'local',
  onResult,
  demandKey,
  demandTitle
}: {
  /** Aberto de uma demanda: a mensagem do commit leva o número do card */
  demandKey?: string
  demandTitle?: string
  project: Project | null
  open: boolean
  onClose: () => void
  initialMode?: 'local' | 'base' | 'log'
  onResult: (r: { ok: boolean; message: string }) => void
}) {
  const [mode, setMode] = useState<'local' | 'base' | 'log'>(initialMode)
  // Histórico: lista de commits e o commit aberto
  const [log, setLog] = useState<GitLogEntry[] | null>(null)
  const [logBranch, setLogBranch] = useState('')
  const [openCommit, setCommit] = useState<GitLogEntry | null>(null)
  const [sum, setSum] = useState<DiffSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [text, setText] = useState<DiffText | null>(null)
  const [loadingFile, setLoadingFile] = useState(false)
  const [viewed, setViewed] = useState<Set<string>>(new Set())
  const [all, setAll] = useState(false)
  // Arquivos que entram no commit (começa com todos)
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState<'' | 'suggest' | 'commit' | 'push'>('')
  const [ahead, setAhead] = useState(false)

  useEffect(() => {
    if (open) {
      setMode(initialMode)
      setCommit(null)
    }
  }, [open, initialMode])

  const load = async () => {
    if (!project) return
    setLoading(true)
    try {
      if (mode === 'log' && !openCommit) {
        const r = await window.api.gitLog(project.id)
        setLog(r.entries ?? [])
        setLogBranch(r.branch ?? '')
        setSum(null)
        if (!r.ok) onResult(r)
        return
      }
      const s = mode === 'log' && openCommit ? await window.api.commitSummary(project.id, openCommit.hash) : await window.api.diffSummary(project.id, mode as 'local' | 'base')
      setSum(s)
      setSkip((cur) => new Set([...cur].filter((x) => s.files.some((f) => f.path === x))))
      setSel((cur) => (cur && s.files.some((f) => f.path === cur) ? cur : s.files[0]?.path ?? null))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    if (open) void load()
  }, [open, mode, project?.id, openCommit?.hash])

  const file = sum?.files.find((f) => f.path === sel) ?? null
  useEffect(() => {
    setText(null)
    setAll(false)
    if (!open || !project || !file || !sum) return
    let alive = true
    setLoadingFile(true)
    void window.api.diffFile(project.id, file, sum.ref, sum.to).then((t) => {
      if (alive) {
        setText(t)
        setLoadingFile(false)
      }
    })
    return () => {
      alive = false
    }
  }, [sel, sum?.ref, open])

  const lines = useMemo(() => (text && !text.binary ? parseUnified(text.text) : []), [text])
  // Trocou de arquivo: volta para o topo (não fica no fim do anterior)
  const viewRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    viewRef.current?.scrollTo({ top: 0, left: 0 })
  }, [sel, text])
  const totals = useMemo(() => {
    const f = sum?.files ?? []
    return { add: f.reduce((a, x) => a + (x.add ?? 0), 0), del: f.reduce((a, x) => a + (x.del ?? 0), 0) }
  }, [sum])
  const key = (f: DiffFile) => `${sum?.ref}:${f.path}`
  const toggleViewed = (f: DiffFile) =>
    setViewed((v) => {
      const n = new Set(v)
      if (n.has(key(f))) n.delete(key(f))
      else n.add(key(f))
      return n
    })
  // Lista de arquivos por pasta (como no VS Code): o nome do arquivo fica inteiro e legível
  const [tree, setTree] = useState(() => {
    try {
      return localStorage.getItem('helice.diffTree') !== '0'
    } catch {
      return true
    }
  })
  const setTreePref = (v: boolean) => {
    setTree(v)
    try {
      localStorage.setItem('helice.diffTree', v ? '1' : '0')
    } catch {
      /* ignora */
    }
  }
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const groups = useMemo(() => {
    const m = new Map<string, DiffFile[]>()
    for (const f of sum?.files ?? []) {
      const name = f.path.split('/').pop() ?? f.path
      const dir = f.path.slice(0, f.path.length - name.length)
      m.set(dir, [...(m.get(dir) ?? []), f])
    }
    return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([dir, files]) => ({ dir, files }))
  }, [sum])
  const fileRow = (f: DiffFile) => {
    const st = STATUS[f.status]
              const name = f.path.split('/').pop()
              const dir = f.path.slice(0, f.path.length - (name?.length ?? 0))
              return (
                <li key={f.path} className={tree ? 'pl-3' : ''}>
                  <div
                    className={cn(
                      'group flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs',
                      sel === f.path ? 'bg-violet/15 text-white' : 'text-zinc-300 hover:bg-white/5',
                      viewed.has(key(f)) && sel !== f.path && 'opacity-50'
                    )}
                    onClick={() => setSel(f.path)}
                    title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                  >
                    {mode === 'local' && (
                      <input
                        type="checkbox"
                        checked={!skip.has(f.path)}
                        title="Entra no commit"
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setSkip((cur) => {
                            const n = new Set(cur)
                            if (e.target.checked) n.delete(f.path)
                            else n.add(f.path)
                            return n
                          })
                        }
                        className="shrink-0 cursor-pointer accent-violet-500"
                      />
                    )}
                    <span className={cn('w-3 shrink-0 font-mono text-[11px]', st.cls)} title={st.tip}>
                      {st.label}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {!tree && <span className="text-zinc-500">{dir}</span>}
                      {name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {f.binary ? 'bin' : `${f.add !== null ? '+' + f.add : ''} ${f.del ? '−' + f.del : ''}`}
                    </span>
                    <button
                      type="button"
                      title={viewed.has(key(f)) ? 'Desmarcar como visto' : 'Marcar como visto'}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleViewed(f)
                      }}
                      className={cn('shrink-0 cursor-pointer rounded p-0.5', viewed.has(key(f)) ? 'text-purple' : 'text-zinc-600 opacity-0 group-hover:opacity-100')}
                    >
                      <Check size={12} />
                    </button>
                  </div>
                </li>
              )
  }
  const openAt = async (path: string, line?: number) => {
    if (!project) return
    const r = await window.api.openEditor(project.id, path, line)
    if (!r.ok) onResult(r)
  }
  const seen = sum ? sum.files.filter((f) => viewed.has(key(f))).length : 0
  // O commit leva os marcados (renomeado: o nome antigo vai junto, para registrar a saída)
  const picked = (sum?.files ?? []).filter((f) => !skip.has(f.path))
  const pickedPaths = picked.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]))
  const canCommit = mode === 'local' && !!sum?.ok && picked.length > 0
  const suggest = async () => {
    if (!project) return
    setBusy('suggest')
    const r = await window.api.commitSuggest(project.id, pickedPaths, demandKey, demandTitle)
    setBusy('')
    if (r.ok && r.text) setMsg(r.text)
    else onResult(r)
  }
  const commit = async (andPush: boolean) => {
    if (!project) return
    setBusy('commit')
    const r = await window.api.commitFiles(project.id, pickedPaths, msg, demandKey)
    if (!r.ok) {
      setBusy('')
      return onResult(r)
    }
    setMsg('')
    setAhead(true)
    if (andPush) {
      setBusy('push')
      const p = await window.api.pushBranch(project.id)
      onResult({ ok: p.ok, message: p.ok ? `${r.message} · ${p.message}` : `${r.message}, mas ${p.message.charAt(0).toLowerCase()}${p.message.slice(1)}` })
      if (p.ok) setAhead(false)
    } else onResult(r)
    setBusy('')
    void load()
  }
  const push = async () => {
    if (!project) return
    setBusy('push')
    const p = await window.api.pushBranch(project.id)
    setBusy('')
    onResult(p)
    if (p.ok) setAhead(false)
  }
  const shown = all ? lines : lines.slice(0, MAX_LINES)

  return (
    <Modal open={open && !!project} onClose={onClose} title={`Mudanças · ${project?.name ?? ''}`} icon={<FileDiff size={15} />} width="max-w-[min(1400px,96vw)]" maxKey="mudancas">
      <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="diff-modal">
        <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="Comparar com">
          {(
            [
              ['local', 'Sem commit', 'O que mudou na pasta desde o último commit'],
              ['base', 'Desde a base', 'Tudo o que a branch mudou desde que saiu da principal (o que vai no PR), com o que ainda não tem commit'],
              ['log', 'Histórico', 'Os commits da branch atual: clique num para ver o que ele mudou']
            ] as const
          ).map(([m, label, tip]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              title={tip}
              onClick={() => {
                setMode(m)
                setCommit(null)
              }}
              className={cn('cursor-pointer px-2.5 py-1', mode === m ? 'bg-violet/20 text-white' : 'text-zinc-400 hover:text-white')}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-zinc-500">
          {sum?.branch && <span className="font-mono text-zinc-300">{sum.branch}</span>}
          {sum?.ok && sum.refLabel && <> × {sum.refLabel}</>}
          {sum?.ok && (
            <>
              {' '}
              · {sum.files.length} arquivo(s) · <span className="text-sky-300">+{totals.add}</span> <span className="text-red-300">−{totals.del}</span>
              {seen > 0 && ` · ${seen} visto(s)`}
            </>
          )}
        </span>
        <span className="ml-auto flex gap-2">
          <Button size="sm" onClick={() => void load()} disabled={loading} title="Ler de novo">
            {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
          </Button>
          <Button size="sm" onClick={() => project && void window.api.openEditor(project.id).then((r) => !r.ok && onResult(r))}>
            <Code2 size={12} /> Abrir no editor
          </Button>
        </span>
      </div>

      {mode === 'log' && openCommit && (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-bg/40 px-3 py-1.5 text-xs" data-testid="commit-header">
          <button type="button" onClick={() => setCommit(null)} className="cursor-pointer text-purple hover:underline">
            ← Commits
          </button>
          <span className="font-mono text-zinc-400">{openCommit.short}</span>
          <span className="min-w-0 flex-1 truncate text-zinc-100">{openCommit.subject}</span>
          <span className="shrink-0 text-zinc-500">
            {openCommit.author} · {openCommit.when}
          </span>
        </div>
      )}
      {mode === 'log' && !openCommit ? (
        <ul className="max-h-[64vh] overflow-y-auto rounded-lg border border-line bg-bg/40 p-1" data-testid="git-log">
          {log === null ? (
            <li className="flex items-center gap-2 p-3 text-xs text-zinc-500">
              <Loader2 size={12} className="animate-spin" /> Lendo o histórico…
            </li>
          ) : !log.length ? (
            <li className="p-6 text-center text-xs text-zinc-500">Nenhum commit ainda.</li>
          ) : (
            <>
              <li className="px-2 py-1 text-[11px] text-zinc-500">
                Branch <span className="font-mono text-zinc-300">{logBranch}</span> · {log.filter((x) => !x.pushed).length} sem push
              </li>
              {log.map((c) => (
                <li key={c.hash}>
                  <button
                    type="button"
                    onClick={() => setCommit(c)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-white/5"
                    title={`${c.hash}\n${new Date(c.at).toLocaleString('pt-BR')}`}
                  >
                    <span
                      className={cn('h-2 w-2 shrink-0 rounded-full', c.pushed ? 'bg-zinc-600' : 'bg-purple')}
                      title={c.pushed ? 'Já está no remoto' : 'Só no seu PC (falta push)'}
                    />
                    <span className="w-16 shrink-0 font-mono text-[11px] text-zinc-500">{c.short}</span>
                    <span className={cn('min-w-0 flex-1 truncate', c.merge ? 'text-zinc-500' : 'text-zinc-200')}>{c.subject}</span>
                    {!c.pushed && <span className="shrink-0 rounded bg-violet/15 px-1.5 text-[10px] text-purple">sem push</span>}
                    <span className="w-28 shrink-0 truncate text-right text-[11px] text-zinc-500">{c.author}</span>
                    <span className="w-24 shrink-0 text-right text-[11px] text-zinc-600">{c.when}</span>
                  </button>
                </li>
              ))}
            </>
          )}
        </ul>
      ) : sum && !sum.ok ? (
        <div className="rounded-lg border border-line p-6 text-center text-sm text-zinc-400">{sum.message}</div>
      ) : sum && !sum.files.length ? (
        <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-zinc-500">
          Nada mudou {mode === 'local' ? 'desde o último commit' : `desde ${sum.refLabel}`}.
        </div>
      ) : (
        <div className="flex h-[64vh] min-h-0 gap-3">
          <div className="flex w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-bg/40">
            <div className="flex items-center gap-2 border-b border-line px-2 py-1 text-[11px] text-zinc-500">
              <button type="button" className={cn('cursor-pointer hover:text-zinc-200', tree && 'text-purple')} onClick={() => setTreePref(!tree)} title="Agrupar por pasta / lista com o caminho inteiro">
                {tree ? 'por pasta' : 'lista'}
              </button>
              {tree && groups.length > 1 && (
                <button type="button" className="ml-auto cursor-pointer hover:text-zinc-200" onClick={() => setClosed(closed.size ? new Set() : new Set(groups.map((g) => g.dir)))}>
                  {closed.size ? 'abrir todas' : 'fechar todas'}
                </button>
              )}
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto p-1" data-testid="diff-files">
              {tree
                ? groups.map((g) => (
                    <li key={g.dir}>
                      <button
                        type="button"
                        title={g.dir || '(raiz)'}
                        onClick={() =>
                          setClosed((c) => {
                            const n = new Set(c)
                            if (n.has(g.dir)) n.delete(g.dir)
                            else n.add(g.dir)
                            return n
                          })
                        }
                        className="mt-1 flex w-full cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-left text-[11px] text-zinc-400 hover:bg-white/5"
                        data-testid="diff-folder"
                      >
                        {closed.has(g.dir) ? <ChevronRight size={12} className="shrink-0" /> : <ChevronDown size={12} className="shrink-0" />}
                        <Folder size={12} className="shrink-0 text-zinc-500" />
                        {/* Caminho longo: corta no começo, para o fim (a pasta mais próxima) ficar legível */}
                        <span className="min-w-0 flex-1 truncate text-left [direction:rtl]">{g.dir ? `\u200e${g.dir.replace(/\/$/, '')}` : '(raiz)'}</span>
                        <span className="shrink-0 text-[10px] text-zinc-600">{g.files.length}</span>
                      </button>
                      {!closed.has(g.dir) && <ul>{g.files.map((f) => fileRow(f))}</ul>}
                    </li>
                  ))
                : (sum?.files ?? []).map((f) => fileRow(f))}
            </ul>
          </div>

          <div ref={viewRef} className="min-w-0 flex-1 overflow-auto rounded-lg border border-line bg-bg/40 font-mono text-[12px] leading-[1.55]" data-testid="diff-view">
            {file && (
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-card px-3 py-1.5 font-sans text-xs">
                <span className="min-w-0 flex-1 truncate text-zinc-200">{file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}</span>
                {file.status !== 'D' && (
                  <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => void openAt(file.path)}>
                    abrir no editor
                  </button>
                )}
                <button type="button" className="cursor-pointer text-zinc-400 hover:text-white" onClick={() => toggleViewed(file)}>
                  {viewed.has(key(file)) ? 'visto ✓' : 'marcar como visto'}
                </button>
              </div>
            )}
            {loadingFile ? (
              <div className="flex items-center gap-2 p-4 font-sans text-xs text-zinc-500">
                <Loader2 size={12} className="animate-spin" /> Lendo…
              </div>
            ) : text?.error ? (
              <div className="p-4 font-sans text-xs text-red-300">{text.error}</div>
            ) : text?.binary ? (
              <div className="p-4 font-sans text-xs text-zinc-500">Arquivo binário (imagem, PDF…): sem diff de texto.</div>
            ) : (
              <table className="w-full border-collapse">
                <tbody>
                  {shown.map((l, i) =>
                    l.kind === 'hunk' ? (
                      <tr key={i} className="bg-violet/10 text-zinc-500">
                        <td colSpan={3} className="px-3 py-0.5 text-[11px]">
                          {l.text}
                        </td>
                      </tr>
                    ) : (
                      <tr key={i} className={l.kind === 'add' ? 'bg-sky-500/10' : l.kind === 'del' ? 'bg-red-500/10' : ''}>
                        <td className="w-12 select-none px-2 text-right text-[11px] text-zinc-600">{l.oldNo ?? ''}</td>
                        <td
                          className={cn('w-12 select-none px-2 text-right text-[11px] text-zinc-600', l.newNo !== null && file?.status !== 'D' && 'cursor-pointer hover:text-purple')}
                          title={l.newNo ? 'Abrir no editor nesta linha' : ''}
                          onClick={() => l.newNo && file && file.status !== 'D' && void openAt(file.path, l.newNo)}
                        >
                          {l.newNo ?? ''}
                        </td>
                        <td
                          className={cn(
                            'selectable whitespace-pre px-2',
                            l.kind === 'add' ? 'text-sky-100' : l.kind === 'del' ? 'text-red-200' : l.kind === 'meta' ? 'text-zinc-600' : 'text-zinc-300'
                          )}
                        >
                          <span className="select-none text-zinc-600">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                          {l.text}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            )}
            {!all && lines.length > MAX_LINES && (
              <div className="p-3 text-center font-sans text-xs">
                <Button size="sm" onClick={() => setAll(true)}>
                  Mostrar as {lines.length - MAX_LINES} linhas restantes
                </Button>
              </div>
            )}
            {text?.truncated && <div className="p-3 font-sans text-[11px] text-zinc-500">Diff muito grande: mostrei o começo. Abra no editor para ver o resto.</div>}
          </div>
        </div>
      )}

      {/* Commit: só no modo "Sem commit" (é o que ainda não foi guardado) */}
      {sum?.ok && mode !== 'log' && (
        <div className="mt-3 rounded-lg border border-line bg-bg/40 p-2.5" data-testid="commit-box">
          {mode === 'local' ? (
            sum.files.length ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <textarea
                  rows={2}
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  placeholder={`Mensagem do commit${demandKey && !demandKey.startsWith('ESTUDO-') ? ` (o ${demandKey} entra no começo sozinho)` : ''}`}
                  className="min-w-0 flex-1 resize-y rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-violet/60"
                  data-testid="commit-message"
                />
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <Button size="sm" disabled={!!busy || !picked.length} onClick={() => void suggest()} title="A IA lê o diff dos arquivos marcados e escreve a mensagem (no estilo dos commits do projeto)">
                    {busy === 'suggest' ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Sugerir
                  </Button>
                  <Button size="sm" variant="primary" disabled={!!busy || !canCommit || !msg.trim()} onClick={() => void commit(false)} data-testid="commit-do">
                    {busy === 'commit' ? <Loader2 size={12} className="animate-spin" /> : <GitCommitHorizontal size={12} />} Commit ({picked.length})
                  </Button>
                  <Button size="sm" disabled={!!busy || !canCommit || !msg.trim()} onClick={() => void commit(true)} title="Faz o commit e já envia a branch para o remoto">
                    <Upload size={12} /> Commit e push
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                <span>Nada sem commit.{ahead ? ' Seu commit ainda não foi enviado.' : ''}</span>
                <Button size="sm" disabled={!!busy} onClick={() => void push()} title="Envia a branch atual para o remoto">
                  {busy === 'push' ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Push
                </Button>
              </div>
            )
          ) : (
            <div className="text-xs text-zinc-500">Para fazer commit, volte para "Sem commit" (lá ficam só as mudanças que ainda não foram guardadas).</div>
          )}
        </div>
      )}
    </Modal>
  )
}
