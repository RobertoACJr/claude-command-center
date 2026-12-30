import { randomBytes, randomUUID } from 'crypto'
import { mergeChecklist } from '../shared/checklist'
import { contractForContext, contractMarkdown, integratePrompt, normContract, parseContractJson } from '../shared/contract'
import { trackingMarkdown } from '../shared/planning'
import { checkoutRelated, relatedSnapshot, relatedStatus, removeSnapshot } from './refsnap'
import { accuracyByType } from '../shared/estimates'
export { mergeChecklist, testItems } from '../shared/checklist'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { writeFileAtomic } from './fsutil'
import { join, resolve, sep } from 'path'
import { isBugLike } from '../shared/order'
import { REPLY_RULES } from '../shared/questions'
import type { BrowserTest, ChatMsg, DemandFinding, ClaudeSessionMsg, Demand, DemandAi, DemandDoc, DevLogEntry, JiraRelated, DemandPlan, DemandBusy, DemandJira, DemandQueueCopy, DemandReview, DemandStatus, DemandTiming, DemandType, OpResult, PrComment, PrDraft, Project, RelatedBranch, ReviewAi, RunEvent, TaskTier, TestResult, DemandWaitReason, PrStatus } from '../shared/types'
import { mockInitScript, mocksFrom, type ApiMock } from '../shared/mockscript'
import { spawn } from 'child_process'
import { baseBranch, bringQueueToBranch, dirSize, fetchRemoteBranch, git, gitInfo, githubRepoOf, goToDemandBranch, linkedProjectsOf, queueAhead, remotesOf, remoteUrl, removeWorktree, updateWithBase, type DemandBranchResult } from './git'
import { readGuides } from './guides'
import type { RunManager } from './runner'
import { normPlan, parsePlan, planPrompt, keptPhases, mergeReplan, appendPhases, appendPrompt } from './plan'
import { secrets } from './secrets'
import { jiraConfigured } from './jira'
import { store } from './store'

const STATUSES: DemandStatus[] = ['nova', 'estimada', 'desenhada', 'dev', 'revisao', 'teste', 'beta', 'feita']
const WAIT_REASONS: DemandWaitReason[] = ['fila', 'resposta', 'review', 'deploy', 'dependencia', 'bloqueada']
const TYPES: DemandType[] = ['feature', 'melhoria', 'bug', 'hotfix', 'refatoracao', 'tarefa', 'investigacao', 'suporte', 'documentacao', 'testes']
const AIS: DemandAi[] = ['claude', 'codex', 'gemini']
const REVIEW_AIS: ReviewAi[] = ['claude', 'codex', 'gemini', 'dupla']
/** Diff máximo colado no prompt da revisão (o resto a IA lê nos arquivos) */
const MAX_DIFF = 150_000

/** Marcadores que a IA usa para devolver o documento (o resto é a "conversa" dela enquanto lê o código) */
const OPEN = '<<<RESULTADO'
const CLOSE = 'RESULTADO>>>'

/** Número de card no formato do Jira, que também vira nome de branch */
export const CARD_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/

/** Próximo número de estudo livre: ESTUDO-1, ESTUDO-2… */
export function nextStudyKey(list: Pick<Demand, 'key'>[]): string {
  const n = list.map((d) => d.key.match(/^ESTUDO-(\d+)$/)?.[1]).filter(Boolean).map(Number)
  return `ESTUDO-${(n.length ? Math.max(...n) : 0) + 1}`
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function normDemand(r: Partial<Demand>): Demand {
  const now = Date.now()
  return {
    id: str(r.id) || randomUUID(),
    projectId: str(r.projectId),
    key: str(r.key).trim().toUpperCase(),
    title: str(r.title),
    status: STATUSES.includes(r.status as DemandStatus) ? (r.status as DemandStatus) : 'nova',
    jira: r.jira && typeof r.jira === 'object' ? (r.jira as DemandJira) : null,
    context: str(r.context),
    transcript: str(r.transcript),
    refProjectIds: Array.isArray(r.refProjectIds) ? r.refProjectIds.filter((x) => typeof x === 'string') : [],
    ai: AIS.includes(r.ai as DemandAi) ? (r.ai as DemandAi) : 'claude',
    analysis: str(r.analysis),
    aiHours: num(r.aiHours),
    hours: num(r.hours),
    design: str(r.design),
    designApproved: Boolean(r.designApproved),
    sessionId: str(r.sessionId) || null,
    review: r.review && typeof r.review === 'object' && typeof (r.review as DemandReview).text === 'string' ? (r.review as DemandReview) : null,
    reviewAi: REVIEW_AIS.includes(r.reviewAi as ReviewAi) ? (r.reviewAi as ReviewAi) : 'claude',
    queueSessionId: str(r.queueSessionId) || null,
    prUrl: str(r.prUrl) || null,
    prStatus:
      r.prStatus && ['OPEN', 'MERGED', 'CLOSED'].includes(r.prStatus.state)
        ? { state: r.prStatus.state, draft: !!r.prStatus.draft, review: str(r.prStatus.review), checks: (['ok', 'fail', 'pending'] as const).find((x) => x === r.prStatus!.checks) ?? '', at: Number(r.prStatus.at) || 0 }
        : null,
    statusLog: Array.isArray(r.statusLog) ? r.statusLog.filter((x) => x && typeof x.at === 'number').slice(-100) : [],
    type: TYPES.includes(r.type as DemandType) ? (r.type as DemandType) : 'feature',
    doubtsText: typeof r.doubtsText === 'string' ? r.doubtsText.slice(0, 20_000) : '',
    doubtsAnswers: typeof r.doubtsAnswers === 'string' ? r.doubtsAnswers.slice(0, 20_000) : '',
    testChecklist: Array.isArray(r.testChecklist)
      ? (r.testChecklist as unknown[])
          .filter((x): x is { text: string; done?: boolean } => !!x && typeof (x as { text?: unknown }).text === 'string')
          .slice(0, 60)
          .map((x) => ({ text: x.text.slice(0, 500), done: Boolean(x.done) }))
      : [],
    analysisPrev: prevOf(r.analysisPrev),
    prReview: prReviewOf(r.prReview),
    share:
      r.share && typeof r.share === 'object' && /^[0-9a-f]{20,40}$/i.test(String((r.share as { gistId?: unknown }).gistId))
        ? { gistId: String(r.share.gistId), url: String(r.share.url ?? ''), auto: r.share.auto !== false, at: Number(r.share.at) || 0 }
        : null,
    contract: normContract(r.contract),
    contractContext: typeof r.contractContext === 'string' ? r.contractContext.slice(0, 20_000) : '',
    contractIntegrated:
      r.contractIntegrated && typeof r.contractIntegrated.at === 'number' && normContract(r.contractIntegrated.contract)
        ? { at: r.contractIntegrated.at, contract: normContract(r.contractIntegrated.contract)! }
        : null,
    findings: Array.isArray(r.findings)
      ? (r.findings as DemandFinding[]).filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string').slice(-200)
      : [],
    chatCanEdit: r.chatCanEdit === true,
    devSummary: r.devSummary && typeof r.devSummary.text === 'string' ? r.devSummary : null,
    chatSummary: r.chatSummary && typeof r.chatSummary.text === 'string' ? r.chatSummary : null,
    priority: r.priority === 'alta' || r.priority === 'baixa' ? r.priority : 'normal',
    rank: typeof r.rank === 'number' && Number.isFinite(r.rank) ? r.rank : undefined,
    paused:
      r.paused && typeof r.paused === 'object' && typeof (r.paused as { at?: unknown }).at === 'number'
        ? { at: (r.paused as { at: number }).at, note: typeof (r.paused as { note?: unknown }).note === 'string' ? (r.paused as { note: string }).note.slice(0, 300) : undefined }
        : null,
    waiting:
      r.waiting && WAIT_REASONS.includes(r.waiting.reason) && typeof r.waiting.at === 'number'
        ? { reason: r.waiting.reason, at: r.waiting.at, ...(typeof r.waiting.note === 'string' && r.waiting.note.trim() ? { note: r.waiting.note.trim().slice(0, 300) } : {}) }
        : null,
    archived: r.archived && typeof r.archived.at === 'number' ? { at: r.archived.at } : null,
    hidden: r.hidden === true,
    autoApprove: r.autoApprove === true,
    testUrl: typeof r.testUrl === 'string' ? r.testUrl.trim().slice(0, 500) : '',
    testMocks: typeof r.testMocks === 'string' ? r.testMocks.slice(0, 200_000) : '',
    testMock: r.testMock === true,
    browserTests: Array.isArray(r.browserTests)
      ? (r.browserTests as BrowserTest[]).filter((x) => x && typeof x.id === 'string' && Array.isArray(x.shots)).slice(-10)
      : [],
    lastTest: r.lastTest && typeof r.lastTest === 'object' && typeof (r.lastTest as TestResult).ok === 'boolean' ? (r.lastTest as TestResult) : null,
    designPrev: prevOf(r.designPrev),
    images: Array.isArray(r.images) ? r.images.filter((x) => typeof x === 'string').slice(0, 20) : [],
    prCommentsDone: Array.isArray(r.prCommentsDone) ? r.prCommentsDone.filter((x) => typeof x === 'string').slice(-500) : [],
    timeline: Array.isArray(r.timeline) ? r.timeline.slice(-200) : [],
    plan: normPlan(r.plan),
    noCard: r.noCard === true,
    qa: Array.isArray(r.qa) ? r.qa.filter((x) => x && typeof x.q === 'string' && typeof x.a === 'string').slice(-30) : [],
    chat: normChat(r.chat, r.qa),
    chatSessions: normChatSessions(r.chatSessions),
    chatPending: null,
    docs: Array.isArray(r.docs)
      ? (r.docs as DemandDoc[])
          .filter((x) => x && typeof x.id === 'string' && typeof x.file === 'string' && typeof x.name === 'string')
          .slice(0, 20)
          .map((x) => ({ id: x.id, name: x.name.slice(0, 120), file: x.file, size: Number(x.size) || 0, at: Number(x.at) || 0 }))
      : [],
    devLog: Array.isArray(r.devLog)
      ? (r.devLog as DevLogEntry[])
          .filter((m) => m && (m.role === 'user' || m.role === 'ai') && typeof m.text === 'string' && typeof m.at === 'number')
          .slice(-80)
          .map((m) => ({
            role: m.role,
            text: m.text.slice(0, 60_000),
            at: m.at,
            ...(Array.isArray(m.tools) ? { tools: m.tools.filter((t) => typeof t === 'string').slice(0, 60) } : {}),
            ...(m.failed ? { failed: true } : {}),
            ...(typeof m.origin === 'string' ? { origin: m.origin } : {}),
            ...(Array.isArray(m.images) ? { images: m.images.filter((f) => typeof f === 'string').slice(0, 8) } : {})
          }))
      : [],
    createdAt: num(r.createdAt) ?? now,
    updatedAt: num(r.updatedAt) ?? now
  }
}

/** Pega o documento entre os marcadores; sem marcadores, o texto inteiro */
export function extractResult(text: string): string {
  const a = text.lastIndexOf(OPEN)
  if (a < 0) return text.trim()
  const b = text.indexOf(CLOSE, a)
  return text.slice(a + OPEN.length, b < 0 ? undefined : b).trim()
}

/** "ESTIMATIVA_HORAS: 12" → 12 */
export function extractHours(text: string): number | null {
  const m = text.match(/ESTIMATIVA_HORAS:\s*([\d.,]+)/i)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

const hoursLabel = (h: number) => `${h}h (≈ ${Math.round((h / 8) * 10) / 10} dia${h > 8 ? 's' : ''})`

/** Contexto completo da demanda, em markdown, para a IA */
/** O que muda na abordagem da IA por tipo (bug tem prompts próprios) */
export const TYPE_NOTE: Record<DemandType, string> = {
  feature: '',
  bug: '',
  melhoria:
    'Melhoria: evolução de algo que já existe. Descreva o comportamento atual (com os arquivos), o que muda e o que precisa continuar igual; atenção a quem já usa a tela/fluxo.',
  refatoracao:
    'Refatoração: mudar o código SEM mudar o comportamento. Mapeie onde o código é usado, o que pode quebrar e como provar que nada mudou (testes existentes, testes novos antes de mexer).',
  tarefa:
    'Tarefa técnica (dependências, configuração, build, infra). Foque no impacto em quem usa o projeto, nos passos para aplicar e voltar atrás e em como validar.',
  hotfix:
    'Hotfix: correção urgente de algo quebrado em produção. Ache a causa, faça a menor mudança segura possível (nada de refatorar junto), diga como validar rápido e como voltar atrás.',
  investigacao:
    'Investigação (spike): o objetivo é ENTENDER e responder, não entregar código. Levante como funciona hoje, as opções com prós e contras, riscos e uma recomendação; código só se for uma prova de conceito pequena e pedida.',
  suporte:
    'Suporte: atendimento de um problema relatado (dados, configuração, dúvida de uso). Descubra o que aconteceu com o caso concreto, diga se é bug, dado ou uso, e o que responder; mude código só se for bug confirmado.',
  documentacao:
    'Documentação: escrever ou atualizar docs (README, guias, comentários, ADR). Confira no código que o que está escrito é verdade; não mude comportamento do código.',
  testes:
    'Testes automatizados: criar ou melhorar testes. Siga o padrão de testes que o projeto já usa, cubra os casos de borda e não mude o comportamento do código de produção (se achar bug, anote).'
}

/** Conversa da demanda; sem conversa ainda, as perguntas antigas (Perguntar) viram o começo dela */
function normChat(v: unknown, qa: unknown): ChatMsg[] {
  if (Array.isArray(v)) {
    return (v as ChatMsg[])
      .filter((m) => m && (m.role === 'user' || m.role === 'ai') && typeof m.text === 'string' && typeof m.at === 'number')
      .slice(-200)
      .map((m) => ({ role: m.role, ai: AIS.includes(m.ai) ? m.ai : 'claude', text: m.text.slice(0, 60_000), at: m.at, ...(m.failed ? { failed: true } : {}) }))
  }
  if (!Array.isArray(qa)) return []
  return (qa as Array<{ q: string; a: string; at: number }>)
    .filter((x) => x && typeof x.q === 'string' && typeof x.a === 'string')
    .flatMap((x) => [
      { role: 'user' as const, ai: 'claude' as const, text: x.q, at: x.at - 1 },
      { role: 'ai' as const, ai: 'claude' as const, text: x.a, at: x.at }
    ])
}

function normChatSessions(v: unknown): Partial<Record<DemandAi, string>> {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: Partial<Record<DemandAi, string>> = {}
  for (const a of AIS) if (typeof o[a] === 'string' && /^[\w-]{6,80}$/.test(o[a] as string)) out[a] = o[a] as string
  return out
}

/** Mensagens da conversa em texto, para o agente que ainda não viu (ou para quem trocou de agente) */
export function chatTranscript(msgs: ChatMsg[]): string {
  const name: Record<DemandAi, string> = { claude: 'Claude', codex: 'ChatGPT (Codex)', gemini: 'Gemini' }
  return msgs.map((m) => `**${m.role === 'user' ? 'Dev' : name[m.ai]}:** ${m.text.length > 6000 ? m.text.slice(0, 6000) + '…' : m.text}`).join('\n\n')
}

const CHAT_EDIT_RULES =
  'Isto é uma conversa sobre a demanda: responda direto e curto, em português, como um colega. ' +
  'Nesta conversa você PODE alterar arquivos e rodar comandos quando for pedido: faça mudanças pontuais (ajustes, correções pequenas), na branch atual da demanda, ' +
  'sem criar nem trocar de branch, sem commit e sem push (isso fica com a pessoa). No fim, diga em tópicos quais arquivos mudou e por quê. ' +
  'Se o pedido for grande (uma tela nova, várias partes), sugira fazer pela implementação/plano em vez de sair mexendo. Cite arquivo e linha quando falar de código.'

const CHAT_RULES =
  'Isto é uma conversa para tirar dúvidas sobre a demanda: responda direto e curto, em português, como um colega. ' +
  'NÃO altere arquivos nem rode comandos que mudem algo; pode ler o código e rodar comandos de leitura (git diff, git log, grep) para conferir. ' +
  'Cite arquivo e linha quando falar de código. Se não souber, diga; se a pergunta pedir uma mudança, explique o que mudaria e diga que ela pode pedir na implementação.'

function prReviewOf(v: unknown): Demand['prReview'] {
  const o = v as Record<string, unknown> | null
  if (!o || typeof o.number !== 'number') return null
  const s = (x: unknown) => (typeof x === 'string' ? x : '')
  return { number: o.number, url: s(o.url), author: s(o.author), head: s(o.head), base: s(o.base) }
}

/** Número do PR a partir de "123", "#123" ou do link do GitHub */
export function parsePrRef(ref: string): number | null {
  const t = ref.trim()
  const m = t.match(/\/pull\/(\d+)/) ?? t.match(/^#?(\d+)$/)
  const n = m ? Number(m[1]) : NaN
  return Number.isInteger(n) && n > 0 ? n : null
}

function prevOf(v: unknown): { text: string; at: number } | null {
  const o = v as { text?: unknown; at?: unknown } | null
  return o && typeof o.text === 'string' && typeof o.at === 'number' ? { text: o.text.slice(0, 200_000), at: o.at } : null
}

const PHASE_LABEL: Record<string, string> = {
  pendente: 'a fazer',
  agendada: 'na fila',
  rodando: 'em andamento',
  aguardando: 'feita, esperando liberar a próxima',
  feita: 'FEITA',
  falhou: 'com problema'
}

/** As fases do plano com o status (para a Conversa, análise etc. saberem onde a demanda está) */
export function planForContext(plan: DemandPlan): string {
  const done = plan.phases.filter((p) => p.status === 'feita').length
  return (
    `${done} de ${plan.phases.length} fase(s) feitas.\n` +
    plan.phases
      .map((p, i) => `${i + 1}. [${PHASE_LABEL[p.status] ?? p.status}] ${p.title}${p.summary ? ` — ${p.summary.replace(/\s+/g, ' ').slice(0, 300)}` : ''}${p.error ? ` (problema: ${p.error.slice(0, 200)})` : ''}`)
      .join('\n')
  )
}

export function demandContext(d: Demand, project?: Project, refs: Project[] = []): string {
  const parts: string[] = [`# Demanda ${d.key}: ${d.jira?.summary || d.title}`]
  if (project) parts.push(`Projeto: ${project.name} (pasta atual: ${project.path}).${project.kind === 'back' ? ' Trabalho só no back-end.' : project.kind === 'front' ? ' Trabalho só no front-end.' : ''}`)
  if (refs.length) {
    parts.push(
      'Projetos relacionados que você pode LER para conferir (nunca alterar):\n' +
        refs.map((r) => `- ${r.name}: ${r.path}`).join('\n')
    )
  }
  if (d.jira) {
    const j = d.jira
    parts.push(
      `## Card do Jira\nTipo: ${j.type || '?'} · Status: ${j.status || '?'} · Prioridade: ${j.priority || '?'}\n${j.url}\n\n### Descrição\n${j.description || '(sem descrição)'}`
    )
    if (j.related?.length) {
      parts.push(
        '### Cards relacionados (pai, subtarefas, filhos e vínculos; considere o que cada um já cobre)\n' +
          j.related
            .map((r) => `- **${r.key}** (${r.rel}; ${r.type || '?'} · ${r.status || '?'}): ${r.summary}${r.description ? `\n  ${r.description.replace(/\n+/g, ' ').slice(0, 600)}` : ''}`)
            .join('\n')
      )
    }
    if (j.comments.length) {
      {
      // Os 25 mais recentes, cada um com teto: cards com centenas de comentários deixavam todo pedido lento
      const cs = j.comments.slice(-25)
      parts.push(
        '### Comentários' + (cs.length < j.comments.length ? ` (os ${cs.length} mais recentes de ${j.comments.length})` : '') + '\n' +
          cs.map((c) => `- **${c.author}** (${c.at}): ${c.body.length > 2000 ? c.body.slice(0, 2000) + '…' : c.body}`).join('\n')
      )
    }
    }
    if (j.attachments.length) parts.push('### Anexos (nomes)\n' + j.attachments.map((a) => `- ${a}`).join('\n'))
  }
  if (project) {
    for (const g of readGuides(project)) {
      parts.push(
        `## Guia do projeto: ${g.path} (siga à risca)\n` + g.content + (g.truncated ? `\n\n(…cortado; leia o resto em ${g.path})` : '')
      )
    }
  }
  if (d.docs?.length) {
    // O texto vai junto (até um teto); o arquivo inteiro fica no caminho, para ler se precisar
    let budget = 30_000
    const blocks = d.docs.map((doc) => {
      let txt = ''
      try {
        txt = readFileSync(doc.file, 'utf-8')
      } catch {
        return `### ${doc.name}\n(arquivo sumiu: ${doc.file})`
      }
      const take = Math.max(0, Math.min(txt.length, budget))
      budget -= take
      return `### ${doc.name}\nArquivo: ${doc.file}\n\n${txt.slice(0, take)}${take < txt.length ? '\n…(continua no arquivo)' : ''}`
    })
    parts.push('## Documentos anexados pelo dev (ex: artefatos do claude.ai)\n' + blocks.join('\n\n'))
  }
  if (d.images?.length) {
    parts.push('## Prints anexados (abra e veja cada imagem)\n' + d.images.map((f) => `- ${f}`).join('\n'))
  }
  const tn = TYPE_NOTE[d.type]
  if (tn) parts.push(`## Tipo da demanda\n${tn}`)
  if (d.context.trim()) parts.push(`## ${isBugLike(d.type) ? 'Como reproduzir / erro' : 'Contexto extra (chat, anotações)'}\n` + d.context.trim())
  if (d.doubtsAnswers?.trim()) {
    parts.push('## Respostas do refinamento (o time respondeu às dúvidas; vale mais que suposições)\n' + d.doubtsAnswers.trim())
  }
  if (d.transcript.trim()) {
    const t = d.transcript.trim()
    parts.push('## Transcrição da call de apresentação\n' + (t.length > 40_000 ? t.slice(0, 40_000) + '\n…(transcrição cortada aqui para não pesar; o essencial costuma estar no começo)' : t))
  }
  // Conversa da demanda (aba Conversa): o que já foi esclarecido vale para análise, desenho, plano e implementação
  const talk = (d.chat ?? []).filter((m) => !m.failed && m.text.trim())
  if (talk.length) {
    let t = ''
    for (let i = talk.length - 1; i >= 0 && t.length < 8000; i--) {
      const m = talk[i]
      t = `**${m.role === 'user' ? 'Dev' : 'IA'}:** ${m.text.trim().slice(0, 1500)}\n\n` + t
    }
    parts.push('## Conversa da demanda (dúvidas que o dev já tirou com a IA; as mais recentes valem mais)\n' + t.trim())
  }
  if (d.plan?.phases.length) parts.push('## Plano por fases (o que já foi feito e o que falta)\n' + planForContext(d.plan))
  const openF = (d.findings ?? []).filter((f) => f.status !== 'resolvido' && f.status !== 'descartado')
  if (openF.length)
    parts.push(
      '## Ajustes achados nos testes (ainda não resolvidos)\n' +
        openF.map((f) => `- [${f.kind}${f.status === 'corrigindo' ? ', em correção' : f.status === 'conferir' ? ', corrigido, a conferir' : ''}] ${f.text.slice(0, 500)}`).join('\n')
    )
  if (d.contract?.endpoints.length) {
    parts.push('## Contrato de API (front ⇄ back) desta demanda: siga; se precisar fugir dele, diga\n' + contractForContext(d.contract))
  }
  return parts.join('\n\n')
}

export function bugAnalysisPrompt(ctx: string): string {
  return `${ctx}

---
Isto é um BUG. Você é um dev front-end sênior investigando. Leia o código (e os prints, se houver) para achar a causa.
NÃO altere nenhum arquivo.

Responda em português, em markdown, com o documento inteiro entre uma linha "${OPEN}" e uma linha "${CLOSE}":

## Sintoma
O que acontece e o que deveria acontecer.
## Como reproduzir
Passo a passo (confirme pelo código; diga se algo não bate com o relato).
## Causa provável
Com \`arquivo:linha\` e o porquê. Se houver mais de uma hipótese, ordene da mais provável.
## Correção proposta
O que mudar, em poucos passos.
## Teste que garante
Um teste que falha hoje e passa com a correção.
## Dúvidas para o refinamento
O que precisa ser confirmado com quem relatou.
## Estimativa
Horas para corrigir + testar.

Na última linha antes de "${CLOSE}", escreva exatamente: ESTIMATIVA_HORAS: <número>`
}

export function analysisPrompt(ctx: string): string {
  return `${ctx}

---
Você é um dev front-end sênior ajudando a entender e estimar esta demanda ANTES do refinamento com o time.
Leia o código do projeto na pasta atual (e dos relacionados, se precisar) para basear a análise. NÃO altere nenhum arquivo.

Responda em português, em markdown, com o documento inteiro entre uma linha "${OPEN}" e uma linha "${CLOSE}", nesta estrutura:

## Entendimento
2 a 4 frases: o que pedem e para quem.
## O que muda
Telas, componentes, rotas, estados e arquivos prováveis (com caminhos reais do projeto).
## Dúvidas para o refinamento
Lacunas, regras não ditas, casos de borda e possíveis falhas que valem levantar na call. Uma por item.
## Riscos
## Estimativa
Horas de desenvolvimento + testes, com uma justificativa curta (o que pesa mais).

Na última linha antes de "${CLOSE}", escreva exatamente: ESTIMATIVA_HORAS: <número>`
}

export function designPrompt(ctx: string, d: Demand): string {
  return `${ctx}

${d.analysis ? '## Análise anterior\n' + d.analysis + '\n' : ''}${d.hours ? `Estimativa combinada: ${hoursLabel(d.hours)}.\n` : ''}
---
Agora desenhe o que vai ser implementado no front-end. Leia o código para seguir os padrões que o projeto já usa
(componentes, estado, chamadas à API, estilos, testes). Se houver projeto da API relacionado, confira os contratos lá
(só leitura). NÃO altere nenhum arquivo.

Responda em português, em markdown, com o documento inteiro entre uma linha "${OPEN}" e uma linha "${CLOSE}":

## Objetivo
## Desenho da solução
Componentes novos e alterados, estado, rotas, chamadas à API (endpoint, payload, resposta), validações e mensagens.
## Arquivos
Lista com o caminho e o que muda em cada um.
## Passo a passo
Checklist em ordem de implementação ("- [ ] ..."), em passos pequenos que dá para testar.
## Como testar
Roteiro de teste manual (caminho feliz e casos de borda).
## Pendências
Dúvidas ainda em aberto ou fora do escopo.`
}

/** Refazer a análise/desenho a partir da versão atual + o pedido do dev */
export function adjustNote(current: string, feedback: string, what: 'analysis' | 'design'): string {
  const name = what === 'analysis' ? 'análise' : 'desenho'
  return `

## ${what === 'analysis' ? 'Análise' : 'Desenho'} atual (versão anterior, para ajustar)
${current}

## Ajuste pedido pelo dev (prioridade sobre a versão anterior)
${feedback}

Refaça ${what === 'analysis' ? 'a' : 'o'} ${name} aplicando o ajuste: mantenha o mesmo formato e o que continua valendo, mude o necessário
${what === 'analysis' ? '(inclusive a estimativa, se o ajuste mexer no tamanho do trabalho)' : ''}. Se o pedido estiver errado tecnicamente ou
tiver risco, aplique mesmo assim só se fizer sentido e explique o porquê numa seção "Sobre o ajuste" no fim.`
}

export function contractPrompt(
  ctx: string,
  d: Demand,
  hasBack: boolean,
  received?: { name: string; text: string },
  opts: { note?: string; images?: string[]; adjust?: boolean } = {}
): string {
  const adjust = !received && opts.adjust && d.contract?.endpoints.length ? d.contract : null
  const extra = [
    adjust
      ? `## Contrato ATUAL (é a base)\n${contractMarkdown(d.key, adjust)}\n\nAJUSTE este contrato conforme o contexto do dev abaixo: devolva o contrato COMPLETO, mantendo iguais os endpoints e campos que o pedido não muda.`
      : '',
    opts.note?.trim() ? `## Contexto do dev para o contrato (vale mais que o que você deduzir do código)\n${opts.note.trim()}` : '',
    opts.images?.length ? `## Prints do dev (abra e veja cada um)\n${opts.images.map((f) => `- ${f}`).join('\n')}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')
  const src = received
    ? `## Contrato RECEBIDO (${received.name}) — é a fonte da verdade
${received.text}

---
Converta o contrato recebido acima para o formato abaixo, SEM inventar endpoints que não estão nele e sem mudar nomes,
campos ou formatos. Depois confira no código: marque o que o front já chama e, se houver back relacionado, se o back
já tem (existe), precisa mudar (mudar) ou criar (criar). Anote em backNote as divergências entre o recebido e o código.`
    : `Monte o CONTRATO DE API desta demanda: cada endpoint que o front vai usar, o que envia, o que espera de volta e os erros.
Leia o código do front (serviços, chamadas à API, tipos/interfaces) para usar os nomes e formatos que já existem.`
  return `${ctx}

${d.design ? '## Desenho\n' + d.design + '\n' : d.analysis ? '## Análise\n' + d.analysis + '\n' : ''}
---
${src}
${extra ? '\n' + extra + '\n' : ''}
${
  hasBack
    ? 'Há projeto do back relacionado (veja acima): CONFIRA cada endpoint no código do back (rotas, controllers, validações, DTOs/resources). Marque se já existe, se precisa mudar ou se precisa criar, e anote divergências de nome/formato/tipo (ex: o back devolve valor_total, o front espera total).'
    : 'Não há projeto do back para conferir: use status "duvida" quando não der para saber se o endpoint existe.'
}
NÃO altere nenhum arquivo.

Responda SÓ com um JSON entre uma linha "${OPEN}" e uma linha "${CLOSE}", neste formato:
{
  "endpoints": [
    {
      "method": "GET|POST|PUT|PATCH|DELETE",
      "path": "/api/pedidos/{id}",
      "purpose": "para que o front usa (curto)",
      "request": "query/params/corpo que o front envia; JSON de exemplo quando tiver corpo",
      "response": "JSON de exemplo do que o front espera (com os campos que ele usa)",
      "errors": "códigos de erro possíveis e o que a tela faz em cada um",
      "status": "existe|mudar|criar|duvida",
      "backNote": "o que conferiu no back e divergências (vazio se não tiver)"
    }
  ],
  "notes": "observações gerais: autenticação, paginação, formato de datas, o que precisa ser combinado"
}`
}

/** A branch atual é a da demanda? (aceita prefixo de pasta, ex: feature/MAS-123) */
export function sameBranch(current: string, key: string): boolean {
  const c = current.trim().toLowerCase()
  const k = key.trim().toLowerCase()
  return !!k && (c === k || c.endsWith('/' + k))
}

export function implementPrompt(ctx: string, d: Demand): string {
  if (isBugLike(d.type)) {
    return `${ctx}

${d.analysis ? '## Investigação\n' + d.analysis + '\n' : ''}${d.design ? '## Plano aprovado\n' + d.design + '\n' : ''}
---
Corrija este bug no projeto da pasta atual (branch ${d.key}):
1. Primeiro escreva um teste que reproduz o bug e confirme que ele falha.
2. Corrija a causa (não só o sintoma), seguindo os padrões do projeto.
3. Rode o teste de novo e mostre que passa; procure o mesmo problema em outros lugares parecidos.
Diga em poucas linhas o que encontrou, o que mudou e como testar. Não faça commit nem push.`
  }
  return `${ctx}

## Desenho aprovado
${d.design || '(sem desenho: siga o card)'}

---
Implemente esta demanda no projeto da pasta atual (branch ${d.key}), seguindo o desenho aprovado e os padrões do projeto.
Trabalhe em passos pequenos e, ao terminar cada parte, diga em poucas linhas o que fez e como testar.
Não faça commit nem push: eu testo e peço ajustes nesta mesma conversa.`
}

export function reviewPrompt(d: Demand, ctx: string, scope: string, diff: string, truncated: boolean, firstPass?: string): string {
  return `${ctx}

${d.design ? '## Desenho aprovado\n' + d.design + '\n' : ''}
## O que revisar (${scope})
\`\`\`diff
${diff}
\`\`\`
${truncated ? '\n(O diff foi cortado por tamanho: leia os arquivos alterados na pasta para o resto.)\n' : ''}
${firstPass ? `## Primeira revisão (outra IA, mais barata)\n${firstPass}\n\nConfira cada ponto acima no código: descarte falsos positivos, confirme os reais e aprofunde o que ela não viu.\n` : ''}
---
Você é um revisor de código front-end sênior. Revise as mudanças acima como numa revisão de PR: bugs, regras do card
não atendidas, casos de borda, acessibilidade, performance, segurança, consistência com os padrões do projeto e com o
guia (se houver). Leia os arquivos inteiros quando precisar de contexto. NÃO altere nenhum arquivo.

Responda em português, em markdown, com o documento inteiro entre uma linha "${OPEN}" e uma linha "${CLOSE}":

## Resumo
O que a mudança faz, em 2-3 frases.
## Problemas
Um por item: **[alta|média|baixa]** \`arquivo:linha\`: o problema e a correção sugerida. Se não houver, diga.
## Sugestões
Melhorias que não bloqueiam.
## Guia do projeto
Pontos que não seguem o guia (se houver guia).
## Testes recomendados
## Veredito
"Pronto para PR" ou "Precisa de ajustes", com uma frase.`
}

/** Monta o PR a partir do card, do desenho e da revisão (você edita antes de abrir) */
export function buildPrDraft(d: Demand, base: string): PrDraft {
  const section = (md: string, name: RegExp) => {
    const m = md.match(new RegExp(`##\\s*${name.source}[^\\n]*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i'))
    return m ? m[1].trim() : ''
  }
  const title = `${d.key}: ${d.title || d.jira?.summary || 'ajustes'}`
  const parts: string[] = []
  if (d.jira?.url) parts.push(`**Card:** [${d.key}](${d.jira.url})`)
  const goal = section(d.design, /Objetivo/) || section(d.analysis, /Entendimento/) || d.jira?.summary || ''
  if (goal) parts.push(`## O que muda\n${goal}`)
  const sol = section(d.design, /Desenho da solu/)
  if (sol) parts.push(`## Como foi feito\n${sol}`)
  const test = section(d.design, /Como testar/)
  if (d.testChecklist?.length) parts.push(`## Como testar\n${d.testChecklist.map((x) => `- [${x.done ? 'x' : ' '}] ${x.text}`).join('\n')}`)
  else if (test) parts.push(`## Como testar\n${test}`)
  const verdict = d.review ? section(d.review.text, /Veredito/) : ''
  if (verdict) parts.push(`## Revisão com IA\n${verdict}`)
  return { title, body: parts.join('\n\n') || title, base }
}

/** Dias úteis (seg-sex) entre dois instantes, com fração */
export function businessDays(from: number, to: number): number {
  if (to <= from) return 0
  let total = 0
  let t = from
  while (t < to) {
    const d = new Date(t)
    const next = new Date(d)
    next.setHours(24, 0, 0, 0)
    const end = Math.min(next.getTime(), to)
    const wd = d.getDay()
    if (wd !== 0 && wd !== 6) total += (end - t) / 86_400_000
    t = end
  }
  return Math.round(total * 10) / 10
}

/** Estimado × real: do primeiro "Em dev" até o último "Feita" (ou até agora) */
export function demandTiming(d: Demand, now = Date.now()): DemandTiming {
  const startedAt = d.statusLog.find((s) => s.status === 'dev')?.at ?? null
  const doneEntry = [...d.statusLog].reverse().find((s) => s.status === 'feita')
  const done = d.status === 'feita'
  const doneAt = done ? (doneEntry?.at ?? null) : null
  return {
    demandId: d.id,
    key: d.key,
    title: d.title || d.jira?.summary || '',
    estimateHours: d.hours,
    realDays: startedAt ? businessDays(startedAt, doneAt ?? now) : null,
    done,
    type: d.type,
    startedAt,
    doneAt
  }
}

/** Roda o gh com texto no stdin */
/** Resume o JSON do `gh pr view` (estado, revisão, checks) */
export function prStatusOf(j: { state?: string; isDraft?: boolean; reviewDecision?: string; statusCheckRollup?: Array<{ conclusion?: string; state?: string; status?: string }> }, now = Date.now()): PrStatus | null {
  const state = (['OPEN', 'MERGED', 'CLOSED'] as const).find((x) => x === j.state)
  if (!state) return null
  const rs = j.statusCheckRollup ?? []
  const vals = rs.map((c) => String(c.conclusion || c.state || '').toUpperCase())
  const pend = rs.some((c) => c.status && c.status.toUpperCase() !== 'COMPLETED') || vals.some((v) => ['PENDING', 'EXPECTED', 'IN_PROGRESS', 'QUEUED', ''].includes(v))
  const fail = vals.some((v) => ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(v))
  return { state, draft: !!j.isDraft, review: j.reviewDecision ?? '', checks: !rs.length ? '' : fail ? 'fail' : pend ? 'pending' : 'ok', at: now }
}

function ghRun(cwd: string, args: string[], input: string): Promise<{ ok: boolean; out: string; missing?: boolean }> {
  return new Promise((resolve) => {
    const child = spawn('gh', args, { cwd, windowsHide: true })
    let out = ''
    child.stdout?.on('data', (b) => (out += b))
    child.stderr?.on('data', (b) => (out += b))
    child.on('error', () => resolve({ ok: false, out: '', missing: true }))
    child.on('close', (code) => resolve({ ok: code === 0, out: out.trim() }))
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

/** Junta comentários gerais, revisões e comentários de linha do PR (tira os seus e os de robôs) */
export function parsePrComments(view: any, inline: any[], me: string): PrComment[] {
  const out: PrComment[] = []
  const skip = (login?: string) => !login || login === me || /\[bot\]$|-bot$/i.test(login)
  for (const c of view?.comments ?? []) {
    if (skip(c.author?.login) || !String(c.body ?? '').trim()) continue
    out.push({ id: `c:${c.id ?? c.url}`, author: c.author.login, body: String(c.body).trim(), at: String(c.createdAt ?? ''), url: c.url, kind: 'geral' })
  }
  for (const r of view?.reviews ?? []) {
    if (skip(r.author?.login) || !String(r.body ?? '').trim()) continue
    out.push({ id: `r:${r.id}`, author: r.author.login, body: String(r.body).trim(), at: String(r.submittedAt ?? ''), kind: 'revisao' })
  }
  for (const c of inline ?? []) {
    if (skip(c.user?.login) || !String(c.body ?? '').trim()) continue
    out.push({
      id: `l:${c.id}`,
      author: c.user.login,
      body: String(c.body).trim(),
      path: c.path,
      line: c.line ?? c.original_line ?? null,
      at: String(c.created_at ?? ''),
      url: c.html_url,
      kind: 'linha'
    })
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

export function prCommentsPrompt(d: Demand, comments: PrComment[]): string {
  const list = comments
    .map((c, i) => `${i + 1}. ${c.author}${c.path ? ` em \`${c.path}${c.line ? `:${c.line}` : ''}\`` : c.kind === 'revisao' ? ' (revisão)' : ''}:\n${c.body.split('\n').map((l) => '   ' + l).join('\n')}`)
    .join('\n\n')
  return `O time comentou no PR da ${d.key}. Ajuste o código para atender cada comentário abaixo (na branch ${d.key}).
Se discordar de algum ou ele estiver ambíguo, não mude: explique e sugira uma resposta para eu mandar.
No fim, liste por número o que fez em cada comentário (para eu responder no PR). Não faça commit nem push.

${list}`
}

/** Itens de uma seção do markdown (## Dúvidas, ## Pendências…) */
function sectionItems(text: string, title: RegExp): string[] {
  const lines = text.split('\n')
  const out: string[] = []
  let inside = false
  for (const l of lines) {
    if (/^#{1,4}\s/.test(l)) {
      inside = title.test(l)
      continue
    }
    if (!inside) continue
    const t = l.replace(/^\s*(?:[-*•]|\d+[.)])\s*(?:\[[ xX]\]\s*)?/, '').trim()
    if (t && /^\s*(?:[-*•]|\d+[.)])/.test(l)) out.push(t)
  }
  return out
}

/** Dúvidas em aberto: as da análise (ou o texto que você editou) e as pendências do desenho */
export function openQuestions(d: Demand): { analysis: string[]; design: string[] } {
  const fromEdit = (d.doubtsText ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter((l) => l && !/^(oi|olá|podemos|obrigad)/i.test(l) && !l.endsWith(':'))
  return {
    analysis: fromEdit.length ? fromEdit : sectionItems(d.analysis, /D[úu]vidas/i),
    design: sectionItems(d.design, /Pend[êe]ncias/i)
  }
}

/** Mensagem pronta com as dúvidas da análise, para mandar antes do refinamento */
export function doubtsMessage(d: Demand): string {
  const m = d.analysis.match(/##\s*Dúvidas[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i)
  const items = (m?.[1] ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
  const title = d.title || d.jira?.summary || ''
  if (!items.length) return ''
  return [
    `Oi, pessoal! Sobre a ${d.key}${title ? ` (${title})` : ''}, ficaram algumas dúvidas antes de começar:`,
    '',
    ...items.map((x, i) => `${i + 1}. ${x}`),
    '',
    'Podemos alinhar na apresentação ou por aqui. Obrigado!'
  ].join('\n')
}

// ---------------------------------------------------------------- Jira

/** Texto puro a partir do formato de texto do Jira (wiki markup) */
function cleanJira(s: string): string {
  return s
    .replace(/\{code(?::[^}]*)?\}([\s\S]*?)\{code\}/g, '```\n$1\n```')
    .replace(/\{noformat\}([\s\S]*?)\{noformat\}/g, '```\n$1\n```')
    .replace(/\[([^|\]]+)\|([^\]]+)\]/g, '$1 ($2)')
    .replace(/!([^!|\n]+)(\|[^!]*)?!/g, '[imagem: $1]')
    .replace(/^h([1-6])\.\s*/gm, (_m, n) => '#'.repeat(Number(n)) + ' ')
    .replace(/\r/g, '')
    .trim()
}

export async function postJiraComment(key: string, body: string): Promise<OpResult> {
  const j = store.get().integrations.jira
  const token = secrets.get('jira.token')
  if (!j.url || !j.email || !token) return { ok: false, message: 'Configure o Jira (Configurações → Integrações).' }
  try {
    const res = await fetch(`${j.url.replace(/\/+$/, '')}/rest/api/2/issue/${encodeURIComponent(key)}/comment`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${j.email}:${token}`).toString('base64'),
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ body })
    })
    if (res.status === 201 || res.ok) return { ok: true, message: `Comentado no card ${key}.` }
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'O Jira recusou: sem permissão para comentar neste card.' }
    return { ok: false, message: `O Jira respondeu HTTP ${res.status}.` }
  } catch {
    return { ok: false, message: 'Falha de rede ao falar com o Jira.' }
  }
}

/** Ligações do card no formato do Jira → lista (sem repetir, sem o próprio card) */
export function relatedFromFields(key: string, f: Record<string, any>): Array<{ key: string; rel: string }> {
  const out: Array<{ key: string; rel: string }> = []
  const add = (k: unknown, rel: string) => {
    const kk = typeof k === 'string' ? k : ''
    if (kk && kk !== key && !out.some((x) => x.key === kk)) out.push({ key: kk, rel })
  }
  if (f.parent?.key) add(f.parent.key, 'pai')
  for (const s of f.subtasks ?? []) add(s?.key, 'subtarefa')
  for (const l of f.issuelinks ?? []) {
    if (l?.outwardIssue) add(l.outwardIssue.key, str(l.type?.outward) || 'vinculado')
    if (l?.inwardIssue) add(l.inwardIssue.key, str(l.type?.inward) || 'vinculado')
  }
  return out
}

/**
 * Cards ligados com resumo, status e começo da descrição: pai/épico, subtarefas, vínculos e,
 * se for épico/pai, os filhos (JQL parent = KEY). No máximo 20; falha aqui não atrapalha o card.
 */
async function jiraRelated(base: string, auth: string, key: string, f: Record<string, any>, diagOut?: string[]): Promise<JiraRelated[]> {
  try {
    const refs = relatedFromFields(key, f)
    const call = async (path: string): Promise<{ status: number; data: any; err?: string }> => {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), 15_000)
      try {
        const r = await fetch(`${base}/rest/api/2/${path}`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: ctrl.signal })
        const body = r.ok ? await r.json() : await r.text().catch(() => '')
        return r.ok ? { status: r.status, data: body } : { status: r.status, data: null, err: String(body).slice(0, 300) }
      } catch {
        return { status: 0, data: null }
      } finally {
        clearTimeout(t)
      }
    }
    const get = async (path: string) => (await call(path)).data
    // Busca por JQL: Jira Cloud novo usa search/jql (o search antigo foi desligado e responde 410); Server usa search
    const search = async (jql: string) => {
      const q = `jql=${encodeURIComponent(jql)}&fields=summary,status,issuetype,description&maxResults=30`
      let r = await call(`search/jql?${q}`)
      if (r.status === 404 || r.status === 405 || r.status === 410) r = await call(`search?${q}`)
      if (!r.data) diag.push(`${jql.split(' ORDER')[0]} → HTTP ${r.status}${r.err ? ` (${r.err.replace(/\s+/g, ' ').slice(0, 160)})` : ''}`)
      return ((r.data?.issues ?? []) as Array<Record<string, any>>).filter((i) => i?.key)
    }
    const diag: string[] = []
    // Filhos: pelo campo pai (Jira Cloud, inclusive épicos); sem nenhum, o "Epic Link" dos Jiras antigos
    let kidList = await search(`parent = ${key} ORDER BY created ASC`)
    if (!kidList.length) kidList = await search(`"Epic Link" = ${key} ORDER BY created ASC`)
    const kids = { issues: kidList }
    const fromKids: JiraRelated[] = ((kids?.issues ?? []) as Array<Record<string, any>>)
      .filter((i) => !refs.some((r) => r.key === i.key))
      .map((i) => ({
        key: str(i.key),
        rel: 'filho',
        summary: str(i.fields?.summary),
        status: str(i.fields?.status?.name),
        type: str(i.fields?.issuetype?.name),
        description: cleanJira(str(i.fields?.description)).slice(0, 1500),
        url: `${base}/browse/${i.key}`
      }))
    const detailed = await Promise.all(
      refs.slice(0, 20).map(async (r) => {
        const i = await get(`issue/${encodeURIComponent(r.key)}?fields=summary,status,issuetype,description`)
        return {
          key: r.key,
          rel: r.rel,
          summary: str(i?.fields?.summary),
          status: str(i?.fields?.status?.name),
          type: str(i?.fields?.issuetype?.name),
          description: cleanJira(str(i?.fields?.description)).slice(0, 1500),
          url: `${base}/browse/${r.key}`
        }
      })
    )
    if (!fromKids.length) diagOut?.push(...(diag.length ? diag : ['nenhum card com este como pai (nem pelo Epic Link)']))
    return [...detailed, ...fromKids].slice(0, 30)
  } catch (err) {
    diagOut?.push(`erro: ${(err as Error).message}`)
    return []
  }
}

export async function fetchJiraIssue(key: string): Promise<{ ok: true; jira: DemandJira } | { ok: false; message: string }> {
  const j = store.get().integrations.jira
  const token = secrets.get('jira.token')
  if (!j.url || !j.email || !token) {
    return { ok: false, message: 'Configure o Jira (Configurações → Integrações) ou cole a descrição do card em Contexto.' }
  }
  const base = j.url.replace(/\/+$/, '')
  const auth = 'Basic ' + Buffer.from(`${j.email}:${token}`).toString('base64')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 20_000)
  try {
    const res = await fetch(
      `${base}/rest/api/2/issue/${encodeURIComponent(key)}?fields=summary,description,comment,status,issuetype,priority,attachment,parent,subtasks,issuelinks`,
      {
        headers: { Authorization: auth, Accept: 'application/json' },
        signal: ctrl.signal
      }
    )
    if (res.status === 404) return { ok: false, message: `Card ${key} não encontrado (ou sem acesso).` }
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'O Jira recusou o acesso: confira o e-mail e o API token.' }
    if (!res.ok) return { ok: false, message: `O Jira respondeu HTTP ${res.status}.` }
    const data = (await res.json()) as { fields: Record<string, any> }
    const f = data.fields ?? {}
    const kidsDiag: string[] = []
    return {
      ok: true,
      jira: {
        summary: str(f.summary),
        status: str(f.status?.name),
        type: str(f.issuetype?.name),
        priority: str(f.priority?.name),
        description: cleanJira(str(f.description)),
        comments: ((f.comment?.comments ?? []) as Array<Record<string, any>>).slice(-30).map((c) => ({
          author: str(c.author?.displayName) || '?',
          at: str(c.created).slice(0, 10),
          body: cleanJira(str(c.body))
        })),
        attachments: ((f.attachment ?? []) as Array<Record<string, any>>).map((a) => str(a.filename)).filter(Boolean),
        url: `${base}/browse/${key}`,
        fetchedAt: Date.now(),
        related: await jiraRelated(base, auth, key, f, kidsDiag),
        kidsNote: kidsDiag.join(' · ')
      }
    }
  } catch (err) {
    return { ok: false, message: (err as Error).name === 'AbortError' ? 'O Jira demorou demais para responder.' : 'Falha de rede ao falar com o Jira.' }
  } finally {
    clearTimeout(timer)
  }
}

/** O que mudou na lista (para mandar à tela só o necessário) */
export interface DemandChange {
  upsert?: Demand
  removed?: string
  all?: boolean
}

// ---------------------------------------------------------------- gerenciador

/**
 * Demandas: um card do Jira por demanda, dentro do projeto. Junta o contexto, pede à IA a análise (dúvidas e estimativa)
 * e o desenho, e mantém uma conversa do Claude por demanda para implementar. Fica em demands.json, só no PC.
 */
export class DemandManager {
  private list: Demand[] = []
  private busy = new Map<string, DemandBusy>()
  /** runId → demanda + o que está sendo feito + texto da IA juntado até agora */
  private running = new Map<
    string,
    {
      demandId: string
      what: 'analysis' | 'design' | 'dev' | 'review' | 'review1' | 'plan' | 'ask' | 'chat' | 'contract' | 'plancheck' | 'browsertest' | 'compact'
      /** Plano: só acrescentar fases (não replanejar) */
      append?: boolean
      /** Compactar: qual conversa */
      compact?: 'dev' | 'chat'
      /** Teste no navegador: qual e onde ficam os prints */
      browser?: { testId: string; dir: string }
      /** Pergunta feita (what = ask) */
      question?: string
      text: string[]
      /** Revisão: dados para guardar no fim (e para a segunda passada da revisão dupla) */
      review?: { base: string; commit: string; scope: string; diff: string; truncated: boolean; ai: ReviewAi }
      sessionField?: 'sessionId' | 'queueSessionId'
      chatAi?: DemandAi
      tools?: string[]
    }
  >()
  private dir: string

  /** Resposta da conversa chegou (para avisar) */
  onChat?: (d: Demand, ok: boolean) => void

  constructor(
    private base: string,
    private runs: RunManager,
    private onChange: (list: Demand[], busy: DemandBusy[], change?: DemandChange) => void
  ) {
    this.dir = join(base, 'demands')
    const legacy = join(base, 'demands.json')
    try {
      if (existsSync(this.dir)) {
        for (const f of readdirSync(this.dir)) {
          if (!f.endsWith('.json')) continue
          try {
            this.list.push(normDemand(JSON.parse(readFileSync(join(this.dir, f), 'utf8'))))
          } catch {
            /* arquivo corrompido: pula só ele */
          }
        }
        this.list.sort((a, b) => b.createdAt - a.createdAt)
      } else if (existsSync(legacy)) {
        // Versões antigas guardavam tudo num arquivo só: separa e guarda o antigo como .migrado
        const raw = JSON.parse(readFileSync(legacy, 'utf8'))
        if (Array.isArray(raw)) this.list = raw.map(normDemand)
        mkdirSync(this.dir, { recursive: true })
        for (const d of this.list) writeFileAtomic(this.fileOf(d.id), JSON.stringify(d))
        renameSync(legacy, legacy + '.migrado')
      }
    } catch {
      /* começa vazio */
    }
  }

  all(): Demand[] {
    return this.list
  }

  busyList(): DemandBusy[] {
    return [...this.busy.values()]
  }

  /**
   * Status que veio do Jira na sincronização. Se o card foi concluído lá, a demanda vira Feita aqui.
   * Devolve true quando a demanda foi finalizada agora.
   */
  applyJiraStatus(id: string, status: string, done: boolean): boolean {
    const d = this.get(id)
    if (!d) return false
    let changed = false
    if (d.jira && d.jira.status !== status) {
      d.jira = { ...d.jira, status }
      changed = true
    }
    let finished = false
    if (done && d.status !== 'feita') {
      d.status = 'feita'
      d.statusLog.push({ at: Date.now(), status: 'feita' })
      this.note(d, `Finalizada no Jira (${status})`)
      void this.cleanupCopy(d.id)
      finished = true
      changed = true
    }
    if (changed) {
      d.updatedAt = Date.now()
      this.persist(d)
    }
    return finished
  }

  /** Status do card no Jira mudou por aqui (transição): guarda sem buscar o card de novo */
  setJiraStatus(id: string, status: string): void {
    const d = this.get(id)
    if (!d?.jira) return
    d.jira = { ...d.jira, status }
    this.note(d, `Jira: ${status}`)
    this.persist(d)
  }

  /** Status de um card relacionado (filho/vinculado) depois de movê-lo no Jira pelo app */
  setRelatedStatus(id: string, key: string, status: string): void {
    const d = this.get(id)
    if (!d?.jira?.related) return
    d.jira = { ...d.jira, related: d.jira.related.map((r) => (r.key === key ? { ...r, status } : r)) }
    this.note(d, `Jira: ${key} → ${status}`)
    this.persist(d)
  }

  get(id: string): Demand | undefined {
    return this.list.find((d) => d.id === id)
  }

  findByKey(key: string): Demand | undefined {
    const k = key.trim().toUpperCase()
    return this.list.find((d) => d.key === k)
  }

  private fileOf(id: string): string {
    return join(this.dir, `${id.replace(/[^\w-]/g, '')}.json`)
  }

  /**
   * Grava só a demanda que mudou (um arquivo por demanda, gravação segura) e avisa a tela só dela.
   * Sem argumento: grava todas (ex: depois da sincronização entre PCs).
   */
  /** Resultado do botão Rodar testes: fica na demanda e na linha do tempo */
  saveTestResult(id: string, r: TestResult): void {
    const d = this.get(id)
    if (!d) return
    d.lastTest = r
    const secs = Math.round(r.ms / 1000)
    this.note(d, `Testes ${r.scope === 'demanda' ? 'da demanda' : 'do projeto'}: ${r.killed ? 'interrompidos' : r.ok ? 'passaram' : 'falharam'} (${secs < 60 ? `${secs}s` : `${Math.round(secs / 60)}min`})`)
    this.persist(d)
  }

  /** Backup: junta demandas de um arquivo (pelo id; fica a versão mais nova). Devolve quantas entraram/mudaram */
  importBackup(list: unknown): number {
    if (!Array.isArray(list)) return 0
    let n = 0
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue
      const d = normDemand(raw as Partial<Demand>)
      if (!d.key) continue
      const full = d
      const i = this.list.findIndex((x) => x.id === d.id)
      if (i >= 0 && this.list[i].updatedAt >= full.updatedAt) continue
      if (i >= 0) this.list[i] = full
      else this.list.push(full)
      this.persist(full)
      n++
    }
    return n
  }

  /** Grava sem reagendar a atualização do link (a própria atualização do link chama esta) */
  private persistQuiet(d: Demand): void {
    this.quiet = true
    try {
      this.persist(d)
    } finally {
      this.quiet = false
    }
  }
  private quiet = false

  private persist(d?: Demand): void {
    if (d && !this.quiet) this.scheduleShare(d)
    try {
      mkdirSync(this.dir, { recursive: true })
      if (d) writeFileAtomic(this.fileOf(d.id), JSON.stringify(d))
      else {
        const keep = new Set(this.list.map((x) => `${x.id.replace(/[^\w-]/g, '')}.json`))
        for (const x of this.list) writeFileAtomic(this.fileOf(x.id), JSON.stringify(x))
        for (const f of readdirSync(this.dir)) if (f.endsWith('.json') && !keep.has(f)) rmSync(join(this.dir, f), { force: true })
      }
    } catch {
      /* disco cheio etc.: tenta de novo na próxima mudança */
    }
    this.onChange(this.list, this.busyList(), d ? { upsert: d } : { all: true })
  }

  private setStatus(d: Demand, s: DemandStatus): void {
    if (d.status === s) return
    d.status = s
    d.statusLog.push({ at: Date.now(), status: s })
  }

  private note(d: Demand, text: string): void {
    d.timeline.push({ at: Date.now(), text })
    d.updatedAt = Date.now()
  }

  save(input: Demand): Demand[] {
    const d = normDemand(input)
    const i = this.list.findIndex((x) => x.id === d.id)
    if (i < 0) {
      // Estudo (sem card): ganha um número ESTUDO-n, que também serve de nome de branch
      if (d.noCard && !CARD_RE.test(d.key)) d.key = nextStudyKey(this.list)
      this.note(d, d.noCard ? 'Estudo criado (sem card ainda)' : 'Demanda criada')
      // Mesmo card em outro projeto (ex: o back) já tem contrato: vem junto
      if (!d.contract?.endpoints.length && CARD_RE.test(d.key)) {
        const sib = this.list.find((o) => o.key.toUpperCase() === d.key.toUpperCase() && o.contract?.endpoints.length)
        if (sib?.contract) d.contract = { ...sib.contract, endpoints: sib.contract.endpoints.map((e) => ({ ...e })) }
      }
      this.list.unshift(d)
    } else {
      const old = this.list[i]
      // Campos que só o app/IA escrevem: a interface não sobrescreve (ex: análise chegando enquanto você digita)
      d.jira = old.jira
      d.analysis = old.analysis
      d.aiHours = old.aiHours
      d.sessionId = old.sessionId
      d.timeline = old.timeline
      d.createdAt = old.createdAt
      if (this.busy.get(d.id)?.what === 'design') d.design = old.design
      if (this.busy.get(d.id)?.what === 'contract') d.contract = old.contract
      else if (JSON.stringify(old.contract ?? null) !== JSON.stringify(d.contract ?? null)) queueMicrotask(() => this.spreadContract(d))
      d.review = old.review
      if (!!old.paused !== !!d.paused) this.note(d, d.paused ? `Pausada${d.paused.note ? `: ${d.paused.note}` : ''}` : 'Retomada')
      if ((old.priority ?? 'normal') !== (d.priority ?? 'normal'))
        this.note(d, `Prioridade: ${{ alta: 'alta', normal: 'normal', baixa: 'deixar para depois' }[d.priority ?? 'normal']}`)
      d.queueSessionId = old.queueSessionId
      d.images = old.images
      d.docs = old.docs
      d.prCommentsDone = old.prCommentsDone
      d.prUrl = old.prUrl
      d.prStatus = old.prStatus
      d.statusLog = old.statusLog
      // O plano por fases muda só pelos botões dele (o estado das fases vem da fila)
      d.plan = old.plan
      d.prReview = old.prReview
      d.lastTest = old.lastTest
      d.browserTests = old.browserTests
      // Ajustes têm status mudado pelo app (corrigindo/conferir): só pelas ações próprias
      d.findings = old.findings
      d.devSummary = old.devSummary
      d.chatSummary = old.chatSummary
      d.share = old.share
      d.chat = old.chat
      d.devLog = old.devLog
      d.chatSessions = old.chatSessions
      d.chatPending = old.chatPending
      d.qa = old.qa
      d.analysisPrev = old.analysisPrev
      d.designPrev = old.designPrev
      // Desenho editado à mão: o checklist acompanha (mantendo o que já foi marcado)
      if (old.design !== d.design && !this.busy.has(d.id)) d.testChecklist = mergeChecklist(d.design, d.testChecklist)
      if (old.status !== d.status) {
        this.note(d, `Etapa: ${d.status}`)
        d.statusLog.push({ at: Date.now(), status: d.status })
        if (d.status === 'feita') void this.cleanupCopy(d.id)
      }
      if (old.hours !== d.hours && d.hours) this.note(d, `Estimativa: ${hoursLabel(d.hours)}`)
      if (!old.designApproved && d.designApproved) this.note(d, 'Desenho aprovado')
      d.updatedAt = Date.now()
      this.list[i] = d
    }
    this.persist(d)
    return this.list
  }

  /** Lista que veio da sincronização entre PCs */
  replaceAll(list: Demand[]): void {
    this.list = list.map(normDemand)
    this.persist()
  }

  delete(id: string): Demand[] {
    this.list = this.list.filter((d) => d.id !== id)
    rmSync(this.fileOf(id), { force: true })
    this.onChange(this.list, this.busyList(), { removed: id })
    return this.list
  }

  private setBusy(id: string, b: DemandBusy | null): void {
    if (b) this.busy.set(id, b)
    else this.busy.delete(id)
    this.onChange(this.list, this.busyList(), {})
  }

  projectName(d: Demand): string {
    return this.projectOf(d)?.name ?? '?'
  }

  private projectOf(d: Demand): Project | undefined {
    return store.get().projects.find((p) => p.id === d.projectId)
  }

  async fetchJira(id: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (d.noCard) return { ok: false, message: 'É um estudo sem card: ligue a um card do Jira primeiro (aba Contexto).' }
    if (!CARD_RE.test(d.key)) return { ok: false, message: 'Informe o número do card (ex: WEB-482).' }
    this.setBusy(id, { demandId: id, what: 'jira' })
    const r = await fetchJiraIssue(d.key)
    this.setBusy(id, null)
    if (!r.ok) return r
    // O que você já mandou resolver continua marcado depois de atualizar
    d.jira = { ...r.jira, ...(d.jira?.fixes ? { fixes: d.jira.fixes } : {}) }
    if (!d.title.trim()) d.title = r.jira.summary
    this.note(d, `Card atualizado do Jira (${r.jira.comments.length} comentário(s)${r.jira.related?.length ? `, ${r.jira.related.length} card(s) relacionado(s)` : ''})`)
    this.persist(d)
    const kids = r.jira.related?.filter((x) => x.rel === 'filho').length ?? 0
    return {
      ok: true,
      message:
        `Card ${d.key} carregado do Jira${r.jira.related?.length ? ` com ${r.jira.related.length} card(s) relacionado(s)` : ''}. ` +
        (kids ? `${kids} filho(s).` : `Filhos: ${r.jira.kidsNote || 'nenhum'}.`)
    }
  }

  /** Pastas extras que o Claude pode ler: projetos de consulta + prints da demanda */
  private extraDirs(d: Demand): string[] {
    const dirs = this.refs(d).map((r) => r.path)
    if (d.images.length || d.docs?.length || d.browserTests?.length || d.findings?.some((f) => f.shot) || existsSync(this.imagesDir(d.id))) dirs.push(this.imagesDir(d.id))
    return dirs
  }

  /** Projetos que a IA lê: os de consulta da demanda + os ligados ao projeto (ex: o back). Na branch do card quando ela existe lá */
  private refs(d: Demand): Project[] {
    const ps = store.get().projects
    const own = ps.find((p) => p.id === d.projectId)
    const ids = new Set([...d.refProjectIds, ...(own ? linkedProjectsOf(own, ps).map((p) => p.id) : [])])
    ids.delete(d.projectId)
    const snap = this.snaps.get(d.id)
    return [...ids]
      .map((x) => ps.find((p) => p.id === x))
      .filter((p): p is Project => !!p)
      .map((p) => {
        const s = snap?.get(p.id)
        if (!s) return p
        return { ...p, path: s.dir, name: s.own ? `${p.name} (você já está na branch ${d.key} lá)` : `${p.name} (cópia só leitura na branch ${d.key}${s.commit ? ` @ ${s.commit.slice(0, 8)}` : ''})` }
      })
  }

  /** Cópias dos relacionados na branch do card (por demanda → projeto) */
  private snaps = new Map<string, Map<string, { dir: string; commit: string; own: boolean }>>()

  /**
   * Antes de a IA trabalhar: deixa os projetos relacionados na branch do card para leitura (sem mexer na pasta
   * deles). Ex: o back já tem a WEB-123 → a análise do front lê o back da WEB-123, não o que estiver aberto lá.
   */
  /** prepareRefs com teto de tempo (rede lenta não segura a análise) */
  async readyRefs(id: string, onlyIfMissing = false): Promise<void> {
    if (onlyIfMissing && this.snaps.has(id)) return
    await Promise.race([this.prepareRefs(id), new Promise((r) => setTimeout(r, 25_000))])
  }

  async prepareRefs(id: string): Promise<void> {
    const d = this.get(id)
    if (!d || !CARD_RE.test(d.key)) return
    const ps = store.get().projects
    const own = ps.find((p) => p.id === d.projectId)
    const ids = new Set([...d.refProjectIds, ...(own ? linkedProjectsOf(own, ps).map((p) => p.id) : [])])
    ids.delete(d.projectId)
    const m = new Map<string, { dir: string; commit: string; own: boolean }>()
    for (const pid of ids) {
      const p = ps.find((x) => x.id === pid)
      if (!p?.path) continue
      try {
        const s = await relatedSnapshot(p, d.key, this.base)
        if (s) m.set(p.id, s)
      } catch {
        /* sem a cópia: lê a pasta como está */
      }
    }
    const before = this.snaps.get(id)
    this.snaps.set(id, m)
    const fresh = [...m.entries()].filter(([pid, s]) => !s.own && before?.get(pid)?.commit !== s.commit)
    if (fresh.length) {
      this.note(d, `Relacionados lidos na branch ${d.key}: ${fresh.map(([pid]) => ps.find((p) => p.id === pid)?.name ?? '?').join(', ')}`)
      this.persist(d)
    }
  }

  /** A IA monta o contrato de API (front ⇄ back) conferindo o back relacionado. Só leitura */
  /**
   * Monta o contrato com a IA. `received`: um contrato que mandaram (.md/.json/.yaml) — vira a base,
   * e a IA só converte para o formato do app e confere no código (não inventa endpoint).
   * O arquivo também fica nos Docs da demanda, para entrar no contexto das outras etapas.
   */
  contract(id: string, received?: { name: string; text: string }, opts: { note?: string; images?: string[]; adjust?: boolean } = {}): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Essa demanda já está com uma tarefa em andamento.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (received) {
      received = { name: received.name.replace(/[^\w .()-]/g, '').slice(0, 80) || 'contrato.md', text: received.text.slice(0, 120_000) }
      if (!received.text.trim()) return { ok: false, message: 'O arquivo está vazio.' }
      // O original também vai para os Docs (entra no contexto da análise, conversa, implementação…)
      if (!d.docs?.some((x) => x.name === received!.name)) this.addDoc(id, received.name, received.text)
    }
    const note = (opts.note ?? '').slice(0, 20_000)
    // Só prints da pasta desta demanda, e que existem
    const imgDir = resolve(this.imagesDir(id)) + sep
    const images = (opts.images ?? []).filter((f) => resolve(f).startsWith(imgDir) && existsSync(f)).slice(0, 8)
    if (!received && !note.trim() && !images.length && !d.jira && !d.context.trim() && !d.design.trim() && !d.analysis.trim()) {
      return { ok: false, message: 'Sem contexto: escreva o contexto do contrato, puxe o card ou faça a análise antes.' }
    }
    const refs = this.refs(d)
    const hasBack = refs.some((r) => r.kind === 'back' || r.kind === 'fullstack') || p.kind === 'back'
    const runId = this.runs.start({
      kind: d.ai,
      tab: `demand:${d.id}`,
      title: `${d.key} · contrato de API`,
      action: 'contract',
      content: contractPrompt(demandContext({ ...d, contract: null }, p, refs), d, hasBack, received, { note, images, adjust: opts.adjust }),
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, { demandId: id, what: 'contract', text: [] })
    this.setBusy(id, { demandId: id, what: 'contract', runId })
    if (received) return { ok: true, message: `Lendo o contrato ${received.name} e conferindo no código…` }
    return { ok: true, message: hasBack ? 'Montando o contrato e conferindo no back…' : 'Montando o contrato…' }
  }

  /** O contrato vale para todas as demandas do mesmo card (front e back) */
  private spreadContract(from: Demand): void {
    for (const o of this.list) {
      if (o.id === from.id || o.key.toUpperCase() !== from.key.toUpperCase() || !CARD_RE.test(o.key)) continue
      if (JSON.stringify(o.contract ?? null) === JSON.stringify(from.contract ?? null)) continue
      o.contract = from.contract ? { ...from.contract, endpoints: from.contract.endpoints.map((e) => ({ ...e })) } : null
      this.persist(o)
    }
  }

  /** Situação dos projetos relacionados em relação à branch do card */
  async relatedBranches(id: string): Promise<RelatedBranch[]> {
    const d = this.get(id)
    if (!d) return []
    const ps = store.get().projects
    const own = ps.find((p) => p.id === d.projectId)
    const ids = new Set([...d.refProjectIds, ...(own ? linkedProjectsOf(own, ps).map((p) => p.id) : [])])
    ids.delete(d.projectId)
    const list = [...ids].map((x) => ps.find((p) => p.id === x)).filter((p): p is Project => !!p?.path)
    return Promise.all(list.map((p) => relatedStatus(p, d.key)))
  }

  async checkoutRelated(id: string, projectId: string): Promise<OpResult> {
    const d = this.get(id)
    const p = store.get().projects.find((x) => x.id === projectId)
    if (!d || !p?.path) return { ok: false, message: 'Projeto não encontrado.' }
    const r = await checkoutRelated(p, d.key)
    if (r.ok) {
      this.note(d, r.message)
      this.persist(d)
    }
    return r
  }

  /** Análise (dúvidas + estimativa) ou desenho, com a IA escolhida na demanda. Só leitura. */
  analyze(id: string, what: 'analysis' | 'design', feedback = ''): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Essa demanda já está com uma tarefa em andamento.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (!d.jira && !d.context.trim() && !d.transcript.trim()) {
      return { ok: false, message: 'Sem contexto: puxe o card do Jira ou cole a descrição em Contexto.' }
    }
    const refs = this.refs(d)
    const ctx = demandContext(d, p, refs)
    const hist = accuracyByType(this.list.map((x) => demandTiming(x))).find((x) => x.type === d.type && x.count >= 3)
    const calib =
      hist && Math.abs(hist.ratio - 1) >= 0.15
        ? `\n\nHistórico deste dev em demandas deste tipo: o tempo real ficou ${Math.round(hist.ratio * 100)}% do estimado (${hist.count} demandas). Leve isso em conta na estimativa.`
        : ''
    const base = what === 'analysis' ? (isBugLike(d.type) ? bugAnalysisPrompt(ctx + calib) : analysisPrompt(ctx + calib)) : designPrompt(ctx, d)
    const fb = feedback.trim().slice(0, 8000)
    const current = what === 'analysis' ? d.analysis : d.design
    // Já tem versão: o texto é um ajuste nela. Ainda não tem: são instruções para esta vez ("faça tal coisa e desenhe")
    const content = fb ? (current.trim() ? base + adjustNote(current, fb, what) : `${base}\n\n## Instruções do dev para esta vez (prioridade)\n${fb}`) : base
    if (fb) this.note(d, `${current.trim() ? 'Ajuste pedido' : 'Instruções'} ${what === 'analysis' ? 'na análise' : 'no desenho'}: ${fb.slice(0, 100)}`)
    const runId = this.runs.start({
      kind: d.ai,
      tab: `demand:${d.id}`,
      title: `${d.key} · ${what === 'analysis' ? 'análise' : 'desenho'}`,
      action: what === 'analysis' ? 'analysis' : 'design',
      content,
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, { demandId: id, what, text: [] })
    this.setBusy(id, { demandId: id, what, runId })
    return { ok: true, message: what === 'analysis' ? 'Analisando a demanda…' : 'Desenhando a solução…' }
  }

  /** A IA divide a demanda em fases com custo estimado (plano por fases) */
  planPhases(id: string, extra = '', append = false): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Essa demanda já está com uma tarefa em andamento.' }
    if (d.plan?.running) return { ok: false, message: 'Pause o plano atual antes de planejar de novo.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (!d.design.trim() && !d.analysis.trim() && !d.context.trim() && !d.jira) {
      return { ok: false, message: 'Sem contexto: faça a análise ou o desenho antes de planejar as fases.' }
    }
    const runId = this.runs.start({
      kind: 'claude',
      tab: `demand:${d.id}`,
      title: `${d.key} · plano por fases`,
      action: 'plan',
      content: append ? appendPrompt(demandContext(d, p, this.refs(d)), d, extra) : planPrompt(demandContext(d, p, this.refs(d)), d, extra),
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, { demandId: id, what: 'plan', text: [], append })
    this.setBusy(id, { demandId: id, what: 'plan', runId })
    return { ok: true, message: 'Dividindo a demanda em fases…' }
  }

  /**
   * A IA confere no código (branch, commits, arquivos) quais fases do plano já estão feitas.
   * Útil quando você implementou por fora (Implementar, Conversa) antes de marcar as fases.
   * Só leitura; no fim marca as feitas e anota as parciais (não mexe em fase na fila/rodando).
   */
  checkPlan(id: string): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Essa demanda já está com uma tarefa em andamento.' }
    if (!d.plan?.phases.length) return { ok: false, message: 'Esta demanda ainda não tem plano por fases.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const runId = this.runs.start({
      kind: 'claude',
      tab: `demand:${d.id}`,
      title: `${d.key} · conferir fases`,
      action: 'review',
      content: planCheckPrompt(demandContext(d, p, this.refs(d)), d),
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      tier: 'light',
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, { demandId: id, what: 'plancheck', text: [] })
    this.setBusy(id, { demandId: id, what: 'plancheck', runId })
    return { ok: true, message: 'Conferindo no código o que já foi feito…' }
  }

  /**
   * Teste no navegador: o Claude abre o app (Playwright, via npx @playwright/mcp), segue o roteiro
   * (suas instruções, senão o "Como testar" da demanda) e tira prints de cada passo. Não mexe no
   * código (só leitura + o navegador). Os prints ficam na pasta da demanda e aparecem na aba Testar.
   */
  browserTest(id: string, opts: { url: string; instructions: string; headed: boolean; mock?: boolean; extraMocks?: string }): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Essa demanda já está com uma tarefa em andamento.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const url = opts.url.trim()
    if (!/^https?:\/\//i.test(url)) return { ok: false, message: 'Informe o endereço do app (ex: http://localhost:4200).' }
    // Sem back: a API responde com os exemplos do Contrato (+ os extras), por um script na página
    const mk = opts.mock ? mocksFrom(d.contract, opts.extraMocks ?? '') : null
    if (mk?.error) return { ok: false, message: mk.error }
    const testId = Date.now().toString(36)
    const dir = join(this.imagesDir(id), `browser-${testId}`)
    mkdirSync(dir, { recursive: true })
    const mockFile = mk ? join(dir, 'mock.js') : ''
    if (mk) writeFileSync(mockFile, mockInitScript(mk.mocks))
    // Servidor do navegador só desta execução; o perfil persiste (logins ficam salvos entre testes)
    const cfgFile = join(dir, 'mcp.json')
    const args = ['-y', '@playwright/mcp@latest', '--output-dir', dir, '--user-data-dir', join(this.base, 'browser-test-profile'), ...(opts.headed ? [] : ['--headless']), ...(mockFile ? ['--init-script', mockFile] : [])]
    writeFileSync(cfgFile, JSON.stringify({ mcpServers: { [BROWSER_MCP]: { command: process.platform === 'win32' ? 'npx.cmd' : 'npx', args } } }, null, 2))
    d.testUrl = url
    d.testMock = !!opts.mock
    if (typeof opts.extraMocks === 'string') d.testMocks = opts.extraMocks
    d.browserTests = [...(d.browserTests ?? []), { id: testId, at: Date.now(), url, mocked: mk ? mk.mocks.length : undefined, ok: null, summary: '', steps: [], shots: [] }].slice(-10)
    this.note(d, `Teste no navegador começou: ${url}`)
    this.persist(d)
    const runId = this.runs.start({
      kind: 'claude',
      tab: `demand:${d.id}`,
      title: `${d.key} · teste no navegador`,
      action: 'browsertest',
      content: browserTestPrompt(demandContext(d, p, this.refs(d)), d, url, opts.instructions, mk?.mocks),
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      tier: 'heavy',
      mcpConfigs: [cfgFile],
      extraAllowedTools: [`mcp__${BROWSER_MCP}`],
      addDirs: [...this.extraDirs(d), dir]
    })
    this.running.set(runId, { demandId: id, what: 'browsertest', text: [], browser: { testId, dir } })
    this.setBusy(id, { demandId: id, what: 'browsertest', runId })
    return { ok: true, message: opts.headed ? 'Abrindo o navegador para testar…' : 'Testando no navegador (sem janela)…' }
  }

  // ---- Ajustes: o que você achou testando (erro, inconsistência, melhoria) ----

  addFinding(id: string, f: { kind: DemandFinding['kind']; text: string; shot?: string; source?: string }): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const text = f.text.trim().slice(0, 4000)
    if (!text) return { ok: false, message: 'Descreva o que achou.' }
    // Print só de dentro da pasta da demanda
    const shot = f.shot && resolve(f.shot).startsWith(resolve(this.imagesDir(id))) && existsSync(f.shot) ? f.shot : undefined
    const kind = (['erro', 'inconsistencia', 'melhoria'] as const).includes(f.kind) ? f.kind : 'erro'
    d.findings = [...(d.findings ?? []), { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: Date.now(), kind, text, shot, status: 'aberto' as const, source: f.source?.slice(0, 120) }]
    this.note(d, `${{ erro: 'Erro', inconsistencia: 'Inconsistência', melhoria: 'Melhoria' }[kind]} anotado: ${text.slice(0, 80)}`)
    this.persist(d)
    return { ok: true, message: 'Anotado.' }
  }

  updateFinding(id: string, fid: string, patch: Partial<Pick<DemandFinding, 'kind' | 'text' | 'status'>>): OpResult {
    const d = this.get(id)
    const f = d?.findings?.find((x) => x.id === fid)
    if (!d || !f) return { ok: false, message: 'Ajuste não encontrado.' }
    if (typeof patch.text === 'string' && patch.text.trim()) f.text = patch.text.trim().slice(0, 4000)
    if (patch.kind && ['erro', 'inconsistencia', 'melhoria'].includes(patch.kind)) f.kind = patch.kind
    if (patch.status && ['aberto', 'resolvido', 'descartado', 'conferir'].includes(patch.status)) {
      f.status = patch.status
      if (patch.status === 'resolvido') this.note(d, `Ajuste resolvido: ${f.text.slice(0, 80)}`)
      if (patch.status === 'aberto') f.fixRunId = undefined
    }
    this.persist(d)
    return { ok: true, message: '' }
  }

  removeFinding(id: string, fid: string): OpResult {
    const d = this.get(id)
    if (!d?.findings?.some((x) => x.id === fid)) return { ok: false, message: 'Ajuste não encontrado.' }
    d.findings = d.findings.filter((x) => x.id !== fid)
    this.persist(d)
    return { ok: true, message: '' }
  }

  /** Confere se o projeto está na branch da demanda (correções saem dela) */
  async onDemandBranch(id: string): Promise<OpResult> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p?.path) return { ok: true, message: '' }
    const g = await git(p.path, ['rev-parse', '--abbrev-ref', 'HEAD'], 4000)
    const cur = g.ok ? g.out.trim().split('\n')[0] : ''
    if (cur && cur !== 'HEAD' && !sameBranch(cur, d.key))
      return { ok: false, message: `O ${p.name} está na branch ${cur}, não na ${d.key} (a da demanda). Na aba Implementação, clique em "Ir para a branch ${d.key}" e mande de novo.` }
    return { ok: true, message: '' }
  }

  /** Texto para o Claude corrigir os ajustes escolhidos (na branch da demanda) */
  findingsPrompt(id: string, ids: string[]): OpResult & { prompt?: string; picked?: DemandFinding[] } {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const picked = (d.findings ?? []).filter((f) => ids.includes(f.id) && f.status !== 'resolvido' && f.status !== 'descartado')
    if (!picked.length) return { ok: false, message: 'Escolha pelo menos um ajuste aberto.' }
    const label = { erro: 'ERRO', inconsistencia: 'INCONSISTÊNCIA', melhoria: 'MELHORIA' }
    const prompt =
      `Testando a demanda ${d.key}, achei isto. Corrija na branch ${d.key} (a da demanda; NÃO crie nem troque de branch), sem quebrar o que já funciona:\n\n` +
      picked.map((f, i) => `${i + 1}. [${label[f.kind]}] ${f.text}${f.shot ? `\n   Print: ${f.shot} (abra com a ferramenta de leitura para ver)` : ''}${f.source ? `\n   (veio de: ${f.source})` : ''}`).join('\n\n') +
      `\n\nPara cada item: a causa (ou o que mudou, na melhoria), o que você alterou e como conferir. Se algum item não fizer sentido ou contradizer o desenho, pergunte em vez de inventar.`
    return { ok: true, message: '', prompt, picked }
  }

  /** Marca os ajustes como "corrigindo" (ligados à execução, para virar "conferir" no fim) */
  markFixing(id: string, ids: string[], runId?: string, via: 'agora' | 'fila' = 'agora'): void {
    const d = this.get(id)
    if (!d?.findings) return
    for (const f of d.findings) if (ids.includes(f.id) && f.status !== 'resolvido' && f.status !== 'descartado') Object.assign(f, { status: 'corrigindo', fixRunId: runId })
    this.note(d, `${ids.length} ajuste(s) mandado(s) para o Claude corrigir${via === 'fila' ? ' (pela fila)' : ''}`)
    this.persist(d)
  }

  removeBrowserTest(id: string, testId: string): OpResult {
    const d = this.get(id)
    const t = d?.browserTests?.find((x) => x.id === testId)
    if (!d || !t) return { ok: false, message: 'Teste não encontrado.' }
    d.browserTests = d.browserTests!.filter((x) => x.id !== testId)
    rmSync(join(this.imagesDir(id), `browser-${testId}`), { recursive: true, force: true })
    this.persist(d)
    return { ok: true, message: 'Teste removido.' }
  }

  /**
   * Compactar a conversa: a IA resume o que foi feito/decidido/falta, e a próxima mensagem começa
   * uma sessão nova com esse resumo (o histórico não é relido a cada mensagem: gasta menos).
   * dev = a sessão da implementação (o Claude resume a própria sessão); chat = a Conversa.
   */
  compact(id: string, which: 'dev' | 'chat'): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Essa demanda já está com uma tarefa em andamento.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (which === 'dev' && !d.sessionId) return { ok: false, message: 'A implementação ainda não tem conversa para compactar.' }
    if (which === 'chat') {
      if (d.chatPending) return { ok: false, message: 'Espere a resposta da Conversa (ou pare).' }
      const rest = (d.chat ?? []).slice(d.chatSummary?.upto ?? 0).filter((m) => !m.failed)
      if (rest.length < 2) return { ok: false, message: 'A Conversa ainda é curta, não precisa compactar.' }
    }
    const ask = `Vou COMPACTAR esta conversa: a próxima mensagem começa uma sessão nova só com o seu resumo. Escreva o resumo
que você precisaria para continuar sem perder nada, em tópicos curtos:
- Objetivo e decisões tomadas (e o porquê, se importar)
- O que já foi feito (arquivos/telas/endpoints mexidos, commits)
- O que falta e o próximo passo
- Pendências, dúvidas em aberto, armadilhas e cuidados que você descobriu
- Comandos/caminhos úteis
Não repita o card nem o desenho (eles vêm no contexto da sessão nova). Responda SÓ com o resumo.`
    const content =
      which === 'dev'
        ? ask
        : `## Conversa sobre a demanda ${d.key}\n${d.chatSummary?.text ? `### Resumo anterior\n${d.chatSummary.text}\n\n### Depois do resumo\n` : ''}${chatTranscript((d.chat ?? []).slice(d.chatSummary?.upto ?? 0).filter((m) => !m.failed).slice(-60))}\n\n---\n${ask}`
    const runId = this.runs.start({
      kind: 'claude',
      tab: `demand:${d.id}`,
      title: `${d.key} · compactar ${which === 'dev' ? 'implementação' : 'conversa'}`,
      action: which === 'dev' ? 'implement' : 'chat',
      content,
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      tier: 'light',
      resumeSessionId: which === 'dev' ? d.sessionId ?? undefined : undefined,
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, { demandId: id, what: 'compact', text: [], compact: which })
    this.setBusy(id, { demandId: id, what: 'compact', runId })
    return { ok: true, message: 'Resumindo a conversa…' }
  }

  /** Grava o plano por fases (vem do PlanRunner) */
  setPlan(id: string, plan: DemandPlan | null, note?: string): void {
    const d = this.get(id)
    if (!d) return
    d.plan = plan
    if (note) this.note(d, note)
    d.updatedAt = Date.now()
    this.persist(d)
  }

  /** Conversa do Claude da demanda: a primeira mensagem leva todo o contexto e o desenho */
  implement(
    id: string,
    message: string,
    fresh = false,
    origin: 'app' | 'telegram' | 'fila' = 'app',
    /** Fila na cópia separada: outra pasta e outra conversa */
    opts: { cwd?: string; queueCopy?: boolean; tier?: TaskTier; images?: string[] } = {}
  ): OpResult & { runId?: string } {
    const d = this.get(id)
    // Só os prints desta demanda (pasta dela), e que existem
    const imgs = (opts.images ?? []).filter((f) => resolve(f).startsWith(resolve(this.imagesDir(id))) && existsSync(f)).slice(0, 8)
    if (imgs.length) message = `${message.trim()}\n\nImagens anexadas a esta mensagem (abra e veja cada uma antes de responder):\n${imgs.map((f) => `- ${f}`).join('\n')}`
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'O Claude ainda está trabalhando nesta demanda.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const field = opts.queueCopy ? 'queueSessionId' : 'sessionId'
    if (fresh) {
      d[field] = null
      // "Nova conversa" começa do zero de verdade (sem o resumo da compactada)
      if (field === 'sessionId') d.devSummary = null
    }
    const session = d[field]
    const first = !session
    const refs = this.refs(d)
    // Sessão compactada: a nova começa do resumo (continua de onde parou, não do zero)
    const summary = first && field === 'sessionId' && d.devSummary?.text ? d.devSummary.text : ''
    const content = first
      ? summary
        ? `${demandContext(d, p, refs)}\n\n## Resumo da sessão anterior (a conversa foi compactada: continue de onde parou)\n${summary}\n\n## Agora\n${message.trim() || 'Continue a implementação de onde parou.'}`
        : implementPrompt(demandContext(d, p, refs), d) + (message.trim() ? `\n\nObservação: ${message.trim()}` : '')
      : message.trim()
    if (!content) return { ok: false, message: 'Escreva o que o Claude deve fazer.' }
    // Respostas curtas e perguntas separadas (para não sumirem no meio do texto)
    const contentWithRules = content + REPLY_RULES
    const runId = this.runs.start({
      kind: 'claude',
      tab: `demand:${d.id}`,
      title: `${d.key} · Claude`,
      action: 'implement',
      content: contentWithRules,
      cwd: opts.cwd ?? p.path,
      projectId: p.id,
      origin: origin === 'app' ? 'demanda' : origin,
      resumeSessionId: session ?? undefined,
      addDirs: this.extraDirs(d),
      tier: opts.tier
    })
    this.running.set(runId, { demandId: id, what: 'dev', text: [], tools: [], sessionField: field })
    this.setBusy(id, { demandId: id, what: 'dev', runId })
    d.devLog = [
      ...(d.devLog ?? []),
      { role: 'user' as const, text: (first ? (message.trim() || 'Começar a implementação seguindo o desenho') : message.trim()).slice(0, 20_000), at: Date.now(), origin: opts.queueCopy ? 'fila (cópia)' : origin, ...(imgs.length ? { images: imgs } : {}) }
    ].slice(-80)
    if (first) this.note(d, opts.queueCopy ? 'A fila começou a trabalhar na cópia separada' : 'Implementação começou com o Claude')
    if (d.status === 'nova' || d.status === 'estimada' || d.status === 'desenhada') this.setStatus(d, 'dev')
    this.persist(d)
    return { ok: true, message: first ? 'O Claude começou a implementar.' : 'Mensagem enviada ao Claude.', runId }
  }

  /** Atualiza a situação dos PRs abertos (aprovado, pedindo mudança, CI); devolve o que mudou para avisar */
  async refreshPrStatus(): Promise<string[]> {
    const news: string[] = []
    for (const d of this.all().filter((x) => x.prUrl && !x.archived && x.prStatus?.state !== 'MERGED' && x.prStatus?.state !== 'CLOSED')) {
      const p = this.projectOf(d)
      if (!p) continue
      const r = await ghRun(p.path, ['pr', 'view', d.prUrl!, '--json', 'state,isDraft,reviewDecision,statusCheckRollup'], '')
      if (!r.ok) continue
      let st: PrStatus | null = null
      try {
        st = prStatusOf(JSON.parse(r.out))
      } catch {
        st = null
      }
      if (!st) continue
      const cur = this.get(d.id)
      if (!cur) continue
      const old = cur.prStatus
      const label = (s: PrStatus) => `${s.state}|${s.review}|${s.checks}`
      if (!old || label(old) !== label(st)) {
        if (st.state === 'MERGED') news.push(`${d.key}: PR mergeado`)
        else if (st.review === 'APPROVED' && old?.review !== 'APPROVED') news.push(`${d.key}: PR aprovado`)
        else if (st.review === 'CHANGES_REQUESTED' && old?.review !== 'CHANGES_REQUESTED') news.push(`${d.key}: pediram mudanças no PR`)
        else if (st.checks === 'fail' && old?.checks !== 'fail') news.push(`${d.key}: os checks do PR falharam`)
        cur.prStatus = st
        this.persist(cur)
      }
    }
    return news
  }

  /** Integrar o contrato: manda para a implementação varrer o código e ajustar ao contrato atual */
  integrateContract(id: string, extra = ''): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (!d.contract?.endpoints.length) return { ok: false, message: 'O contrato está vazio.' }
    const p = this.projectOf(d)
    const side = p && /\b(back|api|server|servidor)\b/i.test(p.name) ? 'back' : p && /\b(front|web|app|site|ui)\b/i.test(p.name) ? 'front' : 'projeto'
    const msg = integratePrompt(d.key, d.contract, d.contractIntegrated?.contract, side) + (extra.trim() ? `\n\nObservação: ${extra.trim()}` : '')
    const r = this.implement(id, msg)
    if (!r.ok) return r
    const cur = this.get(id)!
    cur.contractIntegrated = { at: Date.now(), contract: { ...d.contract, endpoints: d.contract.endpoints.map((e) => ({ ...e })) } }
    this.persist(cur)
    return { ok: true, message: 'O Claude está ajustando o código ao contrato (aba Fazer).', runId: r.runId } as OpResult
  }

  /**
   * Pergunta sobre o que foi feito ("isso afetou tal lugar?"): continua a mesma conversa da demanda,
   * mas sem poder editar nem rodar comandos. Se achar problema, explica onde e como corrigir.
   */
  /**
   * Conversa da demanda: cada agente tem a própria sessão (continua de onde parou) e recebe o que foi dito
   * desde a última vez que falou (inclusive o que os outros agentes responderam). Só leitura.
   * Não ocupa a demanda: dá para conversar enquanto a análise ou a implementação roda.
   */
  chat(id: string, text: string, ai: DemandAi = 'claude', extra = ''): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const q = text.trim()
    if (!q) return { ok: false, message: 'Escreva a mensagem.' }
    if (d.chatPending) return { ok: false, message: 'Espere a resposta anterior (ou pare).' }
    const chat = d.chat ?? []
    const sid = d.chatSessions?.[ai]
    // O que esse agente ainda não viu: tudo desde a última resposta dele
    let lastOwn = -1
    for (let i = chat.length - 1; i >= 0; i--) if (chat[i].role === 'ai' && chat[i].ai === ai && !chat[i].failed) {
      lastOwn = i
      break
    }
    // Conversa compactada: o resumo substitui o que veio antes dele
    const from = Math.max(lastOwn + 1, d.chatSummary?.upto ?? 0)
    const unseen = chat.slice(from).filter((m) => !m.failed)
    const summaryPart = !sid && d.chatSummary?.text ? `## Resumo da conversa até aqui (compactada)\n${d.chatSummary.text}\n\n` : ''
    const recap = summaryPart + (unseen.length ? `## Conversa até aqui (o que você ainda não viu)\n${chatTranscript(unseen.slice(-20))}\n\n` : '')
    const branch = `A branch da demanda é ${d.key}${d.sessionId ? ' (já tem implementação: use git diff para ver o que mudou)' : ''}.`
    // Só o Claude altera arquivos daqui (os outros agentes continuam só lendo)
    const canEdit = !!d.chatCanEdit && ai === 'claude'
    const modeNote = canEdit
      ? '(Modo desta mensagem: você PODE alterar arquivos; mudanças pontuais, sem commit/push, e diga o que mudou.)\n'
      : '(Modo desta mensagem: só leitura; não altere arquivos.)\n'
    const cards = extra.trim() ? `## Cards do Jira citados na mensagem (o app já buscou; não precisa ir ao Jira)\n${extra.trim()}\n\n` : ''
    const content =
      sid && lastOwn >= 0
        ? `${recap}${cards}## Nova mensagem\n${modeNote}${q}`
        : `${demandContext({ ...d, chat: [] }, p, this.refs(d))}\n\n## Como responder\n${canEdit ? CHAT_EDIT_RULES : CHAT_RULES} ${branch}\n\n${recap}${cards}## Mensagem\n${modeNote}${q}`
    const runId = this.runs.start({
      kind: ai,
      tab: `demand:${d.id}`,
      title: `${d.key} · conversa`,
      action: 'chat',
      content,
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      // Pode alterar: passa pelas aprovações do projeto (como na implementação); senão, só leitura
      readOnly: !canEdit,
      tier: canEdit ? 'heavy' : undefined,
      resumeSessionId: sid && lastOwn >= 0 ? sid : undefined,
      addDirs: this.extraDirs(d)
    })
    if (canEdit) this.note(d, 'Conversa com permissão de alterar arquivos')
    d.chat = [...chat, { role: 'user' as const, ai, text: q.slice(0, 60_000), at: Date.now() }].slice(-200)
    d.chatPending = { runId, ai, at: Date.now() }
    this.running.set(runId, { demandId: id, what: 'chat', text: [], chatAi: ai })
    this.persist(d)
    return { ok: true, message: '' }
  }

  async chatStop(id: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d?.chatPending) return { ok: false, message: 'Nada respondendo agora.' }
    await this.runs.stop(d.chatPending.runId)
    return { ok: true, message: 'Parando…' }
  }

  chatClear(id: string): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (d.chatPending) return { ok: false, message: 'Espere a resposta (ou pare) antes de limpar.' }
    d.chat = []
    d.chatSessions = {}
    d.chatSummary = null
    d.qa = []
    this.persist(d)
    return { ok: true, message: 'Conversa apagada.' }
  }

  /**
   * Traz uma conversa do Claude Code (VS Code, terminal) para a demanda — ou cria um estudo com ela.
   * As falas aparecem na aba Conversa; o resumo entra no contexto; e, se a conversa foi na pasta do projeto,
   * a implementação continua exatamente aquela sessão.
   */
  importSession(
    target: { demandId?: string; projectId: string },
    s: { id: string; cwd: string; title: string; sameAccount: boolean },
    msgs: ClaudeSessionMsg[]
  ): OpResult & { id?: string } {
    const p = store.get().projects.find((x) => x.id === target.projectId)
    if (!p) return { ok: false, message: 'Projeto não encontrado.' }
    if (!msgs.length) return { ok: false, message: 'Não consegui ler essa conversa.' }
    let d = target.demandId ? this.get(target.demandId) : undefined
    if (target.demandId && !d) return { ok: false, message: 'Demanda não encontrada.' }
    if (d && this.busy.has(d.id)) return { ok: false, message: 'Espere a tarefa da demanda terminar.' }
    if (!d) {
      const nid = randomBytes(8).toString('hex')
      const list = this.save({
        ...normDemand({ projectId: p.id, key: '', noCard: true, type: 'tarefa', title: s.title.slice(0, 120) || 'Estudo trazido do Claude Code' }),
        id: nid
      } as Demand)
      d = list.find((x) => x.id === nid)
      if (!d) return { ok: false, message: 'Não consegui criar o estudo.' }
    }
    const when = (t: number) => (t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '')
    // Conversa: falas do dev e do Claude (as ações viram uma linha no fim da fala)
    const imported: ChatMsg[] = msgs
      .filter((m) => m.text.trim() || m.tools.length)
      .slice(-120)
      .map((m) => ({
        role: m.role === 'user' ? ('user' as const) : ('ai' as const),
        ai: 'claude' as const,
        text: (m.text.trim() || '') + (m.role === 'assistant' && m.tools.length ? `${m.text.trim() ? '\n\n' : ''}_Ações: ${m.tools.slice(0, 8).join(' · ')}${m.tools.length > 8 ? '…' : ''}_` : ''),
        at: m.at || Date.now()
      }))
    d.chat = [...(d.chat ?? []), ...imported].slice(-200)
    // Contexto: o fim da conversa em texto (o que mais importa costuma estar no fim), com teto de tamanho
    let transcript = ''
    for (let i = msgs.length - 1; i >= 0 && transcript.length < 14_000; i--) {
      const m = msgs[i]
      if (!m.text.trim()) continue
      transcript = `${m.role === 'user' ? 'Dev' : 'Claude'}: ${m.text.trim().slice(0, 3000)}\n\n` + transcript
    }
    const head = `---\nConversa trazida do Claude Code (${when(msgs[0].at)} a ${when(msgs[msgs.length - 1].at)}, sessão ${s.id.slice(0, 8)}):`
    d.context = [(d.context || '').trimEnd(), `${head}\n${transcript.trim()}`].filter(Boolean).join('\n\n').slice(0, 60_000)
    // Mesma pasta e mesma conta: a implementação continua a sessão (o Claude lembra de tudo, inclusive do que leu)
    const resumable = s.sameAccount && s.cwd === p.path
    if (resumable && !d.sessionId) d.sessionId = s.id
    this.note(
      d,
      `Conversa do Claude Code trazida (${msgs.length} falas)${resumable ? (d.sessionId === s.id ? '; a implementação continua essa sessão' : '') : '; foi em outra pasta ou conta, então entra como contexto'}`
    )
    this.persist(d)
    return { ok: true, message: target.demandId ? 'Conversa trazida para a demanda.' : `Estudo ${d.key} criado com a conversa.`, id: d.id }
  }

  /**
   * Link de acompanhamento: um gist SECRETO do GitHub (pelo gh) com o andamento e o planejamento.
   * Secreto = não aparece em buscas nem no seu perfil, mas quem tiver o link vê.
   */
  async share(id: string, opts: { auto?: boolean; remove?: boolean }): Promise<OpResult & { url?: string }> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const cwd = this.projectOf(d)?.path || process.cwd()
    if (opts.remove) {
      if (!d.share) return { ok: true, message: 'Não tinha link.' }
      const r = await ghRun(cwd, ['api', '-X', 'DELETE', `gists/${d.share.gistId}`], '')
      if (!r.ok && !/Not Found|404/.test(r.out)) return { ok: false, message: 'Não consegui apagar: ' + r.out.split('\n').pop() }
      d.share = null
      this.note(d, 'Link de acompanhamento apagado')
      this.persist(d)
      return { ok: true, message: 'Link apagado: quem tinha não abre mais.' }
    }
    const file = `${d.key}-acompanhamento.md`
    const body = JSON.stringify({
      description: `${d.key} · ${d.title || d.jira?.summary || ''} (acompanhamento do Hélice)`,
      public: false,
      files: { [file]: { content: trackingMarkdown(d) } }
    })
    const r = d.share ? await ghRun(cwd, ['api', '-X', 'PATCH', `gists/${d.share.gistId}`, '--input', '-'], body) : await ghRun(cwd, ['api', '-X', 'POST', 'gists', '--input', '-'], body)
    if (r.missing) return { ok: false, message: 'O GitHub CLI (gh) não está instalado. Veja em Configurações → Começar.' }
    if (!r.ok) {
      if (/gist/i.test(r.out) && /scope|403/i.test(r.out)) return { ok: false, message: 'O login do gh não tem permissão de gist: rode "gh auth refresh -s gist" no terminal.' }
      if (d.share && /Not Found|404/.test(r.out)) {
        // Apagaram o gist pelo GitHub: cria outro
        d.share = null
        return this.share(id, opts)
      }
      return { ok: false, message: 'O GitHub recusou: ' + r.out.split('\n').slice(-2).join(' ') }
    }
    let info: { id?: string; html_url?: string }
    try {
      info = JSON.parse(r.out)
    } catch {
      return { ok: false, message: 'Resposta estranha do GitHub.' }
    }
    const fresh = !d.share
    d.share = { gistId: String(info.id ?? d.share?.gistId), url: String(info.html_url ?? d.share?.url ?? ''), auto: opts.auto ?? d.share?.auto ?? true, at: Date.now() }
    if (fresh) this.note(d, 'Link de acompanhamento criado')
    this.persistQuiet(d)
    return { ok: true, message: fresh ? 'Link criado.' : 'Link atualizado.', url: d.share.url }
  }

  private shareTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Atualiza o link sozinho (no máximo a cada 1 min) quando a demanda muda */
  private scheduleShare(d: Demand): void {
    if (!d.share?.auto || this.shareTimers.has(d.id)) return
    this.shareTimers.set(
      d.id,
      setTimeout(() => {
        this.shareTimers.delete(d.id)
        void this.share(d.id, {}).catch(() => {})
      }, 60_000)
    )
    this.shareTimers.get(d.id)?.unref?.()
  }

  /**
   * Prompt para resolver um card relacionado (ex: bug que o QA abriu como filho): busca o card inteiro
   * (descrição e comentários) e marca na demanda que foi mandado.
   */
  async relatedFixPrompt(id: string, key: string, via: 'agora' | 'fila'): Promise<OpResult & { prompt?: string }> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const rel = d.jira?.related?.find((x) => x.key === key)
    if (!rel) return { ok: false, message: `${key} não está entre os cards relacionados (atualize do Jira).` }
    // O filho é corrigido na branch da DEMANDA (commits e PR saem dela): confere antes de mandar
    const p = this.projectOf(d)
    if (via === 'agora' && p?.path) {
      const g = await git(p.path, ['rev-parse', '--abbrev-ref', 'HEAD'], 4000)
      const cur = g.ok ? g.out.trim().split('\n')[0] : ''
      if (cur && cur !== 'HEAD' && !sameBranch(cur, d.key)) {
        return {
          ok: false,
          message: `O ${p.name} está na branch ${cur}, não na ${d.key} (a da demanda). Na aba Dev, clique em "Ir para a branch ${d.key}" e mande o ${key} de novo: a correção, os commits e o PR ficam na branch da demanda.`
        }
      }
    }
    const full = await fetchJiraIssue(key)
    const j = full.ok ? full.jira : null
    const comments = j?.comments.length ? '\n\nComentários:\n' + j.comments.map((c) => `- ${c.author} (${c.at}): ${c.body}`).join('\n') : ''
    const prompt =
      `Resolva o card ${key} (${rel.rel} de ${d.key}; ${j?.type || rel.type || '?'} · ${j?.status || rel.status || '?'}): ${j?.summary || rel.summary}\n` +
      `${j?.url || rel.url}\n\n` +
      `Descrição:\n${(j?.description || rel.description || '(sem descrição)').slice(0, 8000)}${comments.slice(0, 6000)}\n\n` +
      `Normalmente é um problema encontrado nos testes desta demanda: reproduza (ou entenda pelo código), corrija na branch ${d.key} sem mudar o que já funciona. ` +
      `NÃO crie nem troque de branch para o ${key}: a correção fica na branch da demanda (${d.key}), e é dela que saem os commits e o PR. ` +
      `e ao terminar diga a causa, o que mudou e como testar — num texto que dê para colar no ${key}.` +
      (full.ok ? '' : `\n\n(Não consegui buscar o card completo: ${full.message})`)
    d.jira!.fixes = [...(d.jira!.fixes ?? []).filter((x) => x.key !== key), { key, at: Date.now(), via }]
    this.note(d, `${key} mandado para o Claude resolver (${via === 'fila' ? 'pela fila' : 'agora'})`)
    this.persist(d)
    return { ok: true, message: '', prompt }
  }

  /**
   * Cards do Jira citados numa mensagem (ex: "abriram o MAS-7576"): o app busca (com o token que já tem)
   * e manda junto, para a IA não depender de ferramenta do Jira nem de aprovação. Até 5 cards.
   */
  async citedCards(id: string, text: string): Promise<string> {
    const d = this.get(id)
    const keys = [...new Set((text.toUpperCase().match(/\b[A-Z][A-Z0-9_]+-\d+\b/g) ?? []).filter((k) => k !== d?.key?.toUpperCase()))].slice(0, 5)
    if (!keys.length) return ''
    const blocks = await Promise.all(
      keys.map(async (k) => {
        const r = await fetchJiraIssue(k)
        if (!r.ok) return `### ${k}\n(não consegui buscar: ${r.message})`
        const j = r.jira
        const com = j.comments.length ? `\nComentários:\n${j.comments.slice(-15).map((c) => `- ${c.author} (${c.at}): ${c.body}`).join('\n')}` : ''
        const att = j.attachments.length ? `\nAnexos: ${j.attachments.join(', ')}` : ''
        return `### ${k}: ${j.summary}\n${j.type || '?'} · ${j.status || '?'} · ${j.url}\n\n${(j.description || '(sem descrição)').slice(0, 6000)}${com.slice(0, 5000)}${att}`
      })
    )
    return blocks.join('\n\n')
  }

  /** Volta do .md de planejamento editado (por você, pelo chefe, pelo Claude de alguém) */
  applyPlanning(id: string, parsed: Partial<Record<'context' | 'analysis' | 'doubtsAnswers' | 'design', string>>): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Espere a tarefa da demanda terminar.' }
    const changed: string[] = []
    const now = Date.now()
    if (parsed.analysis !== undefined && parsed.analysis !== d.analysis.trim()) {
      if (d.analysis.trim()) d.analysisPrev = { text: d.analysis, at: now }
      d.analysis = parsed.analysis.slice(0, 200_000)
      changed.push('análise')
    }
    if (parsed.design !== undefined && parsed.design !== d.design.trim()) {
      if (d.design.trim()) d.designPrev = { text: d.design, at: now }
      d.design = parsed.design.slice(0, 200_000)
      d.designApproved = false
      d.testChecklist = mergeChecklist(d.design, d.testChecklist)
      changed.push('desenho')
    }
    if (parsed.context !== undefined && parsed.context !== d.context.trim()) {
      d.context = parsed.context.slice(0, 60_000)
      changed.push('contexto')
    }
    if (parsed.doubtsAnswers !== undefined && parsed.doubtsAnswers !== (d.doubtsAnswers ?? '').trim()) {
      d.doubtsAnswers = parsed.doubtsAnswers.slice(0, 20_000)
      changed.push('respostas do refinamento')
    }
    if (!changed.length) return { ok: true, message: 'O arquivo não muda nada na demanda.' }
    this.note(d, `Planejamento importado do .md: ${changed.join(', ')}${changed.includes('desenho') ? ' (o desenho volta a pedir aprovação)' : ''}`)
    this.persist(d)
    return { ok: true, message: `Atualizado: ${changed.join(', ')}. A versão anterior fica em "comparar com a anterior".` }
  }

  /** Perguntar (implementação e Telegram): vai para a conversa, com o Claude */
  ask(id: string, question: string): OpResult {
    const r = this.chat(id, question, 'claude')
    return r.ok ? { ok: true, message: 'Pergunta enviada: a resposta aparece na aba Conversa.' } : r
  }

  /** Antigo "Perguntar" (resumia a sessão da implementação); mantido para referência */
  private askInImplementation(id: string, question: string): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'O Claude ainda está trabalhando nesta demanda.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const q = question.trim()
    if (!q) return { ok: false, message: 'Escreva a pergunta.' }
    const rules =
      'Só responda: NÃO altere nenhum arquivo e não rode comandos que mudem algo. Leia o código e o diff da branch (git diff) para checar. ' +
      'Se encontrar um problema, diga onde (arquivo e linha), por que e como corrigir; a correção eu peço depois.'
    const content = d.sessionId
      ? `Pergunta sobre o que foi feito nesta demanda. ${rules}

${q}`
      : `${demandContext(d, p, this.refs(d))}

## Pergunta
${rules}

${q}`
    const runId = this.runs.start({
      kind: 'claude',
      tab: `demand:${d.id}`,
      title: `${d.key} · pergunta`,
      action: 'chat',
      content,
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      resumeSessionId: d.sessionId ?? undefined,
      addDirs: this.extraDirs(d),
      // Perguntar não deve ficar com o modelo econômico: precisa raciocinar sobre o código
      tier: 'heavy'
    })
    this.running.set(runId, { demandId: id, what: 'ask', text: [], question: q, sessionField: 'sessionId' })
    this.setBusy(id, { demandId: id, what: 'ask', runId })
    return { ok: true, message: 'Pergunta enviada. A resposta aparece aqui e no terminal da demanda.' }
  }

  /** Anota na linha do tempo (de fora: ex. "mandada para testes") */
  noteFor(id: string, text: string): void {
    const d = this.get(id)
    if (!d) return
    this.note(d, text)
    this.persist(d)
  }

  /** O que abrir no terminal do sistema para conversar com o Claude desta demanda */
  terminalClaude(id: string): { ok: false; message: string } | { ok: true; cwd: string; projectId: string; session: string | null; context: string } {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const p = this.projectOf(d)
    if (!p?.path) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const session = d.sessionId && /^[\w-]{8,80}$/.test(d.sessionId) ? d.sessionId : null
    const context =
      `${demandContext(d, p, this.refs(d))}\n\n` +
      'Você está no terminal com o desenvolvedor, nesta demanda. Responda dúvidas e faça só o que ele pedir; sem commit nem push sem ele mandar.'
    return { ok: true, cwd: p.path, projectId: p.id, session, context }
  }

  async stop(id: string): Promise<void> {
    const b = this.busy.get(id)
    if (b?.runId) await this.runs.stop(b.runId)
  }

  /**
   * Vai para a branch do card (fluxo empresa + fork, veja goToDemandBranch) e leva junto
   * os projetos ligados (ex.: o back) para a mesma branch, quando ela existir lá.
   */
  async branch(
    id: string,
    opts: { base?: string; createOnCompany?: boolean; linked?: boolean } = {}
  ): Promise<DemandBranchResult & { linked?: Array<{ project: string; ok: boolean; message: string }> }> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (!CARD_RE.test(d.key)) return { ok: false, message: 'O número do card não serve como nome de branch.' }
    this.setBusy(id, { demandId: id, what: 'branch' })
    try {
      const r = await goToDemandBranch(p, d.key, { base: opts.base, createOnCompany: opts.createOnCompany })
      if (!r.ok) return r
      this.note(d, r.message)
      const linked: Array<{ project: string; ok: boolean; message: string }> = []
      if (opts.linked !== false) {
        for (const lp of linkedProjectsOf(p, store.get().projects)) {
          if (!lp.path) continue
          const lr = await goToDemandBranch(lp, d.key, { onlyExisting: true })
          linked.push({ project: lp.name, ok: lr.ok, message: lr.message })
          if (lr.ok && !lr.skipped) this.note(d, `${lp.name}: ${lr.message}`)
        }
      }
      this.persist(d)
      const extra = linked.length ? ' ' + linked.map((l) => `${l.project}: ${l.message}`).join(' ') : ''
      return { ...r, message: r.message + extra, linked }
    } finally {
      this.setBusy(id, null)
    }
  }

  /** Traz a branch principal (ex: master) para a branch da demanda */
  async updateBase(id: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (this.busy.has(id)) return { ok: false, message: 'Espere a tarefa em andamento terminar.' }
    this.setBusy(id, { demandId: id, what: 'branch' })
    try {
      const r = await updateWithBase(p, d.key)
      if (r.ok && !/Já estava/.test(r.message)) this.note(d, r.message.split(' (')[0])
      if (r.conflicts?.length) this.note(d, `Conflito ao atualizar com a principal: ${r.conflicts.length} arquivo(s)`)
      this.persist(d)
      return r
    } finally {
      this.setBusy(id, null)
    }
  }

  // ---------------------------------------------------------------- revisão

  /** Revisão da branch da demanda contra a principal (commits + alterações ainda sem commit) */
  async review(id: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Espere a tarefa em andamento terminar.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    if (d.prReview) return this.reviewOthersPr(d, p)
    const info = await gitInfo(p)
    if (!info) return { ok: false, message: 'A pasta do projeto não é um repositório git.' }
    const hasBranch = (await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${d.key}`])).ok
    if (!hasBranch) return { ok: false, message: `A branch ${d.key} ainda não existe.` }
    // Compara com o destino do PR: empresa/KEY (fluxo com fork), senão a principal da empresa
    const base = info.base
    const { company, split } = remotesOf(p)
    const ref = split && (await fetchRemoteBranch(p, company, d.key))
      ? `${company}/${d.key}`
      : (await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/remotes/${company}/${base}`])).ok
        ? `${company}/${base}`
        : base
    const committed = await git(p.path, ['diff', `${ref}...${d.key}`], 30_000)
    const onBranch = info.branch === d.key
    const pending = onBranch ? await git(p.path, ['diff', 'HEAD'], 30_000) : { ok: true, out: '' }
    const log = await git(p.path, ['log', '--oneline', `${ref}..${d.key}`], 10_000)
    const parts: string[] = []
    if (committed.ok && committed.out.trim()) parts.push(committed.out)
    if (pending.ok && pending.out.trim()) parts.push('# ---- alterações ainda sem commit ----\n' + pending.out)
    if (!parts.length) return { ok: false, message: `Nada para revisar: ${d.key} não tem diferença para a ${ref}.` }
    let diff = parts.join('\n')
    const truncated = diff.length > MAX_DIFF
    if (truncated) diff = diff.slice(0, MAX_DIFF)
    const commits = log.ok ? log.out.split('\n').filter(Boolean).length : 0
    const scope = `${commits} commit(s) contra ${ref}${pending.out.trim() ? ' + alterações sem commit' : ''}`
    const commit = (await git(p.path, ['rev-parse', '--short', d.key])).out.trim()
    const ai = d.reviewAi
    const first: DemandAi = ai === 'dupla' ? 'codex' : ai
    const ctx = demandContext({ ...d, transcript: '' }, p, this.refs(d))
    const runId = this.runs.start({
      kind: first,
      tab: `demand:${d.id}`,
      title: `${d.key} · revisão${ai === 'dupla' ? ' (1ª passada, ChatGPT)' : ''}`,
      action: 'review',
      content: reviewPrompt(d, ctx, scope, diff, truncated),
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, {
      demandId: id,
      what: ai === 'dupla' ? 'review1' : 'review',
      text: [],
      review: { base: ref, commit, scope, diff, truncated, ai }
    })
    this.setBusy(id, { demandId: id, what: 'review', runId })
    return { ok: true, message: `Revisando ${scope}…` }
  }

  /**
   * Revisar o PR de outra pessoa: cria (ou reaproveita) uma demanda PR-123 no projeto e já começa a revisão.
   * Usa o "gh pr diff", sem trocar de branch nem mexer na sua pasta.
   */
  async createPrReview(projectId: string, ref: string): Promise<OpResult & { id?: string }> {
    const n = parsePrRef(ref)
    if (!n) return { ok: false, message: 'Mande o número do PR (ex: 123) ou o link dele.' }
    const p = store.get().projects.find((x) => x.id === projectId)
    if (!p?.path) return { ok: false, message: 'Projeto não encontrado.' }
    const v = await ghRun(p.path, ['pr', 'view', String(n), '--json', 'number,title,url,author,headRefName,baseRefName,body,state'], '')
    if (v.missing) return { ok: false, message: 'O GitHub CLI (gh) não está instalado. Veja em Configurações → Começar.' }
    if (!v.ok) return { ok: false, message: /auth|login/i.test(v.out) ? 'O gh não está logado: rode "gh auth login".' : `Não achei o PR #${n}: ${v.out.split('\n').pop()}` }
    let pr: { number: number; title: string; url: string; author?: { login?: string }; headRefName: string; baseRefName: string; body?: string; state?: string }
    try {
      pr = JSON.parse(v.out)
    } catch {
      return { ok: false, message: 'Resposta estranha do gh.' }
    }
    const key = `PR-${pr.number}`
    const existing = this.list.find((x) => x.projectId === p.id && x.key === key)
    const info = { number: pr.number, url: pr.url, author: pr.author?.login ?? '', head: pr.headRefName, base: pr.baseRefName }
    let d: Demand
    if (existing) {
      d = existing
      d.prReview = info
      d.title = `Revisar: ${pr.title}`
      this.persist(d)
    } else {
      d = normDemand({
        projectId: p.id,
        key,
        title: `Revisar: ${pr.title}`,
        noCard: true,
        type: 'tarefa',
        status: 'teste',
        context: `PR #${pr.number} de ${info.author || '?'} (${info.head} → ${info.base})\n${pr.url}\n\n${(pr.body ?? '').slice(0, 8000)}`
      })
      d.prReview = info
      d.prUrl = pr.url
      this.note(d, `Revisão do PR #${pr.number} de ${info.author || '?'} criada`)
      this.list.unshift(d)
      this.persist(d)
    }
    const r = await this.review(d.id)
    return { ...r, id: d.id }
  }

  private async reviewOthersPr(d: Demand, p: Project): Promise<OpResult> {
    const pr = d.prReview!
    const r = await ghRun(p.path, ['pr', 'diff', String(pr.number)], '')
    if (r.missing) return { ok: false, message: 'O GitHub CLI (gh) não está instalado.' }
    if (!r.ok) return { ok: false, message: 'Não consegui o diff do PR: ' + r.out.split('\n').slice(-2).join(' ') }
    if (!r.out.trim()) return { ok: false, message: `O PR #${pr.number} não tem diferença.` }
    let diff = r.out
    const truncated = diff.length > MAX_DIFF
    if (truncated) diff = diff.slice(0, MAX_DIFF)
    const head = await ghRun(p.path, ['pr', 'view', String(pr.number), '--json', 'headRefOid', '-q', '.headRefOid'], '')
    const commit = head.ok ? head.out.trim().slice(0, 9) : ''
    const scope = `PR #${pr.number} de ${pr.author || '?'} (${pr.head} → ${pr.base})`
    const ai = d.reviewAi
    const first: DemandAi = ai === 'dupla' ? 'codex' : ai
    const ctx =
      demandContext({ ...d, transcript: '' }, p, this.refs(d)) +
      '\n\nEste PR é de outra pessoa. A pasta do projeto está na SUA branch, não na do PR: confie no diff para o que mudou e use a pasta só para entender o código em volta.'
    const runId = this.runs.start({
      kind: first,
      tab: `demand:${d.id}`,
      title: `${d.key} · revisão${ai === 'dupla' ? ' (1ª passada, ChatGPT)' : ''}`,
      action: 'review',
      content: reviewPrompt(d, ctx, scope, diff, truncated),
      cwd: p.path,
      projectId: p.id,
      origin: 'demanda',
      readOnly: true,
      addDirs: this.extraDirs(d)
    })
    this.running.set(runId, { demandId: d.id, what: ai === 'dupla' ? 'review1' : 'review', text: [], review: { base: pr.base, commit, scope, diff, truncated, ai } })
    this.setBusy(d.id, { demandId: d.id, what: 'review', runId })
    return { ok: true, message: `Revisando ${scope}…` }
  }

  saveReview(id: string, text: string): void {
    const d = this.get(id)
    if (!d?.review) return
    d.review = { ...d.review, text }
    this.persist(d)
  }

  /** Publica a revisão como comentário no PR da branch (gh pr comment) */
  async publishReview(id: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d?.review) return { ok: false, message: 'Sem revisão para publicar.' }
    const p = this.projectOf(d)
    if (!p) return { ok: false, message: 'O projeto desta demanda não existe mais.' }
    const body = `### Revisão com IA (${d.review.ai === 'dupla' ? 'ChatGPT + Claude' : d.review.ai})\n\n${d.review.text}\n\n<sub>Revisado no commit ${d.review.commit} · Claude Command Center</sub>`
    const r = await new Promise<{ ok: boolean; out: string; missing?: boolean }>((resolve) => {
      const child = spawn('gh', ['pr', 'comment', d.prReview ? String(d.prReview.number) : d.key, '--body-file', '-'], { cwd: p.path, windowsHide: true })
      let out = ''
      child.stdout?.on('data', (b) => (out += b))
      child.stderr?.on('data', (b) => (out += b))
      child.on('error', () => resolve({ ok: false, out: '', missing: true }))
      child.on('close', (code) => resolve({ ok: code === 0, out: out.trim() }))
      child.stdin?.on('error', () => {})
      child.stdin?.end(body)
    })
    if (r.missing) return { ok: false, message: 'O GitHub CLI (gh) não está instalado. Veja em Configurações → Começar.' }
    if (!r.ok) {
      if (/no pull requests found|no open pull requests/i.test(r.out)) return { ok: false, message: `Não achei um PR aberto da branch ${d.key}. Abra o PR e tente de novo.` }
      if (/auth|login/i.test(r.out)) return { ok: false, message: 'O gh não está logado: rode "gh auth login" (Configurações → Começar).' }
      if (/No commits between/i.test(r.out)) return { ok: false, message: 'O GitHub não viu diferença entre as duas branches: commite as mudanças (aba Git → Ver e commitar) e envie de novo.' }
      return { ok: false, message: 'O gh recusou: ' + r.out.split('\n').slice(-2).join(' ') }
    }
    d.review = { ...d.review, publishedAt: Date.now() }
    this.note(d, 'Revisão publicada no PR')
    this.persist(d)
    return { ok: true, message: 'Revisão publicada como comentário no PR.' + (r.out ? ` ${r.out.split('\n').pop()}` : '') }
  }

  // ---------------------------------------------------------------- cópia da fila

  /** Pasta da cópia da fila desta demanda (fora do projeto, na pasta de dados do app) */
  queueCopyDir(d: Demand): string {
    const p = this.projectOf(d)
    const slug = (p?.name ?? 'projeto').normalize('NFD').replace(/[^\w-]+/g, '-').toLowerCase()
    return join(this.base, 'worktrees', `${slug}-${d.key}`)
  }

  async queueCopy(id: string): Promise<DemandQueueCopy | null> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p) return null
    const dir = this.queueCopyDir(d)
    const exists = existsSync(dir)
    return { dir, exists, ahead: await queueAhead(p, d.key), bytes: exists ? dirSize(dir) : 0 }
  }

  async bringQueue(id: string): Promise<OpResult> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p) return { ok: false, message: 'Demanda não encontrada.' }
    const r = await bringQueueToBranch(p, d.key)
    if (r.ok && !/Nada novo/.test(r.message)) {
      this.note(d, r.message)
      this.persist(d)
    }
    return r
  }

  /** Demanda feita: apaga a cópia da fila se todo o trabalho dela já está na branch do card */
  async cleanupCopy(id: string): Promise<boolean> {
    // As cópias só leitura dos relacionados também saem (demanda feita)
    const dd = this.get(id)
    if (dd) {
      for (const pid of this.snaps.get(id)?.keys() ?? []) {
        const rp = store.get().projects.find((x) => x.id === pid)
        if (rp) void removeSnapshot(rp, dd.key, this.base)
      }
      this.snaps.delete(id)
    }
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p || !existsSync(this.queueCopyDir(d))) return false
    if ((await queueAhead(p, d.key)) > 0) return false
    const r = await removeWorktree(p, d.key, this.queueCopyDir(d))
    if (r.ok) {
      d.queueSessionId = null
      this.note(d, 'Cópia da fila removida sozinha (demanda feita e trabalho já na branch)')
      this.persist(d)
    }
    return r.ok
  }

  async removeQueueCopy(id: string): Promise<OpResult> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p) return { ok: false, message: 'Demanda não encontrada.' }
    const r = await removeWorktree(p, d.key, this.queueCopyDir(d))
    if (r.ok) {
      d.queueSessionId = null
      this.note(d, 'Cópia da fila removida')
      this.persist(d)
    }
    return r
  }

  // ---------------------------------------------------------------- PR

  async prDraft(id: string): Promise<PrDraft | null> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p) return null
    const { company, split } = remotesOf(p)
    // No fluxo com fork o PR vai de fork/KEY para empresa/KEY
    return buildPrDraft(d, split ? `${company}/${d.key}` : await baseBranch(p))
  }

  /** "dono/repo" do remoto no GitHub, para o gh saber onde abrir/ler o PR */
  private async ghRepos(p: Project): Promise<{ company: string | null; fork: string | null }> {
    const { company, fork } = remotesOf(p)
    const cu = await remoteUrl(p, company)
    const fu = await remoteUrl(p, fork)
    return { company: cu ? githubRepoOf(cu) : null, fork: fu ? githubRepoOf(fu) : null }
  }

  /** Envia a branch (push) e abre o PR com o gh */
  async createPr(id: string, pr: { title: string; body: string; draft: boolean }): Promise<OpResult> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p) return { ok: false, message: 'Demanda não encontrada.' }
    if (!(await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${d.key}`])).ok) return { ok: false, message: `A branch ${d.key} ainda não existe.` }
    const { company, fork, split } = remotesOf(p)
    const push = await git(p.path, ['push', '-u', fork, d.key], 180_000)
    if (!push.ok) return { ok: false, message: `O push da branch para o ${fork} falhou: ` + push.out.split('\n').slice(-2).join(' ') }
    let args: string[]
    if (split) {
      const repos = await this.ghRepos(p)
      if (!repos.company || !repos.fork) {
        this.note(d, `Branch enviada para o ${fork}`)
        this.persist(d)
        return {
          ok: false,
          message: `Branch enviada para o ${fork}. O app só abre PR sozinho no GitHub: abra pelo site, de ${fork}/${d.key} para ${company}/${d.key}.`
        }
      }
      if (!(await fetchRemoteBranch(p, company, d.key))) {
        return { ok: false, message: `Branch enviada para o ${fork}, mas ${d.key} não existe no ${company} para receber o PR. Crie lá (botão da branch) e tente de novo.` }
      }
      // Sem commit novo em relação à branch da empresa o GitHub recusa ("No commits between"): explica antes
      const ahead = await git(p.path, ['rev-list', '--count', `${company}/${d.key}..${d.key}`])
      if (ahead.ok && Number(ahead.out.trim()) === 0) {
        const dirty = (await git(p.path, ['status', '--porcelain'])).out.split('\n').filter(Boolean).length
        return {
          ok: false,
          message: `Nada para o PR ainda: a sua ${fork}/${d.key} está igual à ${company}/${d.key} (o PR é de uma para a outra, como você esperava).${
            dirty ? ` Você tem ${dirty} arquivo(s) sem commit: commite (aba Git → Ver e commitar) e envie de novo.` : ' Faça um commit com as mudanças e envie de novo.'
          }`
        }
      }
      const forkOwner = repos.fork.split('/')[0]
      args = ['pr', 'create', '--repo', repos.company, '--base', d.key, '--head', `${forkOwner}:${d.key}`, '--title', pr.title.trim() || `${d.key}`, '--body-file', '-']
    } else {
      const base = await baseBranch(p)
      const ahead = await git(p.path, ['rev-list', '--count', `${base}..${d.key}`])
      if (ahead.ok && Number(ahead.out.trim()) === 0) {
        const dirty = (await git(p.path, ['status', '--porcelain'])).out.split('\n').filter(Boolean).length
        return { ok: false, message: `Nada para o PR ainda: ${d.key} não tem commits além de ${base}.${dirty ? ` Você tem ${dirty} arquivo(s) sem commit: commite e envie de novo.` : ''}` }
      }
      args = ['pr', 'create', '--base', base, '--head', d.key, '--title', pr.title.trim() || `${d.key}`, '--body-file', '-']
    }
    if (pr.draft) args.push('--draft')
    const r = await ghRun(p.path, args, pr.body)
    if (r.missing) return { ok: false, message: 'O GitHub CLI (gh) não está instalado. Veja em Configurações → Começar.' }
    if (!r.ok) {
      const existing = r.out.match(/https:\/\/github\.com\/\S+\/pull\/\d+/)?.[0]
      if (/already exists/i.test(r.out) && existing) {
        d.prUrl = existing
        this.persist(d)
        return { ok: true, message: `Já existia um PR desta branch: ${existing}` }
      }
      if (/auth|login/i.test(r.out)) return { ok: false, message: 'O gh não está logado: rode "gh auth login" (Configurações → Começar).' }
      return { ok: false, message: 'O gh recusou: ' + r.out.split('\n').slice(-2).join(' ') }
    }
    const url = r.out.match(/https:\/\/\S+\/pull\/\d+/)?.[0] ?? r.out.split('\n').pop() ?? ''
    d.prUrl = url || null
    this.note(d, `PR aberto${pr.draft ? ' (rascunho)' : ''}: ${url}`)
    this.persist(d)
    return { ok: true, message: `PR aberto: ${url}` }
  }

  // ---------------------------------------------------------------- comentários do PR

  async prComments(id: string): Promise<OpResult & { comments?: PrComment[] }> {
    const d = this.get(id)
    const p = d && this.projectOf(d)
    if (!d || !p) return { ok: false, message: 'Demanda não encontrada.' }
    const { split } = remotesOf(p)
    const repo = split ? (await this.ghRepos(p)).company : null
    const view = await ghRun(p.path, ['pr', 'view', d.key, ...(repo ? ['--repo', repo] : []), '--json', 'number,url,comments,reviews'], '')
    if (view.missing) return { ok: false, message: 'O GitHub CLI (gh) não está instalado. Veja em Configurações → Começar.' }
    if (!view.ok) {
      if (/no pull requests found|no open pull/i.test(view.out)) return { ok: false, message: `Não achei PR da branch ${d.key}.` }
      if (/auth|login/i.test(view.out)) return { ok: false, message: 'O gh não está logado: rode "gh auth login".' }
      return { ok: false, message: 'O gh recusou: ' + view.out.split('\n').slice(-1)[0] }
    }
    let data: any
    try {
      data = JSON.parse(view.out)
    } catch {
      return { ok: false, message: 'Resposta estranha do gh.' }
    }
    if (data.url) d.prUrl = data.url
    const inline = await ghRun(p.path, ['api', `repos/${repo ?? '{owner}/{repo}'}/pulls/${data.number}/comments`, '--paginate'], '')
    const me = (await ghRun(p.path, ['api', 'user', '--jq', '.login'], '')).out.trim()
    let lines: any[] = []
    try {
      lines = inline.ok ? JSON.parse(inline.out.replace(/\]\s*\[/g, ',')) : []
    } catch {
      lines = []
    }
    const comments = parsePrComments(data, lines, me)
    const fresh = comments.filter((c) => !d.prCommentsDone.includes(c.id)).length
    this.persist(d)
    return { ok: true, message: comments.length ? `${comments.length} comentário(s), ${fresh} ainda não mandado(s) ao Claude.` : 'Nenhum comentário do time no PR.', comments }
  }

  /** Texto para o Claude e marca os comentários como tratados */
  prCommentsMessage(id: string, comments: PrComment[]): string | null {
    const d = this.get(id)
    if (!d || !comments.length) return null
    d.prCommentsDone = [...new Set([...d.prCommentsDone, ...comments.map((c) => c.id)])]
    this.note(d, `${comments.length} comentário(s) do PR mandados ao Claude`)
    this.persist(d)
    return prCommentsPrompt(d, comments)
  }

  // ---------------------------------------------------------------- dúvidas e Jira

  /** Você editou a análise ou a revisão em tela cheia */
  setText(id: string, field: 'analysis', text: string): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (this.busy.has(id)) return { ok: false, message: 'Espere o Claude terminar antes de editar.' }
    const next = text.slice(0, 200_000)
    if (d[field].trim() && d[field] !== next) d.analysisPrev = { text: d[field], at: Date.now() }
    d[field] = next
    this.note(d, 'Análise editada à mão')
    this.persist(d)
    return { ok: true, message: 'Salvo.' }
  }

  doubts(id: string): string {
    const d = this.get(id)
    return d ? doubtsMessage(d) : ''
  }

  /** Estudo vira demanda de verdade: troca ESTUDO-n pelo número do card e puxa o card do Jira */
  async linkCard(id: string, rawKey: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const key = rawKey.trim().toUpperCase()
    if (!CARD_RE.test(key) || /^ESTUDO-/.test(key)) return { ok: false, message: 'Informe o número do card do Jira (ex: WEB-482).' }
    const other = this.list.find((x) => x.id !== id && x.key === key)
    if (other) return { ok: false, message: `Já existe uma demanda ${key}.` }
    const old = d.key
    d.key = key
    d.noCard = false
    this.note(d, `Ligada ao card ${key} (era ${old})`)
    this.persist(d)
    const r = jiraConfigured() ? await this.fetchJira(id) : { ok: true, message: '' }
    const branchNote = ` Se você já criou a branch ${old}, ela continua com esse nome (renomeie com git branch -m ${old} ${key}, se quiser).`
    return { ok: true, message: `Agora é a demanda ${key}.${r.ok ? '' : ' ' + r.message}${branchNote}` }
  }

  async commentJira(id: string, text: string): Promise<OpResult> {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    if (d.noCard) return { ok: false, message: 'É um estudo sem card: ligue a um card do Jira primeiro.' }
    const r = await postJiraComment(d.key, text)
    if (r.ok) {
      this.note(d, 'Dúvidas comentadas no card do Jira')
      this.persist(d)
    }
    return r
  }

  // ---------------------------------------------------------------- prints colados

  imagesDir(id: string): string {
    return join(this.base, 'demand-images', id.replace(/[^\w-]/g, ''))
  }

  addImage(id: string, dataUrl: string): OpResult & { file?: string } {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const m = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/)
    if (!m) return { ok: false, message: 'Só imagens (PNG, JPG, WEBP, GIF).' }
    const buf = Buffer.from(m[2], 'base64')
    if (buf.length > 8_000_000) return { ok: false, message: 'Imagem grande demais (máx. 8 MB).' }
    if (d.images.length >= 20) return { ok: false, message: 'Máximo de 20 imagens por demanda.' }
    const dir = this.imagesDir(id)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${Date.now()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`)
    writeFileSync(file, buf)
    d.images = [...d.images, file]
    this.persist(d)
    return { ok: true, message: 'Imagem anexada.', file }
  }

  /** Print colado na mensagem da implementação: fica na pasta da demanda (o Claude lê), sem entrar em d.images */
  addMsgImage(id: string, dataUrl: string): OpResult & { file?: string } {
    if (!this.get(id)) return { ok: false, message: 'Demanda não encontrada.' }
    const m = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/)
    if (!m) return { ok: false, message: 'Só imagens (PNG, JPG, WEBP, GIF).' }
    const buf = Buffer.from(m[2], 'base64')
    if (buf.length > 8_000_000) return { ok: false, message: 'Imagem grande demais (máx. 8 MB).' }
    const dir = join(this.imagesDir(id), 'mensagens')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${Date.now()}-${randomBytes(3).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`)
    writeFileSync(file, buf)
    return { ok: true, message: '', file }
  }

  /** Documento de texto anexado (artefato copiado do claude.ai, .md, .txt…): vira arquivo e entra no contexto */
  addDoc(id: string, name: string, text: string): OpResult {
    const d = this.get(id)
    if (!d) return { ok: false, message: 'Demanda não encontrada.' }
    const body = text.replace(/\r\n/g, '\n')
    if (!body.trim()) return { ok: false, message: 'Vazio: copie o conteúdo do artefato antes (no claude.ai: Copiar).' }
    if (body.length > 1_500_000) return { ok: false, message: 'Grande demais (máx. 1,5 MB de texto).' }
    if ((d.docs?.length ?? 0) >= 20) return { ok: false, message: 'Máximo de 20 documentos por demanda.' }
    // Nome: o informado, senão o primeiro título do texto
    const title = name.trim() || body.match(/^#\s+(.+)$/m)?.[1]?.trim() || `documento-${(d.docs?.length ?? 0) + 1}`
    const ext = /\.[a-z0-9]{1,6}$/i.test(title) ? '' : /^\s*<(!doctype|html)/i.test(body) ? '.html' : '.md'
    const safe = (title + ext).replace(/[^\w.\-À-ú ]+/g, '_').replace(/\s+/g, '-').slice(0, 80)
    const dir = this.imagesDir(id)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${Date.now()}-${safe}`)
    writeFileSync(file, body, 'utf-8')
    d.docs = [...(d.docs ?? []), { id: randomBytes(5).toString('hex'), name: title + ext, file, size: body.length, at: Date.now() }]
    this.note(d, `Documento anexado: ${title + ext}`)
    this.persist(d)
    return { ok: true, message: `"${title + ext}" anexado: entra no contexto da análise, desenho, conversa e implementação.` }
  }

  /** Um documento anexado (só os da própria demanda) */
  doc(id: string, docId: string): DemandDoc | null {
    return this.get(id)?.docs?.find((x) => x.id === docId) ?? null
  }

  readDoc(id: string, docId: string): { ok: boolean; message: string; text?: string } {
    const doc = this.doc(id, docId)
    if (!doc) return { ok: false, message: 'Documento não encontrado.' }
    if (!existsSync(doc.file)) return { ok: false, message: 'O arquivo do documento sumiu da pasta do app.' }
    return { ok: true, message: '', text: readFileSync(doc.file, 'utf-8') }
  }

  /** Troca o texto (edição no visualizador) */
  writeDoc(id: string, docId: string, text: string): OpResult {
    const d = this.get(id)
    const doc = d?.docs?.find((x) => x.id === docId)
    if (!d || !doc) return { ok: false, message: 'Documento não encontrado.' }
    const body = text.replace(/\r\n/g, '\n')
    if (!body.trim()) return { ok: false, message: 'Vazio: para tirar o documento, use a lixeira.' }
    if (body.length > 1_500_000) return { ok: false, message: 'Grande demais (máx. 1,5 MB de texto).' }
    writeFileSync(doc.file, body, 'utf-8')
    d.docs = d.docs!.map((x) => (x.id === docId ? { ...x, size: body.length, at: Date.now() } : x))
    this.note(d, `Documento editado: ${doc.name}`)
    this.persist(d)
    return { ok: true, message: `"${doc.name}" salvo.` }
  }

  removeDoc(id: string, docId: string): OpResult {
    const d = this.get(id)
    const doc = d?.docs?.find((x) => x.id === docId)
    if (!d || !doc) return { ok: false, message: 'Documento não encontrado.' }
    d.docs = d.docs!.filter((x) => x.id !== docId)
    rmSync(doc.file, { force: true })
    this.persist(d)
    return { ok: true, message: `"${doc.name}" removido.` }
  }

  removeImage(id: string, file: string): void {
    const d = this.get(id)
    if (!d || !d.images.includes(file)) return
    d.images = d.images.filter((f) => f !== file)
    rmSync(file, { force: true })
    this.persist(d)
  }

  // ---------------------------------------------------------------- estimado × real

  timings(now = Date.now()): DemandTiming[] {
    return this.list.map((d) => demandTiming(d, now))
  }

  handleRunEvent(e: RunEvent): void {
    const r = this.running.get(e.runId)
    if (!r) return
    const d = this.get(r.demandId)
    if (e.type === 'lines') {
      for (const l of e.lines) {
        if (l.kind === 'claude') r.text.push(l.text)
        else if (l.kind === 'tool' && r.tools && r.tools.length < 60) r.tools.push(l.text.replace(/^⚙\s*/, '').slice(0, 160))
      }
      return
    }
    if (r.what === 'chat') {
      if (e.type === 'session' && d && r.chatAi) {
        d.chatSessions = { ...(d.chatSessions ?? {}), [r.chatAi]: e.sessionId }
        return
      }
      if (e.type !== 'exit') return
      this.running.delete(e.runId)
      if (!d) return
      const answer = extractResult(r.text.join('\n')).trim()
      const ok = !e.killed && e.code === 0 && !!answer
      d.chat = [
        ...(d.chat ?? []),
        {
          role: 'ai' as const,
          ai: r.chatAi ?? 'claude',
          text: ok ? answer : e.killed ? 'Interrompida.' : answer || 'Sem resposta (veja a aba da demanda nos terminais).',
          at: Date.now(),
          ...(ok ? {} : { failed: true })
        }
      ].slice(-200)
      d.chatPending = null
      this.persist(d)
      this.onChat?.(d, ok)
      return
    }
    if (e.type === 'session' && r.what === 'dev' && d) {
      d[r.sessionField ?? 'sessionId'] = e.sessionId
      return
    }
    if (e.type !== 'exit') return
    this.running.delete(e.runId)
    this.busy.delete(r.demandId)
    if (!d) return this.onChange(this.list, this.busyList(), {})
    const text = r.text.join('\n')
    const ok = !e.killed && e.code === 0
    // Revisão dupla: a 1ª passada (ChatGPT) terminou → o Claude confere e aprofunda
    if (r.what === 'review1' && r.review && ok && text.trim()) {
      const p = this.projectOf(d)
      if (p) {
        const ctx = demandContext({ ...d, transcript: '' }, p, this.refs(d))
        const runId = this.runs.start({
          kind: 'claude',
          tab: `demand:${d.id}`,
          title: `${d.key} · revisão (2ª passada, Claude)`,
          action: 'review',
          content: reviewPrompt(d, ctx, r.review.scope, r.review.diff, r.review.truncated, extractResult(text)),
          cwd: p.path,
          projectId: p.id,
          origin: 'demanda',
          readOnly: true,
          addDirs: this.extraDirs(d)
        })
        this.running.set(runId, { demandId: d.id, what: 'review', text: [], review: r.review })
        this.setBusy(d.id, { demandId: d.id, what: 'review', runId })
        return
      }
    }
    if (r.what === 'review' || r.what === 'review1') {
      if (!ok || !text.trim()) {
        this.note(d, `Revisão ${e.killed ? 'interrompida' : 'falhou'}: veja a aba da demanda nos terminais`)
      } else {
        const rv = r.review!
        d.review = { at: Date.now(), ai: rv.ai, base: rv.base, commit: rv.commit, scope: rv.scope, text: extractResult(text) }
        this.note(d, `Revisão pronta (${rv.scope})`)
      }
      this.persist(d)
      return
    }
    if (r.what === 'ask') {
      const a = ok ? extractResult(text).trim() : ''
      if (a) {
        d.qa = [...(d.qa ?? []), { q: r.question ?? '', a, at: Date.now() }].slice(-30)
        this.note(d, `Pergunta respondida: ${(r.question ?? '').slice(0, 80)}`)
      } else this.note(d, `Pergunta ${e.killed ? 'interrompida' : 'sem resposta'}: veja o terminal da demanda`)
      this.persist(d)
      return
    }
    if (r.what === 'contract') {
      const c = ok ? parseContractJson(extractResult(text)) : null
      if (c) {
        // O que já estava combinado continua combinado (mesmo método e rota)
        const agreed = new Set((d.contract?.endpoints ?? []).filter((e) => e.agreed).map((e) => `${e.method} ${e.path}`))
        c.endpoints = c.endpoints.map((e) => ({ ...e, agreed: agreed.has(`${e.method} ${e.path}`) }))
        d.contract = { ...c, generatedAt: Date.now(), updatedAt: Date.now() }
        const n = (s: string) => c.endpoints.filter((e) => e.status === s).length
        this.note(d, `Contrato de API: ${c.endpoints.length} endpoint(s) (${n('existe')} existem, ${n('mudar')} mudam, ${n('criar')} a criar)`)
        this.persist(d)
        this.spreadContract(d)
      } else {
        this.note(d, `Contrato de API ${e.killed ? 'interrompido' : 'falhou'}: a IA não devolveu o JSON (veja a aba da demanda nos terminais)`)
        this.persist(d)
      }
      return
    }
    if (r.what === 'compact') {
      const summary = ok ? extractResult(text).trim() : ''
      if (summary.length >= 40) {
        if (r.compact === 'dev') {
          const turns = (d.devLog ?? []).filter((m) => m.role === 'user').length
          d.devSummary = { text: summary.slice(0, 20_000), at: Date.now(), turns }
          d.sessionId = null
          d.devLog = [
            ...(d.devLog ?? []),
            { role: 'ai' as const, text: `**Conversa compactada.** A próxima mensagem começa uma sessão nova a partir deste resumo:\n\n${summary}`, at: Date.now() }
          ].slice(-200)
        } else {
          d.chatSummary = { text: summary.slice(0, 20_000), at: Date.now(), upto: (d.chat ?? []).length }
          d.chatSessions = {}
        }
        this.note(d, `${r.compact === 'dev' ? 'Implementação' : 'Conversa'} compactada: a próxima mensagem começa do resumo`)
      } else this.note(d, `Compactar ${e.killed ? 'interrompido' : 'falhou'}: a conversa continua como estava`)
      this.persist(d)
      return
    }
    if (r.what === 'browsertest' && r.browser) {
      const shots = listShots(r.browser.dir)
      const res = ok ? parseBrowserTest(extractResult(text)) : null
      const summary = res?.summary || (ok ? extractResult(text).replace(/```[\s\S]*?```/g, '').trim().slice(0, 2000) : e.killed ? 'Interrompido.' : 'O teste não terminou (veja a aba da demanda nos terminais).')
      d.browserTests = (d.browserTests ?? []).map((t) =>
        t.id === r.browser!.testId ? { ...t, ok: res ? res.ok : ok ? null : false, summary, steps: res?.steps ?? [], shots } : t
      )
      this.note(d, `Teste no navegador: ${res ? (res.ok ? 'passou' : 'achou problema') : ok ? 'terminou' : 'falhou'} · ${shots.length} print(s)`)
      this.persist(d)
      return
    }
    if (r.what === 'plancheck') {
      const res = ok ? parsePlanCheck(extractResult(text)) : null
      if (res && d.plan) {
        let n = 0
        const phases = d.plan.phases.map((ph, i) => {
          const hit = res.find((x) => x.n === i + 1)
          if (!hit || ph.status === 'rodando' || ph.status === 'agendada') return ph
          if (hit.status === 'feita' && ph.status !== 'feita') {
            n++
            return { ...ph, status: 'feita' as const, error: undefined, summary: `Conferido no código: ${hit.evidence}`.slice(0, 600) }
          }
          if (hit.status === 'parcial') return { ...ph, summary: `Parcial (conferido no código): ${hit.evidence}`.slice(0, 600) }
          return ph
        })
        d.plan = { ...d.plan, phases }
        const done = phases.filter((x) => x.status === 'feita').length
        this.note(d, `Conferi as fases no código: ${n} marcada(s) como feita(s) agora · ${done} de ${phases.length} feitas`)
      } else this.note(d, `Conferir fases ${e.killed ? 'interrompido' : 'falhou'}: a IA não devolveu o resultado (veja a aba da demanda nos terminais)`)
      this.persist(d)
      return
    }
    if (r.what === 'plan') {
      const phases = ok ? parsePlan(text) : []
      if (phases.length && r.append) {
        d.plan = appendPhases(d.plan, phases)
        this.note(d, `Fase(s) acrescentada(s) ao plano: ${phases.map((x) => x.title).join('; ')} (~${phases.reduce((a, x) => a + x.estPct, 0)}% da janela de 5h)`)
      } else if (phases.length) {
        const kept = keptPhases(d.plan).length
        d.plan = mergeReplan(d.plan, phases)
        this.note(
          d,
          kept
            ? `Replanejado: ${kept} fase(s) feitas mantidas + ${phases.length} nova(s), ~${phases.reduce((a, p) => a + p.estPct, 0)}% da janela de 5h`
            : `Plano por fases pronto: ${phases.length} fase(s), ~${phases.reduce((a, p) => a + p.estPct, 0)}% da janela de 5h no total`
        )
      } else this.note(d, `Plano por fases ${e.killed ? 'interrompido' : 'falhou'}: a IA não devolveu as fases (veja a aba da demanda nos terminais)`)
      this.persist(d)
      return
    }
    if (r.what === 'dev') {
      this.note(d, e.killed ? 'Claude interrompido' : ok ? 'Claude respondeu' : `Claude falhou (código ${e.code ?? '?'})`)
      // Ajustes que essa execução corrigia: terminou bem → você confere; falhou → voltam a abertos
      for (const f of d.findings ?? [])
        if (f.status === 'corrigindo' && (f.fixRunId === e.runId || !f.fixRunId)) Object.assign(f, { status: ok ? 'conferir' : 'aberto', fixRunId: undefined })
      // A resposta fica na demanda (antes só dava para ver nos terminais)
      const answer = text.trim()
      d.devLog = [
        ...(d.devLog ?? []),
        {
          role: 'ai' as const,
          text: (answer || (e.killed ? 'Interrompido.' : ok ? '(terminou sem texto; veja as ações)' : `Falhou (código ${e.code ?? '?'}).`)).slice(-40_000),
          at: Date.now(),
          ...(r.tools?.length ? { tools: r.tools } : {}),
          ...(ok ? {} : { failed: true })
        }
      ].slice(-80)
    } else if (!ok || !text.trim()) {
      this.note(d, `${r.what === 'analysis' ? 'Análise' : 'Desenho'} ${e.killed ? 'interrompido' : 'falhou'}: veja a aba da demanda nos terminais`)
    } else if (r.what === 'analysis') {
      const next = extractResult(text).replace(/^ESTIMATIVA_HORAS:.*$/im, '').trim()
      if (d.analysis.trim() && d.analysis !== next) d.analysisPrev = { text: d.analysis, at: Date.now() }
      d.analysis = next
      d.aiHours = extractHours(text)
      if (d.status === 'nova') this.setStatus(d, 'estimada')
      this.note(d, `Análise pronta${d.aiHours ? ` · sugestão: ${hoursLabel(d.aiHours)}` : ''}`)
    } else {
      const next = extractResult(text)
      if (d.design.trim() && d.design !== next) d.designPrev = { text: d.design, at: Date.now() }
      d.design = next
      d.testChecklist = mergeChecklist(next, d.testChecklist)
      d.designApproved = false
      this.note(d, 'Desenho pronto para revisar')
    }
    this.persist(d)
  }
}

/** Pede para a IA conferir no código cada fase do plano */
export function planCheckPrompt(ctx: string, d: Demand): string {
  const list = (d.plan?.phases ?? []).map((p, i) => `${i + 1}. ${p.title}\n${p.prompt ? p.prompt.slice(0, 1500) : ''}`).join('\n\n')
  return `${ctx}

---
## Fases a conferir
${list}

---
Confira NO CÓDIGO (só leitura) quais dessas fases já estão implementadas nesta branch: use git log/diff contra a branch base,
leia os arquivos que cada fase mexeria. Não confie só nas anotações; procure a evidência no código.
Para cada fase: "feita" (está pronta), "parcial" (começou, falta algo — diga o quê) ou "pendente" (nada ainda).
Responda com uma frase de resumo e, no FIM, um bloco \`\`\`json assim:
\`\`\`json
[{"n": 1, "status": "feita", "evidence": "arquivo/commit que mostra (curto)"}]
\`\`\``
}

/** Lê o JSON de conferência das fases (n, status, evidence) */
export function parsePlanCheck(text: string): Array<{ n: number; status: 'feita' | 'parcial' | 'pendente'; evidence: string }> | null {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1])
  for (const raw of [...blocks.reverse(), text]) {
    const i = raw.indexOf('[')
    const j = raw.lastIndexOf(']')
    if (i < 0 || j <= i) continue
    try {
      const arr = JSON.parse(raw.slice(i, j + 1))
      if (!Array.isArray(arr)) continue
      const out = arr
        .filter((x) => x && typeof x === 'object' && Number.isInteger(x.n))
        .map((x) => ({
          n: Number(x.n),
          status: (['feita', 'parcial', 'pendente'].includes(x.status) ? x.status : 'pendente') as 'feita' | 'parcial' | 'pendente',
          evidence: String(x.evidence ?? '').replace(/\s+/g, ' ').trim().slice(0, 400)
        }))
      if (out.length) return out
    } catch {
      /* tenta o próximo */
    }
  }
  return null
}

/** Nome do servidor do navegador do teste (ferramentas mcp__helice-browser__*) */
export const BROWSER_MCP = 'helice-browser'

/** Pede para o Claude testar no navegador seguindo o roteiro */
export function browserTestPrompt(ctx: string, d: Demand, url: string, instructions: string, mocks?: ApiMock[]): string {
  const steps = instructions.trim() || (d.testChecklist?.length ? d.testChecklist.map((x) => `- ${x.text}`).join('\n') : '')
  const mockPart = mocks
    ? `
## API em MOCK (sem back)
O back não está no ar: a página já responde estas chamadas com dados de exemplo (script do Hélice antes do app):
${mocks.length ? mocks.map((m) => `- ${m.method} ${m.path} → ${m.status}`).join('\n') : '(nenhuma ainda)'}
Chamadas fora da lista vão para a rede e vão falhar. Se o fluxo precisar de outra (login, usuário logado, listas…),
crie o mock na hora com browser_evaluate: window.__heliceMock.add('GET', '/api/caminho', 200, { ...dados coerentes com o desenho... })
e recarregue a página. As chamadas com mock aparecem no console como [helice-mock]. No resumo, liste os mocks que você criou
(em JSON, para eu guardar) e deixe claro o que foi testado com dados de mentira.
`
    : ''
  return `${ctx}

---
## Teste no navegador
Teste esta demanda NO NAVEGADOR com as ferramentas mcp__${BROWSER_MCP}__* (Playwright). Abra ${url}.
${mockPart}
${steps ? `Roteiro:\n${steps}` : 'Sem roteiro: teste o que a demanda entrega (veja o desenho/análise acima), o caminho feliz e 1 ou 2 erros comuns.'}

Regras:
- NÃO altere código nem arquivos do projeto: só use o navegador e leia o código se precisar entender algo.
- Tire um print (browser_take_screenshot) a cada passo importante, com nome descritivo e numerado (ex: 01-tela-inicial.png, 02-salvar-ok.png).
- Se precisar de login e ele não estiver salvo, pare e diga isso (não invente senha).
- Não faça ações irreversíveis em dados reais (apagar, pagar, enviar para clientes); se o roteiro pedir, pare e avise.
- Se algo falhar, registre o que esperava, o que aconteceu e tire print do erro (inclusive mensagens do console, se ajudar).

No fim, um resumo curto e um bloco \`\`\`json assim:
\`\`\`json
{"ok": true, "summary": "o que funcionou e o que não", "steps": [{"step": "abrir a tela X", "ok": true, "note": ""}]}
\`\`\``
}

export function parseBrowserTest(text: string): { ok: boolean; summary: string; steps: Array<{ step: string; ok: boolean; note?: string }> } | null {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]).reverse()
  for (const raw of blocks) {
    const i = raw.indexOf('{')
    const j = raw.lastIndexOf('}')
    if (i < 0 || j <= i) continue
    try {
      const o = JSON.parse(raw.slice(i, j + 1))
      if (!o || typeof o !== 'object' || typeof o.ok !== 'boolean') continue
      const steps = Array.isArray(o.steps)
        ? o.steps
            .filter((x: unknown) => x && typeof (x as { step?: unknown }).step === 'string')
            .slice(0, 40)
            .map((x: { step: string; ok?: unknown; note?: unknown }) => ({ step: x.step.slice(0, 300), ok: x.ok !== false, note: typeof x.note === 'string' ? x.note.slice(0, 500) : undefined }))
        : []
      return { ok: o.ok, summary: typeof o.summary === 'string' ? o.summary.slice(0, 3000) : '', steps }
    } catch {
      /* tenta o próximo */
    }
  }
  return null
}

/** Prints que o navegador salvou (png/jpg), em ordem de nome (os passos vêm numerados) */
export function listShots(dir: string): string[] {
  const out: string[] = []
  const walk = (p: string, depth: number) => {
    let names: string[] = []
    try {
      names = readdirSync(p)
    } catch {
      return
    }
    for (const n of names) {
      const f = join(p, n)
      if (/\.(png|jpe?g)$/i.test(n)) out.push(f)
      else if (depth < 2) {
        try {
          if (statSync(f).isDirectory()) walk(f, depth + 1)
        } catch {
          /* ignora */
        }
      }
    }
  }
  walk(dir, 0)
  return out.sort((a, b) => a.localeCompare(b)).slice(0, 40)
}
