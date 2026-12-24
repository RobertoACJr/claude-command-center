import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { cn } from '../lib/utils'

type Field = HTMLTextAreaElement | HTMLInputElement

/** Campo de texto onde dá para ditar (não senha, não número…) */
function isTextField(el: Element | null): el is Field {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled
  if (el instanceof HTMLInputElement) return ['text', 'search', ''].includes(el.type) && !el.readOnly && !el.disabled && !el.closest('[data-no-dictation]')
  return false
}

/** Áudio gravado → WAV 16 kHz mono (o formato que os transcritores locais querem) */
async function toWav16k(blob: Blob): Promise<ArrayBuffer> {
  const ctx = new AudioContext()
  const src = await ctx.decodeAudioData(await blob.arrayBuffer())
  await ctx.close()
  const rate = 16000
  const off = new OfflineAudioContext(1, Math.ceil(src.duration * rate), rate)
  const node = off.createBufferSource()
  node.buffer = src
  node.connect(off.destination)
  node.start()
  const pcm = (await off.startRendering()).getChannelData(0)
  const buf = new ArrayBuffer(44 + pcm.length * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true)
  return buf
}

/** Põe o texto onde está o cursor do campo (do jeito que o React percebe, como se fosse digitado) */
function insertAt(el: Field, text: string) {
  el.focus()
  const before = el.value.slice(0, el.selectionStart ?? el.value.length)
  const sep = before && !/\s$/.test(before) ? ' ' : ''
  if (!document.execCommand('insertText', false, sep + text)) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, el.value + sep + text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/**
 * Ditado em qualquer campo de texto do app: um microfone aparece no canto do campo com foco
 * (ou Ctrl+Shift+Espaço). Clica para falar, clica de novo para parar; o texto entra onde está o cursor.
 */
export function Dictation({ enabled }: { enabled: boolean }) {
  const [field, setField] = useState<Field | null>(null)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [state, setState] = useState<'idle' | 'rec' | 'busy'>('idle')
  const [secs, setSecs] = useState(0)
  const [err, setErr] = useState('')
  const rec = useRef<{ mr: MediaRecorder; chunks: Blob[]; stream: MediaStream; target: Field } | null>(null)

  // Acompanha o campo com foco (e a posição dele)
  useEffect(() => {
    if (!enabled) return
    const onFocus = () => {
      const el = document.activeElement
      if (isTextField(el)) {
        setField(el)
        setRect(el.getBoundingClientRect())
      } else if (state === 'idle') setField(null)
    }
    const onMove = () => field && setRect(field.getBoundingClientRect())
    document.addEventListener('focusin', onFocus)
    const onBlur = () => setTimeout(onFocus, 150)
    document.addEventListener('focusout', onBlur)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', onBlur)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [enabled, field, state])

  useEffect(() => {
    if (state !== 'rec') return
    setSecs(0)
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [state])

  const start = async (target: Field) => {
    setErr('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream)
      const chunks: Blob[] = []
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      mr.start()
      rec.current = { mr, chunks, stream, target }
      setState('rec')
    } catch (e) {
      setErr(`Sem acesso ao microfone: ${(e as Error).message}`)
    }
  }
  const stop = async () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    setState('busy')
    await new Promise<void>((res) => {
      r.mr.onstop = () => res()
      r.mr.stop()
    })
    r.stream.getTracks().forEach((t) => t.stop())
    try {
      const wav = await toWav16k(new Blob(r.chunks, { type: r.mr.mimeType }))
      const out = await window.api.transcribe(wav)
      if (out.ok && out.text) insertAt(r.target, out.text)
      else if (out.ok) setErr('Não entendi nada no áudio.')
      else setErr(out.message)
    } catch (e) {
      setErr(`Não deu para transcrever: ${(e as Error).message}`)
    }
    setState('idle')
  }
  const toggle = () => {
    if (state === 'rec') void stop()
    else if (state === 'idle' && field) void start(field)
  }

  // Atalho: Ctrl+Shift+Espaço liga/desliga no campo com foco
  useEffect(() => {
    if (!enabled) return
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'Space') {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  useEffect(() => {
    if (!err) return
    const t = setTimeout(() => setErr(''), 6000)
    return () => clearTimeout(t)
  }, [err])

  if (!enabled || (!field && state === 'idle' && !err) || !rect) return err ? <Toast text={err} /> : null
  const top = rect.bottom - 26
  const left = rect.right - 28
  return (
    <>
      {(field || state !== 'idle') && (
        <button
          type="button"
          data-testid="dictation-mic"
          // Não tira o foco do campo ao clicar
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggle}
          title={state === 'rec' ? 'Parar e transcrever (Ctrl+Shift+Espaço)' : state === 'busy' ? 'Transcrevendo…' : 'Ditar: falar em vez de digitar (Ctrl+Shift+Espaço)'}
          style={{ top, left, position: 'fixed' }}
          className={cn(
            'z-[90] flex h-6 cursor-pointer items-center gap-1 rounded-full border px-1.5 text-[10px] shadow-lg transition-opacity',
            state === 'rec' ? 'border-red-400/60 bg-red-500/20 text-red-200' : state === 'busy' ? 'border-line bg-card text-zinc-300' : 'border-line bg-card/90 text-zinc-500 opacity-60 hover:opacity-100 hover:text-zinc-200'
          )}
        >
          {state === 'rec' ? <Square size={10} /> : state === 'busy' ? <Loader2 size={11} className="animate-spin" /> : <Mic size={11} />}
          {state === 'rec' && <span className="tabular-nums">{secs}s</span>}
        </button>
      )}
      {err && <Toast text={err} />}
    </>
  )
}

function Toast({ text }: { text: string }) {
  return <div className="fixed bottom-4 left-1/2 z-[95] max-w-md -translate-x-1/2 rounded-lg border border-line bg-card px-3 py-2 text-xs text-zinc-200 shadow-2xl">{text}</div>
}
