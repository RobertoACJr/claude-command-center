import { useEffect, useState } from 'react'
import { Columns3, Command, Eye, EyeOff, History, ListTodo, Loader2, Settings, TerminalSquare, RefreshCw } from 'lucide-react'
import type { CostGuard, NotificationTarget, PresenceStatus, WatcherState } from '@shared/types'
import { NotificationBell } from './NotificationBell'
import { HelixLogo } from './HelixLogo'
import { WorkTimer } from './Worklog'
import { LimitsPill } from './LimitsPill'
import { cn } from '../lib/utils'

export function Header({
  status,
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
  const [hover, setHover] = useState(false)
  const vigia = watcherEnabled && (watcher.phase === 'idle' || watcher.phase === 'checking')
  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-line bg-bg/80 px-5">
      {/* Mouse em cima do logo ou do nome: a hélice gira e um brilho passa pelo nome */}
      <div className="group flex cursor-default items-center gap-3" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        <HelixLogo size={36} tone={!on ? 'away' : vigia ? 'vigia' : 'online'} spin={busy} hover={hover} />
        <div className="leading-tight">
          <div className="helix-name text-[15px] font-semibold tracking-tight">Hélice</div>
          <div className={cn('text-[11px]', vigia && on ? 'text-purple' : 'text-zinc-500')}>{vigia && on ? 'vigia de plantão' : 'central de comando'}</div>
        </div>
      </div>

      <div className="flex items-center gap-4">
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

        <button
          type="button"
          role="switch"
          aria-checked={on}
          onClick={onToggle}
          title={on ? 'Ir para o modo Ausente' : 'Voltar ao PC (Online)'}
          className="relative flex h-9 w-[204px] cursor-pointer items-center rounded-lg border border-violet/60 bg-violet/10 p-[3px] transition-all glow-violet"
        >
          <span
            className={cn(
              'absolute top-[3px] h-[28px] w-[98px] rounded-md bg-gradient-to-b from-purple to-violet transition-all duration-300',
              on ? 'left-[3px]' : 'left-[101px]'
            )}
          />
          <span
            className={cn(
              'relative z-10 flex w-[98px] items-center justify-center gap-1.5 text-xs font-semibold',
              on ? 'text-white' : 'text-zinc-500'
            )}
          >
            <span className={cn('h-2 w-2 rounded-full', on ? 'bg-white' : 'bg-zinc-600')} />
            Online
          </span>
          <span
            className={cn(
              'relative z-10 flex w-[98px] items-center justify-center gap-1.5 text-xs font-semibold',
              on ? 'text-zinc-500' : 'text-white'
            )}
          >
            <span className={cn('h-2 w-2 rounded-full', on ? 'bg-zinc-600' : 'animate-pulse bg-white')} />
            Ausente
          </span>
        </button>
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
      cls: 'border-violet-300/50 bg-violet-300/15 text-violet-200',
      icon: <Eye size={14} />,
      label: mmss ? `Vigia · ${mmss}` : 'Vigia'
    },
    checking: {
      cls: 'border-violet/50 bg-violet/10 text-purple',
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
        'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors hover:brightness-125',
        look.cls
      )}
    >
      {look.icon}
      {look.label}
      {state.phase !== 'off' && state.phase !== 'blocked' && !enabled && <span className="text-[10px] opacity-70">auto</span>}
    </button>
  )
}
