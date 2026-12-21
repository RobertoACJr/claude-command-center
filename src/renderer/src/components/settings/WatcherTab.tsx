// Configurações → Vigia (Google Chat)
import { useEffect, useState, type ReactNode } from 'react'
import { AppWindow, ArrowLeftRight, CheckCircle2, CircleHelp, Clock, Bell, Bot, Eye, Gem, Github, KeyRound, Loader2, MessageSquare, MessageSquareReply, Pencil, Plug, Plus, RefreshCw, Rocket, Search, Send, Settings, ShieldCheck, SquareKanban, Trash2, Workflow, X, XCircle, Zap } from 'lucide-react'
import type { AiId, AiProvider, ToolCheck, AppConfig, AutomationRule, ReplyTemplate, RuleMode, IntegrationCheck, SyncStatus, IntegrationId, OpResult, SecretKey, SecretsStatus, SettingsPatch, UpdateState, WatcherState, WatcherCycle } from '@shared/types'
import { Button, Field, IconButton, Modal, Toggle, inputCls } from '../ui'
import { cn, uid } from '../../lib/utils'
import { isProdEnv } from '@shared/vars'
import { ClaudePermsEditor } from '../ClaudePermsEditor'
import { Copy, SetupTab, TOOLS, type Os } from '../SetupTab'
import { useAis } from '../../lib/ais'
import { HelpTip, Section, SecretInput, Result, useBusy, Spin, CHECK_STYLE, fmtWhen, CheckList, CheckBadge, Switch, IconBtn, type SaveFn } from './shared'

export function WatcherTab({ config, watcher, save }: { config: AppConfig; watcher: WatcherState; save: SaveFn }) {
  const [latestBusy, setLatestBusy] = useState(false)
  const [latestMsg, setLatestMsg] = useState('')
  const [w, setW] = useState(config.watcher)
  const [dmText, setDmText] = useState((config.watcher.dmPeople ?? []).join('\n'))
  const [saved, setSaved] = useState(false)
  const ais = useAis()
  useEffect(() => setW(config.watcher), [config.watcher])

  const persist = async () => {
    await save({
      watcher: {
        enabled: w.enabled,
        autoWhenOff: w.autoWhenOff,
        intervalMin: w.intervalMin,
        focus: w.focus,
        model: w.model,
        provider: w.provider,
        questions: w.questions,
        myName: w.myName,
        important: w.important,
        shortcuts: w.shortcuts.filter((s) => s.phrase.trim()),
        dmPeople: w.dmPeople,
        cardBranch: w.cardBranch
      }
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <div className="space-y-3">
      <Section icon={<Eye size={15} />} title="Monitorar Google Chat">
        <Field label="Quem lê o chat" hint="O Gemini faz a triagem e poupa os tokens do Claude para o desenvolvimento.">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['claude', 'Claude Code', 'claude -p, ferramentas só de leitura'],
                ['gemini', 'Gemini CLI', 'gemini, política só de leitura']
              ] as Array<[AiProvider, string, string]>
            )
              .filter(([p]) => p === w.provider || ais[p])
              .map(([p, label, sub]) => (
              <button
                key={p}
                type="button"
                onClick={() => setW({ ...w, provider: p })}
                className={cn(
                  'cursor-pointer rounded-lg border p-2.5 text-left transition-colors',
                  w.provider === p ? 'border-violet/70 bg-violet/10' : 'border-line bg-bg hover:border-zinc-600'
                )}
              >
                <div className="text-sm text-zinc-100">{label}</div>
                <div className="text-[11px] text-zinc-500">{sub}</div>
              </button>
            ))}
          </div>
        </Field>
        <Toggle
          checked={w.enabled}
          onChange={(v) => setW({ ...w, enabled: v })}
          label="Ligado agora"
          hint="O mesmo toggle do header."
        />
        <Toggle
          checked={w.autoWhenOff}
          onChange={(v) => setW({ ...w, autoWhenOff: v })}
          label="Ligar o Vigia junto com o modo Ausente (desmarque para ficar Ausente sem o Vigia; o Telegram funciona igual)"
        />
        <div className="grid grid-cols-[140px_1fr] gap-3">
          <Field label="Intervalo (min)">
            <input
              type="number"
              min={1}
              max={120}
              className={inputCls}
              value={w.intervalMin}
              onChange={(e) => setW({ ...w, intervalMin: Number(e.target.value) || 3 })}
            />
          </Field>
          <Field label="Modelo (opcional)" hint={w.provider === 'gemini' ? 'Vazio = padrão. Ex: flash, pro.' : 'Vazio = padrão. Ex: sonnet, haiku.'}>
            <input
              className={inputCls}
              value={w.model}
              onChange={(e) => setW({ ...w, model: e.target.value })}
              placeholder="padrão"
            />
          </Field>
        </div>
        <Field label="Focar em (opcional)" hint="Espaços, pessoas ou palavras. Vai junto no pedido ao Claude.">
          <textarea
            className={inputCls + ' min-h-[64px] text-xs'}
            value={w.focus}
            onChange={(e) => setW({ ...w, focus: e.target.value })}
            placeholder='ex: espaço "Deploys Squad X", mensagens do Fulano, palavras "subir", "homolog"'
          />
        </Field>
        <Toggle
          checked={w.questions}
          onChange={(v) => setW({ ...w, questions: v })}
          label="Também perguntas e menções a você"
          hint="Além dos pedidos de deploy, o Vigia avisa quando alguém te pergunta algo ou te menciona e você ainda não respondeu, já com um rascunho de resposta. Nada é enviado sem você mandar (no app ou no Telegram)."
        />
        {w.questions && (
          <Field label="Como te chamam no chat" hint="Nome, apelido ou @, para achar as menções.">
            <input className={inputCls + ' text-xs'} value={w.myName} onChange={(e) => setW({ ...w, myName: e.target.value })} placeholder="ex: Roberto, Beto, @roberto" />
          </Field>
        )}
        <Field
          label="Pessoas e espaços importantes"
          hint="Separados por vírgula. O que vier deles aparece com ⭐, avisa sempre e pode ligar para você (aba Telegram → Ligação)."
        >
          <input className={inputCls + ' text-xs'} value={w.important} onChange={(e) => setW({ ...w, important: e.target.value })} placeholder="ex: Fulano da Silva, Gerência, Deploys Produção" />
        </Field>
        <Field
          label="Pessoas para olhar as DMs"
          hint="E-mails de quem costuma te pedir coisas no privado (um por linha). O Vigia sempre confere a conversa direta com elas, mesmo se a busca geral não trouxer."
        >
          <textarea
            className={inputCls + ' min-h-14 py-1.5 font-mono text-xs'}
            value={dmText}
            onChange={(e) => {
              setDmText(e.target.value)
              setW({ ...w, dmPeople: e.target.value.split(/[\s,;]+/).map((x) => x.trim()).filter((x) => x.includes('@')) })
            }}
            placeholder={'kaique@empresa.com\nhumberto@empresa.com'}
          />
        </Field>
        <Field
          label="Atalhos do time"
          hint='Do jeito que falam no chat. Ex: "beta hub" = projeto hubvendas-web, ambiente beta. O Vigia já preenche o pedido assim (e você também cria atalhos pelo lápis ✎ de um pedido).'
        >
          <div className="space-y-1.5" data-testid="watcher-shortcuts">
            {w.shortcuts.map((s, i) => (
              <div key={s.id} className="grid grid-cols-[1fr_1fr_110px_auto] items-center gap-1.5">
                <input
                  className={inputCls + ' text-xs'}
                  value={s.phrase}
                  placeholder='quando falarem… (ex: beta hub)'
                  onChange={(e) => setW({ ...w, shortcuts: w.shortcuts.map((x, j) => (j === i ? { ...x, phrase: e.target.value } : x)) })}
                />
                <select
                  className={inputCls + ' cursor-pointer text-xs'}
                  value={s.projectId}
                  onChange={(e) => setW({ ...w, shortcuts: w.shortcuts.map((x, j) => (j === i ? { ...x, projectId: e.target.value } : x)) })}
                >
                  <option value="">projeto: não muda</option>
                  {config.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  className={inputCls + ' font-mono text-xs'}
                  value={s.environment}
                  placeholder="ambiente"
                  onChange={(e) => setW({ ...w, shortcuts: w.shortcuts.map((x, j) => (j === i ? { ...x, environment: e.target.value } : x)) })}
                />
                <IconButton title="Remover atalho" onClick={() => setW({ ...w, shortcuts: w.shortcuts.filter((_, j) => j !== i) })}>
                  <Trash2 size={13} />
                </IconButton>
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setW({ ...w, shortcuts: [...w.shortcuts, { id: uid(), phrase: '', projectId: '', environment: '' }] })}>
              <Plus size={12} /> Atalho
            </Button>
          </div>
        </Field>
        <Field
          label="Branch quando o pedido só cita o card"
          hint="{{card}} = o próprio código (MAS-7692). O remoto (ex: remoto-empresa/) fica no script, com {{projeto.remoto}}. Vazio = não deduz."
        >
          <input className={inputCls + ' font-mono text-xs'} value={w.cardBranch} onChange={(e) => setW({ ...w, cardBranch: e.target.value })} placeholder="{{card}}" />
        </Field>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={persist}>
            {saved ? 'Salvo ✓' : 'Salvar'}
          </Button>
          <Button
            size="sm"
            disabled={watcher.phase === 'checking' || watcher.phase === 'blocked'}
            title={watcher.phase === 'off' ? 'Olha o chat uma vez, sem ligar o Vigia' : 'Verifica agora, sem esperar o intervalo'}
            onClick={async () => setLatestMsg((await window.api.watcherRunNow()).message)}
          >
            {watcher.phase === 'off' ? 'Verificar uma vez' : 'Verificar agora'}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={watcher.phase === 'checking' || watcher.phase === 'blocked' || latestBusy}
            title="Lê as últimas mensagens agora e trata o pedido mais recente como novo (Telegram, regras, Aprovar e rodar), mesmo que ele já tenha sido visto"
            data-testid="watcher-latest"
            onClick={async () => {
              setLatestBusy(true)
              const r = await window.api.watcherLatest()
              setLatestBusy(false)
              setLatestMsg(r.message)
            }}
          >
            {latestBusy ? 'Procurando…' : 'Pegar o último pedido'}
          </Button>
          <select
            className="h-7 cursor-pointer rounded-lg border border-line bg-bg px-2 text-xs text-zinc-300"
            disabled={watcher.phase === 'checking' || watcher.phase === 'blocked'}
            value=""
            title="Verifica de novo um período maior (para pegar mensagem que passou batido); o que já virou aviso não repete"
            onChange={async (e) => {
              const h = Number(e.target.value)
              if (h) setLatestMsg((await window.api.watcherRescan(h)).message)
            }}
            data-testid="watcher-rescan"
          >
            <option value="">Olhar de novo…</option>
            <option value="3">últimas 3h</option>
            <option value="8">últimas 8h</option>
            <option value="24">últimas 24h</option>
            <option value="48">últimas 48h</option>
          </select>
          <span className="text-xs text-zinc-500">
            {watcher.phase === 'checking' ? 'Verificando…' : watcher.reason}
            {watcher.lastResult ? ` · último: ${watcher.lastResult}` : ''}
          </span>
        </div>
        {latestMsg && <p className="text-[11px] text-zinc-400">{latestMsg}</p>}
        <WatcherCycles phase={watcher.phase} />
      </Section>

      <div className="flex gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3 text-xs leading-relaxed text-zinc-400">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-400" />
        <div>
          <b className="text-emerald-300">Regra de segurança garantida por permissão, não só por instrução.</b>{' '}
          {w.provider === 'gemini' ? (
            <>
              Cada ciclo roda o Gemini CLI sem terminal, carregando só o servidor <code>ccc-gchat</code>, com uma
              política (<code>~/.gemini/policies/claude-command-center.toml</code>) que libera só a <i>leitura</i> e
              nega o envio. Sem terminal, tudo que pediria aprovação é negado pelo próprio Gemini.
            </>
          ) : (
            <>
              Cada ciclo roda <code>claude -p</code> sem nenhuma ferramenta embutida (sem terminal, sem editar
              arquivos), com apenas as ferramentas de <i>leitura</i> do Google Chat liberadas e as de escrita
              bloqueadas.
            </>
          )}{' '}
          A IA só devolve um JSON; quem avisa o Telegram é o app. Nada roda sem você aprovar, exceto regras automáticas
          que você criar (e nunca em produção).
        </div>
      </div>
    </div>
  )
}

/** O que o Vigia leu nas últimas verificações e o que decidiu sobre cada mensagem */
function WatcherCycles({ phase }: { phase: string }) {
  const [list, setList] = useState<WatcherCycle[]>([])
  const [open, setOpen] = useState(0)
  useEffect(() => {
    void window.api.watcherCycles().then(setList)
  }, [phase])
  if (!list.length) return <p className="text-[11px] text-zinc-600">Depois da próxima verificação, aparece aqui o que o Vigia leu e por que ignorou cada mensagem.</p>
  const fmt = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
  return (
    <div className="space-y-1.5" data-testid="watcher-cycles">
      <div className="text-xs font-medium text-zinc-300">O que ele leu</div>
      {list.map((c, i) => (
        <div key={c.at} className="rounded-lg border border-line bg-bg/40">
          <button type="button" className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-[11px]" onClick={() => setOpen(open === i ? -1 : i)}>
            <span className="text-zinc-300">{fmt(c.at)}</span>
            <span className="text-zinc-500">desde {fmt(c.since)}</span>
            <span className={c.ok ? 'text-zinc-400' : 'text-rose-300'}>
              {c.ok ? `${c.scanned.length} mensagem(ns) lida(s) · ${c.found} pedido(s) novo(s)` : `falhou: ${c.error ?? ''}`}
            </span>
          </button>
          {(c.denied?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-2.5 py-1.5 text-[11px] text-rose-300">
              Ferramentas do Chat bloqueadas: <span className="font-mono">{c.denied!.join(', ')}</span>
              <button
                type="button"
                className="cursor-pointer rounded-md border border-violet/40 px-1.5 py-px text-purple hover:bg-violet/10"
                title="Libera só as que são de leitura (list/get/search…); envio e alteração continuam bloqueados"
                onClick={async () => {
                  const r = await window.api.watcherAllowTools(c.denied!)
                  window.alert(r.message)
                }}
              >
                Liberar as de leitura
              </button>
            </div>
          )}
          {c.notes && <div className="border-t border-line px-2.5 py-1.5 text-[11px] text-zinc-400">A IA disse: {c.notes}</div>}
          {open === i && (
            <div className="space-y-1 border-t border-line px-2.5 py-2">
              {!c.scanned.length && <p className="text-[11px] text-zinc-500">{c.ok ? 'Ele não listou nenhuma mensagem nesse período (não achou nada, ou o Chat não devolveu nada).' : ''}</p>}
              {c.scanned.map((m, j) => (
                <div key={j} className="flex gap-2 text-[11px]">
                  <span className="w-32 shrink-0 truncate text-zinc-500" title={`${m.space} · ${m.time}`}>
                    {m.time || m.space}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-zinc-300">{m.from}</span>
                    {m.space && <span className="text-zinc-600"> · {m.space}</span>}
                    <span className="block text-zinc-400">{m.text}</span>
                  </span>
                  <span className={'w-36 shrink-0 text-right ' + (/^ignor/i.test(m.verdict) ? 'text-zinc-600' : 'text-purple')}>{m.verdict}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
