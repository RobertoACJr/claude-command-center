import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Crosshair, Unlock, Archive, ArchiveRestore, Clock, Eye, EyeOff, CheckCircle2, ClipboardList, Copy, Download, ExternalLink, GitBranch, GitMerge, GitPullRequest, Lightbulb, ListTodo, Loader2, MessageSquare, MessageSquarePlus, Pause, PenLine, PictureInPicture2, Play, RotateCcw, Search, Send, Square, SquareTerminal, Trash2, Upload, LayoutDashboard, FileText, Braces, Hammer, FlaskConical, Monitor, History } from 'lucide-react'
import type { DemandWaitReason, Demand, DemandAi, DemandBusy, DemandPriority, DemandQueueCopy, DemandStatus, GitInfo, OpResult, PrComment, PrDraft, Project, ReviewAi } from '@shared/types'
import { looksLikeRule } from '@shared/text'
import { ShotsView } from './ShotsView'
import { cn, uid } from '../lib/utils'
import { onlyEnabled, useAis } from '../lib/ais'
import { DemandWorkBar } from './Worklog'
import { Button, Modal, MoreMenu } from './ui'
import { askText } from './AskText'
import { isOnBranch, WAIT_LABEL } from '@shared/order'
import { pendingQuestions } from '@shared/questions'

import { AI_LABEL, DEMAND_STATUS, Md, areaCls, days, fmtBytes, inputCls, newDemand, realDays, statusInfo, REVIEW_LABEL, type Tab, PrBadge } from './demand/shared'
import { AiRow, DemandImages, DoubtsBox, LearnBox, PrBox, PrCommentsBox, QueueCopyBox } from './demand/boxes'
import { ReviewTab } from './demand/ReviewTab'
import { ContextTab } from './demand/ContextTab'
import { AnalysisTab } from './demand/AnalysisTab'
import { DesignTab } from './demand/DesignTab'
import { ChatTab } from './demand/ChatTab'
import { WorkingBar } from './demand/WorkingBar'
import { ShareBox } from './demand/boxes'
import { planningMarkdown } from '@shared/planning'
import { SummaryTab } from './demand/SummaryTab'
import { DemandTabs, type DemandTabItem } from './demand/DemandTabs'
import { TestTab } from './demand/TestTab'
import { GitTab } from './demand/GitTab'
import { ContractTab } from './demand/ContractTab'
import { ClaudeSessionsList } from './ClaudeSessions'
import { DevTab } from './demand/DevTab'
import type { DemandTabProps } from './demand/tabProps'

// Quem importa daqui continua funcionando
export { DEMAND_STATUS, newDemand, statusInfo }

export function DemandModal({
  open,
  demand,
  isNew,
  busy,
  projects,
  currentBranch,
  onClose,
  onCreated,
  onOpenTerminal,
  onShowDiff,
  onDeleted,
  git,
  onGitChanged,
  onQueue,
  siblings = [],
  devOthers = []
}: {
  /** Outras demandas em dev (não pausadas) do mesmo projeto: "focar nesta" pausa elas */
  devOthers?: Demand[]
  /** Demandas do mesmo card em outros projetos (front e back) */
  siblings?: Demand[]
  onQueue: (d: Demand) => void
  git: GitInfo | null | undefined
  onGitChanged: () => void
  open: boolean
  demand: Demand | null
  isNew: boolean
  busy: DemandBusy | undefined
  projects: Project[]
  currentBranch: string | null | undefined
  onClose: () => void
  onCreated: (d: Demand) => void
  onOpenTerminal: (d: Demand) => void
  /** Tela de mudanças do projeto da demanda */
  onShowDiff?: (projectId: string, mode: 'local' | 'base', demand: { key: string; title: string }) => void
  onDeleted: () => void
}) {
  const [draft, setDraft] = useState<Demand | null>(demand)
  const [tab, setTab] = useState<Tab>('contexto')
  // Trocar de aba lembra qual era (por demanda), para abrir no mesmo lugar da próxima vez
  const goTab = (t: Tab) => {
    setTab(t)
    if (demand?.id)
      try {
        localStorage.setItem(`helice.demandTab.${demand.id}`, t)
      } catch {
        /* sem armazenamento */
      }
  }
  const [result, setResult] = useState<OpResult | null>(null)
  const [msg, setMsg] = useState('')
  const [base, setBase] = useState('')
  const [editDesign, setEditDesign] = useState(false)
  const [conflicts, setConflicts] = useState<string[]>([])
  /** Última mensagem que você mandou ao Claude (para sugerir "ensinar ao projeto") */
  const [lastSent, setLastSent] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastId = useRef<string | null>(null)
  /** Abrir já numa aba (ex: depois de trazer uma conversa → Conversa) */
  useEffect(() => {
    const h = (e: Event) => setTab((e as CustomEvent).detail as Tab)
    window.addEventListener('helice:demand-tab', h)
    return () => window.removeEventListener('helice:demand-tab', h)
  }, [])

  // Troca de demanda: recomeça; atualização vinda do app (IA terminou): aceita se não houver edição pendente
  useEffect(() => {
    if (!demand) return setDraft(null)
    if (lastId.current !== demand.id) {
      lastId.current = demand.id
      setDraft(demand)
      // Volta na aba em que você estava nesta demanda; senão: em andamento abre no Resumo, nova no contexto
      let last: Tab | null = null
      try {
        last = isNew ? null : (localStorage.getItem(`helice.demandTab.${demand.id}`) as Tab | null)
      } catch {
        /* sem armazenamento */
      }
      setTab(isNew ? 'contexto' : last || (demand.plan?.phases.length || demand.devLog?.length ? 'resumo' : demand.analysis ? 'analise' : 'contexto'))
      setResult(null)
      setMsg('')
      setEditDesign(false)
      return
    }
    if (!timer.current) setDraft(demand)
  }, [demand, isNew])

  // Quando a tarefa termina, some o aviso "Analisando…" (o resultado já aparece na própria aba)
  const busyWhat = busy?.what
  useEffect(() => {
    if (!busyWhat) setResult((r) => (r?.ok ? null : r))
  }, [busyWhat])

  const [syncLinked, setSyncLinked] = useState(true)

  if (!open || !draft) return null
  const d = draft
  const project = projects.find((p) => p.id === d.projectId)
  const working = !!busy
  // Remotos (variáveis remoto_empresa / remoto_fork) e projetos ligados, como o app principal calcula
  const varOf = (k: string) => project?.vars.find((v) => v.key === k)?.value.trim() || ''
  const forkRemote = varOf('remoto_fork') || varOf('remote') || 'origin'
  const companyRemote = varOf('remoto_empresa') || forkRemote
  const splitRemotes = companyRemote !== forkRemote
  const linkedProjects = project
    ? projects.filter(
        (o) => o.id !== project.id && ((project.linkedProjectIds ?? []).includes(o.id) || (o.linkedProjectIds ?? []).includes(project.id))
      )
    : []
  const goBranch = async (opts: { base?: string; createOnCompany?: boolean }) => {
    await flush(d)
    const r = await window.api.demandBranch(d.id, { ...opts, linked: syncLinked })
    if (r.needsCompanyBranch) {
      const ok = confirm(
        `${r.message}\n\nCriar ${d.key} no ${companyRemote} a partir da ${git?.base ?? 'principal'} de lá? ` +
          `É um push para o remoto da empresa, o mesmo que criar a branch pelo site.`
      )
      if (ok) {
        setResult(await window.api.demandBranch(d.id, { createOnCompany: true, linked: syncLinked }))
      } else {
        setResult({ ok: false, message: `Nada feito. Crie ${d.key} no site da empresa e clique de novo, ou crie só local.` })
      }
    } else setResult(r)
    onGitChanged()
  }
  // Estudo (sem card): basta um título; o número ESTUDO-n vem sozinho
  const keyOk = d.noCard ? !!d.title.trim() : /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(d.key.trim())

  const flush = async (next: Demand) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (!isNew) await window.api.saveDemand(next)
  }
  const change = (patch: Partial<Demand>) => {
    const next = { ...d, ...patch }
    setDraft(next)
    if (isNew) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      window.api.saveDemand(next)
    }, 600)
  }
  const act = async (fn: () => Promise<OpResult>) => {
    await flush(d)
    setResult(await fn())
  }

  const create = async () => {
    const fresh = { ...d, key: d.noCard ? '' : d.key.trim().toUpperCase() }
    const list = await window.api.saveDemand(fresh)
    // O número do estudo é dado pelo app
    const saved = list.find((x) => x.id === fresh.id) ?? fresh
    onCreated(saved)
    if (saved.noCard) {
      setResult({ ok: true, message: `Estudo ${saved.key} criado. Quando virar card, ligue ao Jira na aba Contexto.` })
      return
    }
    const r = await window.api.demandFetchJira(fresh.id)
    setResult(r.ok ? r : { ok: false, message: r.message + ' Você pode colar a descrição em Contexto.' })
  }

  /** O que as abas (Contexto, Análise, Desenho, Dev) usam */
  const tabProps: DemandTabProps = {
    onCommit: onShowDiff && project ? () => onShowDiff(project.id, 'local', { key: d.key, title: d.title || d.jira?.summary || '' }) : undefined, d, isNew, tab, setTab: goTab, act, change, flush, projects, setResult, working, busy, editDesign, setEditDesign, base, setBase, companyRemote, splitRemotes, conflicts, setConflicts, currentBranch, git, goBranch, linkedProjects, msg, setMsg, onGitChanged, onOpenTerminal, onQueue, setLastSent, syncLinked, setSyncLinked }

  const busyLabel = busy
    ? {
        jira: 'Buscando no Jira…',
        analysis: `${AI_LABEL[d.ai]} analisando…`,
        design: `${AI_LABEL[d.ai]} desenhando…`,
        dev: 'Claude trabalhando…',
        branch: 'Mexendo no git…',
        review: 'Revisando o código…',
        plan: 'Dividindo em fases…',
        plancheck: 'Conferindo no código o que já foi feito…',
        browsertest: 'Testando no navegador…',
        compact: 'Compactando a conversa…',
        ask: 'Respondendo sua pergunta…',
        contract: `${AI_LABEL[d.ai]} montando o contrato de API…`
      }[busy.what]
    : ''

  // Abas agrupadas pelo fluxo; cada uma mostra contagem e se está pronta, rodando ou pedindo atenção
  const planN = d.plan?.phases.length ?? 0
  const planDone = d.plan?.phases.filter((p) => p.status === 'feita' || p.status === 'aguardando').length ?? 0
  const openFindings = (d.findings ?? []).filter((f) => f.status !== 'resolvido' && f.status !== 'descartado')
  const busyTab: Partial<Record<DemandBusy['what'], Tab>> = {
    analysis: 'analise',
    design: 'desenho',
    plan: 'desenho',
    dev: 'dev',
    review: 'revisao',
    ask: 'conversa',
    contract: 'contrato',
    browsertest: 'testar',
    plancheck: 'resumo',
    compact: 'dev',
    jira: 'contexto'
  }
  const runningTab = busy ? busyTab[busy.what] : undefined
  const I = 13
  const tabItems: DemandTabItem[] = ([
    { id: 'resumo', label: 'Resumo', title: 'Resumo: onde a demanda está', icon: <LayoutDashboard size={I} />, group: 'inicio', badge: planN ? `${planDone}/${planN}` : undefined },
    { id: 'contexto', label: 'Card', title: 'Card e contexto', icon: <FileText size={I} />, group: 'planejar', state: d.jira || d.context.trim() ? 'done' : undefined },
    { id: 'analise', label: 'Análise', title: 'Análise e estimativa', icon: <Search size={I} />, group: 'planejar', state: d.analysis ? 'done' : undefined },
    { id: 'desenho', label: 'Desenho', title: 'Desenho e plano por fases', icon: <PenLine size={I} />, group: 'planejar', state: d.design ? 'done' : undefined },
    { id: 'contrato', label: 'Contrato', title: 'Contrato de API (front e back)', icon: <Braces size={I} />, group: 'planejar', badge: d.contract?.endpoints.length ? String(d.contract.endpoints.length) : undefined },
    {
      id: 'dev',
      label: 'Implementação',
      title: pendingQuestions(d).length ? 'O Claude fez pergunta(s) para você' : 'Implementação (branch, Claude, commit, PR)',
      icon: <Hammer size={I} />,
      group: 'fazer',
      badge: pendingQuestions(d).length ? '?' : undefined,
      state: pendingQuestions(d).length ? 'alert' : d.devLog?.length ? 'done' : undefined
    },
    { id: 'git', label: 'Git', title: 'Git: branch, alterações, commits, puxar e enviar (este projeto e os vinculados)', icon: <GitBranch size={I} />, group: 'fazer', badge: git?.changed ? String(git.changed) : undefined },
    { id: 'testar', label: 'Testar', title: 'Testes, ajustes e teste no navegador', icon: <FlaskConical size={I} />, group: 'fazer', badge: openFindings.length ? String(openFindings.length) : undefined, state: openFindings.length ? 'alert' : undefined },
    { id: 'revisao', label: 'Revisão', title: 'Revisão de código e do PR', icon: <GitPullRequest size={I} />, group: 'fazer' },
    { id: 'conversa', label: 'Conversa', title: 'Conversa sobre a demanda (só leitura)', icon: <MessageSquare size={I} />, group: 'apoio', badge: d.chat?.length ? String(Math.ceil(d.chat.length / 2)) : undefined, state: d.chatPending ? 'running' : undefined },
    ...(project && project.kind !== 'outro'
      ? [{ id: 'telas' as Tab, label: project.kind === 'back' ? 'API' : 'Telas', title: project.kind === 'back' ? 'API' : project.kind === 'front' ? 'Telas' : 'Telas e API', icon: <Monitor size={I} />, group: 'apoio' as const }]
      : []),
    { id: 'linha', label: 'Histórico', title: 'Linha do tempo', icon: <History size={I} />, group: 'apoio' }
  ] as DemandTabItem[]).map((t) => (t.id === runningTab ? { ...t, state: 'running' as const } : t))

  return (
    <Modal
      open={open}
      onClose={async () => {
        await flush(d)
        onClose()
      }}
      title={isNew ? (d.noCard ? 'Novo estudo' : 'Nova demanda') : `${d.key} · ${d.title || d.jira?.summary || 'Demanda'}`}
      icon={<ClipboardList size={16} />}
      width="max-w-5xl"
      maxKey="demanda"
      footer={
        isNew ? (
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button variant="primary" disabled={!keyOk} onClick={create} data-testid="demand-create">
              Criar demanda
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            {/* Planejamento em .md: mandar para alguém revisar (com o Claude dele) e trazer de volta */}
            <div className="flex items-center gap-1" data-testid="planning-md">
              <span className="mr-1 text-[11px] text-zinc-500">Planejamento .md:</span>
              <Button
                size="sm"
                variant="ghost"
                title="Copia contexto, análise, respostas, desenho, contrato e plano num markdown só"
                onClick={() => {
                  void navigator.clipboard.writeText(planningMarkdown(d))
                  setResult({ ok: true, message: 'Planejamento copiado em markdown.' })
                }}
              >
                <Copy size={12} /> Copiar
              </Button>
              <Button size="sm" variant="ghost" title="Salva um .md para mandar a alguém revisar" onClick={async () => setResult(await window.api.demandExportMd(d.id))}>
                <Download size={12} /> Salvar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={working}
                title="Traz de volta o .md editado: contexto, análise, respostas e desenho (as versões anteriores ficam para comparar)"
                onClick={async () => setResult(await window.api.demandImportMd(d.id))}
              >
                <Upload size={12} /> Importar editado
              </Button>
            </div>
            <span className="text-[11px] text-zinc-500">Salva sozinho · fica só neste PC</span>
          </div>
        )
      }
    >
      {isNew && (
        <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300" title="Para analisar um fluxo, investigar algo ou rascunhar uma ideia. Ganha o número ESTUDO-n e vira demanda quando o card existir.">
          <input type="checkbox" checked={!!d.noCard} onChange={(e) => change({ noCard: e.target.checked, key: '' })} data-testid="demand-nocard" />
          Ainda sem card (estudo): analisar um fluxo, investigar algo… vira demanda depois
        </label>
      )}
      {/* Cabeçalho: número, título, etapa, IA */}
      <div className={cn('grid gap-2', isNew ? 'grid-cols-[140px_minmax(0,1fr)_150px]' : 'grid-cols-[140px_minmax(0,1fr)_150px_110px_auto_auto_auto]')}>
        <input
          data-testid="demand-key"
          className={inputCls + ' font-mono uppercase'}
          value={d.key}
          disabled={!isNew || !!d.noCard}
          placeholder={d.noCard ? 'ESTUDO-…' : 'WEB-482'}
          onChange={(e) => change({ key: e.target.value.toUpperCase().replace(/\s/g, '') })}
          title="Número do card no Jira. Também vira o nome da branch."
        />
        <input
          className={inputCls}
          value={d.title}
          placeholder={d.noCard ? 'Sobre o que é o estudo (ex: entender o fluxo de checkout)' : d.jira?.summary || 'Título (vem do Jira se estiver configurado)'}
          onChange={(e) => change({ title: e.target.value })}
        />
        <select
          className={inputCls}
          value={d.status}
          onChange={(e) => change({ status: e.target.value as DemandStatus })}
          title="Etapa da demanda"
        >
          {DEMAND_STATUS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        {!isNew && (
          <>
            <select
              className={inputCls}
              value={d.priority ?? 'normal'}
              onChange={(e) => change({ priority: e.target.value as DemandPriority })}
              title="Prioridade (ordem nas listas e no quadro)"
              data-testid="demand-priority"
            >
              <option value="alta">↑ Alta</option>
              <option value="normal">Normal</option>
              <option value="baixa">↓ Depois</option>
            </select>
            <button
              type="button"
              title="Janela flutuante: acompanhar esta demanda por cima das outras janelas"
              data-testid="demand-mini"
              onClick={() => void window.api.miniOpen(d.id)}
              className="flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line px-2.5 text-zinc-300 hover:bg-white/5"
            >
              <PictureInPicture2 size={13} />
            </button>
            <button
              type="button"
              data-testid="demand-pause"
              title={d.paused ? 'Retomar: volta para a lista normal' : 'Pausar: não está sendo feita agora (vai para o fim das listas, sem aviso de parada; pausa o plano por fases)'}
              onClick={async () => {
                if (d.paused) return change({ paused: null })
                const r = await askText({
                  title: `Pausar ${d.key}`,
                  placeholder: 'Motivo (opcional)',
                  confirmLabel: 'Pausar',
                  check: working ? { label: 'Parar também o que o Claude está fazendo agora', initial: true } : undefined
                })
                if (!r) return
                change({ paused: { at: Date.now(), note: r.text || undefined } })
                if (d.plan?.running) await window.api.planPause(d.id)
                if (r.checked) await window.api.demandStop(d.id)
                // A jornada não segue contando numa demanda pausada
                if ((await window.api.worklogState()).active?.demandId === d.id) await window.api.worklogStop()
              }}
              className={cn(
                'flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs',
                d.paused ? 'border-amber-400/50 text-amber-200 hover:bg-amber-400/10' : 'border-line text-zinc-300 hover:bg-white/5'
              )}
            >
              {d.paused ? <Play size={12} /> : <Pause size={12} />}
              <span className="hidden lg:inline">{d.paused ? 'Retomar' : 'Pausar'}</span>
            </button>
            <MoreMenu
              testId="demand-more"
              title="Aguardando, ocultar, arquivar, excluir"
              items={[
                ...(Object.keys(WAIT_LABEL) as DemandWaitReason[]).map((r) => ({
                  label: d.waiting?.reason === r ? `${WAIT_LABEL[r]} ✓` : WAIT_LABEL[r],
                  icon: <Clock size={12} />,
                  testId: `demand-wait-${r}`,
                  onClick: async () => {
                    if (d.waiting?.reason === r) return change({ waiting: null })
                    const a = await askText({ title: WAIT_LABEL[r], placeholder: 'Detalhe (opcional, ex: quem ou o quê)', initial: d.waiting?.note })
                    if (!a) return
                    change({ waiting: { reason: r, at: Date.now(), note: a.text || undefined } })
                  }
                })),
                ...(d.waiting ? [{ label: 'Não está mais esperando', icon: <Play size={12} />, onClick: () => change({ waiting: null }) }] : []),
                'sep' as const,
                {
                  label: devOthers.length ? `Focar nesta (vai para a branch e pausa ${devOthers.length} outra(s) em dev)` : 'Focar nesta (vai para a branch dela)',
                  icon: <Crosshair size={12} />,
                  hint: devOthers.length ? `Pausa: ${devOthers.map((x) => x.key).join(', ')}` : undefined,
                  testId: 'demand-focus',
                  onClick: async () => {
                    if (devOthers.length && !confirm(`Focar em ${d.key}: ir para a branch dela e pausar ${devOthers.map((x) => x.key).join(', ')}?`)) return
                    if (!isOnBranch(d, currentBranch)) await goBranch({})
                    const at = Date.now()
                    for (const x of devOthers) await window.api.saveDemand({ ...x, paused: { at, note: `pausada para focar em ${d.key}` } })
                    if (d.status !== 'dev' || d.paused) change({ status: 'dev', paused: null })
                  }
                },
                {
                  label: d.autoApprove ? 'Voltar a pedir aprovação' : 'Aprovar tudo nesta demanda',
                  icon: <Unlock size={12} />,
                  hint: 'Implementação, fases e fila desta demanda não pedem mais permissão (push, apagar e reset continuam pedindo)',
                  testId: 'demand-autoapprove',
                  onClick: () => change({ autoApprove: !d.autoApprove })
                },
                {
                  label: d.hidden ? 'Mostrar no painel principal' : 'Ocultar do painel principal',
                  icon: d.hidden ? <Eye size={12} /> : <EyeOff size={12} />,
                  hint: 'Some da lista do projeto e da janela flutuante, mas continua no quadro',
                  testId: 'demand-hide',
                  onClick: () => change({ hidden: !d.hidden })
                },
                {
                  label: d.archived ? 'Desarquivar' : 'Arquivar',
                  icon: d.archived ? <ArchiveRestore size={12} /> : <Archive size={12} />,
                  hint: 'Arquivada sai do quadro e das listas (fica em Quadro → Arquivadas, dá para voltar)',
                  testId: 'demand-archive',
                  onClick: async () => {
                    if (d.archived) return change({ archived: null })
                    if (d.plan?.running) await window.api.planPause(d.id)
                    await flush({ ...d, archived: { at: Date.now() } })
                    onClose()
                  }
                },
                'sep' as const,
                {
                  label: 'Excluir demanda',
                  icon: <Trash2 size={12} />,
                  danger: true,
                  testId: 'demand-delete',
                  onClick: async () => {
                    if (!confirm(`Excluir a demanda ${d.key}? Isso apaga a análise, o desenho e as conversas dela e não dá para desfazer. A branch e o código não são tocados.`)) return
                    await window.api.deleteDemand(d.id)
                    onDeleted()
                  }
                }
              ]}
            />
          </>
        )}
      </div>
      {!isNew && (d.waiting || d.archived || d.hidden || d.autoApprove) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]" data-testid="demand-flags">
          {d.waiting && (
            <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-400/5 px-1.5 py-0.5 text-sky-200">
              <Clock size={11} /> {WAIT_LABEL[d.waiting.reason]}
              {d.waiting.note ? ` · ${d.waiting.note}` : ''} · desde {new Date(d.waiting.at).toLocaleDateString()}
              <button type="button" className="ml-1 cursor-pointer text-sky-300 hover:underline" onClick={() => change({ waiting: null })}>
                liberar
              </button>
            </span>
          )}
          {d.archived && (
            <span className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-zinc-400">
              <Archive size={11} /> Arquivada em {new Date(d.archived.at).toLocaleDateString()}
              <button type="button" className="ml-1 cursor-pointer text-purple hover:underline" onClick={() => change({ archived: null })}>
                desarquivar
              </button>
            </span>
          )}
          {d.autoApprove && (
            <span className="inline-flex items-center gap-1 rounded-md border border-violet/40 bg-violet/10 px-1.5 py-0.5 text-purple">
              <Unlock size={11} /> Aprovando tudo nesta demanda (menos push, apagar e reset)
              <button type="button" className="ml-1 cursor-pointer hover:underline" onClick={() => change({ autoApprove: false })}>
                desligar
              </button>
            </span>
          )}
          {d.hidden && (
            <span className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-zinc-400">
              <EyeOff size={11} /> Oculta do painel
              <button type="button" className="ml-1 cursor-pointer text-purple hover:underline" onClick={() => change({ hidden: false })}>
                mostrar
              </button>
            </span>
          )}
        </div>
      )}
      {!isNew && d.paused && (
        <p className="text-[11px] text-amber-200/80">
          Pausada desde {new Date(d.paused.at).toLocaleDateString()}
          {d.paused.note ? ` · ${d.paused.note}` : ''}
        </p>
      )}
      {!isNew && <DemandWorkBar demandId={d.id} jiraKey={d.key} stage={d.status} onResult={setResult} />}
      {!isNew && (
        <WorkingBar
          d={d}
          busy={busy}
          label={busyLabel}
          result={result}
          onClearResult={() => setResult(null)}
          onOpenTerminal={() => onOpenTerminal(d)}
          onGoChat={() => setTab('conversa')}
        />
      )}
      {isNew && result && (
        <div className={cn('rounded-lg border px-3 py-2 text-xs', result.ok ? 'border-violet/30 bg-violet/5 text-zinc-200' : 'border-rose-400/30 bg-rose-500/5 text-rose-200')}>
          {result.message}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
        <span>Projeto: {project?.name ?? '?'}</span>
        {isOnBranch(d, currentBranch) && (
          <span className="inline-flex items-center gap-1 rounded-md bg-violet/25 px-1.5 py-px text-white" title="É a branch atual do projeto">
            <GitBranch size={10} /> em foco
          </span>
        )}
        <StatusChips d={d} goTab={goTab} />
        <PrBadge s={d.prStatus} />
        {d.hours && <span>· estimativa {d.hours}h ({days(d.hours)})</span>}
        {realDays(d) !== null && (
          <span title="Dias úteis desde que entrou em Em dev (até Feita, ou até hoje)">
            · real {String(realDays(d)).replace('.', ',')} dia(s) útil(eis)
          </span>
        )}
        {d.prUrl && (
          <button type="button" className="inline-flex cursor-pointer items-center gap-1 text-purple hover:underline" onClick={() => window.api.openExternal(d.prUrl!)}>
            · PR <ExternalLink size={10} />
          </button>
        )}
        {d.jira?.url && (
          <button type="button" className="inline-flex cursor-pointer items-center gap-1 text-purple hover:underline" onClick={() => window.api.openExternal(d.jira!.url)}>
            · abrir no Jira <ExternalLink size={10} />
          </button>
        )}
      </div>

      {!isNew && <DemandTabs tabs={tabItems} tab={tab} setTab={goTab} />}


      {/* ---------------- Card e contexto ---------------- */}
      {(isNew || tab === 'contexto') && (
        <ContextTab {...tabProps} />
      )}

      {/* ---------------- Análise e estimativa ---------------- */}
      {!isNew && tab === 'analise' && (
        <AnalysisTab {...tabProps} />
      )}

      {/* ---------------- Desenho ---------------- */}
      {!isNew && tab === 'desenho' && (
        <DesignTab {...tabProps} />
      )}

      {/* ---------------- Implementação ---------------- */}
      {!isNew && tab === 'dev' && (
        <DevTab {...tabProps} />
      )}

      {!isNew && tab === 'testar' && <TestTab {...tabProps} />}

      {!isNew && tab === 'git' && (
        <GitTab {...tabProps} onShowDiff={onShowDiff ? (pid, mode) => onShowDiff(pid, mode, { key: d.key, title: d.title || d.jira?.summary || '' }) : undefined} />
      )}

      {!isNew && tab === 'dev' && project && <LearnBox projectId={project.id} memoryFile={project.memoryFile} suggestion={looksLikeRule(lastSent) ? lastSent : ''} onResult={setResult} />}

      {/* ---------------- Revisão ---------------- */}
      {!isNew && tab === 'revisao' && (
        <>
          <ReviewTab d={d} working={working} reviewing={busy?.what === 'review'} onAi={(reviewAi) => change({ reviewAi })} onResult={setResult} flush={() => flush(d)} onShowDiff={onShowDiff && project ? () => onShowDiff(project.id, 'base', { key: d.key, title: d.title || d.jira?.summary || '' }) : undefined} />
          <PrBox d={d} onResult={setResult} />
          <PrCommentsBox d={d} working={working} onResult={setResult} />
        </>
      )}

      {!isNew && tab === 'resumo' && <SummaryTab d={d} busy={busy} working={working} act={act} setTab={goTab} />}

      {!isNew && tab === 'contrato' && <ContractTab d={d} change={change} act={act} working={working} busy={busy} setResult={setResult} siblings={siblings} projects={projects} goTab={goTab} />}

      {!isNew && tab === 'conversa' && <ChatTab d={d} change={change} setResult={setResult} />}

      {!isNew && tab === 'telas' && project && <ShotsView project={project} demandId={d.id} />}

      {/* ---------------- Linha do tempo ---------------- */}
      {!isNew && tab === 'linha' && (
        <div className="space-y-1">
          {[...d.timeline].reverse().map((t, i) => (
            <div key={i} className="flex gap-3 text-xs">
              <span className="w-32 shrink-0 text-zinc-500">{new Date(t.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span className="text-zinc-300">{t.text}</span>
            </div>
          ))}
          {!d.timeline.length && <p className="text-xs text-zinc-500">Nada ainda.</p>}
          <p className="pt-2 text-[11px] text-zinc-500">
            <MessageSquarePlus size={11} className="inline" /> Execuções desta demanda também ficam no Histórico (busque por {d.key}).
          </p>
          <div className="pt-3">
            <ShareBox d={d} onResult={setResult} />
          </div>
          {project && (
            <div className="space-y-2 pt-3">
              <div className="text-xs font-semibold text-zinc-200">Conversas do Claude Code desta demanda</div>
              <p className="text-[11px] text-zinc-500">Implementação, fila, conversa e o que você fez no terminal na branch {d.key}, guardado neste PC.</p>
              <ClaudeSessionsList projectId={project.id} demandId={d.id} compact />
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

/** Prints colados na demanda */

/** Resumo de onde a demanda está, numa linha: fases, ajustes, checklist (clique leva à aba) */
function StatusChips({ d, goTab }: { d: Demand; goTab: (t: Tab) => void }) {
  const chips: Array<{ text: string; tab: Tab; tip: string; hot?: boolean }> = []
  const ph = d.plan?.phases ?? []
  if (ph.length) {
    const done = ph.filter((p) => p.status === 'feita').length
    const run = ph.findIndex((p) => p.status === 'rodando')
    const wait = ph.findIndex((p) => p.status === 'aguardando')
    const fail = ph.some((p) => p.status === 'falhou')
    chips.push({
      text: run >= 0 ? `fase ${run + 1}/${ph.length} rodando` : wait >= 0 ? `fase ${wait + 1}/${ph.length} esperando liberar` : fail ? `plano com falha (${done}/${ph.length})` : `plano ${done}/${ph.length}`,
      tab: 'desenho',
      tip: 'Plano por fases',
      hot: run >= 0 || wait >= 0 || fail
    })
  }
  const open = (d.findings ?? []).filter((f) => f.status === 'aberto' || f.status === 'conferir').length
  if (open) chips.push({ text: `${open} ajuste(s) em aberto`, tab: 'testar', tip: 'Erros e melhorias anotados nos testes', hot: true })
  const left = (d.testChecklist ?? []).filter((x) => !x.done).length
  if (d.testChecklist?.length) chips.push({ text: left ? `checklist ${d.testChecklist.length - left}/${d.testChecklist.length}` : 'checklist ok', tab: 'testar', tip: 'Como testar' })
  const qs = pendingQuestions(d).length
  if (qs) chips.push({ text: `${qs} pergunta(s) do Claude para você`, tab: 'dev', tip: 'Na Implementação', hot: true })
  if (d.design.trim() && !d.designApproved) chips.push({ text: 'desenho esperando aprovação', tab: 'desenho', tip: 'Aprovar o desenho', hot: true })
  return (
    <>
      {chips.map((c) => (
        <button
          key={c.text}
          type="button"
          title={c.tip}
          onClick={() => goTab(c.tab)}
          className={cn('cursor-pointer rounded-md border px-1.5 py-px hover:border-violet/50', c.hot ? 'border-violet/40 bg-violet/10 text-purple' : 'border-line text-zinc-400')}
        >
          {c.text}
        </button>
      ))}
    </>
  )
}
