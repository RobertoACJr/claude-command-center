import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, ClipboardList, Copy, Download, ExternalLink, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, ImagePlus, Layers, Lightbulb, ListTodo, Loader2, MessageCircleQuestion, MessageSquare, MessageSquarePlus, PenLine, Play, Rocket, RotateCcw, Search, Send, Square, SquareTerminal, Trash2, Upload } from 'lucide-react'
import type { Demand, DemandAi, DemandBusy, DemandQueueCopy, DemandStatus, GitInfo, OpResult, PrComment, PrDraft, Project, ReviewAi } from '@shared/types'
import { looksLikeRule } from '@shared/text'
import { ShotsView } from '../ShotsView'
import { cn, uid } from '../../lib/utils'
import { onlyEnabled, useAis } from '../../lib/ais'
import { DemandWorkBar } from '../Worklog'
import { Button, Modal } from '../ui'

import { AI_LABEL, DEMAND_STATUS, Md, areaCls, days, fmtBytes, inputCls, newDemand, realDays, statusInfo, REVIEW_LABEL, type Tab } from './shared'
import { AiRow, DemandImages, DoubtsBox, LearnBox, PrBox, PrCommentsBox, QueueCopyBox, DevThread, MsgImages } from './boxes'
import { ReviewTab } from './ReviewTab'

// Quem importa daqui continua funcionando
export { DEMAND_STATUS, newDemand, statusInfo }

import type { DemandTabProps } from './tabProps'

/** Aba Dev: branch, conversa com o Claude, fila, atualizar com a principal, PR */
export function DevTab(props: DemandTabProps) {
  const { d, isNew, tab, setTab, act, change, flush, projects, setResult, working, busy, editDesign, setEditDesign, base, setBase, companyRemote, splitRemotes, conflicts, setConflicts, currentBranch, git, goBranch, linkedProjects, msg, setMsg, onGitChanged, onOpenTerminal, onQueue, setLastSent, syncLinked, setSyncLinked } = props
  // Prints da próxima mensagem (colar, arrastar ou escolher)
  const [imgs, setImgs] = useState<string[]>([])
  const addImages = async (files: File[]) => {
    for (const f of files.filter((x) => x.type.startsWith('image/')).slice(0, 8 - imgs.length)) {
      const dataUrl = await new Promise<string>((res) => {
        const r = new FileReader()
        r.onload = () => res(String(r.result))
        r.readAsDataURL(f)
      })
      const r = await window.api.demandMsgImage(d.id, dataUrl)
      if (r.ok && r.file) setImgs((x) => [...x, r.file!])
      else setResult(r)
    }
  }
  const send = (fresh = false) => {
    const files = imgs
    act(() => window.api.demandImplement(d.id, msg, fresh, files))
    setImgs([])
  }
  return (
        <div className="space-y-3">
          <div className="rounded-xl border border-line bg-bg/50 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <GitBranch size={13} /> Branch <code className="font-mono text-purple">{d.key}</code>
              {currentBranch === d.key && <span className="font-normal text-purple">· você está nela</span>}
            </div>
            {currentBranch === d.key && git && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={working}
                    data-testid="demand-update-base"
                    onClick={async () => {
                      await flush(d)
                      const r = (await window.api.demandUpdateBase(d.id)) as OpResult & { conflicts?: string[] }
                      setResult(r)
                      setConflicts(r.conflicts ?? [])
                      onGitChanged()
                    }}
                  >
                    <GitMerge size={12} /> Atualizar com a {git.base}
                  </Button>
                  <span className="text-[11px] text-zinc-500">
                    {splitRemotes
                      ? `Busca ${companyRemote}/${d.key} e ${companyRemote}/${git.base} e faz merge nesta branch, sem push (precisa estar sem alterações pendentes).`
                      : `Busca a ${git.base} do ${companyRemote} e faz merge nesta branch (precisa estar sem alterações pendentes).`}
                    {git.changed > 0 && <span className="text-rose-300"> Agora há {git.changed} alterado(s) sem commit.</span>}
                  </span>
                </div>
                <TestBranchBar d={d} projects={projects} companyRemote={companyRemote} act={act} onResult={setResult} />
                <DeliverSteps d={d} git={git} companyRemote={companyRemote} splitRemotes={splitRemotes} onCommit={props.onCommit} onResult={setResult} onGitChanged={onGitChanged} />
                {conflicts.length > 0 && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-xs text-red-200">
                    Conflito em: {conflicts.join(', ')}
                    <div className="mt-1.5 flex gap-2">
                      <Button
                        size="sm"
                        disabled={working}
                        onClick={async () => {
                          setResult(
                            await window.api.demandImplement(
                              d.id,
                              `Atualizei a branch ${d.key} com a ${git.base} (merge) e deu conflito em: ${conflicts.join(', ')}. ` +
                                'Resolva os conflitos mantendo o que a demanda precisa e o que veio da ' +
                                git.base +
                                '. Depois de resolver, marque os arquivos com git add, mas NÃO faça o commit: eu confiro e commito.'
                            )
                          )
                          setConflicts([])
                        }}
                      >
                        Pedir ao Claude para resolver
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {currentBranch !== d.key && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="primary" disabled={working} data-testid="demand-branch" onClick={() => goBranch({})}>
                    <GitBranch size={12} /> Ir para {d.key}
                  </Button>
                  <span className="text-[11px] text-zinc-500">
                    {splitRemotes
                      ? `Se já existir aqui, só troca; senão busca ${companyRemote}/${d.key} (git checkout -b ${d.key} ${companyRemote}/${d.key}). Se não existir lá, pergunta antes de criar.`
                      : `Se já existir, só troca; senão busca ${companyRemote}/${d.key} ou cria a partir da branch atual.`}
                  </span>
                </div>
                {linkedProjects.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
                    <input type="checkbox" checked={syncLinked} onChange={(e) => setSyncLinked(e.target.checked)} />
                    Levar também {linkedProjects.map((o) => o.name).join(', ')} para {d.key} (só se a branch existir lá; nada é criado)
                  </label>
                )}
                {splitRemotes && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    ou criar só local a partir de
                    <input
                      className={inputCls + ' h-7 w-40 font-mono text-xs'}
                      value={base}
                      onChange={(e) => setBase(e.target.value)}
                      placeholder={currentBranch || 'branch atual'}
                    />
                    <Button size="sm" disabled={working} onClick={() => goBranch({ base: base.trim() || currentBranch || 'HEAD' })}>
                      Criar local
                    </Button>
                  </div>
                )}
              </div>
            )}
            {currentBranch === d.key && linkedProjects.length > 0 && (
              <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-500">
                <Button size="sm" disabled={working} onClick={() => goBranch({})} data-testid="demand-branch-linked">
                  <GitBranch size={12} /> Levar {linkedProjects.map((o) => o.name).join(', ')} para {d.key}
                </Button>
                só troca onde a branch já existe
              </div>
            )}
          </div>

          <QueueCopyBox d={d} working={working} onResult={setResult} onGitChanged={onGitChanged} />

          <button type="button" className="cursor-pointer text-xs text-purple hover:underline" onClick={() => setTab('testar')}>
            Testes (comando, navegador com prints e "Como testar") estão na aba Testar →
          </button>

          <div className="space-y-2 rounded-xl border border-line bg-bg/50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">Conversa com o Claude</span>
              <div className="flex gap-1.5">
                <Button size="sm" onClick={() => onOpenTerminal(d)} title="Mostra a conversa no painel de terminais do app; o que você digitar lá vai para esta demanda (comece com ? para só perguntar)">
                  <SquareTerminal size={12} /> Ver no painel
                </Button>
                <Button
                  size="sm"
                  data-testid="demand-claude-terminal"
                  title="Abre o Claude interativo no terminal do sistema já nesta conversa (ou com o card e o desenho, se ainda não começou)"
                  onClick={() => act(() => window.api.demandClaudeTerminal(d.id))}
                >
                  <SquareTerminal size={12} /> Claude no terminal
                </Button>
                {d.sessionId && (
                  <Button
                    size="sm"
                    disabled={working}
                    onClick={() => {
                      if (confirm('Começar outra conversa? A próxima mensagem leva o card, o contexto e o desenho de novo.')) {
                        send(true)
                        setMsg('')
                      }
                    }}
                  >
                    <RotateCcw size={12} /> Nova conversa
                  </Button>
                )}
              </div>
            </div>
            {!d.sessionId && (
              <p className="hint text-[11px] text-zinc-500">
                A primeira mensagem leva o card, o contexto, a transcrição e o desenho{d.designApproved ? ' aprovado' : ' (ainda não aprovado)'}. O
                Claude implementa sem commit nem push; você testa e pede ajustes aqui, no terminal da demanda ou pelo Telegram
                (/demanda {d.key} texto).
              </p>
            )}
            <DevThread
              d={d}
              working={busy?.what === 'dev'}
              onAnswer={(prefix) => {
                setMsg(msg.trim() ? `${msg.trimEnd()}\n${prefix}` : prefix)
                setTimeout(() => {
                  const el = document.querySelector<HTMLTextAreaElement>('[data-testid="demand-msg"]')
                  el?.focus()
                  el?.setSelectionRange(el.value.length, el.value.length)
                }, 0)
              }}
            />
            {/* Caixa de mensagem sempre à mão: gruda no pé ao rolar a conversa */}
            <div className="sticky -bottom-4 z-[5] -mx-3 space-y-2 border-t border-line/60 bg-card/95 px-3 pt-2 pb-3 backdrop-blur" data-testid="dev-composer">
            <textarea
              data-testid="demand-msg"
              rows={3}
              className={areaCls}
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              onPaste={(e) => {
                const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
                if (files.length) {
                  e.preventDefault()
                  void addImages(files)
                }
              }}
              onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
              onDrop={(e) => {
                const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
                if (files.length) {
                  e.preventDefault()
                  void addImages(files)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  if (!working && (msg.trim() || imgs.length || !d.sessionId)) {
                    send()
                    setLastSent(msg)
                    setMsg('')
                  }
                }
              }}
              placeholder={
                d.sessionId
                  ? 'Peça um ajuste (Enviar) ou questione o que foi feito (Perguntar): "isso afetou a tela X?", "por que mudou o Y?"… Ctrl+Enter envia'
                  : 'Observação opcional para começar (Ctrl+Enter envia), ou uma pergunta sobre o projeto (Perguntar)'
              }
            />
            {imgs.length > 0 && <MsgImages files={imgs} onRemove={(f) => setImgs((x) => x.filter((y) => y !== f))} />}
            <div className="flex justify-end gap-2">
              <label className="mr-auto flex cursor-pointer items-center gap-1 self-center text-[11px] text-zinc-500 hover:text-zinc-200" title="Anexar print à mensagem (também dá para colar com Ctrl+V ou arrastar para a caixa)" data-testid="dev-attach-image">
                <ImagePlus size={13} /> imagem
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void addImages([...(e.target.files ?? [])])
                    e.target.value = ''
                  }}
                />
              </label>
              <Button
                size="sm"
                disabled={working || !msg.trim()}
                data-testid="demand-ask"
                title="O Claude responde na aba Conversa, sem mexer no código: confere o diff e diz onde está o problema e como corrigir"
                onClick={() => {
                  void act(() => window.api.demandAsk(d.id, msg)).then(() => setTab('conversa'))
                  setLastSent(msg)
                  setMsg('')
                }}
              >
                <MessageCircleQuestion size={12} /> Perguntar
              </Button>
              <Button
                size="sm"
                disabled={working || !msg.trim() || !!d.plan?.running}
                data-testid="demand-to-phases"
                title={
                  d.plan?.running
                    ? 'Pause o plano por fases para acrescentar fases'
                    : d.plan
                      ? 'Acrescenta no fim do plano por fases (aba Desenho) a(s) fase(s) do que você escreveu; o plano atual não muda'
                      : 'Cria um plano por fases (aba Desenho) a partir do que você escreveu'
                }
                onClick={() => {
                  const text = msg
                  void act(() => window.api.planGenerate(d.id, text, true)).then(() => setTab('desenho'))
                  setLastSent(text)
                  setMsg('')
                }}
              >
                <Layers size={12} /> Virar fase(s)
              </Button>
              <Button size="sm" onClick={() => onQueue(d)} title="Deixa para o Claude fazer depois (de preferência quando você estiver Ausente)">
                <ListTodo size={12} /> Pôr na fila
              </Button>
              {busy?.what === 'dev' && (
                <Button size="sm" onClick={() => window.api.demandStop(d.id)}>
                  <Square size={12} /> Parar
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={working || (!!d.sessionId && !msg.trim() && !imgs.length)}
                data-testid="demand-send"
                onClick={() => {
                  send()
                  setLastSent(msg)
                  setMsg('')
                }}
              >
                {d.sessionId ? (
                  <>
                    <Send size={12} /> Enviar
                  </>
                ) : (
                  <>
                    <Play size={12} /> Começar a implementação
                  </>
                )}
              </Button>
            </div>
            </div>
            <p className="text-right text-[11px] text-zinc-500">
              Perguntar vai para a aba{' '}
              <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => setTab('conversa')}>
                Conversa
              </button>
              , onde dá para falar também com o ChatGPT ou o Gemini.
            </p>
          </div>
        </div>
  )
}

/** Mandar para testes/beta: junta a branch do card na branch do ambiente (variáveis branch_testes e branch_beta do projeto) */
function TestBranchBar({
  d,
  projects,
  companyRemote,
  act,
  onResult
}: Pick<DemandTabProps, 'd' | 'projects' | 'companyRemote' | 'act'> & { onResult: (r: OpResult) => void }) {
  const [checking, setChecking] = useState<string | null>(null)
  const p = projects.find((x) => x.id === d.projectId)
  const v = (k: string) => p?.vars.find((x) => x.key === k)?.value.trim() ?? ''
  const envs = (
    [
      ['testes', v('branch_testes')],
      ['beta', v('branch_beta')]
    ] as const
  ).filter(([, b]) => !!b)
  if (d.noCard) return null
  if (!envs.length) {
    return (
      <p className="hint text-[11px] text-zinc-500">
        Quer um botão para mandar esta branch para o ambiente de testes? No cadastro do projeto, crie a variável <code>branch_testes</code> (ex:
        homolog) e/ou <code>branch_beta</code>.
      </p>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="test-branch-bar">
      {envs.map(([stage, branch]) => (
        <Button
          key={stage}
          size="sm"
          title={`Junta a ${d.key} (só o que tem commit) na ${branch} do ${companyRemote} e envia. Feito numa cópia temporária: sua pasta não muda.`}
          disabled={checking !== null}
          onClick={async () => {
            // Confere antes (cópia temporária, sem enviar) para avisar de conflito já na confirmação
            setChecking(stage)
            const pre = await window.api.demandToTestBranch(d.id, stage, true)
            setChecking(null)
            if (!pre.ok) {
              onResult(pre)
              return
            }
            const left = (d.testChecklist ?? []).filter((x) => !x.done).length
            const warn = left ? `\n\nAtenção: ${left} item(ns) do checklist de testes ainda sem marcar.` : ''
            if (!window.confirm(`${pre.message}${warn}\n\nJuntar a ${d.key} na ${branch} (${companyRemote}) e enviar?\n\nSó vai o que já tem commit.`)) return
            void act(() => window.api.demandToTestBranch(d.id, stage))
          }}
        >
          {checking === stage ? <Loader2 size={12} className="animate-spin" /> : <Rocket size={12} />} Mandar para {stage} ({branch})
        </Button>
      ))}
    </div>
  )
}

/**
 * Entregar em 3 passos, na ordem, sem sair da aba: 1) commit  2) enviar para o seu remoto (push)  3) abrir o PR.
 * Cada passo diz o que falta e o que já foi feito.
 */
function DeliverSteps({
  d,
  git,
  companyRemote,
  splitRemotes,
  onCommit,
  onResult,
  onGitChanged
}: {
  d: Demand
  git: GitInfo
  companyRemote: string
  splitRemotes: boolean
  onCommit?: () => void
  onResult: (r: OpResult) => void
  onGitChanged: () => void
}) {
  const [pushing, setPushing] = useState(false)
  const committed = git.changed === 0
  const pushed = !!git.upstream && git.ahead === 0
  const step = (n: number, done: boolean, label: ReactNode, action?: ReactNode) => (
    <div className={cn('flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs', done ? 'border-line bg-bg/40' : 'border-violet/30 bg-violet/5')}>
      <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold', done ? 'bg-violet text-white' : 'border border-violet/50 text-purple')}>
        {done ? '✓' : n}
      </span>
      <span className={cn('min-w-0 flex-1', done ? 'text-zinc-500' : 'text-zinc-200')}>{label}</span>
      {action}
    </div>
  )
  return (
    <div className="space-y-1.5" data-testid="deliver-steps">
      <div className="text-[11px] font-medium tracking-wider text-zinc-500 uppercase">Entregar</div>
      {step(
        1,
        committed,
        committed ? 'Tudo com commit.' : `${git.changed} arquivo(s) sem commit.`,
        !committed && onCommit && (
          <Button size="sm" variant="primary" onClick={onCommit} data-testid="demand-commit">
            <GitCommitHorizontal size={12} /> Ver e fazer commit
          </Button>
        )
      )}
      {step(
        2,
        committed && pushed,
        pushed ? `Enviada para ${git.upstream}.` : git.upstream ? `${git.ahead} commit(s) para enviar.` : 'Ainda não foi enviada (push).',
        !pushed && (
          <Button
            size="sm"
            variant={committed ? 'primary' : 'outline'}
            disabled={pushing}
            title={splitRemotes ? 'Envia para o seu fork (nunca direto para o remoto da empresa)' : 'Envia a branch para o remoto'}
            data-testid="demand-push"
            onClick={async () => {
              if (!committed && !window.confirm(`Ainda há ${git.changed} arquivo(s) sem commit; eles NÃO vão no envio. Enviar mesmo assim?`)) return
              setPushing(true)
              const proj = d.projectId
              onResult(await window.api.pushBranch(proj))
              setPushing(false)
              onGitChanged()
            }}
          >
            {pushing ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Enviar (push)
          </Button>
        )
      )}
      {d.prUrl
        ? step(
            3,
            true,
            <>
              PR aberto:{' '}
              <button type="button" className="cursor-pointer text-purple hover:underline" onClick={() => window.api.openExternal(d.prUrl!)}>
                {d.prUrl.replace(/^https:\/\/github\.com\//, '')}
              </button>
            </>
          )
        : step(3, false, splitRemotes ? `Abrir o PR (do seu fork para o ${companyRemote}). O botão abaixo também envia a branch.` : 'Abrir o PR. O botão abaixo também envia a branch.')}
      {!d.prUrl && <PrBox d={d} onResult={onResult} />}
    </div>
  )
}
