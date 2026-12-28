import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Code2, Copy, ExternalLink, Eye, FileText, Loader2, PenLine, Save } from 'lucide-react'
import type { DemandDoc, OpResult } from '@shared/types'
import { Button, Modal } from '../ui'
import { cn } from '../../lib/utils'
import { Md } from './shared'

type Kind = 'md' | 'html' | 'json' | 'csv' | 'text'

export function docKind(name: string, text = ''): Kind {
  if (/\.(md|markdown)$/i.test(name)) return 'md'
  if (/\.html?$/i.test(name) || /^\s*<(!doctype|html)/i.test(text)) return 'html'
  if (/\.json$/i.test(name)) return 'json'
  if (/\.(csv|tsv)$/i.test(name)) return 'csv'
  return 'text'
}

/** Divide um CSV simples (aspas duplas e o separador mais comum na 1ª linha) */
function parseCsv(text: string): string[][] {
  const first = text.split('\n')[0] ?? ''
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === sep) row.push(cell), (cell = '')
    else if (c === '\n') row.push(cell), rows.push(row), (row = []), (cell = '')
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) row.push(cell), rows.push(row)
  return rows.slice(0, 2000)
}

/**
 * Visualizador dos documentos e artefatos anexados à demanda: Markdown formatado, HTML em prévia
 * (ou numa janela isolada, com os scripts rodando), JSON indentado, CSV em tabela. Dá para editar e copiar.
 */
export function DocViewer({ demandId, doc, onClose, onResult }: { demandId: string; doc: DemandDoc | null; onClose: () => void; onResult: (r: OpResult) => void }) {
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [mode, setMode] = useState<'view' | 'source' | 'edit'>('view')
  const [draft, setDraft] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!doc) return
    setText(null)
    setErr('')
    setMode('view')
    setCopied(false)
    void window.api.demandReadDoc(demandId, doc.id).then((r) => (r.ok ? setText(r.text ?? '') : setErr(r.message)))
  }, [demandId, doc])

  const kind = doc ? docKind(doc.name, text ?? '') : 'text'
  const pretty = useMemo(() => {
    if (kind !== 'json' || text === null) return text ?? ''
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return text
    }
  }, [kind, text])
  const csv = useMemo(() => (kind === 'csv' && text !== null ? parseCsv(text) : []), [kind, text])

  const tab = (id: typeof mode, label: string, icon: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === id}
      onClick={() => {
        if (id === 'edit') setDraft(text ?? '')
        setMode(id)
      }}
      className={cn('flex cursor-pointer items-center gap-1 px-2.5 py-1', mode === id ? 'bg-violet/20 text-white' : 'text-zinc-400 hover:text-white')}
    >
      {icon} {label}
    </button>
  )

  return (
    <Modal
      open={!!doc}
      onClose={onClose}
      title={doc?.name ?? ''}
      icon={<FileText size={16} />}
      width="max-w-5xl"
      maxKey="Visualizar documento"
      footer={
        <div className="flex items-center gap-2">
          {mode === 'edit' ? (
            <>
              <Button size="sm" onClick={() => setMode('view')}>
                Cancelar
              </Button>
              <Button
                size="sm"
                variant="primary"
                data-testid="doc-save"
                onClick={async () => {
                  if (!doc) return
                  const r = await window.api.demandWriteDoc(demandId, doc.id, draft)
                  onResult(r)
                  if (r.ok) {
                    setText(draft)
                    setMode('view')
                  }
                }}
              >
                <Save size={12} /> Salvar
              </Button>
            </>
          ) : (
            <>
              {kind === 'html' && doc && (
                <Button size="sm" title="Abre numa janela à parte, com os scripts rodando (isolada do app)" data-testid="doc-open-window" onClick={async () => onResult(await window.api.demandOpenDoc(demandId, doc.id))}>
                  <ExternalLink size={12} /> Abrir em janela
                </Button>
              )}
              <Button
                size="sm"
                disabled={text === null}
                onClick={async () => {
                  await navigator.clipboard.writeText(text ?? '')
                  setCopied(true)
                }}
              >
                <Copy size={12} /> {copied ? 'Copiado' : 'Copiar'}
              </Button>
              <Button size="sm" variant="primary" onClick={onClose}>
                Fechar
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="mb-3 inline-flex overflow-hidden rounded-lg border border-line text-xs" role="tablist">
        {tab('view', kind === 'html' ? 'Prévia' : 'Ver', <Eye size={12} />)}
        {kind !== 'text' && tab('source', 'Código', <Code2 size={12} />)}
        {tab('edit', 'Editar', <PenLine size={12} />)}
      </div>
      {err ? (
        <p className="text-xs text-rose-300">{err}</p>
      ) : text === null ? (
        <Loader2 size={16} className="animate-spin text-zinc-500" />
      ) : mode === 'edit' ? (
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          className="h-[60vh] w-full resize-y rounded-lg border border-line bg-bg p-3 font-mono text-xs text-zinc-200 outline-none focus:border-violet/60"
        />
      ) : mode === 'source' || kind === 'text' ? (
        <pre className="selectable max-h-[65vh] overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-300">{pretty}</pre>
      ) : kind === 'md' ? (
        <div className="max-h-[65vh] overflow-auto rounded-lg border border-line bg-bg/60 p-4">
          <Md text={text} />
        </div>
      ) : kind === 'html' ? (
        <>
          {/* Prévia sem scripts (segura); artefato interativo: "Abrir em janela" */}
          <iframe title={doc?.name} sandbox="" srcDoc={text} className="h-[65vh] w-full rounded-lg border border-line bg-white" data-testid="doc-preview" />
          {/<script/i.test(text) && <p className="mt-1.5 text-[11px] text-zinc-500">Este artefato tem scripts: na prévia eles não rodam. Para ver funcionando, use “Abrir em janela”.</p>}
        </>
      ) : kind === 'json' ? (
        <pre className="selectable max-h-[65vh] overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-[11px] text-zinc-300">{pretty}</pre>
      ) : (
        <div className="max-h-[65vh] overflow-auto rounded-lg border border-line">
          <table className="w-full text-[11px]">
            <tbody>
              {csv.map((r, i) => (
                <tr key={i} className={i === 0 ? 'sticky top-0 bg-card-2 font-semibold text-zinc-200' : 'border-t border-line/60 text-zinc-300'}>
                  {r.map((c, j) => (
                    <td key={j} className="px-2 py-1 whitespace-nowrap">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
