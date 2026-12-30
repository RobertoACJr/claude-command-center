import { useEffect, useState } from 'react'
import { Button } from './ui'

interface Ask {
  title: string
  placeholder?: string
  initial?: string
  confirmLabel?: string
  /** Opção extra (caixinha) */
  check?: { label: string; initial: boolean }
}
type Answer = { text: string; checked: boolean } | null

let open: ((a: Ask, done: (r: Answer) => void) => void) | null = null

/** Pergunta um texto curto. O Electron não tem window.prompt (ele não abre nada), então é uma janela do app. null = cancelou */
export function askText(a: Ask): Promise<Answer> {
  return new Promise((res) => (open ? open(a, res) : res(null)))
}

/** Fica montado uma vez no App; mostra a pergunta por cima de qualquer janela */
export function AskTextHost() {
  const [cur, setCur] = useState<{ a: Ask; done: (r: Answer) => void } | null>(null)
  const [text, setText] = useState('')
  const [checked, setChecked] = useState(false)
  useEffect(() => {
    open = (a, done) => {
      setText(a.initial ?? '')
      setChecked(a.check?.initial ?? false)
      setCur({ a, done })
    }
    return () => {
      open = null
    }
  }, [])
  const finish = (r: Answer) => {
    cur?.done(r)
    setCur(null)
  }
  // Esc fecha só a pergunta (não a janela de trás)
  useEffect(() => {
    if (!cur) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      finish(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  if (!cur) return null
  const { a } = cur
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-6" onMouseDown={(e) => e.target === e.currentTarget && finish(null)}>
      <form
        role="dialog"
        aria-label={a.title}
        data-testid="ask-text"
        className="animate-modal w-full max-w-md space-y-3 rounded-2xl border border-line bg-card p-5 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault()
          finish({ text: text.trim(), checked })
        }}
      >
        <div className="text-sm font-semibold text-zinc-100">{a.title}</div>
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={a.placeholder}
          data-testid="ask-text-input"
          className="h-9 w-full rounded-lg border border-line bg-bg px-3 text-xs text-zinc-200 outline-none focus:border-violet/60"
        />
        {a.check && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> {a.check.label}
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => finish(null)}>
            Cancelar
          </Button>
          <Button type="submit" size="sm" variant="primary" data-testid="ask-text-ok">
            {a.confirmLabel ?? 'OK'}
          </Button>
        </div>
      </form>
    </div>
  )
}
