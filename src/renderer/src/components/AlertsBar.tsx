import { useEffect, useState } from 'react'
import { AlertTriangle, BellRing, Check, ChevronDown, ChevronUp, ExternalLink, FolderGit2, History, Loader2, Pencil, MessageSquareReply, Play, Send, X } from 'lucide-react'
import type { AutomationRule, DeployAlert, Project, ReplyTemplate, Script } from '@shared/types'
import { Button, IconButton } from './ui'
import { cn } from '../lib/utils'
import { guessScript } from '@shared/vars'

export function AlertsBar({
  alerts,
  scripts,
  projects,
  replies,
  rules,
  onApprove,
  onDismiss,
  onApproveAndRun,
  onEdit,
  onClearResolved
}: {
  alerts: DeployAlert[]
  scripts: Script[]
  projects: Project[]
  replies: ReplyTemplate[]
  rules: AutomationRule[]
  onApprove: (a: DeployAlert) => void
  onDismiss: (a: DeployAlert) => void
  onApproveAndRun: (a: DeployAlert, s: Script, extra?: Array<{ projectId: string; script: Script }>) => void
  onEdit: (id: string, patch: AlertPatch, remember?: string) => Promise<void>
  onClearResolved: () => void
}) {
  const [open, setOpen] = useState(true)
  // "Ocultar": some com a barra até chegar um pedido mais novo que o último visto
  const [hiddenAt, setHiddenAt] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('helice.alertsHiddenAt')) || 0
    } catch {
      return 0
    }
  })
  const pending = alerts.filter((a) => a.status === 'pending')
  const resolved = alerts.length - pending.length
  const newest = Math.max(0, ...alerts.map((a) => a.createdAt))
  // Aprovado há pouco continua à vista (para responder no chat depois de executar); o resto some sozinho
  const RECENT_MS = 2 * 60 * 60_000
  const recent = alerts.filter((a) => a.status === 'approved' && a.kind !== 'pergunta' && (a.resolvedAt ?? 0) > Date.now() - RECENT_MS)
  if (alerts.length === 0 || (pending.length === 0 && recent.length === 0) || newest <= hiddenAt) return null
  const hide = () => {
    setHiddenAt(newest)
    try {
      localStorage.setItem('helice.alertsHiddenAt', String(newest))
    } catch {
      /* sem armazenamento: só nesta sessão */
    }
  }

  return (
    <div data-testid="alerts-bar" className="mx-4 mb-3 shrink-0 rounded-xl border border-amber-400/30 bg-amber-400/[0.04]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-amber-200">
          <BellRing size={15} className={pending.length ? 'animate-pulse' : ''} />
          {(() => {
            const q = pending.filter((x) => x.kind === 'pergunta').length
            const dep = pending.length - q
            if (!pending.length) return 'Nenhum pedido pendente'
            return [dep ? `${dep} pedido(s) de deploy aguardando sua aprovação` : '', q ? `${q} pergunta(s) esperando resposta` : ''].filter(Boolean).join(' · ')
          })()}
        </span>
        <span className="flex items-center gap-2 text-xs text-zinc-500">
          {resolved > 0 && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation()
                onClearResolved()
              }}
              className="rounded px-1.5 py-0.5 hover:bg-white/5 hover:text-zinc-300"
            >
              limpar {resolved} resolvido(s)
            </span>
          )}
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          <span
            role="button"
            tabIndex={0}
            title="Ocultar (volta quando chegar um pedido novo). Os pedidos continuam pendentes."
            data-testid="alerts-hide"
            onClick={(e) => {
              e.stopPropagation()
              hide()
            }}
            className="rounded p-0.5 hover:bg-white/5 hover:text-zinc-300"
          >
            <X size={14} />
          </span>
        </span>
      </button>

      {open && (
        <div className="max-h-56 space-y-2 overflow-y-auto px-3 pb-3">
          {[...alerts].filter((a) => a.status === 'pending' || recent.includes(a)).reverse().map((a) =>
            a.kind === 'pergunta' ? (
              <QuestionCard key={a.id} a={a} onDismiss={onDismiss} />
            ) : (
            <AlertCard
              key={a.id}
              a={a}
              scripts={scripts}
              projects={projects}
              replies={replies}
              rule={rules.find((r) => r.id === a.ruleId)}
              onApprove={onApprove}
              onDismiss={onDismiss}
              onApproveAndRun={onApproveAndRun}
              onEdit={onEdit}
            />
            )
          )}
        </div>
      )}
    </div>
  )
}

type AlertPatch = { projectId?: string; environment?: string; card?: string; branch?: string; alsoProjectIds?: string[] }

/** Corrigir o que o Vigia entendeu (e, se quiser, lembrar a frase do time como atalho) */
function AlertEditor({ a, projects, onSave, onClose }: { a: DeployAlert; projects: Project[]; onSave: (p: AlertPatch, remember?: string) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState({ projectId: a.projectId, environment: a.environment, card: a.card, branch: a.branch, alsoProjectIds: a.alsoProjectIds ?? [] })
  const linked = projects.find((p) => p.id === f.projectId)?.linkedProjectIds ?? []
  // A frase original que o time usou (ex: "beta hub") vira atalho se marcar
  const original = [a.environment, a.projectHint].filter(Boolean).join(' ').trim()
  const [remember, setRemember] = useState(false)
  const [phrase, setPhrase] = useState(original)
  const [busy, setBusy] = useState(false)
  const inp = 'h-7 w-full rounded-md border border-line bg-bg px-2 text-xs text-zinc-200 outline-none focus:border-violet/60'
  return (
    <div className="mt-2.5 space-y-2 border-t border-line pt-2.5" data-testid="alert-editor">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-zinc-500">
          Projeto
          <select className={inp + ' mt-0.5 cursor-pointer'} value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
            <option value="">— nenhum —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-zinc-500">
          Ambiente (branch de destino)
          <input className={inp + ' mt-0.5 font-mono'} value={f.environment} onChange={(e) => setF({ ...f, environment: e.target.value })} placeholder="ex: beta" />
        </label>
        <label className="text-[11px] text-zinc-500">
          Card
          <input className={inp + ' mt-0.5 font-mono'} value={f.card} onChange={(e) => setF({ ...f, card: e.target.value })} placeholder="ex: MAS-7692" />
        </label>
        <label className="text-[11px] text-zinc-500">
          Branch do card
          <input className={inp + ' mt-0.5 font-mono'} value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} placeholder="ex: MAS-7692" />
        </label>
      </div>
      {linked.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
          Rodar também em:
          {linked.map((pid) => {
            const p = projects.find((x) => x.id === pid)
            if (!p) return null
            const on = f.alsoProjectIds.includes(pid)
            return (
              <label key={pid} className="flex items-center gap-1">
                <input type="checkbox" checked={on} onChange={() => setF({ ...f, alsoProjectIds: on ? f.alsoProjectIds.filter((x) => x !== pid) : [...f.alsoProjectIds, pid] })} />
                {p.name}
              </label>
            )
          })}
        </div>
      )}
      <label className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Lembrar: quando falarem
        <input className={inp + ' w-40'} value={phrase} onChange={(e) => setPhrase(e.target.value)} disabled={!remember} />
        é este projeto e ambiente
      </label>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await onSave(f, remember ? phrase : undefined)
            setBusy(false)
            onClose()
          }}
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Salvar ajuste
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}

function AlertCard({
  a,
  scripts,
  projects,
  replies,
  rule,
  onApprove,
  onDismiss,
  onApproveAndRun,
  onEdit
}: {
  a: DeployAlert
  scripts: Script[]
  projects: Project[]
  replies: ReplyTemplate[]
  rule: AutomationRule | undefined
  onApprove: (a: DeployAlert) => void
  onDismiss: (a: DeployAlert) => void
  onApproveAndRun: (a: DeployAlert, s: Script, extra?: Array<{ projectId: string; script: Script }>) => void
  onEdit: (id: string, patch: AlertPatch, remember?: string) => Promise<void>
}) {
  // A regra que casou já deixa o script escolhido (e troca se o ajuste fizer outra regra casar)
  // Sem regra: o script do projeto cujo nome cita o ambiente (ex: "Atualizar beta" do hubvendas-web)
  const auto = rule?.scriptId || guessScript(a, scripts)?.id || ''
  const [scriptId, setScriptId] = useState(auto)
  useEffect(() => {
    if (auto) setScriptId(auto)
  }, [auto])
  const [editing, setEditing] = useState(false)
  // "front e back": um script para cada projeto a mais (o que cita o ambiente, se só um citar)
  const also = (a.alsoProjectIds ?? []).map((pid) => projects.find((p) => p.id === pid)).filter((p): p is Project => !!p)
  const [alsoScripts, setAlsoScripts] = useState<Record<string, string>>({})
  const alsoPick = (pid: string) => alsoScripts[pid] ?? guessScript({ projectId: pid, environment: a.environment }, scripts.filter((s) => s.target.kind === 'project' && s.target.projectId === pid))?.id ?? ''
  const [replyId, setReplyId] = useState(replies[0]?.id ?? '')
  const [sending, setSending] = useState(false)
  const [replyMsg, setReplyMsg] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const pending = a.status === 'pending'
  const project = projects.find((p) => p.id === a.projectId)

  const sendReply = async () => {
    if (!replyId) return
    setSending(true)
    setReplyMsg(null)
    const r = await window.api.sendReply(a.id, replyId)
    setSending(false)
    setReplyMsg(r.ok ? '✓ enviada' : `✖ ${r.message}`)
  }
  const chip = (label: string, v: string) =>
    v ? (
      <span className="rounded-md border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
        <span className="text-zinc-600">{label} </span>
        {v}
      </span>
    ) : null

  return (
    <div
      className={cn(
        'rounded-lg border p-3',
        pending ? 'border-line bg-card' : 'border-line/60 bg-card/50 opacity-60'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm text-zinc-100">
            {a.urgency === 'alta' && (
              <span className="mr-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">URGENTE</span>
            )}
            <b>{a.requester || 'Alguém'}</b>
            <span className="text-zinc-500"> pediu </span>
            {a.card || a.branch || 'um deploy'}
            {a.environment && (
              <>
                <span className="text-zinc-500"> → </span>
                <span className="text-amber-200">{a.environment}</span>
              </>
            )}
          </div>
          {a.summary && <div className="selectable mt-0.5 text-xs text-zinc-400">{a.summary}</div>}
          {a.missing.length > 0 && (
            <div className="mt-1 flex items-start gap-1 text-[11px] text-amber-300">
              <AlertTriangle size={11} className="mt-0.5 shrink-0" /> Faltou: {a.missing.join('; ')}
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {chip('card', a.card)}
            {chip('branch', a.branch)}
            {chip('env', a.environment)}
            {(project || a.projectHint) && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]',
                  project ? 'border-violet/30 bg-violet/10 text-purple' : 'border-line text-zinc-500'
                )}
                title={project ? 'Projeto cadastrado associado ao pedido' : 'Citado no pedido, mas não casa com nenhum projeto cadastrado'}
              >
                <FolderGit2 size={10} /> {project?.name ?? `${a.projectHint}?`}
              </span>
            )}
            {rule && <span className="text-[11px] text-zinc-500">regra: {rule.name}</span>}
            {a.space && <span className="text-[11px] text-zinc-600">#{a.space}</span>}
            <span className="text-[11px] text-zinc-600">
              {a.messageTime || new Date(a.createdAt).toLocaleString()}
            </span>
            {a.telegram === 'sent' && (
              <span className="inline-flex items-center gap-0.5 text-[11px] text-sky-400" title="Avisado no Telegram">
                <Send size={10} /> Telegram
              </span>
            )}
            {a.telegram === 'failed' && <span className="text-[11px] text-red-400">Telegram falhou</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {a.link && (
            <IconButton title="Abrir mensagem" onClick={() => window.api.openExternal(a.link)}>
              <ExternalLink size={13} />
            </IconButton>
          )}
          {pending && (
            <IconButton title="Ajustar projeto, ambiente, card ou branch" onClick={() => setEditing(!editing)}>
              <Pencil size={13} />
            </IconButton>
          )}
          {a.history.length > 0 && (
            <IconButton title="Histórico do pedido" onClick={() => setShowHistory(!showHistory)}>
              <History size={13} />
            </IconButton>
          )}
          {!pending && (
            <span className={cn('text-xs', a.status === 'approved' ? 'text-emerald-400' : 'text-zinc-500')}>
              {a.status === 'approved' ? 'Aprovado' : 'Descartado'}
            </span>
          )}
        </div>
      </div>

      {editing && pending && <AlertEditor a={a} projects={projects} onSave={(p, r) => onEdit(a.id, p, r)} onClose={() => setEditing(false)} />}

      {showHistory && (
        <ul className="selectable mt-2 space-y-0.5 border-t border-line pt-2 font-mono text-[11px] text-zinc-500">
          {a.history.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      )}

      {replies.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
          <MessageSquareReply size={13} className="text-zinc-500" />
          <select
            value={replyId}
            onChange={(e) => setReplyId(e.target.value)}
            className="h-7 max-w-[200px] cursor-pointer rounded-md border border-line bg-bg px-2 text-xs text-zinc-300 focus:outline-none"
          >
            {replies.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <Button size="sm" disabled={sending || !a.spaceId} onClick={sendReply} title={a.spaceId ? 'Responder na conversa do pedido' : 'O Vigia não informou a conversa deste pedido'}>
            {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Responder no chat
          </Button>
          {replyMsg && <span className={cn('text-[11px]', replyMsg.startsWith('✓') ? 'text-emerald-400' : 'text-red-400')}>{replyMsg}</span>}
        </div>
      )}

      {pending && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
          <select
            value={scriptId}
            onChange={(e) => setScriptId(e.target.value)}
            className="h-7 max-w-[220px] cursor-pointer rounded-md border border-line bg-bg px-2 text-xs text-zinc-300 focus:outline-none"
          >
            <option value="">Escolher script para executar…</option>
            {scripts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {also.map((p) => (
            <span key={p.id} className="flex items-center gap-1 text-[11px] text-zinc-500">
              + {p.name}:
              <select
                value={alsoPick(p.id)}
                onChange={(e) => setAlsoScripts((x) => ({ ...x, [p.id]: e.target.value }))}
                className="h-7 max-w-[180px] cursor-pointer rounded-md border border-line bg-bg px-2 text-xs text-zinc-300 focus:outline-none"
                title={`Também roda em ${p.name} (o pedido fala dos dois)`}
              >
                <option value="">não rodar</option>
                {scripts
                  .filter((s) => (s.target.kind === 'project' && s.target.projectId === p.id) || s.target.kind === 'ask')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </span>
          ))}
          <Button
            size="sm"
            variant="primary"
            disabled={!scriptId}
            onClick={() => {
              const s = scripts.find((x) => x.id === scriptId)
              const extra = also
                .map((p) => ({ projectId: p.id, script: scripts.find((x) => x.id === alsoPick(p.id)) }))
                .filter((x): x is { projectId: string; script: Script } => !!x.script)
              if (s) onApproveAndRun(a, s, extra)
            }}
          >
            <Play size={12} /> Aprovar e executar{also.length ? ` (${1 + also.filter((p) => alsoPick(p.id)).length})` : ''}
          </Button>
          <Button size="sm" onClick={() => onApprove(a)}>
            <Check size={12} /> Só aprovar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onDismiss(a)}>
            <X size={12} /> Descartar
          </Button>
        </div>
      )}
    </div>
  )
}

/** Pergunta ou menção a você no Google Chat: o rascunho só sai quando você manda */
function QuestionCard({ a, onDismiss }: { a: DeployAlert; onDismiss: (a: DeployAlert) => void }) {
  const [text, setText] = useState(a.draft ?? '')
  const [sending, setSending] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const pending = a.status === 'pending'
  const send = async () => {
    setSending(true)
    setMsg(null)
    const r = await window.api.alertSendText(a.id, text)
    setSending(false)
    setMsg(r.ok ? '✓ enviado' : `✖ ${r.message}`)
  }
  return (
    <div className={cn('rounded-lg border p-3', pending ? 'border-line bg-card' : 'border-line/60 bg-card/50 opacity-60')} data-testid="question-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-sm text-zinc-100">
          {a.important && <span className="mr-1.5 rounded bg-violet/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple">IMPORTANTE</span>}
          {a.urgency === 'alta' && <span className="mr-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">URGENTE</span>}
          <MessageSquareReply size={13} className="mr-1 inline text-purple" />
          <b>{a.requester || 'Alguém'}</b>
          <span className="text-zinc-500"> te perguntou{a.space ? ` em ${a.space}` : ''}</span>
          {a.summary && <div className="selectable mt-0.5 text-xs text-zinc-400">{a.summary}</div>}
        </div>
        {a.link && (
          <IconButton title="Abrir a mensagem" onClick={() => window.open(a.link, '_blank')}>
            <ExternalLink size={13} />
          </IconButton>
        )}
      </div>
      {pending && (
        <div className="mt-2 space-y-1.5">
          <textarea
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Escreva a resposta (a IA deixou um rascunho quando conseguiu)"
            className="w-full resize-y rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-violet/60"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={sending || !text.trim() || !a.spaceId} onClick={() => void send()} title={a.spaceId ? 'Manda na conversa, na mesma thread' : 'O Vigia não informou a conversa'}>
              {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Enviar resposta
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onDismiss(a)}>
              <X size={12} /> Descartar
            </Button>
            {msg && <span className="text-[11px] text-zinc-400">{msg}</span>}
          </div>
        </div>
      )}
    </div>
  )
}
