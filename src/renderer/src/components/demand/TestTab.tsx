import { useEffect, useState, type ReactNode } from 'react'
import { Bug, CheckCircle2, Globe, ImagePlus, Lightbulb, ListPlus, Loader2, RotateCcw, Send, Trash2, TriangleAlert, XCircle } from 'lucide-react'
import type { BrowserTest, Demand, DemandFinding } from '@shared/types'
import { mocksFrom } from '@shared/mockscript'
import { Button } from '../ui'
import { cn } from '../../lib/utils'
import { Md, areaCls, inputCls } from './shared'
import { TestChecklistBox, TestsBox } from './boxes'
import type { DemandTabProps } from './tabProps'

/**
 * Aba Testar: os testes por comando (do projeto), o "Como testar" e o teste no navegador,
 * em que o Claude abre o app, segue o roteiro e tira prints de cada passo.
 */
export function TestTab(props: DemandTabProps) {
  const { d, projects, working, act, change, setResult, busy } = props
  const project = projects.find((p) => p.id === d.projectId)
  // "Testar de novo" dos ajustes preenche o roteiro do teste no navegador
  const [retest, setRetest] = useState<{ text: string; n: number } | null>(null)
  return (
    <div className="space-y-3" data-testid="test-tab">
      <FindingsBox d={d} working={working} act={act} onRetest={(text) => setRetest((r) => ({ text, n: (r?.n ?? 0) + 1 }))} />
      <TestsBox d={d} project={project} working={working} act={act} onResult={setResult} />
      <BrowserTestBox
        d={d}
        working={working}
        act={act}
        running={busy?.what === 'browsertest'}
        defaultUrl={project?.vars.find((v) => v.key === 'url')?.value.trim() ?? ''}
        retest={retest}
      />
      <TestChecklistBox d={d} change={change} />
    </div>
  )
}

function BrowserTestBox({
  d,
  working,
  act,
  running,
  defaultUrl,
  retest
}: {
  d: Demand
  working: boolean
  act: DemandTabProps['act']
  running: boolean
  defaultUrl: string
  retest: { text: string; n: number } | null
}) {
  const [url, setUrl] = useState(d.testUrl || defaultUrl)
  const [instructions, setInstructions] = useState('')
  useEffect(() => {
    if (retest) setInstructions(retest.text)
  }, [retest])
  const [headed, setHeaded] = useState(true)
  const [mock, setMock] = useState(!!d.testMock)
  const [extra, setExtra] = useState(d.testMocks ?? '')
  const [showExtra, setShowExtra] = useState(!!d.testMocks?.trim())
  const mk = mocksFrom(d.contract, extra)
  const fromContract = mocksFrom(d.contract, '').mocks.length
  const tests = [...(d.browserTests ?? [])].reverse()
  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-bg/50 p-3" data-testid="browser-test">
      <div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <Globe size={13} /> Testar no navegador com o Claude
        </div>
        <p className="hint mt-0.5 text-[11px] text-zinc-500">
          Ele abre o app, segue o roteiro (o seu, ou o "Como testar" abaixo) e tira print de cada passo. Não mexe no código. Use o ambiente local ou de teste: ele clica de verdade.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className={inputCls + ' font-mono text-xs'} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:4200 (variável url do projeto preenche sozinho)" />
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-400" title="Desmarcado: roda sem janela (headless)">
          <input type="checkbox" checked={headed} onChange={(e) => setHeaded(e.target.checked)} /> ver o navegador
        </label>
      </div>
      <div className="space-y-1.5 rounded-lg border border-line bg-card-2/40 p-2">
        <label className="flex items-center gap-1.5 text-xs text-zinc-300" data-testid="browser-test-mock">
          <input type="checkbox" checked={mock} onChange={(e) => setMock(e.target.checked)} />
          Sem back: responder a API com mock
          <span className="text-[11px] text-zinc-500">
            · {fromContract} endpoint(s) com exemplo no Contrato{d.contract?.endpoints.length ? '' : ' (monte ou importe na aba Contrato)'}
          </span>
        </label>
        {mock && (
          <>
            <p className="hint text-[11px] text-zinc-500">
              Só o front precisa estar no ar. As chamadas com exemplo JSON no Contrato respondem na hora; se faltar alguma (login, usuário…), o Claude cria o mock no meio do teste e te devolve o JSON para guardar aqui.
            </p>
            <button type="button" className="cursor-pointer text-[11px] text-purple hover:underline" onClick={() => setShowExtra(!showExtra)}>
              {showExtra ? 'Esconder mocks extras' : 'Mocks extras (JSON)'}
            </button>
            {showExtra && (
              <>
                <textarea
                  className={areaCls + ' min-h-20 font-mono text-[11px]'}
                  value={extra}
                  onChange={(e) => setExtra(e.target.value)}
                  placeholder={'[\n  { "method": "GET", "path": "/api/me", "status": 200, "body": { "nome": "Ana" } },\n  { "method": "POST", "path": "/api/login", "body": { "token": "x" } }\n]'}
                />
                {mk.error ? <p className="text-[11px] text-red-300">{mk.error}</p> : <p className="text-[11px] text-zinc-500">{mk.mocks.length} endpoint(s) em mock no total.</p>}
              </>
            )}
          </>
        )}
      </div>
      <textarea
        className={areaCls + ' min-h-16 text-xs'}
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        placeholder={d.testChecklist?.length ? 'Opcional: vazio = segue o "Como testar" da demanda' : 'O que testar (ex: entrar em Pedidos, filtrar por data, conferir o total). Vazio = testa o que a demanda entrega'}
      />
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={working || !url.trim() || (mock && !!mk.error)}
          data-testid="browser-test-run"
          onClick={() => act(() => window.api.demandBrowserTest(d.id, { url, instructions, headed, mock, extraMocks: extra }))}
        >
          {running ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />} {running ? 'Testando…' : 'Testar no navegador'}
        </Button>
        <span className="hint text-[11px] text-zinc-500">Na 1ª vez baixa o Playwright (npx). Login que você fizer na janela fica salvo para os próximos testes.</span>
      </div>
      {tests.map((t, i) => (
        <BrowserTestResult key={t.id} d={d} t={t} open={i === 0} />
      ))}
    </div>
  )
}

function BrowserTestResult({ d, t, open: startOpen }: { d: Demand; t: BrowserTest; open: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [srcs, setSrcs] = useState<Record<string, string>>({})
  const [big, setBig] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    for (const f of t.shots) if (!srcs[f]) window.api.shotImage(f).then((s) => s && setSrcs((x) => ({ ...x, [f]: s })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, t.shots])
  const icon = t.ok === null ? <Loader2 size={12} className={cn(!t.summary && 'animate-spin')} /> : t.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />
  return (
    <div className="rounded-lg border border-line bg-card-2/60">
      <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
        <button type="button" className="flex flex-1 cursor-pointer items-center gap-2 text-left" onClick={() => setOpen(!open)}>
          <span className={cn(t.ok === false ? 'text-red-300' : t.ok ? 'text-purple' : 'text-zinc-400')}>{icon}</span>
          <span className="text-zinc-200">{t.ok === null ? (t.summary ? 'Terminou' : 'Testando…') : t.ok ? 'Passou' : 'Achou problema'}</span>
          <span className="truncate text-zinc-500">
            {new Date(t.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · {t.url}
            {typeof t.mocked === 'number' ? ` · API em mock (${t.mocked})` : ''} · {t.shots.length} print(s)
          </span>
        </button>
        <button type="button" title="Apagar este teste e os prints" className="cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => window.api.demandRemoveBrowserTest(d.id, t.id)}>
          <Trash2 size={12} />
        </button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-line px-2.5 py-2">
          {t.summary && (
            <div className="text-xs text-zinc-300">
              <Md text={t.summary} />
            </div>
          )}
          {t.steps.length > 0 && (
            <ol className="space-y-0.5 text-[11px]">
              {t.steps.map((s, i) => (
                <li key={i} className="flex gap-1.5">
                  <span className={s.ok ? 'text-purple' : 'text-red-300'}>{s.ok ? '✓' : '✗'}</span>
                  <span className="text-zinc-300">{s.step}</span>
                  {s.note && <span className="text-zinc-500">— {s.note}</span>}
                  {!s.ok && (
                    <button
                      type="button"
                      title="Virar ajuste (para o Claude corrigir)"
                      className="ml-1 cursor-pointer text-[10px] text-purple hover:underline"
                      onClick={() =>
                        window.api.findingAdd(d.id, {
                          kind: 'erro',
                          text: `${s.step}${s.note ? ` — ${s.note}` : ''}`,
                          shot: t.shots.at(-1),
                          source: `teste no navegador de ${new Date(t.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`
                        })
                      }
                    >
                      virar ajuste
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )}
          {t.shots.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {t.shots.map((f) => (
                <button key={f} type="button" className="cursor-zoom-in" title={f.split(/[\\/]/).pop()} onClick={() => setBig(f)}>
                  {srcs[f] ? <img src={srcs[f]} alt="" className="h-24 w-36 rounded-md border border-line object-cover object-top" /> : <div className="h-24 w-36 rounded-md border border-line" />}
                  <div className="mt-0.5 w-36 truncate text-[10px] text-zinc-500">{f.split(/[\\/]/).pop()}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {big && srcs[big] && (
        <div className="fixed inset-0 z-[80] flex cursor-zoom-out items-center justify-center bg-black/80 p-6" onClick={() => setBig(null)}>
          <img src={srcs[big]} alt="" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </div>
  )
}

const KIND: Record<DemandFinding['kind'], { label: string; icon: ReactNode }> = {
  erro: { label: 'Erro', icon: <Bug size={12} /> },
  inconsistencia: { label: 'Inconsistência', icon: <TriangleAlert size={12} /> },
  melhoria: { label: 'Melhoria', icon: <Lightbulb size={12} /> }
}
const STATUS: Record<DemandFinding['status'], { label: string; cls: string }> = {
  aberto: { label: 'aberto', cls: 'text-zinc-300 border-line' },
  corrigindo: { label: 'Claude corrigindo', cls: 'text-purple border-violet/40' },
  conferir: { label: 'corrigido · conferir', cls: 'text-sky-200 border-sky-400/40' },
  resolvido: { label: 'resolvido', cls: 'text-zinc-500 border-line' },
  descartado: { label: 'descartado', cls: 'text-zinc-600 border-line' }
}

/**
 * Ajustes: o que você achou testando (erro, inconsistência, melhoria). Vão para o Claude corrigir
 * na branch da demanda (agora ou pela fila); quando ele termina viram "conferir" e você testa de novo.
 */
function FindingsBox({ d, working, act, onRetest }: { d: Demand; working: boolean; act: DemandTabProps['act']; onRetest: (text: string) => void }) {
  const [kind, setKind] = useState<DemandFinding['kind']>('erro')
  const [text, setText] = useState('')
  const [shot, setShot] = useState<string | undefined>()
  const [shotSrc, setShotSrc] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [showDone, setShowDone] = useState(false)
  const all = d.findings ?? []
  const open = all.filter((f) => f.status !== 'resolvido' && f.status !== 'descartado')
  const list = showDone ? all : open
  const pickable = open.filter((f) => f.status === 'aberto' || f.status === 'conferir')
  const chosen = sel.filter((id) => pickable.some((f) => f.id === id))
  const toCheck = all.filter((f) => f.status === 'conferir')

  const pasteImage = async (file: File) => {
    const dataUrl = await new Promise<string>((res) => {
      const r = new FileReader()
      r.onload = () => res(String(r.result))
      r.readAsDataURL(file)
    })
    const r = await window.api.demandAddImage(d.id, dataUrl)
    if (r.ok && r.file) {
      setShot(r.file)
      setShotSrc(dataUrl)
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-bg/50 p-3" data-testid="findings">
      <div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <ListPlus size={13} /> Ajustes: erros, inconsistências e melhorias
          {open.length > 0 && <span className="font-normal text-zinc-500">· {open.length} em aberto</span>}
        </div>
        <p className="hint mt-0.5 text-[11px] text-zinc-500">
          Achou algo testando? Anote aqui (cole um print com Ctrl+V). Depois mande os escolhidos para o Claude corrigir na branch da demanda; quando ele terminar, eles ficam "a conferir" para você testar de novo.
        </p>
      </div>

      {/* Anotar */}
      <div className="space-y-1.5">
        <div className="flex gap-1.5">
          {(Object.keys(KIND) as DemandFinding['kind'][]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                'flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]',
                kind === k ? 'border-violet/60 bg-violet/10 text-zinc-100' : 'border-line text-zinc-400 hover:text-zinc-200'
              )}
            >
              {KIND[k].icon} {KIND[k].label}
            </button>
          ))}
        </div>
        <textarea
          className={areaCls + ' min-h-14 text-xs'}
          value={text}
          data-testid="finding-text"
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'))
            if (f) {
              e.preventDefault()
              void pasteImage(f)
            }
          }}
          placeholder={
            kind === 'melhoria'
              ? 'O que melhorar (ex: o filtro devia lembrar a última data escolhida)'
              : 'O que aconteceu, o que esperava e como reproduzir (ex: em Pedidos, filtrar por data e salvar → total fica zerado; devia somar os itens)'
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={!text.trim()}
            data-testid="finding-add"
            onClick={async () => {
              const r = await window.api.findingAdd(d.id, { kind, text, shot })
              if (r.ok) {
                setText('')
                setShot(undefined)
                setShotSrc('')
              }
            }}
          >
            <ListPlus size={12} /> Anotar
          </Button>
          <label className="flex cursor-pointer items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200">
            <ImagePlus size={12} /> {shot ? 'trocar print' : 'anexar print'}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && void pasteImage(e.target.files[0])} />
          </label>
          {shotSrc && <img src={shotSrc} alt="" className="h-10 rounded border border-line" />}
        </div>
      </div>

      {/* Lista */}
      {list.length > 0 && (
        <div className="space-y-1">
          {list.map((f) => (
            <FindingRow key={f.id} d={d} f={f} checked={chosen.includes(f.id)} onCheck={(on) => setSel((s) => (on ? [...s, f.id] : s.filter((x) => x !== f.id)))} />
          ))}
        </div>
      )}
      {/* Com ajustes marcados, as ações grudam no pé ao rolar a lista */}
      <div className={cn('flex flex-wrap items-center gap-2', chosen.length > 0 && 'sticky -bottom-4 z-[5] -mx-1 rounded-lg border border-line bg-card/95 px-2 py-2 backdrop-blur')}>
        {pickable.length > 0 && (
          <>
            <Button
              size="sm"
              variant="primary"
              disabled={working || !chosen.length}
              data-testid="findings-fix"
              title="Manda os marcados para o Claude da implementação, na branch da demanda"
              onClick={() => act(() => window.api.findingsFix(d.id, chosen, 'agora')).then(() => setSel([]))}
            >
              <Send size={12} /> Corrigir {chosen.length ? `os ${chosen.length} marcados` : 'os marcados'}
            </Button>
            <Button size="sm" disabled={!chosen.length} title="Entra na fila (respeita o limite)" onClick={() => act(() => window.api.findingsFix(d.id, chosen, 'fila')).then(() => setSel([]))}>
              pela fila
            </Button>
            <button type="button" className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => setSel(chosen.length === pickable.length ? [] : pickable.map((f) => f.id))}>
              {chosen.length === pickable.length ? 'desmarcar todos' : 'marcar todos'}
            </button>
          </>
        )}
        {toCheck.length > 0 && (
          <Button
            size="sm"
            title="Preenche o roteiro do teste no navegador com os ajustes corrigidos"
            onClick={() => onRetest('Confira se estes ajustes foram corrigidos (e que nada em volta quebrou):\n' + toCheck.map((f) => `- ${f.text}`).join('\n'))}
          >
            <RotateCcw size={12} /> Testar de novo no navegador ({toCheck.length})
          </Button>
        )}
        {all.length > open.length && (
          <button type="button" className="ml-auto cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300" onClick={() => setShowDone(!showDone)}>
            {showDone ? 'esconder resolvidos' : `ver resolvidos (${all.length - open.length})`}
          </button>
        )}
      </div>
    </div>
  )
}

function FindingRow({ d, f, checked, onCheck }: { d: Demand; f: DemandFinding; checked: boolean; onCheck: (on: boolean) => void }) {
  const [src, setSrc] = useState('')
  const [big, setBig] = useState(false)
  useEffect(() => {
    if (f.shot) window.api.shotImage(f.shot).then((s) => s && setSrc(s))
  }, [f.shot])
  const st = STATUS[f.status]
  const canPick = f.status === 'aberto' || f.status === 'conferir'
  const done = f.status === 'resolvido' || f.status === 'descartado'
  return (
    <div className={cn('flex items-start gap-2 rounded-lg border border-line bg-card-2/50 px-2.5 py-1.5 text-xs', done && 'opacity-60')} data-testid="finding-row">
      <input type="checkbox" className="mt-0.5" disabled={!canPick} checked={checked} onChange={(e) => onCheck(e.target.checked)} />
      <span className="mt-px shrink-0 text-zinc-400" title={KIND[f.kind].label}>
        {KIND[f.kind].icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn('whitespace-pre-wrap text-zinc-200', done && 'line-through')}>{f.text}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
          <span className={cn('rounded border px-1.5', st.cls)}>{f.status === 'corrigindo' ? <Loader2 size={9} className="mr-1 inline animate-spin" /> : null}{st.label}</span>
          <span>{new Date(f.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
          {f.source && <span>· {f.source}</span>}
        </div>
      </div>
      {src && (
        <button type="button" className="shrink-0 cursor-zoom-in" onClick={() => setBig(true)}>
          <img src={src} alt="" className="h-10 w-16 rounded border border-line object-cover object-top" />
        </button>
      )}
      <div className="flex shrink-0 items-center gap-1.5">
        {f.status === 'conferir' && (
          <button type="button" title="Conferi: está resolvido" className="cursor-pointer text-purple hover:text-violet-200" onClick={() => window.api.findingUpdate(d.id, f.id, { status: 'resolvido' })}>
            <CheckCircle2 size={14} />
          </button>
        )}
        {f.status === 'conferir' && (
          <button type="button" title="Ainda não: volta para aberto" className="cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => window.api.findingUpdate(d.id, f.id, { status: 'aberto' })}>
            <RotateCcw size={13} />
          </button>
        )}
        {f.status === 'aberto' && (
          <button type="button" title="Resolvido (sem o Claude)" className="cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => window.api.findingUpdate(d.id, f.id, { status: 'resolvido' })}>
            <CheckCircle2 size={13} />
          </button>
        )}
        {f.status === 'aberto' && (
          <button type="button" title="Descartar (não é problema)" className="cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => window.api.findingUpdate(d.id, f.id, { status: 'descartado' })}>
            <XCircle size={13} />
          </button>
        )}
        {done && (
          <button type="button" title="Reabrir" className="cursor-pointer text-zinc-500 hover:text-zinc-200" onClick={() => window.api.findingUpdate(d.id, f.id, { status: 'aberto' })}>
            <RotateCcw size={13} />
          </button>
        )}
        <button type="button" title="Apagar" className="cursor-pointer text-zinc-600 hover:text-zinc-300" onClick={() => window.api.findingRemove(d.id, f.id)}>
          <Trash2 size={12} />
        </button>
      </div>
      {big && src && (
        <div className="fixed inset-0 z-[80] flex cursor-zoom-out items-center justify-center bg-black/80 p-6" onClick={() => setBig(false)}>
          <img src={src} alt="" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </div>
  )
}
