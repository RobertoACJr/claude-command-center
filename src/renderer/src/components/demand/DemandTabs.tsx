import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { Tab } from './shared'

export interface DemandTabItem {
  id: Tab
  label: string
  /** Nome completo (dica ao passar o mouse) */
  title: string
  icon: ReactNode
  group: 'inicio' | 'planejar' | 'fazer' | 'apoio'
  /** Número pequeno ao lado (contagem, progresso) */
  badge?: string
  /** running: a IA está trabalhando nesta aba; alert: tem algo pedindo atenção; done: etapa pronta */
  state?: 'running' | 'alert' | 'done'
}

const GROUP: Record<DemandTabItem['group'], string> = { inicio: '', planejar: 'Planejar', fazer: 'Fazer', apoio: 'Apoio' }

/**
 * Abas da demanda agrupadas pelo fluxo (Planejar → Fazer → Apoio), com ícone, contagem e o estado de
 * cada etapa (pronta, rodando, pedindo atenção). Fica presa no topo ao rolar.
 * Atalhos: Alt+←/→ troca de aba; Alt+1…9 vai direto.
 */
export function DemandTabs({ tabs, tab, setTab }: { tabs: DemandTabItem[]; tab: Tab; setTab: (t: Tab) => void }) {
  const bar = useRef<HTMLDivElement>(null)
  // Explicações das caixas (textos de ajuda): escondidas por padrão para deixar a tela limpa
  const [hints, setHints] = useState(() => {
    try {
      return localStorage.getItem('helice.hints') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    document.body.classList.toggle('hints-on', hints)
    try {
      localStorage.setItem('helice.hints', hints ? '1' : '0')
    } catch {
      /* só nesta sessão */
    }
  }, [hints])
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      const i = tabs.findIndex((t) => t.id === tab)
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
        setTab(tabs[n].id)
      } else if (/^[1-9]$/.test(e.key) && tabs[Number(e.key) - 1]) {
        e.preventDefault()
        setTab(tabs[Number(e.key) - 1].id)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [tabs, tab, setTab])
  // Aba ativa sempre visível quando a barra rola na horizontal
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])

  // Altura da barra de abas: as barras de ação fixas (ex: do plano) grudam logo abaixo dela
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--demand-tabs-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={root} className="sticky -top-4 z-10 -mx-5 border-b border-line bg-card/95 px-5 pt-1 backdrop-blur" data-testid="demand-tabs">
      <div ref={bar} className="no-scrollbar flex items-end gap-0.5 overflow-x-auto">
        {tabs.map((t, i) => {
          const first = i === 0 || tabs[i - 1].group !== t.group
          const active = t.id === tab
          return (
            <div key={t.id} className="flex shrink-0 items-end">
              {first && i > 0 && <span className="mx-1.5 mb-2.5 h-4 w-px bg-line" aria-hidden />}
              <div className="flex flex-col">
                <span className={cn('h-3.5 px-2 text-[9px] tracking-wider text-zinc-600 uppercase', !(first && GROUP[t.group]) && 'invisible')}>
                  {GROUP[t.group] || '·'}
                </span>
                <button
                  type="button"
                  data-testid={`demand-tab-${t.id}`}
                  data-active={active}
                  title={`${t.title}${i < 9 ? ` (Alt+${i + 1})` : ''}`}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'relative mb-1.5 flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors',
                    active ? 'bg-violet/[0.10] text-zinc-100' : 'text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200'
                  )}
                >
                  <span className={cn('shrink-0', active ? 'text-purple' : t.state === 'alert' ? 'text-amber-200/80' : '')}>{t.icon}</span>
                  {t.label}
                  {t.badge && (
                    <span className={cn('rounded-full px-1.5 text-[10px] tabular-nums', t.state === 'alert' ? 'bg-amber-400/15 text-amber-200' : 'bg-white/[0.06] text-zinc-400')}>
                      {t.badge}
                    </span>
                  )}
                  {t.state === 'running' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet" aria-label="rodando" />}
                  {t.state === 'done' && !active && <span className="h-1 w-1 rounded-full bg-zinc-500" aria-label="pronta" />}
                  {active && <span className="absolute inset-x-2 -bottom-[7px] h-0.5 rounded-full bg-violet" />}
                </button>
              </div>
            </div>
          )
        })}
        <button
          type="button"
          data-testid="demand-hints"
          title={hints ? 'Esconder as explicações das caixas' : 'Mostrar as explicações das caixas (o que cada coisa faz)'}
          onClick={() => setHints(!hints)}
          className={cn('mb-2.5 ml-auto shrink-0 cursor-pointer rounded-md p-1', hints ? 'text-purple' : 'text-zinc-600 hover:text-zinc-300')}
        >
          <CircleHelp size={14} />
        </button>
      </div>
    </div>
  )
}
