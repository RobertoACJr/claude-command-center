import { useState } from 'react'
import { Paperclip, PlugZap, Check, ChevronDown, ChevronRight, Copy, FileCode2, Loader2, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import type { ApiContract, ApiEndpoint, Demand, Project } from '@shared/types'
import type { Tab } from './shared'
import { EP_STATUS, METHODS, contractChanges, contractMarkdown, contractOpenApi, mockOf, newEndpointId } from '@shared/contract'
import { Button } from '../ui'
import { cn } from '../../lib/utils'
import { AI_LABEL, FullText, areaCls, inputCls } from './shared'
import type { DemandTabProps } from './tabProps'
import { RelatedBranchesBox } from './RelatedBranches'
import { MsgImages } from './boxes'

const STATUS_CLS: Record<ApiEndpoint['status'], string> = {
  existe: 'border-line text-zinc-400',
  mudar: 'border-violet/40 text-purple',
  criar: 'border-rose-400/40 text-rose-300',
  duvida: 'border-sky-400/30 text-sky-300'
}

const METHOD_CLS: Record<ApiEndpoint['method'], string> = {
  GET: 'text-sky-300',
  POST: 'text-purple',
  PUT: 'text-pink-300',
  PATCH: 'text-pink-300',
  DELETE: 'text-rose-300'
}

/**
 * Contrato de API da demanda: o que o front chama, envia e espera do back. A IA monta conferindo o back
 * relacionado (na branch do card); você ajusta, marca o que foi combinado e manda para o back.
 */
export function ContractTab({
  d,
  change,
  act,
  working,
  busy,
  setResult,
  siblings = [],
  projects = [],
  goTab
}: Pick<DemandTabProps, 'd' | 'change' | 'act' | 'working' | 'busy' | 'setResult'> & { siblings?: Demand[]; projects?: Project[]; goTab?: (t: Tab) => void }) {
  const c: ApiContract = d.contract ?? { endpoints: [], notes: '', updatedAt: 0, generatedAt: 0 }
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const set = (next: Partial<ApiContract>) => change({ contract: { ...c, ...next, updatedAt: Date.now() } })
  const setEp = (id: string, patch: Partial<ApiEndpoint>) => set({ endpoints: c.endpoints.map((e) => (e.id === id ? { ...e, ...patch } : e)) })
  const copy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text)
    setResult({ ok: true, message: `${what} copiado.` })
  }
  const generating = busy?.what === 'contract'
  const note = d.contractContext ?? ''
  const [imgs, setImgs] = useState<string[]>([])
  const addFiles = async (files: File[]) => {
    for (const f of files.slice(0, 8)) {
      if (!f.type.startsWith('image/')) {
        setResult(await window.api.demandAddDoc(d.id, f.name, await f.text()))
        continue
      }
      const url = await new Promise<string>((res) => {
        const r = new FileReader()
        r.onload = () => res(String(r.result))
        r.readAsDataURL(f)
      })
      const r = await window.api.demandMsgImage(d.id, url)
      if (r.ok && r.file) setImgs((x) => [...x, r.file!].slice(0, 8))
      else setResult(r)
    }
  }
  const generate = (adjust: boolean) => void act(() => window.api.demandContract(d.id, undefined, { note, images: imgs, adjust }))
  const mocks = Object.fromEntries(c.endpoints.flatMap((e) => (mockOf(e) !== undefined ? [[`${e.method} ${e.path}`, mockOf(e)]] : [])))
  const agreed = c.endpoints.filter((e) => e.agreed).length
  const count = (s: ApiEndpoint['status']) => c.endpoints.filter((e) => e.status === s).length

  return (
    <div className="space-y-3" data-testid="demand-contract">
      <p className="hint text-[11px] text-zinc-500">
        Quais endpoints a demanda usa, o que envia, o que espera de volta e os erros. A IA monta lendo o front e conferindo o back relacionado na branch {d.key}. Vale para
        todas as demandas deste card (front e back) e entra no contexto da implementação e da revisão.
      </p>

      <RelatedBranchesBox d={d} onResult={setResult} />

      {c.endpoints.length > 0 && <IntegrateBox d={d} c={c} siblings={siblings} projects={projects} working={working} act={act} goTab={goTab} />}

      {/* Contexto para a IA: o que você já sabe (combinado com o back, regras, exemplos, prints) */}
      <div className="space-y-2 rounded-xl border border-line bg-card-2 p-3" data-testid="contract-context">
        <div className="flex items-center gap-2 text-xs">
          <Sparkles size={13} className="text-purple" />
          <span className="font-medium text-zinc-100">Contexto para a IA</span>
          <span className="text-[11px] text-zinc-500">opcional · Ctrl+V cola prints</span>
        </div>
        <textarea
          value={note}
          onChange={(e) => change({ contractContext: e.target.value })}
          rows={3}
          placeholder={
            c.endpoints.length
              ? 'O que ajustar? Ex: o back trocou total por valor_total; a listagem agora é paginada (page, per_page)'
              : 'Ex: o back vai criar GET /api/pedidos com filtro por data; o erro 422 vem em errors.campo; siga o padrão da tela de clientes'
          }
          className={areaCls}
          data-testid="contract-note"
          onPaste={(e) => {
            const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
            if (!files.length) return
            e.preventDefault()
            void addFiles(files)
          }}
          onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return
            e.preventDefault()
            void addFiles([...e.dataTransfer.files])
          }}
        />
        {imgs.length > 0 && <MsgImages files={imgs} onRemove={(f) => setImgs((x) => x.filter((y) => y !== f))} />}
        <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-200" title="Print ou arquivo de texto. O texto entra nos documentos da demanda (a IA lê em todas as etapas)">
          <Paperclip size={12} /> anexar print ou arquivo
          <input
            type="file"
            multiple
            accept="image/*,.md,.markdown,.txt,.json,.yaml,.yml,.csv,.html"
            className="hidden"
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {c.endpoints.length > 0 && (
          <Button
            variant="primary"
            size="sm"
            disabled={working || (!note.trim() && !imgs.length)}
            onClick={() => generate(true)}
            title="Muda só o que o contexto acima pede e mantém o resto do contrato"
            data-testid="contract-adjust"
          >
            {generating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Ajustar com a IA ({AI_LABEL[d.ai]})
          </Button>
        )}
        <Button
          variant={c.endpoints.length ? undefined : 'primary'}
          size="sm"
          disabled={working}
          onClick={() => (!c.endpoints.length || window.confirm('Refazer o contrato do zero? Os endpoints atuais são trocados pelos que a IA montar.')) && generate(false)}
          title={c.endpoints.length ? 'Monta outro contrato do zero, usando o contexto acima' : undefined}
          data-testid="contract-generate"
        >
          {generating && !c.endpoints.length ? <Loader2 size={12} className="animate-spin" /> : c.endpoints.length ? null : <Sparkles size={12} />}
          {c.endpoints.length ? 'Refazer do zero' : `Montar com a IA (${AI_LABEL[d.ai]})`}
        </Button>
        <label
          title="Recebeu o contrato pronto (.md, .json, .yaml)? A IA converte para cá sem inventar endpoint e confere no código"
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line px-2.5 text-xs text-zinc-300 hover:bg-white/5',
            working && 'pointer-events-none opacity-40'
          )}
          data-testid="contract-import"
        >
          <Upload size={12} /> Importar contrato recebido
          <input
            type="file"
            accept=".md,.markdown,.txt,.json,.yaml,.yml"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              const text = await f.text()
              void act(() => window.api.demandContract(d.id, { name: f.name, text }, { note, images: imgs }))
            }}
          />
        </label>
        <Button
          size="sm"
          onClick={() => {
            const ep: ApiEndpoint = { id: newEndpointId(), method: 'GET', path: '/api/', purpose: '', request: '', response: '', errors: '', status: 'duvida', backNote: '', agreed: false }
            set({ endpoints: [...c.endpoints, ep] })
            setOpen({ ...open, [ep.id]: true })
          }}
        >
          <Plus size={12} /> Endpoint
        </Button>
        {c.endpoints.length > 0 && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => copy(contractMarkdown(d.key, c), 'Contrato em markdown')} title="Para colar no Chat, no Jira ou no PR" data-testid="contract-copy-md">
              <Copy size={12} /> Markdown
            </Button>
            <Button size="sm" onClick={() => copy(contractOpenApi(d.key, c), 'Trecho OpenAPI')} title="Para quem usa Swagger/OpenAPI">
              <FileCode2 size={12} /> OpenAPI
            </Button>
            <Button
              size="sm"
              disabled={!Object.keys(mocks).length}
              onClick={() => copy(JSON.stringify(mocks, null, 2), 'Mocks')}
              title="Exemplos JSON das respostas, para desenvolver o front antes do back ficar pronto"
            >
              <Copy size={12} /> Mocks
            </Button>
            <FullText title={`Contrato de API · ${d.key}`} text={contractMarkdown(d.key, c)} />
          </div>
        )}
      </div>

      {c.endpoints.length > 0 && (
        <div className="flex flex-wrap gap-3 text-[11px] text-zinc-500">
          <span>{c.endpoints.length} endpoint(s)</span>
          {count('existe') > 0 && <span>{count('existe')} já existe(m)</span>}
          {count('mudar') > 0 && <span className="text-purple">{count('mudar')} precisa(m) mudar</span>}
          {count('criar') > 0 && <span className="text-rose-300">{count('criar')} a criar</span>}
          {count('duvida') > 0 && <span className="text-sky-300">{count('duvida')} a confirmar</span>}
          <span className={cn(agreed === c.endpoints.length && 'text-purple')}>
            {agreed}/{c.endpoints.length} combinado(s) com o back
          </span>
          {c.generatedAt > 0 && <span>montado em {new Date(c.generatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>}
        </div>
      )}

      {!c.endpoints.length && !generating && <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-zinc-500">Nenhum endpoint ainda.</p>}

      <div className="space-y-2">
        {c.endpoints.map((e) => {
          const isOpen = open[e.id] ?? false
          return (
            <div key={e.id} className="rounded-xl border border-line bg-bg/40" data-testid="contract-endpoint">
              <div className="flex items-center gap-2 px-3 py-2">
                <button type="button" className="cursor-pointer text-zinc-500 hover:text-zinc-300" onClick={() => setOpen({ ...open, [e.id]: !isOpen })}>
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                <span className={cn('w-14 shrink-0 font-mono text-[11px] font-semibold', METHOD_CLS[e.method])}>{e.method}</span>
                <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => setOpen({ ...open, [e.id]: !isOpen })}>
                  <span className="block truncate font-mono text-xs text-zinc-200">{e.path}</span>
                  {e.purpose && <span className="block truncate text-[11px] text-zinc-500">{e.purpose}</span>}
                </button>
                <span className={cn('shrink-0 rounded-md border px-1.5 py-px text-[10px]', STATUS_CLS[e.status])}>{EP_STATUS[e.status]}</span>
                <button
                  type="button"
                  title={e.agreed ? 'Combinado com o back (desfazer)' : 'Marcar como combinado com o back'}
                  onClick={() => setEp(e.id, { agreed: !e.agreed })}
                  className={cn('flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10px]', e.agreed ? 'border-violet/50 bg-violet/15 text-purple' : 'border-line text-zinc-500 hover:text-zinc-300')}
                >
                  <Check size={11} /> combinado
                </button>
              </div>
              {e.backNote && !isOpen && <p className="px-3 pb-2 pl-[88px] text-[11px] text-zinc-500">{e.backNote}</p>}
              {isOpen && (
                <div className="space-y-2 border-t border-line px-3 py-3">
                  <div className="flex flex-wrap gap-2">
                    <select value={e.method} onChange={(ev) => setEp(e.id, { method: ev.target.value as ApiEndpoint['method'] })} className={inputCls + ' h-8 w-24 font-mono text-xs'}>
                      {METHODS.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                    <input className={inputCls + ' h-8 min-w-[200px] flex-1 font-mono text-xs'} value={e.path} onChange={(ev) => setEp(e.id, { path: ev.target.value })} placeholder="/api/pedidos/{id}" />
                    <select value={e.status} onChange={(ev) => setEp(e.id, { status: ev.target.value as ApiEndpoint['status'] })} className={inputCls + ' h-8 text-xs'}>
                      {Object.entries(EP_STATUS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input className={inputCls + ' h-8 w-full text-xs'} value={e.purpose} onChange={(ev) => setEp(e.id, { purpose: ev.target.value })} placeholder="Para que o front usa" />
                  <div className="grid gap-2 md:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-zinc-400">O front envia</span>
                      <textarea className={areaCls + ' min-h-[110px] font-mono text-[11px]'} value={e.request} onChange={(ev) => setEp(e.id, { request: ev.target.value })} placeholder={'{ "dataInicio": "2026-12-01" }'} />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-zinc-400">O front espera de volta</span>
                      <textarea className={areaCls + ' min-h-[110px] font-mono text-[11px]'} value={e.response} onChange={(ev) => setEp(e.id, { response: ev.target.value })} placeholder={'{ "itens": [], "total": 0 }'} />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-zinc-400">Erros e como a tela trata</span>
                    <textarea className={areaCls + ' min-h-[60px] text-xs'} value={e.errors} onChange={(ev) => setEp(e.id, { errors: ev.target.value })} placeholder="422: mostra as mensagens nos campos · 404: volta para a lista" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-zinc-400">Sobre o back (o que foi conferido, divergências)</span>
                    <textarea className={areaCls + ' min-h-[50px] text-xs'} value={e.backNote} onChange={(ev) => setEp(e.id, { backNote: ev.target.value })} />
                  </label>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="flex cursor-pointer items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300"
                      onClick={() => window.confirm(`Tirar ${e.method} ${e.path} do contrato?`) && set({ endpoints: c.endpoints.filter((x) => x.id !== e.id) })}
                    >
                      <Trash2 size={11} /> tirar do contrato
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {(c.endpoints.length > 0 || c.notes) && (
        <label className="block space-y-1">
          <span className="text-xs font-medium text-zinc-300">Observações gerais</span>
          <textarea className={areaCls + ' min-h-[60px]'} value={c.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Autenticação, paginação, formato de datas, o que falta combinar…" />
        </label>
      )}
    </div>
  )
}

/**
 * Integrar o contrato no código: a implementação varre o que já foi feito e ajusta chamadas, tipos,
 * rotas e mocks ao contrato atual. Avisa quando o contrato mudou desde a última integração.
 */
function IntegrateBox({
  d,
  c,
  siblings,
  projects,
  working,
  act,
  goTab
}: {
  d: Demand
  c: ApiContract
  siblings: Demand[]
  projects: Project[]
  working: boolean
  act: DemandTabProps['act']
  goTab?: (t: Tab) => void
}) {
  const [also, setAlso] = useState<string[]>([])
  const [note, setNote] = useState('')
  const last = d.contractIntegrated
  const ch = last ? contractChanges(last.contract, c) : null
  const changed = !last || (ch && (ch.added.length + ch.changed.length + ch.removed.length > 0))
  const name = (id: string) => projects.find((p) => p.id === id)?.name ?? '?'
  return (
    <div className={cn('space-y-2 rounded-xl border p-3', changed ? 'border-violet/40 bg-violet/5' : 'border-line bg-card-2')} data-testid="contract-integrate">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <PlugZap size={14} className="text-purple" />
        <span className="font-medium text-zinc-100">Integrar no código</span>
        <span className="text-[11px] text-zinc-500">
          {!last
            ? 'ainda não integrado: o Claude varre o que foi feito e ajusta ao contrato'
            : changed
              ? `o contrato mudou desde a integração de ${new Date(last.at).toLocaleString()}: ${[
                  ch!.added.length ? `${ch!.added.length} novo(s)` : '',
                  ch!.changed.length ? `${ch!.changed.length} alterado(s)` : '',
                  ch!.removed.length ? `${ch!.removed.length} removido(s)` : ''
                ]
                  .filter(Boolean)
                  .join(', ')}`
              : `integrado em ${new Date(last.at).toLocaleString()} · sem mudanças desde então`}
        </span>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Observação para o Claude (opcional, ex: o back ainda não tem o endpoint novo, use mock)"
        className={inputCls + ' h-7 text-xs'}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant={changed ? 'primary' : undefined}
          disabled={working}
          data-testid="contract-integrate-run"
          title="Manda para a implementação (aba Fazer), na mesma conversa, com as aprovações de sempre"
          onClick={async () => {
            await act(() => window.api.demandIntegrateContract([d.id, ...also], note))
            setNote('')
            goTab?.('dev')
          }}
        >
          <PlugZap size={12} /> Integrar {also.length ? `em ${also.length + 1} projetos` : 'aqui'}
        </Button>
        {siblings.map((s) => (
          <label key={s.id} className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400" title="A demanda do mesmo card no outro projeto também ajusta (cada uma na sua conversa)">
            <input type="checkbox" checked={also.includes(s.id)} onChange={(e) => setAlso(e.target.checked ? [...also, s.id] : also.filter((x) => x !== s.id))} />
            também em {name(s.projectId)}
          </label>
        ))}
      </div>
    </div>
  )
}
