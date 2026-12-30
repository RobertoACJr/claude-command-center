import { useEffect, useMemo, useRef, useState } from 'react'
import { BellOff, BellRing, Check, Laptop, MessageCircleQuestion, ShieldAlert, Sun, TriangleAlert, Volume2 } from 'lucide-react'
import type { ApprovalRequest, Demand, NearbyConfig } from '@shared/types'
import { pendingQuestions } from '@shared/questions'
import { Button } from './ui'
import { cn } from '../lib/utils'

type Alert = { id: string; kind: 'permissao' | 'pergunta' | 'plano'; text: string; demandId?: string; at: number }

/**
 * Toca o alarme na saída de áudio escolhida (ex: a caixinha do notebook), sem mexer na saída do sistema:
 * o jogo e o chat continuam no fone. Três notas subindo, duas vezes.
 */
export async function playAlarm(cfg: Pick<NearbyConfig, 'deviceId' | 'volume'>): Promise<void> {
  const ctx = new AudioContext()
  try {
    const sink = (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId
    if (cfg.deviceId && sink) await sink.call(ctx, cfg.deviceId).catch(() => {})
    const master = ctx.createGain()
    master.gain.value = cfg.volume
    master.connect(ctx.destination)
    const t0 = ctx.currentTime + 0.05
    const notes = [880, 1108.73, 1318.51]
    for (let rep = 0; rep < 2; rep++)
      notes.forEach((f, i) => {
        const at = t0 + rep * 0.75 + i * 0.16
        const o = ctx.createOscillator()
        const g = ctx.createGain()
        o.type = 'triangle'
        o.frequency.value = f
        g.gain.setValueAtTime(0, at)
        g.gain.linearRampToValueAtTime(1, at + 0.015)
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.3)
        o.connect(g).connect(master)
        o.start(at)
        o.stop(at + 0.32)
      })
    await new Promise((r) => setTimeout(r, 1800))
  } finally {
    void ctx.close()
  }
}

/** Fala o que aconteceu (sai na saída padrão: o fone) */
function say(text: string) {
  try {
    if (!('speechSynthesis' in window)) return
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'pt-BR'
    const v = speechSynthesis.getVoices().find((x) => /^pt/i.test(x.lang))
    if (v) u.voice = v
    speechSynthesis.cancel()
    speechSynthesis.speak(u)
  } catch {
    /* sem voz no sistema */
  }
}

/** Saídas de áudio do PC (para escolher onde o alarme toca) */
export async function audioOutputs(): Promise<Array<{ id: string; label: string }>> {
  try {
    let list = await navigator.mediaDevices.enumerateDevices()
    // Sem nomes (o sistema só mostra depois de liberar o áudio uma vez): pede e solta na hora
    if (list.some((d) => d.kind === 'audiooutput' && !d.label)) {
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: true })
        st.getTracks().forEach((t) => t.stop())
        list = await navigator.mediaDevices.enumerateDevices()
      } catch {
        /* sem microfone: fica sem os nomes */
      }
    }
    return list.filter((d) => d.kind === 'audiooutput').map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === 'default' ? 'Padrão do sistema' : `Saída ${i + 1}`) }))
  } catch {
    return []
  }
}

/**
 * Modo Por perto: faixa magenta com o que está esperando você; alarme na saída escolhida (repete até resolver),
 * voz no fone. Permissões e perguntas saem sozinhas da lista quando você responde (no app ou no Telegram).
 */
export function NearbyMode({
  since,
  cfg,
  approvals,
  demands,
  onOpenDemand,
  onBack
}: {
  since: number
  cfg: NearbyConfig
  approvals: ApprovalRequest[]
  demands: Demand[]
  onOpenDemand: (id: string) => void
  onBack: () => void
}) {
  const [events, setEvents] = useState<Alert[]>([])
  const [snoozeUntil, setSnoozeUntil] = useState(0)
  const [, tick] = useState(0)
  useEffect(() => window.api.onNearbyEvent((e) => setEvents((x) => [...x, { id: e.id, kind: 'plano' as const, text: e.text, demandId: e.demandId, at: Date.now() }].slice(-10))), [])

  const alerts: Alert[] = useMemo(() => {
    const a: Alert[] = approvals.map((r) => ({ id: `ap:${r.id}`, kind: 'permissao', text: `${r.scopeName}: ${r.toolName} ${r.summary}`.slice(0, 140), at: r.createdAt }))
    for (const d of demands) {
      const last = d.devLog?.at(-1)
      if (last && last.at >= since && pendingQuestions(d).length) a.push({ id: `q:${d.id}:${last.at}`, kind: 'pergunta', text: `${d.key}: ${pendingQuestions(d)[0]}`, demandId: d.id, at: last.at })
    }
    return [...a, ...events]
  }, [approvals, demands, events, since])

  // Alarme: toca quando aparece algo novo e repete enquanto houver pendência (menos durante o "silenciar")
  const heard = useRef(new Set<string>())
  const lastRing = useRef(0)
  useEffect(() => {
    const ring = (fresh: Alert[]) => {
      if (Date.now() < snoozeUntil) return
      lastRing.current = Date.now()
      void playAlarm(cfg)
      if (cfg.voice) {
        const f = fresh[0] ?? alerts[0]
        if (f) say(f.kind === 'permissao' ? `O Claude pediu permissão. ${f.text.split(':')[0]}` : f.kind === 'pergunta' ? `O Claude fez uma pergunta em ${f.text.split(':')[0]}` : f.text.split('.')[0])
      }
    }
    const fresh = alerts.filter((x) => !heard.current.has(x.id))
    fresh.forEach((x) => heard.current.add(x.id))
    if (fresh.length) ring(fresh)
    if (!alerts.length) return
    const t = setInterval(() => {
      if (Date.now() - lastRing.current >= cfg.repeatSec * 1000 - 500) ring([])
      tick((n) => n + 1)
    }, 5000)
    return () => clearInterval(t)
  }, [alerts, cfg, snoozeUntil])

  const snoozed = Date.now() < snoozeUntil
  const icon = (k: Alert['kind']) => (k === 'permissao' ? <ShieldAlert size={12} /> : k === 'pergunta' ? <MessageCircleQuestion size={12} /> : <TriangleAlert size={12} />)
  return (
    <div
      className={cn('shrink-0 border-b border-violet/50 px-5 py-2 text-xs', alerts.length && !snoozed ? 'animate-[nearby-pulse_2.4s_ease-in-out_infinite]' : 'bg-violet/10')}
      data-testid="nearby-banner"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-zinc-300">
          <BellRing size={14} className={cn('shrink-0 text-purple', alerts.length > 0 && 'animate-[wiggle_1.8s_ease-in-out_infinite]')} />
          <b className="shrink-0 text-purple">Por perto</b>
          <span className="truncate text-zinc-400">
            desde {new Date(since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · alarme na{' '}
            <span className="inline-flex items-center gap-1 text-zinc-300">
              <Laptop size={11} /> {cfg.deviceLabel || 'saída padrão'}
            </span>
            {cfg.voice ? ' · voz no fone' : ''}
            {cfg.autoApprove ? ' · liberando o que não é arriscado' : ''}
            {cfg.telegram ? ' · também no Telegram' : ''}
          </span>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <Button size="sm" variant="ghost" title="Tocar o alarme agora" onClick={() => void playAlarm(cfg)}>
            <Volume2 size={12} /> Testar
          </Button>
          {alerts.length > 0 && (
            <Button size="sm" onClick={() => setSnoozeUntil(snoozed ? 0 : Date.now() + 10 * 60_000)} data-testid="nearby-snooze">
              <BellOff size={12} /> {snoozed ? 'Voltar a tocar' : 'Silenciar 10 min'}
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={onBack}>
            <Sun size={12} /> Voltei
          </Button>
        </div>
      </div>
      {alerts.length > 0 && (
        <ul className="mt-1.5 space-y-1" data-testid="nearby-alerts">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-center gap-2 rounded-md border border-violet/40 bg-card/70 px-2 py-1">
              <span className="text-purple">{icon(a.kind)}</span>
              <span className="min-w-0 flex-1 truncate text-zinc-100" title={a.text}>
                {a.text}
              </span>
              <span className="shrink-0 text-[10px] text-zinc-500">{new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              {a.demandId && (
                <button type="button" className="shrink-0 cursor-pointer text-purple hover:underline" onClick={() => onOpenDemand(a.demandId!)}>
                  abrir
                </button>
              )}
              {a.kind === 'plano' && (
                <button type="button" title="Visto" className="shrink-0 cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => setEvents((x) => x.filter((y) => y.id !== a.id))}>
                  <Check size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
