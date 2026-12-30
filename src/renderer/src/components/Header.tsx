import { useEffect, useState } from 'react'
import { BellRing, Columns3, Command, Eye, EyeOff, History, ListTodo, Loader2, Settings, TerminalSquare, RefreshCw } from 'lucide-react'
import type { CostGuard, NotificationTarget, PresenceStatus, WatcherState } from '@shared/types'
import { NotificationBell } from './NotificationBell'
import { HelixLogo } from './HelixLogo'
import { WorkTimer } from './Worklog'
import { LimitsPill } from './LimitsPill'
import { cn } from '../lib/utils'

export function Header({
  status,
  nearby,
  onNearby,
  onToggle,
  watcher,
  watcherEnabled,
  onToggleWatcher,
  onOpenSettings,
  onGo,
  onOpenHistory,
  onOpenPalette,
  onOpenQueue,
  onOpenCosts,
  onOpenBoard,
  busy,
  queueCount,
  queueRunning,
  costGuard
}: {
  onOpenQueue: () => void
  onOpenCosts: () => void
  onOpenBoard: () => void
  /** Fila ou Vigia trabalhando: a hélice gira */
  busy: boolean
  queueCount: number
  queueRunning: boolean
  costGuard: CostGuard | null
  status: PresenceStatus
  /** Online, mas longe da tela (alarme alto) */
  nearby: boolean
  onNearby: (on: boolean) => void
  onToggle: () => void
  watcher: WatcherState
  watcherEnabled: boolean
  onToggleWatcher: () => void
  onOpenSettings: () => void
  onGo: (t: NotificationTarget) => void
  onOpenHistory: () => void
  onOpenPalette: () => void
}) {
  const on = status === 'on'
  const mode = !on ? 'ausente' : nearby ? 'perto' : 'online'
  const [hover, setHover] = useState(false)
  const vigia = watcherEnabled && (watcher.phase === 'idle' || watcher.phase === 'checking')
  return (
    <header className="helix-line relative flex h-16 shrink-0 items-center justify-between border-b border-line bg-bg/80 px-5">
      {/* Mouse em cima do logo ou do nome: a hélice gira e um brilho passa pelo nome */}
      <div className="group flex shrink-0 cursor-default items-center gap-3 pr-4 whitespace-nowrap" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        <HelixLogo size={36} tone={!on ? 'away' : nearby ? 'perto' : 'online'} watch={vigia} spin={busy} hover={hover} />
        <div className="leading-tight">
          <div className="helix-name text-[15px] font-semibold tracking-tight">Hélice</div>
          <div className={cn('hidden text-[11px] xl:block', vigia && on ? 'text-[#f2b53a]' : 'text-zinc-500')}>{vigia && on ? 'vigia de plantão' : 'central de comando'}</div>
        </div>
      </div>

      <div className="flex items-center gap-2 2xl:gap-4">
        <button
          type="button"
          data-testid="palette-button"
          onClick={onOpenPalette}
          title="Paleta de comandos: rodar scripts, executar projetos, ligar Remote… (Ctrl+K)"
          className="hidden h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-3 text-xs whitespace-nowrap text-zinc-500 transition-colors hover:border-violet/60 hover:text-white md:inline-flex"
        >
          <Command size={13} /> <span className="hidden xl:inline">Comandos</span>{' '}
          <kbd className="hidden rounded border border-line px-1 text-[10px] whitespace-nowrap xl:inline">Ctrl K</kbd>
        </button>
        <WorkTimer />
        <LimitsPill />
        <div className="flex items-center">
          <WatcherPill state={watcher} enabled={watcherEnabled} onClick={onToggleWatcher} />
          {/* Olhar o chat uma vez sem ligar o Vigia */}
          {watcher.phase === 'off' && (
            <button
              type="button"
              data-testid="watcher-check-once"
              title="Verificar o Google Chat agora, uma vez (não liga o Vigia)"
              onClick={() => void window.api.watcherRunNow()}
              className="ml-1 hidden h-9 w-8 cursor-pointer xl:inline-flex items-center justify-center rounded-lg border border-line bg-card text-zinc-500 transition-colors hover:text-zinc-200"
            >
              <RefreshCw size={13} />
            </button>
          )}
        </div>
        <button
          type="button"
          data-testid="costs-button"
          onClick={onOpenCosts}
          title={costGuard?.over ? 'Limite diário de gastos atingido: automações pausadas' : 'Gastos com IA hoje'}
          className={cn(
            'hidden h-9 cursor-pointer items-center rounded-lg border px-2.5 text-xs whitespace-nowrap tabular-nums transition-colors md:inline-flex',
            costGuard?.over && !costGuard.overridden
              ? 'border-red-500/50 bg-red-500/10 text-red-300'
              : 'border-line bg-card text-zinc-400 hover:border-violet/60 hover:text-white'
          )}
        >
          US$ {(costGuard?.todayUsd ?? 0).toFixed(2)}
        </button>
        <button
          type="button"
          data-testid="queue-button"
          onClick={onOpenQueue}
          title="Fila de tarefas do Claude"
          className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-400 transition-colors hover:border-violet/60 hover:text-white"
        >
          {queueRunning ? <Loader2 size={16} className="animate-spin text-purple" /> : <ListTodo size={16} />}
          {queueCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-violet px-1 text-[10px] font-bold text-white">
              {queueCount}
            </span>
          )}
        </button>
        <button
          type="button"
          data-testid="board-button"
          onClick={onOpenBoard}
          title="Quadro de demandas"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-400 transition-colors hover:border-violet/60 hover:text-white"
        >
          <Columns3 size={16} />
        </button>
        <button
          type="button"
          data-testid="history-button"
          onClick={onOpenHistory}
          title="Histórico de execuções"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-400 transition-colors hover:border-violet/60 hover:text-white"
        >
          <History size={16} />
        </button>
        <NotificationBell onGo={onGo} />
        <button
          type="button"
          onClick={onOpenSettings}
          title="Configurações & Integrações"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-400 transition-colors hover:border-violet/60 hover:text-white"
        >
          <Settings size={16} />
        </button>

        {/* Online · Por perto · Ausente */}
        <div role="radiogroup" aria-label="Presença" className="relative flex h-9 w-[204px] items-center 2xl:w-[300px] rounded-lg border border-violet/60 bg-violet/10 p-[3px] transition-all glow-violet" data-testid="presence-switch">
          <span
            className={cn(
              'absolute top-[3px] h-[28px] w-[66px] rounded-md bg-gradient-to-b from-purple to-violet transition-all duration-300 2xl:w-[98px]',
              mode === 'online' ? 'left-[3px]' : mode === 'perto' ? 'left-[69px] 2xl:left-[101px]' : 'left-[135px] 2xl:left-[199px]'
            )}
          />
          {(
            [
              ['online', 'Online', 'No PC: avisos normais', () => (mode === 'ausente' ? onToggle() : mode === 'perto' && onNearby(false))],
              ['perto', 'Por perto', 'Longe da tela (jogando, café): alarme alto na saída que você escolher, repetindo até você resolver', () => mode !== 'perto' && onNearby(true)],
              ['ausente', 'Ausente', 'Fora: piloto automático, avisos no Telegram', () => mode !== 'ausente' && onToggle()]
            ] as const
          ).map(([id, label, tip, go]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              title={tip}
              data-testid={`presence-${id}`}
              onClick={go}
              className={cn('relative z-10 flex w-[66px] cursor-pointer items-center justify-center gap-1 text-[11px] font-semibold whitespace-nowrap 2xl:w-[98px] 2xl:gap-1.5 2xl:text-xs', mode === id ? 'text-white' : 'text-zinc-500 hover:text-zinc-300')}
            >
              {id === 'perto' ? (
                <BellRing size={12} className={cn('hidden 2xl:block', mode === id && 'animate-[wiggle_1.8s_ease-in-out_infinite]')} />
              ) : (
                <span className={cn('hidden h-2 w-2 rounded-full 2xl:block', mode === id ? (id === 'ausente' ? 'animate-pulse bg-white' : 'bg-white') : 'bg-zinc-600')} />
              )}
              {label}
            </button>
          ))}
        </div>
      </div>
    </header>
  )
}

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

function WatcherPill({ state, enabled, onClick }: { state: WatcherState; enabled: boolean; onClick: () => void }) {
  const now = useNow(state.phase === 'idle' && !!state.nextAt)
  const left = state.nextAt ? Math.max(0, Math.round((state.nextAt - now) / 1000)) : null
  const mmss = left !== null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''

  const look = {
    off: { cls: 'border-line bg-card text-zinc-500', icon: <EyeOff size={14} />, label: 'Vigia' },
    idle: {
      cls: 'border-[#f2b53a]/50 bg-[#f2b53a]/10 text-[#f8d48a]',
      icon: <Eye size={14} />,
      label: mmss ? `Vigia · ${mmss}` : 'Vigia'
    },
    checking: {
      cls: 'border-[#f2b53a]/50 bg-[#f2b53a]/10 text-[#f8d48a]',
      icon: <Loader2 size={14} className="animate-spin" />,
      label: 'Verificando…'
    },
    // Falta configurar: aparência de desligado, com um alerta discreto
    blocked: { cls: 'border-line bg-card text-zinc-500', icon: <EyeOff size={14} />, label: 'Vigia ⚠' }
  }[state.phase]

  const title =
    (state.phase === 'blocked'
      ? `Vigia indisponível: ${state.reason}\nClique para abrir o guia de configuração (e desligar).`
      : `Monitorar Google Chat: ${enabled ? 'ligado' : 'desligado'} (clique para ligar/desligar, mesmo Online)\n${state.reason}\nAvisos: sino do app, notificação do sistema, faixa de pedidos e Telegram (se configurado).`) +
    (state.lastResult ? `\nÚltimo: ${state.lastResult}` : '')

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors hover:brightness-125',
        look.cls
      )}
    >
      {look.icon}
      {look.label}
      {state.phase !== 'off' && state.phase !== 'blocked' && !enabled && <span className="text-[10px] opacity-70">auto</span>}
    </button>
  )
}
