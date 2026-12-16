import { useEffect, useState } from 'react'
import { ArrowDownToLine, ChevronLeft, History, Loader2, SquareTerminal, Wrench } from 'lucide-react'
import type { ClaudeSession, ClaudeSessionMsg, Demand } from '@shared/types'
import { Button, Modal } from './ui'
import { Md } from './demand/shared'
import { cn } from '../lib/utils'

const fmt = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/**
 * Histórico local do Claude Code (o que fica em ~/.claude/projects): lista as conversas da pasta do projeto
 * (ou só as da demanda), abre para ler e continua no terminal.
 */
export function ClaudeSessionsList({
  projectId,
  demandId,
  compact,
  importTo,
  demands,
  onImported
}: {
  projectId: string
  demandId?: string
  compact?: boolean
  /** Dentro de uma demanda: o botão traz a conversa direto para ela */
  importTo?: string
  /** No projeto: demandas abertas dele, para escolher para onde levar */
  demands?: Demand[]
  onImported?: (demandId: string, message: string) => void
}) {
  const [list, setList] = useState<ClaudeSession[] | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<ClaudeSession | null>(null)
  const [msgs, setMsgs] = useState<ClaudeSessionMsg[] | null>(null)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    setList(null)
    void window.api.claudeSessions(projectId, demandId).then(setList)
  }, [projectId, demandId])

  useEffect(() => {
    setMsgs(null)
    if (open) void window.api.claudeSessionRead(open.file).then(setMsgs)
  }, [open?.file])

  const [target, setTarget] = useState('')
  const [importing, setImporting] = useState(false)
  const doImport = async (s: ClaudeSession) => {
    const to = importTo ?? (target || null)
    const label = to ? (importTo ? 'esta demanda' : demands?.find((x) => x.id === to)?.key ?? 'a demanda') : 'um estudo novo'
    if (!window.confirm(`Trazer esta conversa (${msgs?.length ?? '?'} falas) para ${label}?\n\nAs falas vão para a aba Conversa e o fim dela entra no contexto da demanda.`)) return
    setImporting(true)
    const r = await window.api.claudeSessionImport(projectId, to, s.file)
    setImporting(false)
    setMsg(r.message)
    if (r.ok && r.id) onImported?.(r.id, r.message)
  }

  const resume = async (s: ClaudeSession) => {
    const r = await window.api.claudeSessionResume(projectId, s.id, s.configDir, s.cwd)
    setMsg(r.message)
  }

  if (open) {
    return (
      <div className="space-y-2" data-testid="claude-session-view">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="flex cursor-pointer items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200" onClick={() => setOpen(null)}>
            <ChevronLeft size={13} /> voltar
          </button>
          <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">{open.summary || open.firstPrompt || open.id}</span>
          <Button size="sm" onClick={() => void resume(open)} title="Abre o terminal do sistema com claude --resume">
            <SquareTerminal size={12} /> Continuar no terminal
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-lg border border-violet/30 bg-violet/[0.04] px-3 py-2">
          <span className="mr-auto text-[11px] text-zinc-400">Continuar essa conversa dentro do Hélice, numa demanda:</span>
          {!importTo && (
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-7 max-w-[260px] rounded-lg border border-line bg-bg px-2 text-xs text-zinc-200"
              data-testid="session-import-target"
            >
              <option value="">Novo estudo (sem card)</option>
              {(demands ?? [])
                .filter((x) => x.projectId === projectId && x.status !== 'feita')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.key} · {x.title || x.jira?.summary || ''}
                  </option>
                ))}
            </select>
          )}
          <Button size="sm" variant="primary" disabled={importing || !msgs?.length} onClick={() => void doImport(open)} data-testid="session-import">
            {importing ? <Loader2 size={12} className="animate-spin" /> : <ArrowDownToLine size={12} />} {importTo ? 'Trazer para esta demanda' : 'Levar para a demanda'}
          </Button>
        </div>
        {msg && <p className="text-[11px] text-zinc-500">{msg}</p>}
        {!msgs && <Loader2 size={14} className="animate-spin text-purple" />}
        <div className="space-y-2">
          {msgs?.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <div className="selectable max-w-[85%] rounded-xl rounded-br-sm bg-violet/15 px-3 py-2 text-xs whitespace-pre-wrap text-zinc-100">
                  {m.text.length > 3000 ? m.text.slice(0, 3000) + '…' : m.text}
                </div>
              </div>
            ) : (
              <div key={i} className="max-w-[95%] rounded-xl rounded-bl-sm border border-line bg-card px-3 py-2">
                {m.text.trim() && <Md text={m.text} />}
                {m.tools.length > 0 && (
                  <details className="mt-1 text-[11px] text-zinc-500">
                    <summary className="cursor-pointer">
                      <Wrench size={10} className="mr-1 inline" />
                      {m.tools.length} ação(ões)
                    </summary>
                    <div className="mt-1 space-y-0.5 font-mono">
                      {m.tools.map((t, j) => (
                        <div key={j} className="truncate">
                          {t}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )
          )}
          {msgs && !msgs.length && <p className="text-xs text-zinc-500">Não consegui ler essa conversa.</p>}
        </div>
      </div>
    )
  }

  const n = q.trim().toLowerCase()
  const shown = (list ?? []).filter((s) => !n || `${s.firstPrompt} ${s.summary} ${s.branch}`.toLowerCase().includes(n))
  return (
    <div className="space-y-2" data-testid="claude-sessions">
      {!compact && (
        <div className="flex items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Procurar pela primeira mensagem ou branch"
            className="h-8 flex-1 rounded-lg border border-line bg-bg px-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-violet/60"
          />
        </div>
      )}
      {!list && <Loader2 size={14} className="animate-spin text-purple" />}
      {list && !list.length && (
        <p className="text-xs text-zinc-500">
          {demandId ? 'Nenhuma conversa do Claude Code ligada a esta demanda neste PC.' : 'Nenhuma conversa do Claude Code nesta pasta neste PC.'}
        </p>
      )}
      {shown.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => setOpen(s)}
          className="block w-full cursor-pointer rounded-lg border border-line bg-bg/40 px-3 py-2 text-left hover:border-violet/50"
        >
          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            <span>{fmt(s.updatedAt)}</span>
            {s.branch && <span className="truncate font-mono text-purple/80">{s.branch}</span>}
            {s.role && <span className={cn('rounded px-1', s.role === 'branch' ? 'bg-white/5' : 'bg-violet/15 text-purple')}>{s.role}</span>}
            <span className="ml-auto">{kb(s.size)}</span>
          </div>
          <div className="mt-0.5 line-clamp-2 text-xs text-zinc-300">{s.summary || s.firstPrompt || '(sem mensagem)'}</div>
        </button>
      ))}
    </div>
  )
}

/** Janela com o histórico do Claude de um projeto */
export function ClaudeSessionsModal({
  open,
  onClose,
  projectId,
  projectName,
  demands
}: {
  open: boolean
  onClose: () => void
  projectId: string
  projectName: string
  demands?: Demand[]
}) {
  return (
    <Modal open={open} onClose={onClose} title={`Conversas do Claude · ${projectName}`} icon={<History size={16} />} width="max-w-4xl" maxKey="sessoes">
      <p className="text-[11px] text-zinc-500">
        O que o Claude Code guardou neste PC para a pasta do projeto: terminal, extensão do VS Code, demandas e fila. Abra uma para ler, continuar no terminal ou
        levar para uma demanda (ou criar um estudo com ela). As sessões da nuvem (claude.ai/code) não ficam aqui.
      </p>
      {open && (
        <ClaudeSessionsList
          projectId={projectId}
          demands={demands}
          onImported={(id) => {
            onClose()
            window.dispatchEvent(new CustomEvent('helice:open-demand', { detail: { id, tab: 'conversa' } }))
          }}
        />
      )}
    </Modal>
  )
}
