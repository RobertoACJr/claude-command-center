import { useEffect, useState } from 'react'
import { Check, Copy, MessageSquareText, RefreshCw } from 'lucide-react'
import { Button, Modal } from './ui'

/** Resumo para a daily: ontem / hoje / impedimentos, montado das demandas, fila e histórico */
export function DailyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const [kind, setKind] = useState<'daily' | 'fim'>(() => (new Date().getHours() >= 16 ? 'fim' : 'daily'))
  const load = (k = kind) => (k === 'fim' ? window.api.dayEnd() : window.api.daily()).then(setText)
  useEffect(() => {
    if (open) {
      setCopied(false)
      load()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  return (
    <Modal open={open} onClose={onClose} title="Resumos do dia" icon={<MessageSquareText size={16} />} width="max-w-2xl">
      <div className="flex items-center gap-3">
        <div className="inline-flex overflow-hidden rounded-lg border border-line text-xs" role="tablist">
          {(
            [
              ['daily', 'Para a daily (ontem)'],
              ['fim', 'Fim do dia (hoje)']
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              data-testid={`daily-kind-${k}`}
              onClick={() => {
                setKind(k)
                setCopied(false)
                void load(k)
              }}
              className={k === kind ? 'cursor-pointer bg-violet/20 px-2.5 py-1 text-white' : 'cursor-pointer px-2.5 py-1 text-zinc-400 hover:text-white'}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">
          {kind === 'daily'
            ? 'Do último dia útil e das demandas abertas. No Telegram: /daily.'
            : 'O que andou hoje, o que espera você e o que espera outros. Vai sozinho no Telegram no horário configurado.'}
        </p>
      </div>
      <textarea
        data-testid="daily-text"
        rows={16}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs text-zinc-200 outline-none focus:border-violet/60"
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" onClick={() => load()}>
          <RefreshCw size={12} /> Gerar de novo
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={async () => {
            await window.api.copyText(text)
            setCopied(true)
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
    </Modal>
  )
}
