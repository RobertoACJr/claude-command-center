import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, ClipboardList, Copy, Download, ExternalLink, GitBranch, GitMerge, GitPullRequest, Lightbulb, Link2, ListTodo, Loader2, MessageSquare, MessageSquarePlus, PenLine, Play, RotateCcw, Search, Send, Square, SquareTerminal, Trash2, Wrench } from 'lucide-react'
import type { Demand, DemandAi, DemandBusy, DemandQueueCopy, DemandStatus, GitInfo, OpResult, PrComment, PrDraft, Project, ReviewAi } from '@shared/types'
import { looksLikeRule } from '@shared/text'
import { ShotsView } from '../ShotsView'
import { cn, uid } from '../../lib/utils'
import { onlyEnabled, useAis } from '../../lib/ais'
import { DemandWorkBar } from '../Worklog'
import { Button, Modal } from '../ui'

import { AI_LABEL, DEMAND_STATUS, Md, areaCls, days, fmtBytes, inputCls, newDemand, realDays, statusInfo, REVIEW_LABEL, type Tab, FullText, Collapse } from './shared'
import { AiRow, DemandImages, DoubtsBox, LearnBox, PrBox, PrCommentsBox, QueueCopyBox, DocsBox } from './boxes'
import { ReviewTab } from './ReviewTab'

// Quem importa daqui continua funcionando
export { DEMAND_STATUS, newDemand, statusInfo }

import type { DemandTabProps } from './tabProps'

/** Aba Contexto: card do Jira, transcrições, imagens, dúvidas */
export function ContextTab(props: DemandTabProps) {
  const { d, isNew, tab, setTab, act, change, flush, projects, setResult, working, busy, editDesign, setEditDesign, base, setBase, companyRemote, splitRemotes, conflicts, setConflicts, currentBranch, git, goBranch, linkedProjects, msg, setMsg, onGitChanged, onOpenTerminal, onQueue, setLastSent, syncLinked, setSyncLinked } = props
  return (
        <div className="space-y-3">
          {!isNew && d.noCard && <LinkCardBox d={d} act={act} />}
          {!isNew && !d.noCard && (
            <div className="rounded-xl border border-line bg-bg/50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-200">Card do Jira</span>
                <Button size="sm" disabled={working} onClick={() => act(() => window.api.demandFetchJira(d.id))}>
                  <Download size={12} /> {d.jira ? 'Atualizar do Jira' : 'Puxar do Jira'}
                </Button>
              </div>
              {d.jira ? (
                <div className="space-y-1.5">
                  <div className="text-sm text-zinc-100">{d.jira.summary}</div>
                  <div className="text-[11px] text-zinc-500">
                    {d.jira.type} · {d.jira.status} · prioridade {d.jira.priority || '?'} · {d.jira.comments.length} comentário(s)
                    {d.jira.attachments.length > 0 && ` · ${d.jira.attachments.length} anexo(s)`} · atualizado{' '}
                    {new Date(d.jira.fetchedAt).toLocaleString()}
                  </div>
                  {(d.jira.related?.length ?? 0) > 0 && (
                    <div className="space-y-1 rounded-lg border border-line bg-bg/40 p-2" data-testid="jira-related">
                      <div className="text-[11px] font-medium text-zinc-400">Cards relacionados (a IA também lê)</div>
                      {d.jira.related!.map((r) => {
                        const fix = d.jira!.fixes?.find((x) => x.key === r.key)
                        return (
                          <div key={r.key + r.rel} className="group flex min-w-0 items-center gap-2 rounded-md px-1.5 py-0.5 text-xs hover:bg-white/5">
                            <button
                              type="button"
                              onClick={() => window.api.openExternal(r.url)}
                              title={`${r.description || r.summary}\n\n(clique para abrir no Jira)`}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                            >
                              <span className="w-28 shrink-0 truncate text-[10px] text-zinc-500">{r.rel}</span>
                              <span className="shrink-0 font-mono text-[11px] text-purple">{r.key}</span>
                              <span className="min-w-0 flex-1 truncate text-zinc-300">{r.summary}</span>
                              <span className="shrink-0 text-[10px] text-zinc-500">{r.status}</span>
                            </button>
                            {fix && (
                              <span className="shrink-0 text-[10px] text-purple" title={new Date(fix.at).toLocaleString()}>
                                ✓ {fix.via === 'fila' ? 'na fila' : 'mandado'}
                              </span>
                            )}
                            <RelatedJiraMove demandId={d.id} rkey={r.key} status={r.status} suggest={!!fix} setResult={setResult} />
                            <span className={cn('flex shrink-0 items-center gap-1', !fix && 'opacity-0 group-hover:opacity-100')}>
                              <button
                                type="button"
                                disabled={working}
                                data-testid="related-fix"
                                title={`Claude resolve o ${r.key} agora, na conversa da implementação (lê o card inteiro: descrição e comentários)`}
                                className="flex cursor-pointer items-center gap-1 rounded-md border border-violet/40 px-1.5 py-px text-[10px] text-purple hover:bg-violet/10 disabled:opacity-40"
                                onClick={() => {
                                  if (!window.confirm(`Mandar o Claude resolver o ${r.key} agora, na branch ${d.key}?\n\n${r.summary}`)) return
                                  void act(() => window.api.demandFixRelated(d.id, r.key, 'agora'))
                                }}
                              >
                                <Wrench size={10} /> Resolver
                              </button>
                              <button
                                type="button"
                                title="Pôr na fila (roda quando você estiver Ausente)"
                                className="cursor-pointer rounded-md border border-line px-1.5 py-px text-[10px] text-zinc-400 hover:text-zinc-200"
                                onClick={async () => setResult(await window.api.demandFixRelated(d.id, r.key, 'fila'))}
                              >
                                fila
                              </button>
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  <Collapse max={220}>
                    <Md text={d.jira.description || '(sem descrição)'} />
                    {d.jira.comments.length > 0 && (
                      <>
                        <div className="mt-3 mb-1 text-xs font-semibold text-zinc-200">Comentários</div>
                        {d.jira.comments.map((c, i) => (
                          <p key={i} className="mb-1 text-xs text-zinc-400">
                            <b className="text-zinc-300">{c.author}</b> ({c.at}): {c.body}
                          </p>
                        ))}
                      </>
                    )}
                  </Collapse>
                </div>
              ) : (
                <p className="text-xs text-zinc-500">
                  Ainda não carregado. Precisa do Jira configurado (Configurações → Integrações); sem ele, cole a descrição do
                  card no campo abaixo.
                </p>
              )}
            </div>
          )}

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-zinc-300">Tipo</span>
            <div className="flex flex-wrap overflow-hidden rounded-lg border border-line" data-testid="demand-type">
              {(
                [
                  ['feature', 'Funcionalidade', 'Algo novo'],
                  ['melhoria', 'Melhoria', 'Evolução de algo que já existe: a IA compara o comportamento atual com o desejado'],
                  ['bug', 'Bug', 'Correção: a IA procura a causa e como reproduzir'],
                  ['refatoracao', 'Refatoração', 'Muda o código sem mudar o comportamento: a IA mapeia o que pode quebrar e como provar'],
                  ['tarefa', 'Tarefa técnica', 'Dependências, configuração, build, infra']
                ] as const
              ).map(([t, label, tip]) => (
                <button
                  key={t}
                  type="button"
                  title={tip}
                  onClick={() => change({ type: t })}
                  className={cn('cursor-pointer px-3 py-1 text-xs', d.type === t ? (t === 'bug' ? 'bg-red-500/15 text-red-300' : 'bg-violet/20 text-purple') : 'text-zinc-400 hover:text-zinc-200')}
                >
                  {label}
                </button>
              ))}
            </div>
            {d.type === 'bug' && (
              <span className="text-[11px] text-zinc-500">A análise procura a causa; a correção começa por um teste que reproduz o bug.</span>
            )}
          </div>
          <div className="block space-y-1">
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">{d.type === 'bug' ? 'Como reproduzir / erro' : 'Contexto extra'}</span>
              <FullText title={`${d.type === 'bug' ? 'Como reproduzir' : 'Contexto'} · ${d.key || 'nova demanda'}`} text={d.context} onSave={(t) => change({ context: t })} />
            </span>
            <span className="block text-[11px] text-zinc-500">
              {d.type === 'bug'
                ? 'Passo a passo, mensagem de erro, onde acontece. Cole prints aqui mesmo (Ctrl+V).'
                : 'Mensagens do chat, anotações suas, links, o que mais ajudar. Prints: cole aqui (Ctrl+V).'}
            </span>
            <textarea
              data-testid="demand-context"
              rows={5}
              className={areaCls}
              value={d.context}
              onChange={(e) => change({ context: e.target.value })}
              onPaste={async (e) => {
                const img = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'))
                if (!img || isNew) return
                e.preventDefault()
                const file = img.getAsFile()
                if (!file) return
                const dataUrl = await new Promise<string>((res) => {
                  const r = new FileReader()
                  r.onload = () => res(String(r.result))
                  r.readAsDataURL(file)
                })
                setResult(await window.api.demandAddImage(d.id, dataUrl))
              }}
              placeholder={d.type === 'bug' ? 'Ex: ao filtrar por data, a lista fica vazia… (cole prints com Ctrl+V)' : 'Cole aqui o que chegou pelo chat…'}
            />
          </div>
          {d.images.length > 0 && <DemandImages d={d} />}
          {!isNew && <DocsBox d={d} onResult={setResult} />}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-zinc-300">Transcrição da apresentação</span>
            <span className="block text-[11px] text-zinc-500">Quando teve call: cole a transcrição que chegou no e-mail.</span>
            <textarea
              rows={5}
              className={areaCls}
              value={d.transcript}
              onChange={(e) => change({ transcript: e.target.value })}
              placeholder="Cole a transcrição…"
            />
          </label>
          {projects.length > 1 && (
            <div className="space-y-1">
              <span className="text-xs font-medium text-zinc-300">Projetos que a IA pode consultar (só leitura)</span>
              <span className="block text-[11px] text-zinc-500">Ex: o projeto da API, para conferir rotas e contratos.</span>
              <div className="flex flex-wrap gap-2">
                {projects
                  .filter((p) => p.id !== d.projectId)
                  .map((p) => {
                    const on = d.refProjectIds.includes(p.id)
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          change({ refProjectIds: on ? d.refProjectIds.filter((x) => x !== p.id) : [...d.refProjectIds, p.id] })
                        }
                        className={cn(
                          'cursor-pointer rounded-lg border px-2.5 py-1 text-xs',
                          on ? 'border-violet/60 bg-violet/15 text-purple' : 'border-line text-zinc-400 hover:text-zinc-200'
                        )}
                      >
                        {on ? '✓ ' : ''}
                        {p.name}
                      </button>
                    )
                  })}
              </div>
            </div>
          )}
          {!isNew && (
            <div className="flex justify-end">
              <Button variant="primary" size="sm" onClick={() => setTab('analise')}>
                Próximo: análise →
              </Button>
            </div>
          )}
        </div>
  )
}

/** Estudo sem card: escreva o que quer entender e, quando o card existir, ligue a ele */
function LinkCardBox({ d, act }: { d: DemandTabProps['d']; act: DemandTabProps['act'] }) {
  const [key, setKey] = useState('')
  return (
    <div className="rounded-xl border border-dashed border-violet/40 bg-violet/5 p-3" data-testid="study-box">
      <div className="text-xs font-semibold text-zinc-200">Estudo sem card ({d.key})</div>
      <p className="hint mt-0.5 text-[11px] text-zinc-500">
        Escreva abaixo o que você quer entender (o fluxo, os arquivos, as dúvidas) e use a Análise para o Claude investigar o projeto. Quando
        virar card no Jira, ligue aqui: o número muda e o card é puxado.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <input
          className={inputCls + ' h-8 w-36 font-mono text-xs uppercase'}
          placeholder="WEB-482"
          value={key}
          onChange={(e) => setKey(e.target.value.toUpperCase().replace(/\s/g, ''))}
          data-testid="study-link-key"
        />
        <Button size="sm" disabled={!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)} onClick={() => act(() => window.api.demandLinkCard(d.id, key))}>
          <Link2 size={12} /> Ligar ao card
        </Button>
      </div>
    </div>
  )
}

const DEV_RE = /andamento|progress|desenvolv|doing|\bdev\b|fazendo/i

/**
 * Mover um card relacionado (filho/vinculado) no Jira daqui. Depois de mandar resolver, sugere
 * "Em desenvolvimento" (você confirma); senão, um seletor com as transições que o Jira deixa.
 */
function RelatedJiraMove({ demandId, rkey, status, suggest, setResult }: { demandId: string; rkey: string; status: string; suggest: boolean; setResult: (r: OpResult) => void }) {
  const [list, setList] = useState<Array<{ id: string; name: string; to: string }> | null>(null)
  const [busy, setBusy] = useState(false)
  const inDev = DEV_RE.test(status || '')
  const load = async () => {
    setBusy(true)
    const r = await window.api.jiraTransitions(demandId, rkey)
    setBusy(false)
    if (!r.ok) {
      setResult(r)
      return null
    }
    setList(r.transitions ?? [])
    return r.transitions ?? []
  }
  const move = async (t: { id: string; to: string }) => {
    if (!window.confirm(`Mover o ${rkey} no Jira para "${t.to}"?`)) return
    setBusy(true)
    const r = await window.api.jiraTransition(demandId, t.id, rkey)
    setBusy(false)
    setList(null)
    setResult(r.ok ? { ok: true, message: `${rkey} agora está em ${r.status || t.to} no Jira.` } : r)
  }
  if (list)
    return (
      <select
        className="h-5 max-w-[140px] shrink-0 cursor-pointer rounded border border-line bg-bg px-1 text-[10px] text-zinc-300"
        value=""
        onChange={(e) => {
          const t = list.find((x) => x.id === e.target.value)
          if (t) void move(t)
        }}
        onBlur={() => setList(null)}
        autoFocus
      >
        <option value="">mover para…</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.to}
          </option>
        ))}
      </select>
    )
  // Mandou resolver e ainda não está em desenvolvimento: sugere mover
  if (suggest && !inDev)
    return (
      <button
        type="button"
        disabled={busy}
        data-testid="related-move-dev"
        title={`Mover o ${rkey} para "em desenvolvimento" no Jira (pergunta antes)`}
        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-violet/40 px-1.5 py-px text-[10px] text-purple hover:bg-violet/10 disabled:opacity-40"
        onClick={async () => {
          const ts = await load()
          const dev = ts?.find((t) => DEV_RE.test(t.to))
          if (dev) {
            setList(null)
            await move(dev)
          }
        }}
      >
        {busy ? <Loader2 size={10} className="animate-spin" /> : null} → em desenvolvimento?
      </button>
    )
  return (
    <button
      type="button"
      disabled={busy}
      title={`Mudar o status do ${rkey} no Jira`}
      className="shrink-0 cursor-pointer rounded-md border border-line px-1.5 py-px text-[10px] text-zinc-500 opacity-0 hover:text-zinc-200 group-hover:opacity-100"
      onClick={() => void load()}
    >
      {busy ? <Loader2 size={10} className="animate-spin" /> : 'status'}
    </button>
  )
}
