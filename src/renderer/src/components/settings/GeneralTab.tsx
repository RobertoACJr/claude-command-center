// Configurações → Geral (bandeja, avisos, jornadas, sincronização, atualizações)
import { useEffect, useState, type ReactNode } from 'react'
import { EditorSection, NotifySection } from './NotifyEditor'
import { AppWindow, ArrowLeftRight, CheckCircle2, CircleHelp, Clock, Bell, Bot, Eye, Gem, Github, KeyRound, Loader2, MessageSquare, MessageSquareReply, Pencil, Plug, Plus, RefreshCw, Rocket, Search, Send, Settings, ShieldCheck, SquareKanban, Trash2, Workflow, X, XCircle, Zap } from 'lucide-react'
import { installWithCheck, restartWithCheck } from '../../lib/restart'
import type {
  AiId,
  AiProvider,
  ToolCheck,
  AppConfig,
  AutomationRule,
  ReplyTemplate,
  RuleMode,
  IntegrationCheck,
  SyncStatus,
  IntegrationId,
  OpResult,
  SecretKey,
  SecretsStatus,
  SettingsPatch,
  UpdateState,
  WatcherState
} from '@shared/types'
import { Button, Field, IconButton, Modal, Toggle, inputCls } from '../ui'
import { cn, uid } from '../../lib/utils'
import { isProdEnv } from '@shared/vars'
import { ClaudePermsEditor } from '../ClaudePermsEditor'
import { Copy, SetupTab, TOOLS, type Os } from '../SetupTab'
import { useAis } from '../../lib/ais'
import { audioOutputs, playAlarm } from '../Nearby'
import { BellRing } from 'lucide-react'
import { HelpTip, Section, SecretInput, Result, useBusy, Spin, CHECK_STYLE, fmtWhen, CheckList, CheckBadge, Switch, IconBtn, type SaveFn } from './shared'

export function SyncSection({ config, save }: { config: AppConfig; save: SaveFn }) {
  const [st, setSt] = useState<SyncStatus | null>(null)
  const [url, setUrl] = useState(config.sync.repoUrl)
  useEffect(() => {
    window.api.syncStatus().then(setSt)
    return window.api.onSync(setSt)
  }, [])
  useEffect(() => setUrl(config.sync.repoUrl), [config.sync.repoUrl])
  return (
    <Section
      icon={<RefreshCw size={15} />}
      title="Sincronizar entre PCs"
      help={
        <>
          Mantém igual no Ubuntu e no Windows: projetos, scripts, ações, regras, respostas, preferências e demandas. Usa um
          repositório git <b>privado</b> seu (crie um vazio no GitHub, ex: helice-sync). <b>Não vão</b> tokens e senhas (cada PC
          tem os seus), histórico, gastos e fila. A pasta de cada projeto é guardada por PC.
        </>
      }
    >
      <Field label="Repositório (privado)" hint="Ex: git@github.com:RobertoACJr/helice-sync.git ou https://github.com/RobertoACJr/helice-sync.git (usa o login do git deste PC).">
        <div className="flex gap-2">
          <input data-testid="sync-url" className={inputCls + ' font-mono text-xs'} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="git@github.com:voce/helice-sync.git" />
          <Button size="sm" onClick={() => save({ sync: { repoUrl: url.trim() } })} disabled={url.trim() === config.sync.repoUrl}>
            Salvar
          </Button>
        </div>
      </Field>
      <Toggle
        checked={config.sync.enabled}
        onChange={(v) => save({ sync: { enabled: v } })}
        label="Sincronizar sozinho (ao abrir e a cada 15 min)"
        hint={st ? `Este PC aparece no repositório como "${st.machine}".` : undefined}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={!config.sync.repoUrl || st?.running} onClick={() => window.api.syncNow()}>
          {st?.running ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Sincronizar agora
        </Button>
        {st?.lastAt && (
          <span className={cn('text-[11px]', st.ok ? 'text-zinc-400' : 'text-red-300')}>
            {new Date(st.lastAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · {st.lastResult}
          </span>
        )}
      </div>
    </Section>
  )
}

/** Bolinha "?" que mostra uma explicação ao passar o mouse */

const mb = (b: number) => `${(b / 1_048_576).toFixed(b >= 10 * 1_048_576 ? 0 : 1)} MB`
/** Tempo que falta para terminar o download */
function eta(u: UpdateState): string {
  if (!u.speed || !u.total) return ''
  const s = Math.round((u.total - (u.transferred ?? 0)) / u.speed)
  return s > 0 ? ` · falta ${s >= 60 ? `${Math.floor(s / 60)} min ` : ''}${s % 60}s` : ''
}

export function GeneralTab({ config, save }: { config: AppConfig; save: SaveFn }) {
  const g = config.general
  const [up, setUp] = useState<UpdateState | null>(null)
  const [io, setIo] = useState<OpResult | null>(null)
  const [dispMsg, setDispMsg] = useState('')
  useEffect(() => {
    window.api.updateState().then(setUp)
    return window.api.onUpdateState(setUp)
  }, [])
  const upText = !up
    ? '…'
    : {
        idle: 'Ainda não verificado.',
        disabled: up.message ?? 'Desligada.',
        checking: 'Procurando…',
        none: `Você está na versão mais nova${up.checkedAt ? ` (verificado às ${new Date(up.checkedAt).toLocaleTimeString()})` : ''}.`,
        available: `Versão ${up.version} disponível.`,
        downloading: `Baixando a versão ${up.version ?? ''}… ${up.percent ?? 0}%${
          up.total ? ` (${mb(up.transferred ?? 0)} de ${mb(up.total)}${up.speed ? ` · ${mb(up.speed)}/s${eta(up)}` : ''})` : ''
        }`,
        ready: `Versão ${up.version} pronta para instalar.`,
        error: up.message ?? 'Erro.'
      }[up.phase]

  return (
    <div className="space-y-3">
      <Section icon={<AppWindow size={15} />} title="Janela e sistema">
        <Toggle
          checked={g.closeToTray}
          onChange={(v) => save({ general: { closeToTray: v } })}
          label="Fechar a janela mantém o app rodando na bandeja"
          hint="O Vigia, o Remote Control e os projetos em execução continuam. Para encerrar tudo, use Sair no menu do ícone ao lado do relógio."
        />
        <Toggle
          checked={g.openAtLogin}
          onChange={(v) => save({ general: { openAtLogin: v } })}
          label="Abrir junto com o sistema"
          hint="Abre escondido na bandeja. Só funciona no app instalado (não no npm run dev)."
        />
        <Toggle
          checked={!!g.displaysOffOnAway}
          onChange={(v) => save({ general: { displaysOffOnAway: v } })}
          label="Ao ficar Ausente, desligar os monitores"
          hint="O PC continua ligado (projetos, fila, Vigia e Remote Control seguem). Mexer no mouse ou no teclado acende de novo. Também dá pelo ícone da bandeja ou pelo /monitores no Telegram."
        />
        <Toggle
          checked={!!g.lockOnDisplaysOff}
          onChange={(v) => save({ general: { lockOnDisplaysOff: v } })}
          label="Bloquear a tela antes de desligar os monitores"
          hint="Quem mexer no mouse vê a tela de senha, não o seu trabalho."
        />
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={async () => setDispMsg((await window.api.displaysOff()).message)} data-testid="displays-off">
            Desligar os monitores agora
          </Button>
          {dispMsg && <span className="text-[11px] text-zinc-500">{dispMsg}</span>}
        </div>
        <PerfBox />
        <CrashReportBox />
      </Section>

      <NearbySection config={config} save={save} />

      <Section icon={<Bell size={15} />} title="Notificações">
        <p className="text-[11px] text-zinc-500">
          Tudo fica no sino 🔔 no topo do app (pedidos do Google Chat, permissões do Claude, scripts, projetos que caem,
          Remote Control e atualizações). Aqui você escolhe o que também aparece no canto da tela.
        </p>
        <Toggle
          checked={g.desktopNotifications}
          onChange={(v) => save({ general: { desktopNotifications: v } })}
          label="Mostrar também como notificação do sistema"
          hint="Pedidos de deploy e projetos que caem aparecem sempre; o resto só quando você não está olhando o app. Escolha por tipo logo abaixo."
        />
        <Toggle
          checked={g.notifyScriptDone}
          onChange={(v) => save({ general: { notifyScriptDone: v } })}
          label="Avisar quando um script terminar"
          hint="Com sucesso ou falha. Clicar leva para a aba do script."
        />
      </Section>

      <NotifySection config={config} save={save} />

      <EditorSection config={config} save={save} />

      <Section icon={<Clock size={15} />} title="Jornadas">
        <p className="text-xs text-zinc-400">
          O cronômetro de cada demanda pausa sozinho quando você fica Ausente e depois de um tempo sem mexer no PC (o tempo parado não conta).
        </p>
        <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-300" data-testid="worklog-follow">
          <input type="checkbox" className="mt-0.5" checked={!!g.worklogFollowBranch} onChange={(e) => save({ general: { worklogFollowBranch: e.target.checked } })} />
          <span>
            Seguir a branch: ao trocar de branch para a de uma demanda, a jornada passa a contar para ela; e volta a contar sozinha quando você
            retoma depois de uma pausa por inatividade. Se você parar à mão, só volta na próxima troca de branch.
          </span>
        </label>
        <Field label="Pausar depois de (minutos sem mexer no PC)" hint="0 = nunca pausar por inatividade.">
          <input
            className={inputCls + ' w-28 font-mono text-xs'}
            defaultValue={String(g.idlePauseMin)}
            inputMode="numeric"
            onBlur={(e) => save({ general: { idlePauseMin: Math.max(0, Math.min(240, Number(e.target.value.replace(/\D/g, '')) || 0)) } })}
          />
        </Field>
        <Field label="Demanda parada depois de (dias sem novidade)" hint="Aparece no quadro de demandas e no resumo do fim do dia. 0 = não marcar.">
          <input
            className={inputCls + ' w-28 font-mono text-xs'}
            defaultValue={String(g.staleDays)}
            inputMode="numeric"
            data-testid="stale-days"
            onBlur={(e) => save({ general: { staleDays: Math.max(0, Math.min(60, Number(e.target.value.replace(/\D/g, '')) || 0)) } })}
          />
        </Field>
      </Section>

      <SyncSection config={config} save={save} />

      <Section icon={<RefreshCw size={15} />} title={`Atualizações · versão ${up?.current ?? ''}`}>
        <p className="text-xs text-zinc-400">{upText}</p>
        <p className="text-[11px] text-zinc-500">
          {up?.kind === 'mac'
            ? 'O app procura versões novas nas Releases do GitHub a cada 4 horas e avisa. No Mac, "Atualizar pelo terminal" baixa o .dmg certo (Apple Silicon ou Intel) e troca o app em Aplicativos, sem o aviso de desenvolvedor não identificado. Depois é só fechar (Cmd+Q) e abrir de novo.'
            : up?.kind === 'deb'
            ? 'O app procura versões novas nas Releases do GitHub a cada 4 horas e avisa. No Ubuntu (.deb), o mais rápido é "Atualizar pelo terminal": baixa só o pacote com barra de progresso e o apt pede sua senha ali mesmo. Depois é só fechar e abrir o Hélice.'
            : 'O app procura versões novas nas Releases do GitHub a cada 4 horas e baixa sozinho (no AppImage e no Windows só o que mudou), mas só instala quando você mandar (ou ao sair pelo menu da bandeja).'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!up || ['disabled', 'checking', 'downloading'].includes(up.phase)} onClick={() => window.api.checkForUpdates()}>
            Verificar agora
          </Button>
          {(up?.kind === 'deb' || up?.kind === 'mac') && (
            <Button size="sm" variant={up.phase === 'available' ? 'primary' : undefined} onClick={async () => {
              const r = await window.api.updateViaTerminal()
              setIo(r.ok ? { ok: true, message: 'Quando o terminal disser "Pronto!", clique em Reiniciar o Hélice.' } : r)
            }}>
              Atualizar pelo terminal
            </Button>
          )}
          <Button size="sm" onClick={() => void restartWithCheck()} title="Fecha e abre o app de novo (projetos, Vigia e Remote Control são encerrados como no Sair)">
            Reiniciar o Hélice
          </Button>
          {up?.phase === 'available' && (
            <Button size="sm" onClick={() => window.api.downloadUpdate()}>
              {up.kind === 'mac' ? 'Abrir a página da versão' : 'Baixar pelo app'}
            </Button>
          )}
          {up?.phase === 'ready' && (
            <Button size="sm" variant="primary" onClick={() => void installWithCheck()}>
              Reiniciar e atualizar
            </Button>
          )}
        </div>
      </Section>

      <Section icon={<ArrowLeftRight size={15} />} title="Backup e levar para outro PC">
        <p className="text-xs text-zinc-500">
          Exporta projetos, scripts, ações, regras, respostas, preferências, demandas (com análises, desenhos e revisões) e jornadas
          para um arquivo .json, sem tokens. Importar junta as demandas pelo número (fica a versão mais nova); depois ajuste as pastas
          dos projetos e cadastre os tokens de novo.
        </p>
        <p className="text-[11px] text-zinc-500">O app também faz um backup sozinho por dia, nesta máquina, e guarda os 10 últimos.</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={async () => setIo(await window.api.exportConfig())}>
            Exportar…
          </Button>
          <Button
            size="sm"
            onClick={async () => {
              if (!window.confirm('Importar troca a configuração deste PC pela do arquivo (demandas e jornadas são somadas). Continuar?')) return
              setIo(await window.api.importConfig())
            }}
          >
            Importar…
          </Button>
          <Button size="sm" variant="ghost" onClick={async () => setIo(await window.api.openBackups())}>
            Backups automáticos
          </Button>
        </div>
        <Result r={io} />
      </Section>
    </div>
  )
}

/** Relatório de falhas: o que o app registrou ao abrir/fechar e os erros fatais (para investigar fechamentos) */
function CrashReportBox() {
  const [r, setR] = useState<{ log: string; file: string; dumps: string[] } | null>(null)
  const [msg, setMsg] = useState('')
  const bad = r ? (r.log.match(/\[(erro fatal|janela morreu|processo morreu|promessa rejeitada)\]|não fechou direito/g) ?? []).length : 0
  return (
    <div className="rounded-lg border border-line bg-bg/50 p-3" data-testid="crash-report">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-zinc-100">Relatório de falhas</span>
        <span className="text-[11px] text-zinc-500">o que o app registrou ao abrir, fechar e quando algo deu errado</span>
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" onClick={async () => setR(r ? null : await window.api.crashReport())}>
            {r ? 'Esconder' : 'Ver'}
          </Button>
          <Button size="sm" onClick={async () => setMsg((await window.api.crashCopy()).message)}>
            Copiar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void window.api.crashOpenDir()}>
            Abrir pasta
          </Button>
        </div>
      </div>
      {msg && <p className="mt-1 text-[11px] text-purple">{msg}</p>}
      {r && (
        <>
          <p className="mt-2 text-[11px] text-zinc-500">
            {bad ? `${bad} registro(s) de problema.` : 'Nenhum problema registrado.'} {r.dumps.length ? `${r.dumps.length} dump(s) de travamento nativo.` : ''} Arquivo: {r.file}
          </p>
          <pre className="mt-1.5 max-h-72 overflow-auto rounded-md border border-line bg-[#0c0c10] p-2 font-mono text-[10.5px] leading-relaxed whitespace-pre-wrap text-zinc-400">
            {r.log || '(vazio)'}
          </pre>
        </>
      )}
    </div>
  )
}

const secs = (ms: number | null) => (ms === null ? '—' : ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`)

/** Desempenho dos agentes: onde vai o tempo das execuções do Claude e o que dá para melhorar */
function PerfBox() {
  const [r, setR] = useState<Awaited<ReturnType<typeof window.api.perfSummary>> | null>(null)
  const load = async () => setR(await window.api.perfSummary())
  return (
    <div className="rounded-lg border border-line bg-bg/50 p-3" data-testid="perf-box">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-zinc-100">Desempenho dos agentes</span>
        <span className="text-[11px] text-zinc-500">onde vai o tempo das execuções do Claude (as últimas 150)</span>
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" onClick={() => (r ? setR(null) : void load())}>
            {r ? 'Esconder' : 'Ver'}
          </Button>
          {r && (
            <Button size="sm" variant="ghost" onClick={async () => (await window.api.perfClear(), void load())}>
              Zerar
            </Button>
          )}
        </div>
      </div>
      {r && (
        <div className="mt-3 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(
              [
                ['Para começar', secs(r.startupMs), 'Do início do processo até o Claude estar pronto (MCPs, plugins, sessão). Normal: 2–4s'],
                ['Execução', secs(r.totalMs), 'Tempo total de uma execução (mediana)'],
                ['Na API', secs(r.apiMs), 'Parte do tempo falando com o modelo; o resto é comando, teste, build'],
                ['Esperando você', secs(r.waitMs), 'Parado esperando aprovação'],
                ['Contexto inicial', r.contextTokens === null ? '—' : `${Math.round(r.contextTokens / 1000)}k tokens`, 'Tamanho do que vai na 1ª chamada']
              ] as const
            ).map(([label, v, tip]) => (
              <div key={label} title={tip} className="rounded-lg border border-line bg-card px-2.5 py-2">
                <div className="text-[10px] text-zinc-500">{label}</div>
                <div className="text-sm font-semibold text-zinc-100 tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          <div className="text-[11px] text-zinc-500">
            {r.runs} execução(ões) medida(s) · valores são a mediana
            {r.mcp.length > 0 && <> · servidores MCP carregados: {r.mcp.map((m) => `${m.name} (${m.runs}×)`).join(', ')}</>}
          </div>
          <ul className="space-y-1">
            {r.tips.map((t) => (
              <li key={t} className="rounded-md border border-violet/30 bg-violet/5 px-2.5 py-1.5 text-zinc-200">
                {t}
              </li>
            ))}
          </ul>
          {r.recent.length > 0 && (
            <details>
              <summary className="cursor-pointer text-[11px] text-zinc-400">Últimas execuções</summary>
              <table className="mt-1 w-full text-[11px] text-zinc-400">
                <tbody>
                  {r.recent.map((e) => (
                    <tr key={e.at} className="border-t border-line/50">
                      <td className="max-w-56 truncate py-1 pr-2 text-zinc-300" title={e.title}>
                        {e.title || '—'}
                      </td>
                      <td className="pr-2 tabular-nums" title="para começar">▶ {secs(e.startupMs)}</td>
                      <td className="pr-2 tabular-nums" title="total / na API">
                        {secs(e.totalMs)} / {secs(e.apiMs)}
                      </td>
                      <td className="pr-2 tabular-nums" title="esperando você">{e.waitMs > 1000 ? `⏸ ${secs(e.waitMs)}` : ''}</td>
                      <td className="tabular-nums" title="contexto inicial">{e.contextTokens ? `${Math.round(e.contextTokens / 1000)}k` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

/** Modo "Por perto": onde e como o alarme toca */
function NearbySection({ config, save }: { config: AppConfig; save: SaveFn }) {
  const n = config.general.nearby
  const [outs, setOuts] = useState<Array<{ id: string; label: string }>>([])
  useEffect(() => {
    void audioOutputs().then(setOuts)
  }, [])
  const set = (patch: Partial<typeof n>) => save({ general: { nearby: { ...n, ...patch } } })
  return (
    <Section
      icon={<BellRing size={15} />}
      title="Por perto (alarme alto)"
      help="Para quando você está jogando ou longe da tela: permissão, pergunta do Claude e fase parada/terminada tocam um alarme na saída que você escolher (ex: a caixinha do notebook), mesmo com o fone ligado, repetindo até você resolver."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Saída do alarme" hint="O jogo e o chat continuam onde estão; só o alarme vai para cá">
          <select
            className={inputCls}
            value={n.deviceId}
            data-testid="nearby-device"
            onChange={(e) => set({ deviceId: e.target.value, deviceLabel: outs.find((o) => o.id === e.target.value)?.label ?? '' })}
          >
            <option value="">Padrão do sistema</option>
            {outs
              .filter((o) => o.id !== 'default')
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
          </select>
        </Field>
        <Field label={`Volume do alarme: ${Math.round(n.volume * 100)}%`}>
          <div className="flex items-center gap-2">
            <input type="range" min={5} max={100} value={Math.round(n.volume * 100)} onChange={(e) => set({ volume: Number(e.target.value) / 100 })} className="flex-1 accent-violet-500" />
            <Button size="sm" onClick={() => void playAlarm(n)} data-testid="nearby-test">
              Testar
            </Button>
          </div>
        </Field>
        <Field label="Repetir enquanto ninguém resolve">
          <select className={inputCls} value={n.repeatSec} onChange={(e) => set({ repeatSec: Number(e.target.value) })}>
            {[30, 60, 120, 300].map((s) => (
              <option key={s} value={s}>
                a cada {s < 60 ? `${s}s` : `${s / 60} min`}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {outs.length <= 1 && <p className="text-[11px] text-zinc-500">Só achei a saída padrão. Com o fone conectado, abra de novo esta tela para aparecer a caixinha do notebook.</p>}
      <div className="space-y-1.5 text-xs text-zinc-300">
        {(
          [
            ['voice', 'Voz falando o que aconteceu (sai no fone, ex: “o Claude pediu permissão em MAS-7667”)'],
            ['telegram', 'Mandar também no Telegram (permissões com os botões Permitir/Negar)'],
            ['autoApprove', 'Liberar sozinho o que não é arriscado (push, apagar e reset continuam esperando você)']
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={n[k]} onChange={(e) => set({ [k]: e.target.checked })} />
            {label}
          </label>
        ))}
      </div>
    </Section>
  )
}
