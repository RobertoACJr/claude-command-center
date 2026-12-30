// Caixas da janela da demanda: imagens, dúvidas, comentários do PR, aprendizado, cópia da fila, PR, escolha da IA
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MessageCircleQuestion, CheckCircle2, ClipboardList, ClipboardPaste, Copy, Download, ExternalLink, FileText, GitBranch, GitMerge, GitPullRequest, Lightbulb, Link2, ListTodo, Loader2, MessageSquare, MessageSquarePlus, MessageSquareReply, Paperclip, PenLine, Play, RefreshCw, RotateCcw, Search, Send, Sparkles, Square, SquareTerminal, Trash2, ChevronLeft, ChevronRight, List, Shrink } from 'lucide-react'
import type { Demand, DemandAi, DemandBusy, DemandQueueCopy, DemandStatus, GitInfo, OpResult, PrComment, PrDraft, Project, ReviewAi } from '@shared/types'
import { looksLikeRule } from '@shared/text'
import { ShotsView } from '../ShotsView'
import { extractQuestions, questionsForSharing } from '@shared/questions'
import { contractChanges } from '@shared/contract'
import { DocViewer } from './DocViewer'
import { cn, uid } from '../../lib/utils'
import { onlyEnabled, useAis } from '../../lib/ais'
import { DemandWorkBar } from '../Worklog'
import { Button, Modal } from '../ui'
import { mergeChecklist, testItems } from '@shared/checklist'
import { lineDiff } from '@shared/linediff'
import { DEMAND_STATUS, AI_LABEL, statusInfo, newDemand, days, Md, areaCls, inputCls, realDays, fmtBytes, REVIEW_LABEL, type Tab, FullText, Collapse, ClampLines } from './shared'

export function DemandImages({ d }: { d: Demand }) {
  const [srcs, setSrcs] = useState<Record<string, string>>({})
  useEffect(() => {
    for (const f of d.images) if (!srcs[f]) window.api.shotImage(f).then((s) => s && setSrcs((x) => ({ ...x, [f]: s })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.images])
  return (
    <div className="flex flex-wrap gap-2" data-testid="demand-images">
      {d.images.map((f) => (
        <div key={f} className="relative">
          {srcs[f] ? <img src={srcs[f]} alt="" className="h-20 w-28 rounded-lg border border-line object-cover" /> : <div className="h-20 w-28 rounded-lg border border-line" />}
          <button
            type="button"
            title="Remover"
            onClick={() => window.api.demandRemoveImage(d.id, f)}
            className="absolute top-1 right-1 cursor-pointer rounded-full bg-black/70 p-0.5 text-zinc-300 hover:text-white"
          >
            <Trash2 size={11} />
          </button>
        </div>
      ))}
    </div>
  )
}

/** Dúvidas da análise → mensagem pronta (copiar) ou comentário no card do Jira */
export function DoubtsBox({
  d,
  jira,
  onResult,
  change,
  reanalyze
}: {
  d: Demand
  jira: boolean
  onResult: (r: OpResult) => void
  /** Grava na demanda (o texto editado e as respostas não se perdem ao trocar de aba) */
  change: (patch: Partial<Demand>) => void
  /** Refaz a análise levando as respostas do time */
  reanalyze: () => Promise<void>
}) {
  const [generated, setGenerated] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    window.api.demandDoubts(d.id).then(setGenerated)
  }, [d.id, d.analysis])
  // O que você editou vale mais que o texto gerado
  const text = d.doubtsText?.trim() ? d.doubtsText : generated
  if (!text && !d.doubtsAnswers?.trim()) return null
  return (
    <div data-testid="doubts" className="space-y-2 rounded-xl border border-line bg-bg/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-200">Dúvidas para levar ao refinamento</span>
        <span className="flex items-center gap-3">
          {d.doubtsText?.trim() && generated && d.doubtsText !== generated && (
            <button type="button" className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => change({ doubtsText: '' })} title="Volta para o texto que a análise gerou">
              restaurar o gerado
            </button>
          )}
          <FullText title={`Dúvidas · ${d.key}`} text={text} onSave={(t) => change({ doubtsText: t })} />
        </span>
      </div>
      <textarea rows={7} className={areaCls} value={text} onChange={(e) => change({ doubtsText: e.target.value })} data-testid="doubts-text" />
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          onClick={async () => {
            await window.api.copyText(text)
            setCopied(true)
          }}
        >
          <Copy size={12} /> {copied ? 'Copiado' : 'Copiar para o chat'}
        </Button>
        {jira && (
          <Button
            size="sm"
            variant="primary"
            onClick={async () => {
              if (!confirm(`Comentar estas dúvidas no card ${d.key} do Jira?`)) return
              onResult(await window.api.demandCommentJira(d.id, text))
            }}
          >
            <Send size={12} /> Comentar no card
          </Button>
        )}
      </div>

      {/* Respostas do time: entram na próxima análise e no desenho */}
      <div className="space-y-1.5 border-t border-line pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200">Respostas do refinamento</span>
          <FullText title={`Respostas do refinamento · ${d.key}`} text={d.doubtsAnswers ?? ''} onSave={(t) => change({ doubtsAnswers: t })} />
        </div>
        <textarea
          rows={4}
          className={areaCls}
          value={d.doubtsAnswers ?? ''}
          onChange={(e) => change({ doubtsAnswers: e.target.value })}
          placeholder={'O que o time respondeu. Ex:\n1. Só administradores veem o botão.\n2. O filtro vale também para o relatório.'}
          data-testid="doubts-answers"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="hint text-[11px] text-zinc-500">As respostas entram na análise e no desenho (e na conversa do Claude, se ela começar depois).</span>
          <Button size="sm" variant="primary" disabled={!d.doubtsAnswers?.trim()} onClick={() => void reanalyze()} data-testid="doubts-reanalyze">
            <RotateCcw size={12} /> Refazer a análise com as respostas
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Comentários do time no PR → Claude ajusta */
export function PrCommentsBox({ d, working, onResult }: { d: Demand; working: boolean; onResult: (r: OpResult) => void }) {
  const [list, setList] = useState<PrComment[] | null>(null)
  const [sel, setSel] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const load = async () => {
    setLoading(true)
    const r = await window.api.demandPrComments(d.id)
    setLoading(false)
    onResult(r)
    setList(r.comments ?? null)
    setSel((r.comments ?? []).filter((c) => !d.prCommentsDone.includes(c.id)).map((c) => c.id))
  }
  const send = async (toQueue: boolean) => {
    if (!list) return
    onResult(await window.api.demandSendPrComments(d.id, sel, list, toQueue))
    setList(null)
  }
  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-200">Comentários do time no PR</span>
        <Button size="sm" disabled={loading} onClick={load} data-testid="pr-comments">
          {loading ? <Loader2 size={12} className="animate-spin" /> : <MessageSquare size={12} />} Buscar comentários
        </Button>
      </div>
      {list && list.length > 0 && (
        <>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {list.map((c) => {
              const done = d.prCommentsDone.includes(c.id)
              return (
                <label key={c.id} className={cn('flex cursor-pointer gap-2 rounded-lg border border-line px-2.5 py-2 text-xs', done && 'opacity-60')}>
                  <input type="checkbox" checked={sel.includes(c.id)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))} />
                  <span className="min-w-0 flex-1">
                    <span className="text-[11px] text-zinc-500">
                      <b className="text-zinc-300">{c.author}</b>
                      {c.path ? ` · ${c.path}${c.line ? `:${c.line}` : ''}` : c.kind === 'revisao' ? ' · revisão' : ''}
                      {done && ' · já mandado'}
                    </span>
                    <span className="block whitespace-pre-wrap text-zinc-200 [overflow-wrap:anywhere]">{c.body}</span>
                  </span>
                </label>
              )
            })}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" disabled={!sel.length} onClick={() => send(true)}>
              <ListTodo size={12} /> Pôr na fila
            </Button>
            <Button size="sm" variant="primary" disabled={!sel.length || working} onClick={() => send(false)}>
              <Send size={12} /> Mandar para o Claude ajustar ({sel.length})
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

/** Ensinar ao projeto: guarda uma regra no arquivo de memória (CLAUDE.md) */
export function LearnBox({ projectId, memoryFile, suggestion, onResult }: { projectId: string; memoryFile: string; suggestion: string; onResult: (r: OpResult) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  useEffect(() => {
    if (suggestion) setText(suggestion)
  }, [suggestion])
  if (!open && !suggestion) {
    return (
      <div className="flex justify-end">
        <button type="button" className="cursor-pointer text-[11px] text-purple hover:underline" onClick={() => setOpen(true)} data-testid="learn-open">
          <Lightbulb size={11} className="inline" /> Ensinar ao projeto (guardar uma regra em {memoryFile || 'CLAUDE.md'})
        </button>
      </div>
    )
  }
  return (
    <div data-testid="learn" className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-400/[0.04] p-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
        <Lightbulb size={13} className="text-amber-300" />
        {suggestion && !open ? 'Isso parece uma regra do projeto. Guardar para as próximas vezes?' : 'Ensinar ao projeto'}
      </div>
      <textarea rows={2} className={areaCls} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex: aqui não usamos axios; use o cliente http de src/lib/api.ts" />
      <div className="flex items-center justify-between gap-2">
        <span className="hint text-[11px] text-zinc-500">Vai para {memoryFile || 'CLAUDE.md'}, que o Claude lê em toda tarefa neste projeto.</span>
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              setOpen(false)
              setText('')
            }}
          >
            Agora não
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!text.trim()}
            onClick={async () => {
              const r = await window.api.projectLearn(projectId, text)
              onResult(r)
              if (r.ok) {
                setOpen(false)
                setText('')
              }
            }}
          >
            Guardar
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Dias úteis de Em dev até Feita (ou até agora) */

export function QueueCopyBox({
  d,
  working,
  onResult,
  onGitChanged
}: {
  d: Demand
  working: boolean
  onResult: (r: OpResult) => void
  onGitChanged: () => void
}) {
  const [copy, setCopy] = useState<DemandQueueCopy | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => window.api.demandQueueCopy(d.id).then(setCopy)
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.id, d.updatedAt, working])
  if (!copy || (!copy.exists && !copy.ahead)) return null
  const act = async (fn: () => Promise<OpResult>) => {
    setBusy(true)
    onResult(await fn())
    setBusy(false)
    load()
    onGitChanged()
  }
  return (
    <div data-testid="queue-copy" className="space-y-2 rounded-xl border border-teal-500/30 bg-teal-500/[0.04] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-200">
          Cópia da fila <code className="font-mono text-teal-300">fila/{d.key}</code>
          {copy.ahead > 0 ? (
            <span className="font-normal text-teal-300"> · {copy.ahead} commit(s) prontos para trazer</span>
          ) : (
            <span className="font-normal text-zinc-500"> · nada novo</span>
          )}
          {copy.exists && <span className="font-normal text-zinc-500"> · ocupa {fmtBytes(copy.bytes)}</span>}
        </span>
        <div className="flex gap-1.5">
          <Button size="sm" disabled={!copy.exists} onClick={() => window.api.openSystemTerminal(copy.dir)} title={copy.dir}>
            <SquareTerminal size={12} /> Terminal na cópia
          </Button>
          <Button size="sm" variant="primary" disabled={busy || working || !copy.ahead} onClick={() => act(() => window.api.demandBringQueue(d.id))}>
            <GitMerge size={12} /> Trazer para {d.key}
          </Button>
          <Button
            size="sm"
            disabled={busy || working}
            onClick={() => {
              if (copy.ahead && !confirm(`A cópia tem ${copy.ahead} commit(s) que ainda não estão em ${d.key}. Remover mesmo assim?`)) return
              act(() => window.api.demandRemoveQueueCopy(d.id))
            }}
          >
            <Trash2 size={12} /> Remover cópia
          </Button>
        </div>
      </div>
      <p className="hint text-[11px] text-zinc-500">
        A fila trabalha numa pasta separada, sem mexer na sua (usando o node_modules do projeto, sem instalar de novo).
        A cópia some sozinha quando a demanda vira Feita e o trabalho já está na branch. Cada tarefa vira um commit local em fila/{d.key}; "Trazer"
        junta esses commits na branch {d.key} (se ela estiver aberta no card, faz merge; precisa estar sem alterações
        pendentes).
      </p>
    </div>
  )
}

/** Abrir o PR pelo app: título e descrição montados do card, desenho e revisão */
export function PrBox({ d, onResult }: { d: Demand; onResult: (r: OpResult) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<PrDraft | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  // Lembra a última escolha neste PC (padrão: PR normal, pronto para revisão)
  const [asDraft, setAsDraftState] = useState(() => {
    try {
      return localStorage.getItem('helice.prDraft') === '1'
    } catch {
      return false
    }
  })
  const setAsDraft = (v: boolean) => {
    setAsDraftState(v)
    try {
      localStorage.setItem('helice.prDraft', v ? '1' : '0')
    } catch {
      /* só não lembra */
    }
  }
  const [sending, setSending] = useState(false)
  const [checks, setChecks] = useState<Array<{ ok: boolean; text: string }>>([])
  const start = async () => {
    // Antes do PR: o que ainda falta (não bloqueia, só avisa)
    const g = await window.api.gitInfo(d.projectId).catch(() => null)
    const openF = (d.findings ?? []).filter((f) => f.status === 'aberto' || f.status === 'conferir').length
    const left = (d.testChecklist ?? []).filter((x) => !x.done).length
    const pend = (d.plan?.phases ?? []).filter((x) => x.status !== 'feita').length
    const ch = d.contract?.endpoints.length ? contractChanges(d.contractIntegrated?.contract, d.contract) : null
    const contractOff = !!ch && (!d.contractIntegrated || ch.added.length + ch.changed.length + ch.removed.length > 0)
    setChecks([
      { ok: !g?.changed, text: g?.changed ? `${g.changed} arquivo(s) sem commit (não vão no PR)` : 'Tudo commitado' },
      { ok: !openF, text: openF ? `${openF} ajuste(s) em aberto na aba Testar` : 'Sem ajustes em aberto' },
      ...(d.testChecklist?.length ? [{ ok: !left, text: left ? `${left} item(ns) do "como testar" sem marcar` : 'Checklist de teste completo' }] : []),
      ...(d.plan?.phases.length ? [{ ok: !pend, text: pend ? `${pend} fase(s) do plano ainda não feitas` : 'Plano por fases concluído' }] : []),
      ...(ch ? [{ ok: !contractOff, text: contractOff ? 'O contrato mudou e ainda não foi integrado no código' : 'Contrato integrado' }] : []),
      ...(d.lastTest ? [{ ok: !!d.lastTest.ok, text: d.lastTest.ok ? 'Últimos testes passaram' : 'Os últimos testes falharam' }] : [])
    ])
    const p = await window.api.demandPrDraft(d.id)
    setDraft(p)
    setTitle(p?.title ?? d.key)
    setBody(p?.body ?? '')
    setOpen(true)
  }
  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-200">
          Pull request
          {d.prUrl && (
            <button type="button" className="ml-2 cursor-pointer font-normal text-purple hover:underline" onClick={() => window.api.openExternal(d.prUrl!)}>
              {d.prUrl.replace(/^https:\/\/github\.com\//, '')}
            </button>
          )}
        </span>
        {!open && (
          <Button size="sm" variant={d.prUrl ? 'outline' : 'primary'} onClick={start} data-testid="pr-start">
            <GitPullRequest size={12} /> {d.prUrl ? 'Abrir outro PR' : 'Abrir PR'}
          </Button>
        )}
      </div>
      {open && (
        <>
          {checks.length > 0 && (
            <ul className="space-y-0.5 rounded-lg border border-line bg-card px-2.5 py-2 text-[11px]" data-testid="pr-checklist">
              {checks.map((c) => (
                <li key={c.text} className={cn('flex items-center gap-1.5', c.ok ? 'text-zinc-500' : 'text-zinc-100')}>
                  <span className={c.ok ? 'text-sky-300' : 'text-rose-300'}>{c.ok ? '✓' : '!'}</span> {c.text}
                </li>
              ))}
            </ul>
          )}
          <input className={inputCls + ' w-full'} value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea rows={10} className={areaCls + ' font-mono'} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input type="checkbox" checked={asDraft} onChange={(e) => setAsDraft(e.target.checked)} data-testid="pr-draft" /> Abrir como rascunho (draft)
              <span className="text-zinc-500">{asDraft ? '· ninguém é chamado para revisar ainda' : '· já pronto para revisão'}</span>
            </label>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={sending || !title.trim()}
                onClick={async () => {
                  if (!confirm(`Enviar a branch ${d.key} (git push) e abrir o PR${asDraft ? ' como rascunho' : ''} contra ${draft?.base ?? 'a principal'}?`)) return
                  setSending(true)
                  const r = await window.api.demandCreatePr(d.id, { title, body, draft: asDraft })
                  setSending(false)
                  onResult(r)
                  if (r.ok) setOpen(false)
                }}
              >
                {sending ? <Loader2 size={12} className="animate-spin" /> : <GitPullRequest size={12} />} {asDraft ? 'Enviar e abrir rascunho' : 'Enviar e abrir PR'}
              </Button>
            </div>
          </div>
          <p className="hint text-[11px] text-zinc-500">
            Faz o push da branch {d.key} e abre o PR contra a {draft?.base} com o GitHub CLI (gh). Nada acontece antes de você
            confirmar.
          </p>
        </>
      )}
    </div>
  )
}


export function AiRow({
  ai,
  onAi,
  disabled,
  label,
  onRun,
  hint,
  testid
}: {
  ai: DemandAi
  onAi: (a: DemandAi) => void
  disabled: boolean
  label: string
  onRun: () => void
  hint: string
  testid: string
}) {
  const ais = useAis()
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-line">
          {onlyEnabled(['claude', 'codex', 'gemini'] as DemandAi[], ais, ai).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onAi(a)}
              className={cn('cursor-pointer px-3 py-1.5 text-xs', ai === a ? 'bg-violet/20 text-purple' : 'text-zinc-400 hover:text-zinc-200')}
            >
              {AI_LABEL[a]}
            </button>
          ))}
        </div>
        <Button variant="primary" size="sm" disabled={disabled} onClick={onRun} data-testid={testid}>
          <Search size={12} /> {label} com {AI_LABEL[ai]}
        </Button>
      </div>
      <p className="hint text-[11px] text-zinc-500">{hint}</p>
    </div>
  )
}

/** Checklist do "Como testar" do desenho: você marca o que já testou; vai marcado para o PR */
export function TestChecklistBox({ d, change }: { d: Demand; change: (p: Partial<Demand>) => void }) {
  const [add, setAdd] = useState('')
  const list = d.testChecklist ?? []
  const fromDesign = testItems(d.design)
  const done = list.filter((x) => x.done).length
  const set = (next: Array<{ text: string; done: boolean }>) => change({ testChecklist: next })
  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg/50 p-3" data-testid="test-checklist">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <CheckCircle2 size={13} /> Checklist de testes
          {list.length > 0 && (
            <span className={cn('font-normal', done === list.length ? 'text-purple' : 'text-zinc-500')}>
              · {done}/{list.length}
            </span>
          )}
        </span>
        {fromDesign.length > 0 && (
          <button
            type="button"
            className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300"
            title="Refaz a lista com o 'Como testar' do desenho atual, mantendo marcado o que já estava"
            onClick={() => set(mergeChecklist(d.design, list))}
          >
            <RotateCcw size={10} className="mr-1 inline" />
            {list.length ? 'atualizar pelo desenho' : 'pegar do desenho'}
          </button>
        )}
      </div>
      {!list.length && (
        <p className="hint text-[11px] text-zinc-500">
          {fromDesign.length ? 'O desenho tem uma seção "Como testar": clique em pegar do desenho.' : 'Sai do "Como testar" do desenho, ou adicione itens aqui.'} Vai
          marcado para a descrição do PR.
        </p>
      )}
      {list.map((x, i) => (
        <label key={i} className="group flex cursor-pointer items-start gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={x.done}
            onChange={(e) => set(list.map((y, j) => (j === i ? { ...y, done: e.target.checked } : y)))}
          />
          <span className={cn('flex-1', x.done && 'text-zinc-500 line-through')}>{x.text}</span>
          <button
            type="button"
            className="cursor-pointer text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-zinc-300"
            title="Tirar da lista"
            onClick={(e) => {
              e.preventDefault()
              set(list.filter((_, j) => j !== i))
            }}
          >
            <Trash2 size={11} />
          </button>
        </label>
      ))}
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          const t = add.trim()
          if (!t) return
          set([...list, { text: t, done: false }])
          setAdd('')
        }}
      >
        <input className={inputCls + ' h-8 flex-1 text-xs'} value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Outro item para testar (Enter)" />
      </form>
    </div>
  )
}

/** Compara a versão atual com a anterior (quando a IA refez) */
export function PrevVersion({ label, prev, current }: { label: string; prev?: { text: string; at: number } | null; current: string }) {
  const [open, setOpen] = useState(false)
  if (!prev?.text || prev.text === current) return null
  const diff = open ? lineDiff(prev.text, current) : []
  const added = diff.filter((x) => x.t === 'add').length
  const removed = diff.filter((x) => x.t === 'del').length
  return (
    <>
      <button type="button" className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => setOpen(true)} data-testid="prev-version">
        comparar com a anterior
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`${label}: o que mudou`} width="max-w-5xl" maxKey="comparar">
        <p className="text-[11px] text-zinc-500">
          Versão anterior de {new Date(prev.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} → atual ·{' '}
          <span className="text-purple">+{added}</span> <span className="text-rose-300">−{removed}</span> linha(s)
        </p>
        <pre className="selectable overflow-x-auto rounded-lg border border-line bg-bg p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
          {diff.map((x, i) =>
            x.t === 'same' ? (
              <div key={i} className="text-zinc-500">
                {'  '}
                {x.text}
              </div>
            ) : (
              <div key={i} className={x.t === 'add' ? 'bg-violet/10 text-zinc-100' : 'bg-rose-500/10 text-rose-200/80 line-through decoration-rose-300/40'}>
                {x.t === 'add' ? '+ ' : '− '}
                {x.text}
              </div>
            )
          )}
        </pre>
      </Modal>
    </>
  )
}

/** Rodar testes: só os ligados aos arquivos da demanda, ou o projeto inteiro; falhou → manda para o Claude */
export function TestsBox({
  d,
  project,
  working,
  act,
  onResult
}: {
  d: Demand
  project?: Project
  working: boolean
  act: (fn: () => Promise<OpResult>) => Promise<void>
  onResult: (r: OpResult) => void
}) {
  const [running, setRunning] = useState(false)
  const [show, setShow] = useState(false)
  const last = d.lastTest
  useEffect(() => {
    // Terminou (chegou resultado novo): libera os botões
    setRunning(false)
  }, [last?.at])
  if (!project) return null
  const hasAll = !!(project.testCommand || project.checkCommand)
  const hasRelated = !!project.testRelatedCommand
  const go = async (scope: 'demanda' | 'todos') => {
    setRunning(true)
    const r = await window.api.runTests(project.id, scope, d.id)
    if (!r.ok) setRunning(false)
    onResult(r)
  }
  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg/50 p-3" data-testid="tests-box">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-zinc-200">Testes</span>
        {last && (
          <span className={cn('text-[11px]', last.ok ? 'text-purple' : last.killed ? 'text-zinc-500' : 'text-rose-300')}>
            {last.ok ? '✔ passaram' : last.killed ? 'interrompidos' : '✖ falharam'} ·{' '}
            {last.scope === 'demanda' ? 'da demanda' : 'todos'} · {new Date(last.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
          </span>
        )}
        <div className="ml-auto flex flex-wrap gap-1.5">
          <Button
            size="sm"
            disabled={running || !hasAll && !hasRelated}
            onClick={() => go('demanda')}
            title={hasRelated ? `Só os testes ligados aos arquivos que a demanda mudou: ${project.testRelatedCommand}` : 'Sem o comando dos testes relacionados no projeto: roda todos'}
            data-testid="tests-demand"
          >
            {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Da demanda
          </Button>
          <Button size="sm" disabled={running || !hasAll} onClick={() => go('todos')} title={project.testCommand || project.checkCommand} data-testid="tests-all">
            <Play size={12} /> Todos
          </Button>
        </div>
      </div>
      {!hasAll && !hasRelated && (
        <p className="hint text-[11px] text-zinc-500">
          Configure no cadastro do projeto o comando de testes (ex: <code>npm test</code>) e, se der, o dos testes relacionados (ex:{' '}
          <code>npx vitest related {'{arquivos}'} --run</code> ou <code>npx jest --findRelatedTests {'{arquivos}'}</code>).
        </p>
      )}
      {last && !last.ok && !last.killed && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={working}
            onClick={() =>
              void act(() =>
                window.api.demandImplement(
                  d.id,
                  `Os testes falharam (${last.command}). Descubra a causa e corrija; se o teste é que está errado por causa da mudança desta demanda, ajuste o teste e explique. Saída:\n\n\`\`\`\n${last.output.slice(-4000)}\n\`\`\``
                )
              )
            }
            data-testid="tests-fix"
          >
            <Send size={12} /> Mandar a falha para o Claude corrigir
          </Button>
          <button type="button" className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => setShow(!show)}>
            {show ? 'esconder a saída' : 'ver a saída'}
          </button>
        </div>
      )}
      {show && last && (
        <pre className="selectable max-h-[40vh] overflow-auto rounded-lg border border-line bg-bg p-2 font-mono text-[11px] text-zinc-400">{last.output || '(sem saída)'}</pre>
      )}
    </div>
  )
}

/** Pedir à IA para refazer a análise/desenho com um ajuste ("considere que o filtro já existe", "estimativa alta demais"…) */
export function AdjustBox({ d, what, working, act }: { d: Demand; what: 'analysis' | 'design'; working: boolean; act: (fn: () => Promise<OpResult>) => Promise<void> }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const name = what === 'analysis' ? 'análise' : 'desenho'
  if (!open) {
    return (
      <button type="button" className="flex cursor-pointer items-center gap-1 text-[11px] text-purple hover:underline" onClick={() => setOpen(true)} data-testid={`adjust-${what}`}>
        <MessageSquareReply size={11} /> Pedir ajuste à IA
      </button>
    )
  }
  return (
    <div className="space-y-2 rounded-xl border border-violet/30 bg-violet/[0.04] p-3">
      <span className="text-xs font-medium text-zinc-200">O que mudar {what === 'analysis' ? 'na análise' : 'no desenho'}?</span>
      <textarea
        className={areaCls + ' min-h-[70px]'}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          what === 'analysis'
            ? 'Ex: o filtro por data já existe no back, só falta a tela · a estimativa está alta, a parte de export é reaproveitada · considere também o perfil gerente'
            : 'Ex: use o componente DataTable em vez de criar um novo · não precisa de rota nova, é um modal · separe em dois passos'
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) {
            e.preventDefault()
            void act(() => window.api.demandAnalyze(d.id, what, text)).then(() => {
              setText('')
              setOpen(false)
            })
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-[11px] text-zinc-500">A IA refaz {what === 'analysis' ? 'a' : 'o'} {name} a partir da versão atual; a anterior fica para comparar.</span>
        <Button size="sm" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={working || !text.trim()}
          onClick={() =>
            void act(() => window.api.demandAnalyze(d.id, what, text)).then(() => {
              setText('')
              setOpen(false)
            })
          }
        >
          <Sparkles size={12} /> Refazer com o ajuste
        </Button>
      </div>
    </div>
  )
}

/** Editar o texto da análise ali mesmo (sem precisar abrir a tela cheia) */
export function AnalysisEditor({ d, onDone }: { d: Demand; onDone: (r: OpResult | null) => void }) {
  const [text, setText] = useState(d.analysis)
  const [saving, setSaving] = useState(false)
  return (
    <div className="space-y-2">
      <textarea className={areaCls + ' min-h-[42vh] font-mono text-[11px]'} value={text} onChange={(e) => setText(e.target.value)} data-testid="analysis-editor" />
      <div className="flex justify-end gap-2">
        <Button size="sm" onClick={() => (text === d.analysis || window.confirm('Descartar o que você editou?')) && onDone(null)}>
          Cancelar
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={saving || text === d.analysis}
          onClick={async () => {
            setSaving(true)
            const r = await window.api.demandSetText(d.id, 'analysis', text)
            setSaving(false)
            onDone(r)
          }}
        >
          Salvar
        </Button>
      </div>
    </div>
  )
}

/** "Instruções para esta vez": vai junto quando você clica em Analisar / Desenhar / Planejar (ex: "faça só o back, desenhe com modal") */
export function RunNote({ value, onChange, what }: { value: string; onChange: (v: string) => void; what: string }) {
  const [open, setOpen] = useState(!!value)
  if (!open) {
    return (
      <button type="button" className="cursor-pointer text-[11px] text-purple hover:underline" onClick={() => setOpen(true)} data-testid="run-note-open">
        + instruções para {what}
      </button>
    )
  }
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-zinc-500">
        <span>Instruções para {what} (vão junto quando clicar; valem só desta vez)</span>
        <button
          type="button"
          className="cursor-pointer hover:text-zinc-300"
          onClick={() => {
            onChange('')
            setOpen(false)
          }}
        >
          tirar
        </button>
      </div>
      <textarea
        className={areaCls + ' min-h-[56px]'}
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Ex: considere só o perfil gerente · use o modal que já existe · decidimos na conversa paginar de 50"
        data-testid="run-note"
      />
    </div>
  )
}

/**
 * Link de acompanhamento (gist secreto do GitHub): o chefe/time abre e vê a etapa, as fases, o checklist,
 * o andamento e o planejamento. Atualiza sozinho quando a demanda muda (se ligado).
 */
export function ShareBox({ d, onResult }: { d: Demand; onResult: (r: OpResult) => void }) {
  const [busy, setBusy] = useState(false)
  const run = async (opts: { auto?: boolean; remove?: boolean }) => {
    setBusy(true)
    const r = await window.api.demandShare(d.id, opts)
    setBusy(false)
    onResult(r)
    if (r.ok && r.url && !d.share) void navigator.clipboard.writeText(r.url)
  }
  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg/50 p-3" data-testid="share-box">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-zinc-200">Link de acompanhamento</span>
        {d.share && <span className="text-[11px] text-zinc-500">atualizado em {new Date(d.share.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {!d.share ? (
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              data-testid="share-create"
              onClick={() =>
                window.confirm(
                  'Criar um link de acompanhamento desta demanda?\n\nVira um gist SECRETO no seu GitHub (pelo gh): não aparece em buscas nem no seu perfil, mas quem tiver o link consegue ver. Vai a etapa, as fases, o checklist, o andamento e o planejamento (card, contexto, análise, desenho, contrato). Dá para apagar quando quiser.'
                ) && void run({ auto: true })
              }
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} Criar link
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(d.share!.url)
                  onResult({ ok: true, message: 'Link copiado.' })
                }}
              >
                <Copy size={12} /> Copiar link
              </Button>
              <Button size="sm" onClick={() => void window.api.openExternal(d.share!.url)}>
                Abrir
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void run({})} title="Manda o estado de agora">
                {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Atualizar
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm('Apagar o link? Quem tem não vai conseguir abrir mais.') && void run({ remove: true })}>
                <Trash2 size={12} /> Apagar
              </Button>
            </>
          )}
        </div>
      </div>
      {d.share ? (
        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-400">
          <input type="checkbox" checked={d.share.auto} onChange={(e) => void run({ auto: e.target.checked })} />
          Atualizar sozinho quando a demanda mudar (no máximo a cada minuto)
        </label>
      ) : (
        <p className="hint text-[11px] text-zinc-500">
          Uma página com o andamento e o planejamento para o chefe ou o time acompanharem em paralelo (como um artefato compartilhado). Quem tem GitHub pode
          comentar na página; para ele editar, use o Planejamento .md no rodapé.
        </p>
      )}
    </div>
  )
}

/** O que você mandou para a implementação e o que o Claude respondeu (antes só aparecia nos terminais) */
/** Botão "compactar": a IA resume e a próxima mensagem começa uma sessão nova (destaca quando a conversa ficou longa) */
export function CompactButton({ d, which, long, disabled }: { d: Demand; which: 'dev' | 'chat'; long: boolean; disabled?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const summary = which === 'dev' ? d.devSummary : d.chatSummary
  return (
    <span className="flex items-center gap-1.5">
      <button
        type="button"
        data-testid={`compact-${which}`}
        disabled={disabled || busy}
        title={
          'Compactar: a IA resume o que foi feito, decidido e o que falta; a próxima mensagem começa uma sessão nova com esse resumo (o histórico não é relido a cada mensagem, gasta bem menos).' +
          (summary ? ` Última compactação: ${new Date(summary.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}.` : '')
        }
        onClick={async () => {
          setBusy(true)
          const r = await window.api.demandCompact(d.id, which)
          setBusy(false)
          if (!r.ok) setMsg(r.message)
          else setMsg('')
        }}
        className={cn(
          'flex cursor-pointer items-center gap-1 rounded-md text-[11px] disabled:opacity-40',
          long ? 'border border-amber-400/40 px-1.5 py-0.5 text-amber-200 hover:bg-amber-400/10' : 'text-zinc-500 hover:text-zinc-200'
        )}
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <Shrink size={12} />}
        {long ? 'conversa longa: compactar' : ''}
      </button>
      {msg && <span className="text-[10px] text-zinc-500">{msg}</span>}
    </span>
  )
}

/** Botão de copiar que confirma no próprio lugar */
export function CopyBtn({ text, title, label, className, testId }: { text: string; title: string; label?: string; className?: string; testId?: string }) {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    if (!ok) return
    const t = setTimeout(() => setOk(false), 1600)
    return () => clearTimeout(t)
  }, [ok])
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      data-testid={testId}
      className={cn('inline-flex shrink-0 cursor-pointer items-center gap-1 text-[11px] font-normal', ok ? 'text-purple' : 'text-zinc-500 hover:text-zinc-200', className)}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setOk(true))}
    >
      {ok ? <CheckCircle2 size={12} /> : <Copy size={12} />}
      {label && (ok ? 'copiado' : label)}
    </button>
  )
}

export function DevThread({ d, working, onAnswer }: { d: Demand; working: boolean; onAnswer?: (q: string) => void }) {
  const log = d.devLog ?? []
  const [showAll, setShowAll] = useState(false)
  // Uma mensagem sua + a(s) resposta(s) por vez (como na Conversa); anterior/próxima para navegar
  const turns: typeof log[] = []
  for (const m of log) {
    if (m.role === 'user' || !turns.length) turns.push([m])
    else turns[turns.length - 1].push(m)
  }
  const [page, setPage] = useState<number | null>(null)
  const last = Math.max(0, turns.length - 1)
  const cur = page === null ? last : Math.min(page, last)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => setPage(null), [log.length])
  useEffect(() => {
    if (showAll) end.current?.scrollIntoView({ block: 'nearest' })
  }, [log.length, working, showAll])
  if (!log.length && !working) return null
  const shown = showAll ? log : turns[cur] ?? []
  const fmt = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
  return (
    <div className="space-y-2" data-testid="dev-thread">
      {turns.length > 1 && (
        <div className="flex items-center gap-1 text-[11px] text-zinc-500" data-testid="dev-pager">
          {!showAll && (
            <>
              <button type="button" title="Anterior" disabled={cur === 0} className="cursor-pointer rounded p-0.5 hover:text-zinc-200 disabled:cursor-default disabled:opacity-30" onClick={() => setPage(cur - 1)}>
                <ChevronLeft size={14} />
              </button>
              <span className="tabular-nums">
                {cur + 1} de {turns.length}
              </span>
              <button type="button" title="Próxima" disabled={cur === last} className="cursor-pointer rounded p-0.5 hover:text-zinc-200 disabled:cursor-default disabled:opacity-30" onClick={() => setPage(cur + 1 >= last ? null : cur + 1)}>
                <ChevronRight size={14} />
              </button>
              {cur !== last && (
                <button type="button" className="ml-1 cursor-pointer text-purple hover:underline" onClick={() => setPage(null)}>
                  última
                </button>
              )}
            </>
          )}
          <span className="ml-auto flex items-center gap-2.5">
            {d.sessionId && (
              <CompactButton
                d={d}
                which="dev"
                disabled={working}
                long={log.filter((m) => m.role === 'user' && m.at > (d.devSummary?.at ?? 0)).length >= 10}
              />
            )}
            <button type="button" className={cn('cursor-pointer hover:text-zinc-200', showAll && 'text-purple')} title={showAll ? 'Uma de cada vez' : 'Ver tudo'} onClick={() => setShowAll(!showAll)}>
              <List size={13} />
            </button>
          </span>
        </div>
      )}
      {shown.map((m, i) =>
        m.role === 'user' ? (
          <div key={i} className="flex justify-end">
            <div className="selectable max-w-[80%] rounded-xl rounded-br-sm bg-violet/15 px-3 py-2 text-xs whitespace-pre-wrap text-zinc-100">
              <div className="mb-0.5 flex items-center gap-2 text-[10px] text-purple/80">
                <span>
                  você · {fmt(m.at)}
                  {m.origin && m.origin !== 'app' ? ` · ${m.origin}` : ''}
                </span>
                <CopyBtn text={m.text.split('\n\nImagens anexadas a esta mensagem')[0]} title="Copiar a sua mensagem" className="ml-auto" />
              </div>
              <ClampLines text={m.text.split('\n\nImagens anexadas a esta mensagem')[0]} />
              {m.images?.length ? <MsgImages files={m.images} /> : null}
            </div>
          </div>
        ) : (
          <div key={i} className={cn('rounded-xl rounded-bl-sm border px-3 py-2', m.failed ? 'border-rose-400/30 bg-rose-500/5' : 'border-line bg-card')}>
            <div className="mb-1 flex items-center text-[10px] text-zinc-500">
              <span>
                <span className="font-medium text-zinc-300">Claude</span> · {fmt(m.at)}
              </span>
              <CopyBtn text={m.text} title="Copiar a resposta inteira" label="copiar" className="ml-auto" testId="dev-copy" />
            </div>
            {(() => {
              // Perguntas sempre à vista (fora do "mostrar mais"), em destaque e com "responder"
              const { questions, body } = extractQuestions(m.text)
              const answered = log.indexOf(m) < log.length - 1
              return (
                <>
                  {questions.length > 0 && (
                    <div className={cn('mb-2 rounded-lg border px-2.5 py-2', answered ? 'border-line bg-bg/40' : 'border-violet/60 bg-violet/10')} data-testid="dev-questions">
                      <div className={cn('mb-1 flex items-center gap-1 text-[11px] font-semibold', answered ? 'text-zinc-500' : 'text-purple')}>
                        <MessageCircleQuestion size={12} /> {answered ? 'Perguntas (já respondidas)' : 'O Claude precisa de você'}
                        <CopyBtn
                          text={questionsForSharing(d, questions)}
                          title="Copia as perguntas com o card e o título, prontas para mandar a alguém"
                          label={questions.length > 1 ? 'copiar perguntas' : 'copiar pergunta'}
                          className="ml-auto"
                          testId="questions-copy"
                        />
                      </div>
                      <ol className="space-y-1 text-xs text-zinc-100">
                        {questions.map((q, k) => (
                          <li key={k} className="flex items-start gap-2">
                            <span className="text-zinc-500 tabular-nums">{k + 1}.</span>
                            <span className="selectable min-w-0 flex-1">{q}</span>
                            {questions.length > 1 && <CopyBtn text={questionsForSharing(d, [q])} title="Copiar só esta pergunta" className="mt-0.5" />}
                            {onAnswer && !answered && (
                              <button type="button" className="shrink-0 cursor-pointer text-[11px] text-purple hover:underline" onClick={() => onAnswer(questions.length > 1 ? `${k + 1}. ` : '')}>
                                responder
                              </button>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {body.length > 1500 ? (
                    <Collapse max={300} className="-m-3 border-0 bg-transparent" fade="#131318">
                      <Md text={body} />
                    </Collapse>
                  ) : (
                    <Md text={body} />
                  )}
                </>
              )
            })()}
            {(m.tools?.length ?? 0) > 0 && (
              <details className="mt-1 text-[11px] text-zinc-500">
                <summary className="cursor-pointer">{m.tools!.length} ação(ões): arquivos lidos/alterados e comandos</summary>
                <div className="mt-1 space-y-0.5 font-mono">
                  {m.tools!.map((t, j) => (
                    <div key={j} className="truncate" title={t}>
                      {t}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )
      )}
      {working && (showAll || cur === last) && (
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <Loader2 size={13} className="animate-spin text-purple" /> Claude trabalhando… (acompanhe na barra do topo)
        </div>
      )}
      <div ref={end} />
    </div>
  )
}

const TEXT_FILE = /\.(md|markdown|txt|html?|json|csv|tsv|xml|ya?ml|log|sql|js|ts|tsx|jsx|vue|php|py|css)$/i

/**
 * Documentos da demanda: o jeito simples de passar um artefato do claude.ai (Copiar lá → "Colar artefato" aqui),
 * ou arrastar um .md/.txt/.html. O texto vai junto para a análise, o desenho, a conversa e a implementação.
 */
export function DocsBox({ d, onResult, compact }: { d: Demand; onResult: (r: OpResult) => void; compact?: boolean }) {
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const docs = d.docs ?? []
  const add = async (name: string, text: string) => {
    setBusy(true)
    onResult(await window.api.demandAddDoc(d.id, name, text))
    setBusy(false)
  }
  const pasteClipboard = async () => {
    const t = await window.api.readClipboard()
    if (!t.trim()) return onResult({ ok: false, message: 'A área de transferência está vazia. No claude.ai, abra o artefato e clique em Copiar.' })
    await add('', t)
  }
  const addFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (!TEXT_FILE.test(f.name) && !f.type.startsWith('text/')) {
        onResult({ ok: false, message: `${f.name}: só arquivos de texto (.md, .txt, .html, .json…). Imagens: cole no campo de contexto.` })
        continue
      }
      await add(f.name, await f.text())
    }
  }
  return (
    <div
      // Vazia: uma linha discreta; com documentos: a caixa com a lista
      className={cn(
        'space-y-2 rounded-xl border border-dashed transition-colors',
        docs.length ? 'p-3' : 'px-3 py-1.5',
        over ? 'border-violet/60 bg-violet/[0.06]' : docs.length ? 'border-line' : 'border-line/60'
      )}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files)
        else {
          const t = e.dataTransfer.getData('text/plain')
          if (t.trim()) void add('', t)
        }
      }}
      data-testid="docs-box"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('text-xs', docs.length ? 'font-medium text-zinc-300' : 'text-zinc-500')}>{docs.length ? `Documentos e artefatos (${docs.length})` : '+ Documentos e artefatos'}</span>
        {!compact && <span className="hint text-[11px] text-zinc-500">no claude.ai: abra o artefato → Copiar → aqui "Colar artefato" (ou arraste um .md/.txt/.html)</span>}
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant={docs.length ? 'primary' : 'ghost'} disabled={busy} onClick={() => void pasteClipboard()} data-testid="docs-paste">
            {busy ? <Loader2 size={12} className="animate-spin" /> : <ClipboardPaste size={12} />} Colar artefato
          </Button>
          <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-line px-2.5 text-xs text-zinc-300 hover:border-violet/50">
            <Paperclip size={12} /> Arquivo
            <input
              type="file"
              multiple
              className="hidden"
              accept=".md,.markdown,.txt,.html,.htm,.json,.csv,.xml,.yml,.yaml,.log,.sql"
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </div>
      {docs.length > 0 && (
        <div className="space-y-1">
          {docs.map((x) => (
            <div key={x.id} className="flex items-center gap-2 rounded-lg bg-bg/60 px-2 py-1 text-xs">
              <FileText size={12} className="shrink-0 text-purple" />
              <button type="button" className="min-w-0 flex-1 cursor-pointer truncate text-left text-zinc-300 hover:text-white hover:underline" title="Visualizar" onClick={() => setViewing(x.id)} data-testid="doc-view">
                {x.name}
              </button>
              <span className="shrink-0 text-[10px] text-zinc-500">{x.size > 1024 ? `${Math.round(x.size / 1024)} KB` : `${x.size} B`}</span>
              <button
                type="button"
                title="Tirar da demanda"
                className="shrink-0 cursor-pointer text-zinc-500 hover:text-rose-300"
                onClick={async () => window.confirm(`Tirar "${x.name}" da demanda?`) && onResult(await window.api.demandRemoveDoc(d.id, x.id))}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
      <DocViewer demandId={d.id} doc={docs.find((x) => x.id === viewing) ?? null} onClose={() => setViewing(null)} onResult={onResult} />
    </div>
  )
}

/** Miniaturas dos prints de uma mensagem (clique abre grande) */
export function MsgImages({ files, onRemove }: { files: string[]; onRemove?: (f: string) => void }) {
  const [srcs, setSrcs] = useState<Record<string, string>>({})
  const [big, setBig] = useState<string | null>(null)
  useEffect(() => {
    for (const f of files) if (!srcs[f]) void window.api.shotImage(f).then((s) => s && setSrcs((x) => ({ ...x, [f]: s })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files])
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="msg-images">
      {files.map((f) => (
        <div key={f} className="relative">
          <button type="button" className="cursor-zoom-in" onClick={() => setBig(f)} title="Ver grande">
            {srcs[f] ? <img src={srcs[f]} alt="" className="h-16 w-24 rounded-md border border-line object-cover" /> : <div className="h-16 w-24 rounded-md border border-line" />}
          </button>
          {onRemove && (
            <button type="button" title="Tirar" onClick={() => onRemove(f)} className="absolute top-0.5 right-0.5 cursor-pointer rounded-full bg-black/70 p-0.5 text-zinc-300 hover:text-white">
              <Trash2 size={10} />
            </button>
          )}
        </div>
      ))}
      <Modal open={!!big} onClose={() => setBig(null)} title="Imagem" width="max-w-5xl">
        {big && srcs[big] && <img src={srcs[big]} alt="" className="mx-auto max-h-[75vh] rounded-lg" />}
      </Modal>
    </div>
  )
}
