// Peças comuns da janela da demanda (etapas, rótulos, markdown simples)
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseMd, type Inline } from '@shared/md'
import {
  Maximize2,
  Minimize2,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  GitBranch,
  GitMerge,
  Copy,
  Lightbulb,
  MessageSquare,
  GitPullRequest,
  ListTodo,
  Loader2,
  MessageSquarePlus,
  PenLine,
  Play,
  RotateCcw,
  Search,
  Send,
  Square,
  SquareTerminal,
  Trash2
} from 'lucide-react'
import type { Demand, DemandAi, DemandBusy, DemandQueueCopy, DemandStatus, GitInfo, OpResult, PrComment, PrDraft, PrStatus, Project, ReviewAi } from '@shared/types'
import { looksLikeRule } from '@shared/text'
import { ShotsView } from '../ShotsView'
import { cn, uid } from '../../lib/utils'
import { onlyEnabled, useAis } from '../../lib/ais'
import { DemandWorkBar } from '../Worklog'
import { Button, Modal } from '../ui'

export const DEMAND_STATUS: Array<{ id: DemandStatus; label: string; cls: string }> = [
  { id: 'nova', label: 'Nova', cls: 'border-zinc-600 text-zinc-300' },
  { id: 'estimada', label: 'Estimada', cls: 'border-sky-500/50 text-sky-300' },
  { id: 'desenhada', label: 'Desenhada', cls: 'border-violet/60 text-purple' },
  { id: 'dev', label: 'Em dev', cls: 'border-amber-400/50 text-amber-300' },
  { id: 'revisao', label: 'Em revisão', cls: 'border-indigo-400/50 text-indigo-300' },
  { id: 'teste', label: 'Em teste', cls: 'border-orange-400/50 text-orange-300' },
  { id: 'beta', label: 'Beta', cls: 'border-teal-400/50 text-teal-300' },
  { id: 'feita', label: 'Feita', cls: 'border-emerald-500/50 text-emerald-300' }
]

export const AI_LABEL: Record<DemandAi, string> = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini' }

export function statusInfo(s: DemandStatus) {
  return DEMAND_STATUS.find((x) => x.id === s) ?? DEMAND_STATUS[0]
}

export function newDemand(projectId: string): Demand {
  const now = Date.now()
  return {
    id: uid(),
    projectId,
    key: '',
    title: '',
    status: 'nova',
    jira: null,
    context: '',
    transcript: '',
    refProjectIds: [],
    ai: 'claude',
    analysis: '',
    aiHours: null,
    hours: null,
    design: '',
    designApproved: false,
    sessionId: null,
    review: null,
    reviewAi: 'claude',
    queueSessionId: null,
    prUrl: null,
    statusLog: [],
    type: 'feature',
    images: [],
    prCommentsDone: [],
    timeline: [],
    createdAt: now,
    updatedAt: now
  }
}

export const days = (h: number) => `≈ ${Math.round((h / 8) * 10) / 10} dia(s)`

function Inl({ v }: { v: Inline[] }): ReactNode {
  return v.map((x, i) => {
    switch (x.t) {
      case 'text':
        return <span key={i}>{x.v}</span>
      case 'b':
        return (
          <strong key={i} className="font-semibold text-zinc-100">
            <Inl v={x.v} />
          </strong>
        )
      case 'i':
        return (
          <em key={i}>
            <Inl v={x.v} />
          </em>
        )
      case 's':
        return (
          <s key={i} className="text-zinc-500">
            <Inl v={x.v} />
          </s>
        )
      case 'code':
        return (
          <code key={i} className="rounded bg-white/[0.06] px-1 py-px font-mono text-[0.92em] text-purple">
            {x.v}
          </code>
        )
      case 'link':
        return (
          <a
            key={i}
            href={x.href}
            title={x.href}
            className="text-purple underline decoration-violet/40 underline-offset-2 hover:decoration-violet"
            onClick={(e) => {
              e.preventDefault()
              void window.api.openExternal(x.href)
            }}
          >
            <Inl v={x.v} />
          </a>
        )
    }
  })
}

const H_CLS = ['', 'mt-4 mb-1.5 text-base', 'mt-4 mb-1.5 text-sm', 'mt-3 mb-1 text-sm', 'mt-3 mb-1 text-xs', 'mt-2 mb-1 text-xs', 'mt-2 mb-1 text-xs']

/** Markdown do que a IA escreve (títulos, listas, tabelas, código, negrito…) só para leitura */
export function Md({ text }: { text: string }) {
  const blocks = parseMd(text)
  return (
    <div className="selectable text-xs leading-relaxed text-zinc-300 [overflow-wrap:anywhere]">
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h':
            return (
              <div key={i} className={cn('font-semibold text-zinc-100 first:mt-0', H_CLS[b.level])}>
                <Inl v={b.v} />
              </div>
            )
          case 'p':
            return (
              <p key={i}>
                <Inl v={b.v} />
              </p>
            )
          case 'quote':
            return (
              <div key={i} className="my-0.5 border-l-2 border-violet/40 pl-3 text-zinc-400">
                <Inl v={b.v} />
              </div>
            )
          case 'li':
            return (
              <div key={i} className="flex gap-2" style={{ paddingLeft: 4 + b.depth * 14 }}>
                <span className={cn('shrink-0 text-zinc-500', b.num && 'min-w-[1.2em] text-right tabular-nums')}>
                  {b.check !== undefined ? (b.check ? '☑' : '☐') : b.num ? b.num + '.' : '•'}
                </span>
                <span className={cn(b.check && 'text-zinc-500 line-through')}>
                  <Inl v={b.v} />
                </span>
              </div>
            )
          case 'code':
            return (
              <pre key={i} className="my-1.5 overflow-x-auto rounded-lg border border-line bg-bg p-2.5 font-mono text-[11px] text-zinc-300">
                {b.v}
              </pre>
            )
          case 'hr':
            return <hr key={i} className="my-3 border-line" />
          case 'gap':
            return <div key={i} className="h-1.5" />
          case 'table':
            return (
              <div key={i} className="my-2 overflow-x-auto rounded-lg border border-line">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-white/[0.03]">
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} className={cn('border-b border-line px-2.5 py-1.5 font-semibold text-zinc-100', ALIGN[b.align[j] ?? 'l'])}>
                          <Inl v={c} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, k) => (
                      <tr key={k} className="border-t border-line/60 align-top even:bg-white/[0.015]">
                        {r.map((c, j) => (
                          <td key={j} className={cn('px-2.5 py-1.5', ALIGN[b.align[j] ?? 'l'])}>
                            <Inl v={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
        }
      })}
    </div>
  )
}

/**
 * Texto longo recolhido (como o "Mostrar descrição completa" do Jira): mostra o começo com um fade embaixo
 * e um link para abrir tudo. Texto curto aparece inteiro, sem link.
 */
export function Collapse({
  children,
  max = 280,
  className,
  testId,
  fade = '#0e0e12'
}: {
  children: ReactNode
  max?: number
  className?: string
  testId?: string
  /** Cor do fundo onde o fade termina */
  fade?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [tall, setTall] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setTall(el.scrollHeight > max + 40)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [max, children])
  return (
    <div className={cn('rounded-xl border border-line bg-bg/50', className)} data-testid={testId}>
      <div className="relative">
        <div ref={box} className="overflow-hidden p-3" style={!open && tall ? { maxHeight: max } : undefined}>
          {children}
        </div>
        {!open && tall && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 rounded-b-xl" style={{ background: `linear-gradient(to bottom, transparent, ${fade})` }} />}
      </div>
      {tall && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="w-full cursor-pointer px-3 pt-0.5 pb-2.5 text-left text-xs text-zinc-400 hover:text-zinc-200"
          data-testid="collapse-toggle"
        >
          {open ? 'Mostrar menos' : 'Mostrar texto completo'}
        </button>
      )}
    </div>
  )
}

const ALIGN = { l: 'text-left', c: 'text-center', r: 'text-right' } as const

export type Tab = 'resumo' | 'contexto' | 'analise' | 'desenho' | 'contrato' | 'dev' | 'git' | 'testar' | 'revisao' | 'conversa' | 'telas' | 'linha'

export const areaCls =
  'w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-violet/60'
export const inputCls =
  'h-9 rounded-lg border border-line bg-bg px-3 text-sm text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-violet/60'

/**
 * Uma demanda (card do Jira) de ponta a ponta: contexto → análise com dúvidas e estimativa → desenho → implementação
 * com o Claude numa branch com o nome do card.
 */

export function realDays(d: Demand): number | null {
  const start = d.statusLog.find((s) => s.status === 'dev')?.at
  if (!start) return null
  const end = d.status === 'feita' ? ([...d.statusLog].reverse().find((s) => s.status === 'feita')?.at ?? Date.now()) : Date.now()
  let total = 0
  for (let t = start; t < end; ) {
    const next = new Date(t)
    next.setHours(24, 0, 0, 0)
    const stop = Math.min(next.getTime(), end)
    const wd = new Date(t).getDay()
    if (wd !== 0 && wd !== 6) total += (stop - t) / 86_400_000
    t = stop
  }
  return Math.round(total * 10) / 10
}

export const fmtBytes = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)

/** Cópia separada onde a fila trabalha (git worktree) */

export const REVIEW_LABEL: Record<ReviewAi, string> = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini', dupla: 'ChatGPT → Claude' }

/**
 * Botão "Tela cheia": abre um texto grande (análise, desenho, contexto…) ocupando a janela, para ler com calma.
 * Com onSave, dá para editar ali e salvar; sem salvar, nada muda.
 */
export function FullText({ title, text, onSave, label = 'Tela cheia' }: { title: string; text: string; onSave?: (text: string) => void | Promise<void>; label?: string }) {
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState(text)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setDraft(text)
      setEdit(false)
    }
  }, [open])
  const dirty = edit && draft !== text
  const close = () => {
    if (dirty && !window.confirm('Fechar sem salvar o que você editou?')) return
    setOpen(false)
  }
  // Esc fecha (pede confirmação se tiver edição pendente)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, dirty])
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-zinc-500 hover:text-purple" title="Abrir em tela cheia" data-testid="fulltext-open">
        <Maximize2 size={11} /> {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex flex-col bg-bg/95 p-4 backdrop-blur-sm" data-testid="fulltext">
          <div className="mx-auto flex w-full max-w-5xl items-center gap-2 pb-3">
            <div className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-100">{title}</div>
            {onSave && !edit && (
              <Button size="sm" onClick={() => setEdit(true)}>
                <PenLine size={12} /> Editar
              </Button>
            )}
            {onSave && edit && (
              <>
                <Button size="sm" variant="ghost" onClick={() => (dirty && !window.confirm('Descartar o que você editou?') ? null : (setDraft(text), setEdit(false)))}>
                  Descartar
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!dirty || saving}
                  data-testid="fulltext-save"
                  onClick={async () => {
                    setSaving(true)
                    await onSave(draft)
                    setSaving(false)
                    setEdit(false)
                  }}
                >
                  {saving ? <Loader2 size={12} className="animate-spin" /> : null} Salvar
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={close} title="Fechar (Esc)">
              <Minimize2 size={12} /> Fechar
            </Button>
          </div>
          <div className="mx-auto min-h-0 w-full max-w-5xl flex-1 overflow-y-auto rounded-xl border border-line bg-card p-5">
            {edit ? (
              <textarea
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="h-full min-h-[60vh] w-full resize-none bg-transparent font-mono text-[13px] leading-relaxed text-zinc-200 outline-none"
              />
            ) : (
              <div className="text-[14px] leading-relaxed">
                {text.trim() ? <Md text={text} /> : <p className="text-zinc-500">Vazio.</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/**
 * Texto curto: mostra só as primeiras ~2,5 linhas (com um esmaecer) e um "mostrar tudo".
 * Para as suas mensagens na Conversa e na Implementação, que costumam ser longas.
 */
export function ClampLines({ text, lines = 2.5, lineHeight = 16, fade = 'rgba(124,58,237,0.15)' }: { text: string; lines?: number; lineHeight?: number; fade?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [tall, setTall] = useState(false)
  const max = Math.round(lines * lineHeight)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setTall(el.scrollHeight > max + 4)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [max, text])
  return (
    <div>
      <div ref={box} className="relative overflow-hidden" style={!open && tall ? { maxHeight: max } : undefined}>
        {text}
        {!open && tall && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3" style={{ background: `linear-gradient(transparent, ${fade})` }} />}
      </div>
      {tall && (
        <button type="button" className="mt-0.5 cursor-pointer text-[10px] text-purple hover:underline" onClick={() => setOpen(!open)}>
          {open ? 'mostrar menos' : 'mostrar tudo'}
        </button>
      )}
    </div>
  )
}

/** Situação do PR num selinho: aprovado, pediram mudança, CI falhando/rodando, mergeado */
export function PrBadge({ s, compact }: { s: PrStatus | null | undefined; compact?: boolean }) {
  if (!s) return null
  const [text, cls, tip] =
    s.state === 'MERGED'
      ? ['mergeado', 'border-violet/50 text-purple', 'PR mergeado']
      : s.state === 'CLOSED'
        ? ['PR fechado', 'border-line text-zinc-500', 'PR fechado sem merge']
        : s.checks === 'fail'
          ? ['CI falhou', 'border-rose-400/50 text-rose-300', 'Os checks do PR falharam']
          : s.review === 'CHANGES_REQUESTED'
            ? ['pediram mudança', 'border-rose-400/50 text-rose-300', 'Revisão pediu mudanças']
            : s.review === 'APPROVED'
              ? ['aprovado', 'border-sky-400/50 text-sky-300', `PR aprovado${s.checks === 'pending' ? ' · CI rodando' : ''}`]
              : s.draft
                ? ['PR rascunho', 'border-line text-zinc-400', 'PR em rascunho']
                : s.checks === 'pending'
                  ? ['CI rodando', 'border-line text-zinc-400', 'Checks do PR rodando']
                  : ['PR aberto', 'border-line text-zinc-400', 'Esperando revisão']
  return (
    <span title={`${tip} · atualizado ${new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`} className={cn('inline-flex shrink-0 items-center gap-0.5 rounded border px-1 text-[10px]', cls)}>
      <GitPullRequest size={compact ? 9 : 10} /> {text}
    </span>
  )
}
