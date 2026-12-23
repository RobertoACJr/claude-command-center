import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ChevronLeft, ChevronRight, ClipboardPlus, Copy, Hammer, List, Loader2, MessageSquareReply, Send, Square, Trash2 } from 'lucide-react'
import type { ChatMsg, DemandAi } from '@shared/types'
import { Button } from '../ui'
import { cn } from '../../lib/utils'
import { onlyEnabled, useAis } from '../../lib/ais'
import { AI_LABEL, Collapse, FullText, Md, areaCls, ClampLines } from './shared'
import type { DemandTabProps } from './tabProps'
import { ClaudeSessionsList } from '../ClaudeSessions'
import { CompactButton, DocsBox } from './boxes'
import { HelpTip } from '../settings/shared'

const PREF = 'helice.chatAi'

const SUGGESTIONS = [
  'Onde no código isso é feito hoje?',
  'O que pode quebrar se eu mudar isso?',
  'Explica a análise como se eu fosse do negócio',
  'Isso que foi feito cobre o que o card pede?'
]

/**
 * Conversa da demanda: dúvidas pontuais com o Claude, ChatGPT ou Gemini, sem mexer no código.
 * Cada agente continua a própria conversa e recebe o que os outros responderam.
 */
export function ChatTab({ d, change, setResult }: Pick<DemandTabProps, 'd' | 'change' | 'setResult'>) {
  const ais = useAis()
  const options = onlyEnabled(['claude', 'codex', 'gemini'] as DemandAi[], ais)
  const [ai, setAi] = useState<DemandAi>(() => {
    try {
      const v = localStorage.getItem(PREF) as DemandAi | null
      return v === 'codex' || v === 'gemini' ? v : 'claude'
    } catch {
      return 'claude'
    }
  })
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [importing, setImporting] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const chat: ChatMsg[] = d.chat ?? []
  const pending = d.chatPending
  const current = options.includes(ai) ? ai : options[0] ?? 'claude'

  // Uma pergunta + resposta(s) por vez; anterior/próxima para navegar. Chegou mensagem nova: vai para a última
  const turns = chatTurns(chat)
  const [page, setPage] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  const last = Math.max(0, turns.length - 1)
  const cur = page === null ? last : Math.min(page, last)
  useEffect(() => setPage(null), [chat.length, !!pending])
  const shown = all ? chat : turns[cur] ?? []
  const onLast = all || cur === last

  useEffect(() => {
    if (all) end.current?.scrollIntoView({ block: 'end' })
  }, [chat.length, !!pending, all])

  const pick = (a: DemandAi) => {
    setAi(a)
    try {
      localStorage.setItem(PREF, a)
    } catch {
      /* só nesta janela */
    }
  }

  const send = async (msg = text) => {
    const t = msg.trim()
    if (!t || pending || sending) return
    setSending(true)
    const r = await window.api.demandChat(d.id, t, current)
    setSending(false)
    if (r.ok) setText('')
    else setResult(r)
  }

  const toContext = (m: ChatMsg) => {
    const block = `\n\n---\nDa conversa (${AI_LABEL[m.ai]}, ${new Date(m.at).toLocaleDateString()}):\n${m.text}`
    change({ context: (d.context || '').trimEnd() + block })
    setResult({ ok: true, message: 'Resposta adicionada ao "Contexto extra": entra nas próximas análises, desenhos e na implementação.' })
  }

  const quote = (m: ChatMsg) => setText((t) => `> ${m.text.split('\n').slice(0, 6).join('\n> ')}\n\n${t}`)

  return (
    <div className="flex flex-col gap-3" data-testid="demand-chat">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 text-xs text-zinc-400">
          Conversa
          <HelpTip>
            Dúvidas e ajustes rápidos sobre a demanda e o código. Em "Só leitura" ninguém mexe em arquivo. Em "Pode alterar", o Claude faz mudanças pontuais na branch da demanda (sem commit nem push), pedindo sua aprovação como na implementação. Cada agente continua a própria conversa e vê o que os outros responderam.
          </HelpTip>
        </span>
        <div className="flex overflow-hidden rounded-md border border-line text-[11px]" data-testid="chat-mode" title="O ChatGPT e o Gemini continuam só lendo">
          {[
            [false, 'Só leitura'],
            [true, 'Pode alterar']
          ].map(([v, label]) => (
            <button
              key={String(v)}
              type="button"
              onClick={() => change({ chatCanEdit: v as boolean })}
              className={cn(
                'cursor-pointer px-2 py-0.5',
                !!d.chatCanEdit === v ? (v ? 'bg-amber-400/15 text-amber-200' : 'bg-white/[0.06] text-zinc-200') : 'text-zinc-500 hover:text-zinc-300'
              )}
            >
              {label as string}
            </button>
          ))}
        </div>
        {turns.length > 0 && !all && (
          <div className="flex items-center gap-1 text-[11px] text-zinc-500" data-testid="chat-pager">
            <button type="button" title="Pergunta anterior" disabled={cur === 0} className="cursor-pointer rounded p-0.5 hover:text-zinc-200 disabled:cursor-default disabled:opacity-30" onClick={() => setPage(cur - 1)}>
              <ChevronLeft size={14} />
            </button>
            <span className="tabular-nums">
              {cur + 1} de {turns.length}
            </span>
            <button type="button" title="Próxima pergunta" disabled={cur === last} className="cursor-pointer rounded p-0.5 hover:text-zinc-200 disabled:cursor-default disabled:opacity-30" onClick={() => setPage(cur + 1 >= last ? null : cur + 1)}>
              <ChevronRight size={14} />
            </button>
            {cur !== last && (
              <button type="button" className="ml-1 cursor-pointer text-purple hover:underline" onClick={() => setPage(null)}>
                última
              </button>
            )}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2.5 text-zinc-500">
          {chat.length - (d.chatSummary?.upto ?? 0) >= 2 && (
            <CompactButton d={d} which="chat" disabled={!!pending} long={chat.length - (d.chatSummary?.upto ?? 0) >= 16} />
          )}
          {turns.length > 1 && (
            <button type="button" title={all ? 'Mostrar uma pergunta por vez' : 'Ver a conversa inteira'} className={cn('cursor-pointer hover:text-zinc-200', all && 'text-purple')} onClick={() => setAll(!all)}>
              <List size={13} />
            </button>
          )}
          <button
            type="button"
            className="cursor-pointer hover:text-zinc-200"
            onClick={() => setImporting(!importing)}
            data-testid="chat-import"
            title="Trazer uma conversa que você teve com o Claude no VS Code ou no terminal, nesta pasta"
          >
            <ArrowDownToLine size={13} />
          </button>
          {chat.length > 0 && (
            <button
              type="button"
              title="Limpar a conversa (os agentes começam do zero)"
              className="cursor-pointer hover:text-zinc-200 disabled:opacity-40"
              disabled={!!pending}
              onClick={async () => {
                if (!window.confirm('Apagar a conversa desta demanda? Os agentes começam do zero na próxima mensagem.')) return
                const r = await window.api.demandChatClear(d.id)
                if (!r.ok) setResult(r)
              }}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      <DocsBox d={d} onResult={setResult} compact />

      {importing && (
        <div className="space-y-2 rounded-xl border border-violet/30 bg-violet/[0.03] p-3">
          <p className="text-[11px] text-zinc-400">
            Conversas do Claude Code nesta pasta (extensão do VS Code, terminal). Abra uma e clique em Trazer: as falas entram aqui e o fim dela vai para o contexto.
          </p>
          <ClaudeSessionsList
            projectId={d.projectId}
            importTo={d.id}
            onImported={(_id, message) => {
              setImporting(false)
              setResult({ ok: true, message })
            }}
          />
        </div>
      )}

      <div className="min-h-[160px] space-y-3 overflow-y-auto rounded-xl border border-line bg-bg/40 p-3 max-h-[56vh]">
        {!chat.length && !pending && (
          <div className="space-y-2 py-6 text-center">
            <p className="text-xs text-zinc-500">Nada conversado ainda. Algumas ideias:</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setText(s)}
                  className="cursor-pointer rounded-full border border-line px-2.5 py-1 text-[11px] text-zinc-400 hover:border-violet/50 hover:text-zinc-200"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {shown.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[80%] rounded-xl rounded-br-sm bg-violet/15 px-3 py-2 text-xs whitespace-pre-wrap text-zinc-100 selectable">
                <div className="mb-0.5 text-[10px] text-purple/80">para {AI_LABEL[m.ai]}</div>
                <ClampLines text={m.text} />
              </div>
            </div>
          ) : (
            <div key={i} className="group flex">
              <div className={cn('max-w-[92%] rounded-xl rounded-bl-sm border px-3 py-2', m.failed ? 'border-rose-400/30 bg-rose-500/5' : 'border-line bg-card')}>
                <div className="mb-1 flex items-center gap-2 text-[10px] text-zinc-500">
                  <span className="font-medium text-zinc-300">{AI_LABEL[m.ai]}</span>
                  <span>{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  {!m.failed && (
                    <span className="ml-auto flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                      <button type="button" title="Responder citando" className="cursor-pointer hover:text-zinc-200" onClick={() => quote(m)}>
                        <MessageSquareReply size={12} />
                      </button>
                      <button
                        type="button"
                        title="Copiar"
                        className="cursor-pointer hover:text-zinc-200"
                        onClick={() => {
                          void navigator.clipboard.writeText(m.text)
                          setResult({ ok: true, message: 'Copiado.' })
                        }}
                      >
                        <Copy size={12} />
                      </button>
                      <button type="button" title="Levar para o contexto da demanda" className="cursor-pointer hover:text-zinc-200" onClick={() => toContext(m)}>
                        <ClipboardPlus size={12} />
                      </button>
                      <button
                        type="button"
                        title="Implementar isso: manda esta resposta para a conversa da implementação (lá o Claude pode alterar arquivos)"
                        className="cursor-pointer hover:text-zinc-200"
                        data-testid="chat-implement"
                        onClick={async () => {
                          if (!window.confirm('Mandar para a implementação? O Claude da implementação vai alterar arquivos seguindo esta resposta.')) return
                          const r = await window.api.demandImplement(d.id, `Implemente o que ficou combinado na conversa da demanda:\n\n${m.text}\n\nAo terminar, diga o que mudou e como testar.`)
                          setResult(r.ok ? { ok: true, message: 'Mandei para a implementação (aba Implementação).' } : r)
                        }}
                      >
                        <Hammer size={12} />
                      </button>
                      <FullText title={`${AI_LABEL[m.ai]} · ${d.key}`} text={m.text} label="" />
                    </span>
                  )}
                </div>
                {m.failed ? <p className="text-xs text-rose-200/80">{m.text}</p> : m.text.length > 1500 ? <Collapse max={320} className="-m-3 border-0 bg-transparent" fade="#131318"><Md text={m.text} /></Collapse> : <Md text={m.text} />}
              </div>
            </div>
          )
        )}
        {pending && onLast && (
          <div className="flex items-center gap-2 text-xs text-zinc-500" data-testid="chat-pending">
            <Loader2 size={13} className="animate-spin text-purple" /> {AI_LABEL[pending.ai]} está pensando…
            <button type="button" className="ml-1 flex cursor-pointer items-center gap-1 text-[11px] hover:text-zinc-300" onClick={() => void window.api.demandChatStop(d.id)}>
              <Square size={10} /> parar
            </button>
          </div>
        )}
        <div ref={end} />
      </div>

      <div className="space-y-2">
        <textarea
          className={areaCls + ' min-h-[70px]'}
          value={text}
          data-testid="chat-input"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void send()
            }
          }}
          placeholder={`Pergunte ao ${AI_LABEL[current]}… (Ctrl+Enter envia)`}
        />
        <div className="flex flex-wrap items-center gap-2">
          {options.length > 1 && (
            <div className="flex overflow-hidden rounded-lg border border-line" data-testid="chat-ai">
              {options.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => pick(a)}
                  className={cn('cursor-pointer px-3 py-1.5 text-xs', current === a ? 'bg-violet/20 text-purple' : 'text-zinc-400 hover:text-zinc-200')}
                >
                  {AI_LABEL[a]}
                </button>
              ))}
            </div>
          )}
          <span className="text-[11px] text-zinc-600">
            {d.chatSessions?.[current] ? `continua a conversa com o ${AI_LABEL[current]}` : `o ${AI_LABEL[current]} recebe o card, o contexto, a análise e o desenho`}
          </span>
          <Button variant="primary" size="sm" className="ml-auto" disabled={!text.trim() || !!pending || sending} onClick={() => void send()} data-testid="chat-send">
            {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Enviar
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Agrupa a conversa em "vezes": cada pergunta sua com a(s) resposta(s) que vieram depois */
export function chatTurns(chat: ChatMsg[]): ChatMsg[][] {
  const out: ChatMsg[][] = []
  for (const m of chat) {
    if (m.role === 'user' || !out.length) out.push([m])
    else out[out.length - 1].push(m)
  }
  return out
}
