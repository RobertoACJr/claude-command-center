import { useEffect, useState } from 'react'
import { CheckCircle2, Globe, Loader2, Trash2, XCircle } from 'lucide-react'
import type { BrowserTest, Demand } from '@shared/types'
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
  return (
    <div className="space-y-3" data-testid="test-tab">
      <TestsBox d={d} project={project} working={working} act={act} onResult={setResult} />
      <BrowserTestBox d={d} working={working} act={act} running={busy?.what === 'browsertest'} defaultUrl={project?.vars.find((v) => v.key === 'url')?.value.trim() ?? ''} />
      <TestChecklistBox d={d} change={change} />
    </div>
  )
}

function BrowserTestBox({
  d,
  working,
  act,
  running,
  defaultUrl
}: {
  d: Demand
  working: boolean
  act: DemandTabProps['act']
  running: boolean
  defaultUrl: string
}) {
  const [url, setUrl] = useState(d.testUrl || defaultUrl)
  const [instructions, setInstructions] = useState('')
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
        <p className="mt-0.5 text-[11px] text-zinc-500">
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
            <p className="text-[11px] text-zinc-500">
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
        <span className="text-[11px] text-zinc-500">Na 1ª vez baixa o Playwright (npx). Login que você fizer na janela fica salvo para os próximos testes.</span>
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
