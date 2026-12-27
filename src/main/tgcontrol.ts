import { randomBytes } from 'crypto'
import { homedir } from 'os'
import type { Demand, HistoryEntry, OpResult, PlanPhase, Project, RunEvent, Script, WorkLogState } from '../shared/types'
import { extractUserVariables, missingProjectKeys, projectValues } from '../shared/vars'
import { dangerReasons } from '../shared/danger'
import type { DemandManager } from './demands'
import type { History } from './history'
import type { QueueManager } from './queue'
import type { ProjectProcesses } from './projects'
import type { RemoteManager } from './remote'
import type { RunManager } from './runner'
import { store } from './store'
import { call, downloadTelegramFile, escapeHtml, sendTelegramMessage, type InlineButton } from './telegram'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawnShell } from './proc'
import { getGitBranch, gitBranches, gitCheckout, gitPull } from './git'
import { contractMarkdown } from '../shared/contract'
import { openQuestions } from './demands'

type Buttons = InlineButton[][]
type Action = () => Promise<string | void>

/** Quanto do texto cabe numa mensagem do Telegram (limite real: 4096) */
const MAX_MSG = 3800

const ORIGIN: Record<string, string> = { app: 'app', telegram: 'Telegram', pedido: 'pedido', projeto: 'projeto', demanda: 'demanda', fila: 'fila' }
const STATUS_ICON: Record<HistoryEntry['status'], string> = { running: '⏳', ok: '✅', error: '❌', stopped: '⏹' }

const fmt = (t: number) =>
  new Date(t).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const dur = (e: HistoryEntry) => {
  if (!e.endedAt) return ''
  const s = Math.round((e.endedAt - e.startedAt) / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}min${String(s % 60).padStart(2, '0')}`
}

/** Corta do começo (mantém o final, que é o que interessa num log) */
const tailText = (lines: string[], max = MAX_MSG) => {
  let out = lines.join('\n')
  if (out.length > max) out = '…' + out.slice(out.length - max)
  return out
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/**
 * Controle completo pelo Telegram: projetos, scripts, Claude, logs e histórico.
 * Os botões usam chaves curtas (o Telegram só aceita 64 bytes em callback_data) que apontam para ações guardadas aqui.
 */
export class TelegramControl {
  private actions = new Map<string, Action>()
  /** Esperando o usuário digitar algo (valor de variável de script) */
  private waiting: { label: string; resolve: (text: string) => void } | null = null
  /** Projeto onde o texto livre vira ordem para o Claude ('' = pasta pessoal) */
  private claudeAt: string | null = null
  /** Demanda escolhida: o texto livre vai para a conversa do Claude dela */
  private demandAt: string | null = null
  /** A próxima mensagem é uma pergunta para esta demanda (sem mexer no código) */
  private askAt: string | null = null
  /** Conversa contínua com o Claude por projeto */
  private sessions = new Map<string, string>()
  /** Execuções disparadas pelo Telegram (para responder quando terminarem) */
  private runs = new Map<string, { kind: 'claude' | 'script'; title: string; projectKey: string; lines: string[]; summary?: () => string }>()
  /** Projetos cujo link do Remote Control foi pedido pelo Telegram */
  private remoteAsked = new Set<string>()

  constructor(
    private d: {
      runs: RunManager
      daily: () => string
      demands: DemandManager
      queue: QueueManager
      projects: ProjectProcesses
      remote: RemoteManager
      history: History
      status: () => Promise<string>
      log: (text: string, kind?: 'info' | 'error') => void
      /** Sobe um perfil de trabalho */
      runProfile: (id: string) => Promise<{ ok: boolean; message: string }>
      /** Últimas linhas do log da aplicação do projeto */
      logTail: (p: Project) => Promise<{ ok: boolean; message: string; text?: string }>
      /** Jornadas (tempo por demanda) */
      worklog?: { state: () => WorkLogState; stop: () => WorkLogState }
      /** Relatório da semana em texto */
      weekly?: () => string
      /** Botão Rodar testes */
      runTests?: (projectId: string, scope: 'demanda' | 'todos', demandId?: string) => Promise<OpResult & { runId?: string }>
      /** Resumo do fim do dia */
      dayEnd?: () => string
      /** Sincroniza o status das demandas com o Jira */
      syncJira?: () => Promise<{ ok: boolean; message: string }>
      /** Uso do Claude (janela de 5h e semana) em texto */
      limitsText?: () => string
      /** Planos por fases esperando você liberar */
      plansWaiting?: () => Array<{ demand: Demand; phase: PlanPhase }>
      releasePlan?: (demandId: string) => { ok: boolean; message: string }
      pausePlan?: (demandId: string) => { ok: boolean; message: string }
    }
  ) {}

  /** Plano por fases no modo manual: pergunta se libera a próxima fase */
  askRelease(d: Demand, ph: PlanPhase, text: string, release: () => { ok: boolean; message: string }): void {
    const cfg = store.get()
    if (!cfg.telegram.chatId || !cfg.telegram.interactive) return
    void this.say(`⏸ <b>${escapeHtml(d.key)}</b>: liberar a próxima fase?\n${escapeHtml(text)}`, [
      [
        this.btn('▶ Liberar fase', async () => release().message),
        this.btn('⏸ Pausar plano', async () => this.d.pausePlan?.(d.id).message ?? 'Indisponível.')
      ]
    ])
  }

  // ------------------------------------------------------------ infraestrutura

  private chat(): string {
    return store.get().telegram.chatId
  }

  private say(html: string, buttons?: Buttons) {
    return sendTelegramMessage(this.chat(), html, buttons)
  }

  private async edit(messageId: number, html: string, buttons?: Buttons) {
    await call('editMessageText', {
      chat_id: this.chat(),
      message_id: messageId,
      text: html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: buttons ?? [] }
    })
  }

  /** Cria um botão que dispara a ação (guardada aqui por uma chave curta) */
  private btn(text: string, fn: Action): InlineButton {
    const key = randomBytes(6).toString('base64url')
    this.actions.set(key, fn)
    // Não deixa o mapa crescer para sempre
    if (this.actions.size > 600) this.actions.delete(this.actions.keys().next().value!)
    return { text, callback_data: `k:${key}` }
  }

  /** Clique num botão criado por btn(). Devolve o texto do aviso rápido */
  async callback(key: string): Promise<string> {
    const fn = this.actions.get(key)
    if (!fn) return 'Esse botão expirou. Mande o comando de novo.'
    return (await fn()) || 'Ok.'
  }

  isTelegramRun(runId: string): boolean {
    return this.runs.has(runId)
  }

  /** O Remote deste projeto foi ligado pelo Telegram (então o link vai para lá) */
  takeRemoteRequest(projectId: string): boolean {
    return this.remoteAsked.delete(projectId)
  }

  private projectsList(): Project[] {
    return store.get().projects
  }

  private findProject(q: string): Project | undefined {
    const n = norm(q.trim())
    if (!n) return undefined
    const ps = this.projectsList()
    return ps.find((p) => norm(p.name) === n) ?? ps.find((p) => norm(p.name).includes(n))
  }

  private ask(label: string): Promise<string> {
    return new Promise((resolve) => {
      this.waiting = { label, resolve }
    })
  }

  // ------------------------------------------------------------ comandos

  readonly help = [
    '<b>Comandos</b>',
    '/projetos · executar, parar, Remote Control e log de cada projeto',
    '/jornada · tempo em cada demanda hoje e na semana; pausa o cronômetro',
    '/semana · relatório da semana (horas por demanda, estimado x registrado)',
    '/fimdodia · o que andou hoje, o que espera você e o que está parado',
    '/jira · confere o status das demandas no Jira (finaliza as concluídas lá)',
    '/subir · sobe um grupo ou um projeto (com os ligados); /subir nome',
    '/parar nome · para o projeto e os ligados (/parar sozinho interrompe o que o Telegram mandou rodar)',
    '/log nome · log da aplicação do projeto (ex.: laravel.log); sem log configurado, a saída da última execução',
    '/rodar · scripts e ações globais (pergunta as variáveis aqui)',
    '/claude · escolhe o projeto; depois é só mandar texto que vira ordem para o Claude',
    '/demandas · escolhe uma demanda e o que fazer: analisar, desenhar, responder dúvidas, pedir ajuste, anotar, estimar, aprovar, implementar (com instruções), revisar, perguntar, etapa (ou /demanda WEB-482 texto)',
    '/nova · cria uma demanda (número do card) ou um estudo; /nova WEB-482',
    '/estudo · cria um estudo sem card (analisar um fluxo, investigar algo); /estudo título',
    '/branch · em que branch cada projeto está; troca de branch ou puxa do remoto',
    '/revisarpr · revisão com IA do PR de outra pessoa (/revisarpr 123 ou o link)',
    '/fila · tarefas na fila; /fila WEB-482 texto (ou /fila NomeDoProjeto texto) põe uma tarefa na fila',
    '/daily · resumo de ontem/hoje/impedimentos para a daily',
    '/novo · começa uma conversa nova com o Claude',
    '/historico · últimas execuções',
    '/status · como está o PC',
    '/pendentes · pedidos aguardando você',
    '/ultimo · pega o pedido mais recente do Chat agora (sem esperar o Vigia) e manda com os botões',
    '/limite · uso do Claude (janela de 5h e semana) e fases esperando liberação',
    '/vigia · liga o Vigia (ou mostra o estado, com Olhar agora / Desligar); /vigia off desliga',
    '/ausente · /online',
    '/monitores · desliga os monitores do PC (ele continua ligado)'
  ].join('\n')

  /** Devolve true se o comando é deste módulo */
  async command(cmd: string, args: string): Promise<boolean> {
    // Outro comando no meio de uma pergunta: abandona a pergunta
    if (cmd !== 'cancelar') this.waiting = null
    switch (cmd) {
      case 'projetos':
      case 'p':
        await this.sendProjects()
        return true
      case 'subir':
        await this.upCommand(args)
        return true
      case 'fimdodia':
      case 'hoje':
        await this.say(this.d.dayEnd ? `🌙 <b>Fim do dia</b>\n<pre>${escapeHtml(this.d.dayEnd())}</pre>` : 'Indisponível.')
        return true
      case 'semana':
        await this.say(this.d.weekly ? `📊 <b>Relatório da semana</b>\n<pre>${escapeHtml(this.d.weekly())}</pre>` : 'Indisponível.')
        return true
      case 'jira': {
        if (!this.d.syncJira) return false
        const r = await this.d.syncJira()
        await this.say(`${r.ok ? '🔄' : '⚠️'} ${escapeHtml(r.message)}`)
        return true
      }
      case 'limite':
      case 'limites':
      case 'fases': {
        const lines = [this.d.limitsText?.() ?? 'Indisponível.']
        const wait = this.d.plansWaiting?.() ?? []
        const buttons = wait.map((w) => [this.btn(`▶ ${w.demand.key}: ${w.phase.title}`.slice(0, 60), async () => this.d.releasePlan?.(w.demand.id).message ?? 'Indisponível.')])
        if (wait.length) lines.push('', 'Fases esperando você liberar:')
        await this.say(escapeHtml(lines.join('\n')), buttons)
        return true
      }
      case 'jornada':
      case 'jornadas':
        await this.sendWorklog()
        return true

      case 'rodar':
      case 'r':
        await this.sendScripts(args)
        return true
      case 'claude':
      case 'c':
        await this.chooseClaude(args)
        return true
      case 'demandas':
      case 'demanda':
      case 'd':
        await this.chooseDemand(args)
        return true
      case 'nova':
      case 'novademanda':
        await this.newDemand(args, false)
        return true
      case 'revisarpr':
      case 'pr':
        await this.reviewPrCmd(args)
        return true
      case 'estudo':
        await this.newDemand(args, true)
        return true
      case 'branch':
      case 'branches':
      case 'b':
        await this.chooseBranchProject()
        return true
      case 'fila':
      case 'f':
        await this.queueCmd(args)
        return true
      case 'audio':
      case 'áudio':
        await this.say(
          store.get().telegram.transcribeCommand
            ? '🎤 Pode mandar áudio: eu transcrevo, mostro o texto e você confirma antes de virar ordem.'
            : '🎤 Áudio desligado: configure o "Comando de transcrição" em Configurações → Telegram.'
        )
        return true
      case 'daily':
        await this.say(`<pre>${escapeHtml(this.d.daily())}</pre>`)
        return true
      case 'novo':
        this.sessions.clear()
        await this.say('🆕 Próxima mensagem começa uma conversa nova com o Claude.')
        return true
      case 'parar':
        // /parar nome: para o projeto (e os ligados); /parar sozinho: interrompe o que o Telegram mandou rodar
        if (args.trim()) await this.stopCommand(args)
        else await this.stopMine()
        return true
      case 'log':
        await this.logCommand(args)
        return true
      case 'historico':
      case 'histórico':
      case 'h':
        await this.sendHistory()
        return true
      case 'cancelar':
        this.waiting = null
        await this.say('Cancelado.')
        return true
      case 'ajuda':
      case 'help':
      case 'start':
        await this.say(this.help)
        return true
    }
    return false
  }

  /** Texto livre: responde a uma pergunta pendente ou vira ordem para o Claude */
  async text(t: string): Promise<void> {
    if (this.waiting) {
      const w = this.waiting
      this.waiting = null
      w.resolve(t)
      return
    }
    if (this.askAt) {
      const id = this.askAt
      this.askAt = null
      await this.askDemand(id, t)
      return
    }
    if (this.demandAt) {
      await this.sendToDemand(this.demandAt, t)
      return
    }
    if (this.claudeAt === null) {
      await this.chooseClaude(t)
      return
    }
    await this.runClaude(this.claudeAt, t)
  }

  // ------------------------------------------------------------ /projetos

  private projectsView(): { html: string; buttons: Buttons } {
    const ps = this.projectsList()
    if (!ps.length) return { html: 'Nenhum projeto cadastrado no app.', buttons: [] }
    const states = new Map(this.d.projects.list().map((s) => [s.projectId, s]))
    const remotes = new Map(this.d.remote.list().map((s) => [s.projectId, s]))
    const lines: string[] = ['<b>Projetos</b>']
    const buttons: Buttons = []
    for (const p of ps.slice(0, 15)) {
      const st = states.get(p.id)?.state ?? 'stopped'
      const rc = remotes.get(p.id)
      const running = st === 'running' || st === 'starting'
      const label = { running: '🟢 rodando', starting: '🟡 iniciando', stopping: '⏳ parando', crashed: '🔴 caiu', external: '🟠 rodando fora do app', stopped: '⚪ parado' }[st]
      lines.push(
        `\n<b>${escapeHtml(p.name)}</b> · ${label}` +
          (rc ? ` · 📡 ${rc.state === 'active' ? 'Remote ativo' : rc.state === 'needs-setup' ? 'Remote precisa de configuração no PC' : 'Remote ' + rc.state}` : '')
      )
      if (rc?.url) lines.push(escapeHtml(rc.url))
      const row: InlineButton[] = []
      if (p.runCommand) {
        row.push(
          running
            ? this.btn(`■ ${p.name}`.slice(0, 30), async () => {
                await this.d.projects.stop(p.id)
                return `Parando ${p.name}…`
              })
            : this.btn(`▶ ${p.name}`.slice(0, 30), async () => {
                const r = await this.d.projects.start(p.id)
                return r.message
              })
        )
      }
      row.push(
        this.btn(rc ? '📡 Desligar' : '📡 Remote', async () => {
          if (!rc) this.remoteAsked.add(p.id)
          this.d.remote.setManual(p.id, !rc)
          return rc ? 'Remote desligado.' : 'Ligando o Remote… o link chega aqui quando ficar pronto.'
        }),
        this.btn('📜 Log', async () => {
          await this.sendLogFor((e) => e.tab === `project:${p.id}`, p.name)
          return ''
        }),
        this.btn('🤖', async () => {
          this.claudeAt = p.id
          this.demandAt = null
          await this.say(`🤖 Agora o texto que você mandar vira ordem para o Claude em <b>${escapeHtml(p.name)}</b>.`)
          return 'Claude neste projeto.'
        })
      )
      buttons.push(row)
    }
    return { html: lines.join('\n'), buttons }
  }

  private async sendProjects(): Promise<void> {
    const v = this.projectsView()
    const r = await this.say(v.html, v.buttons)
    // Depois de um clique, atualiza a própria mensagem com o estado novo
    if (r.messageId) {
      const id = r.messageId
      const refresh = this.btn('🔄 Atualizar', async () => {
        const nv = this.projectsView()
        await this.edit(id, nv.html, [...nv.buttons, [refresh]])
        return 'Atualizado.'
      })
      await this.edit(id, v.html, [...v.buttons, [refresh]])
    }
  }

  // ------------------------------------------------------------ /jornada

  private async sendWorklog(): Promise<void> {
    const w = this.d.worklog
    if (!w) return void (await this.say('Jornadas indisponíveis.'))
    const st = w.state()
    const now = Date.now()
    const d0 = new Date()
    d0.setHours(0, 0, 0, 0)
    const week = d0.getTime() - ((d0.getDay() + 6) % 7) * 86_400_000
    const sum = (from: number) => {
      const m = new Map<string, number>()
      for (const s of st.sessions) {
        const a = Math.max(s.start, from)
        const b = s.end ?? now
        if (b > a) m.set(s.key, (m.get(s.key) ?? 0) + (b - a))
      }
      return [...m].sort((x, y) => y[1] - x[1])
    }
    const hm = (ms: number) => {
      const t = Math.round(ms / 60000)
      return `${Math.floor(t / 60)}h${String(t % 60).padStart(2, '0')}`
    }
    const today = sum(d0.getTime())
    const wk = sum(week)
    const lines = [
      st.active ? `⏱ <b>${escapeHtml(st.active.key)}</b> em andamento há ${hm(now - st.active.start)}` : '⏸ Nenhum cronômetro rodando.',
      '',
      '<b>Hoje</b>',
      ...(today.length ? today.map(([k, ms]) => `• ${escapeHtml(k)}: ${hm(ms)}`) : ['—']),
      `Total: ${hm(today.reduce((t, x) => t + x[1], 0))}`,
      '',
      '<b>Semana</b>',
      ...(wk.length ? wk.map(([k, ms]) => `• ${escapeHtml(k)}: ${hm(ms)}`) : ['—']),
      `Total: ${hm(wk.reduce((t, x) => t + x[1], 0))}`
    ]
    const buttons: Buttons = st.active
      ? [[this.btn('⏸ Pausar', async () => {
          w.stop()
          return 'Pausado.'
        })]]
      : []
    await this.say(lines.join('\n'), buttons)
  }

  // ------------------------------------------------------------ /subir /parar /log

  private async upCommand(args: string): Promise<void> {
    const cfg = store.get()
    const q = norm(args.trim())
    if (q) {
      const pr = cfg.profiles.find((x) => norm(x.name) === q) ?? cfg.profiles.find((x) => norm(x.name).includes(q))
      if (pr) {
        const r = await this.d.runProfile(pr.id)
        await this.say(`${r.ok ? '▶' : '⚠️'} <b>${escapeHtml(pr.name)}</b>\n${escapeHtml(r.message)}`)
        return
      }
      const p = this.findProject(args)
      if (!p) return void (await this.say('Não achei grupo nem projeto com esse nome. Mande /subir para ver a lista.'))
      const r = await this.d.projects.start(p.id, true)
      await this.say(`${r.ok ? '▶' : '⚠️'} <b>${escapeHtml(p.name)}</b>: ${escapeHtml(r.message)}`)
      return
    }
    const buttons: Buttons = []
    for (const pr of cfg.profiles.slice(0, 10)) {
      buttons.push([
        this.btn(`⭐ ${pr.name}`.slice(0, 40), async () => {
          const r = await this.d.runProfile(pr.id)
          await this.say(`${r.ok ? '▶' : '⚠️'} <b>${escapeHtml(pr.name)}</b>\n${escapeHtml(r.message)}`)
          return pr.name
        })
      ])
    }
    const runnable = cfg.projects.filter((p) => p.runCommand).slice(0, 20)
    for (let i = 0; i < runnable.length; i += 2) {
      buttons.push(
        runnable.slice(i, i + 2).map((p) =>
          this.btn(`▶ ${p.name}`.slice(0, 30), async () => {
            const r = await this.d.projects.start(p.id, true)
            await this.say(`${r.ok ? '▶' : '⚠️'} <b>${escapeHtml(p.name)}</b>: ${escapeHtml(r.message)}`)
            return p.name
          })
        )
      )
    }
    if (!buttons.length) return void (await this.say('Nenhum grupo nem projeto com "Como executar" cadastrado.'))
    await this.say('<b>Subir o quê?</b> (projetos sobem junto com os ligados)', buttons)
  }

  private async stopCommand(args: string): Promise<void> {
    const p = this.findProject(args)
    if (!p) return void (await this.say('Não achei esse projeto.'))
    const r = await this.d.projects.stop(p.id, true)
    await this.say(`⏹ <b>${escapeHtml(p.name)}</b>: ${escapeHtml(r.message)}`)
  }

  private async logCommand(args: string): Promise<void> {
    const cfg = store.get()
    const withLog = cfg.projects.filter((p) => p.logSource && p.logSource.kind !== 'none')
    if (args.trim()) {
      const found = this.findProject(args)
      if (!found || !found.logSource || found.logSource.kind === 'none') return this.sendLog(args)
    }
    const p = args.trim() ? this.findProject(args) : withLog.length === 1 ? withLog[0] : undefined
    if (!p) {
      if (!withLog.length) return this.sendHistory()
      await this.say(
        '<b>Log de qual projeto?</b>',
        withLog.slice(0, 20).map((x) => [
          this.btn(x.name.slice(0, 40), async () => {
            void this.logCommand(x.name)
            return x.name
          })
        ])
      )
      return
    }
    const r = await this.d.logTail(p)
    if (!r.ok || !r.text) return void (await this.say(`⚠️ ${escapeHtml(r.message || 'Log vazio.')}`))
    await this.say(`📜 <b>${escapeHtml(p.name)}</b>\n<pre>${escapeHtml(tailText(r.text.split('\n'), 3500))}</pre>`)
  }

  // ------------------------------------------------------------ /rodar

  private async sendScripts(filter: string): Promise<void> {
    const cfg = store.get()
    let scripts = cfg.scripts
    if (filter.trim()) scripts = scripts.filter((s) => norm(s.name).includes(norm(filter)))
    if (!scripts.length) {
      await this.say(filter ? 'Nenhum script com esse nome.' : 'Nenhum script cadastrado no app.')
      return
    }
    if (scripts.length === 1 && filter.trim()) return void (await this.prepareScript(scripts[0]))
    const buttons: Buttons = []
    const list = scripts.slice(0, 40)
    for (let i = 0; i < list.length; i += 2) {
      buttons.push(
        list.slice(i, i + 2).map((s) => {
          const where = s.target.kind === 'project' ? cfg.projects.find((p) => p.id === (s.target as { projectId: string }).projectId)?.name : ''
          return this.btn(`${where ? where + ' · ' : ''}${s.name}`.slice(0, 40), async () => {
            void this.prepareScript(s)
            return s.name
          })
        })
      )
    }
    await this.say('<b>Qual script?</b>', buttons)
  }

  /** Escolhe projeto (se precisar), pergunta as variáveis e confirma antes de rodar */
  private async prepareScript(s: Script, projectId?: string): Promise<void> {
    const cfg = store.get()
    if (s.target.kind === 'ask' && !projectId) {
      if (!cfg.projects.length) return void (await this.say('Esse script pergunta o projeto, mas não há projetos cadastrados.'))
      const buttons = cfg.projects.slice(0, 30).map((p) => [
        this.btn(p.name, async () => {
          void this.prepareScript(s, p.id)
          return p.name
        })
      ])
      await this.say(`<b>${escapeHtml(s.name)}</b>: em qual projeto?`, buttons)
      return
    }
    const pid = s.target.kind === 'project' ? s.target.projectId : projectId
    const project = cfg.projects.find((p) => p.id === pid)
    if (project) {
      const mk = missingProjectKeys(s.content, project)
      if (mk.length) {
        await this.say(`⚠️ O projeto ${escapeHtml(project.name)} não define ${mk.map((k) => 'projeto.' + k).join(', ')}. Ajuste no app.`)
        return
      }
    }
    const values: Record<string, string> = project ? projectValues(project) : {}
    for (const v of extractUserVariables(s.content)) {
      await this.say(`✏️ Valor de <b>${escapeHtml(v)}</b>? (ou /cancelar)`)
      const answer = await this.ask(v)
      values[v] = answer.trim()
    }
    const cwd = project?.path ?? (s.target.kind === 'custom' ? s.target.path : homedir())
    const title = project && s.target.kind === 'ask' ? `${s.name} · ${project.name}` : s.name
    const summary = Object.entries(values)
      .filter(([k]) => !k.startsWith('projeto.'))
      .map(([k, v]) => `${escapeHtml(k)} = <code>${escapeHtml(v)}</code>`)
      .join('\n')
    const danger = s.type === 'terminal' ? dangerReasons(s.content) : []
    const warn = danger.length ? `\n\n⚠️ <b>Comando perigoso:</b> ${danger.map(escapeHtml).join('; ')}` : ''
    await this.say(`▶ Rodar <b>${escapeHtml(title)}</b>?${summary ? '\n\n' + summary : ''}${warn}`, [
      [
        this.btn(danger.length ? '⚠️ Rodar mesmo assim' : '✅ Rodar', async () => {
          const runId = this.d.runs.start({
            kind: s.type,
            tab: `script:${s.id}`,
            title,
            content: s.content,
            variables: values,
            cwd,
            projectId: pid,
            origin: 'telegram'
          })
          this.runs.set(runId, { kind: 'script', title, projectKey: pid ?? '', lines: [] })
          return `Rodando ${s.name}…`
        }),
        this.btn('Cancelar', async () => 'Cancelado.')
      ]
    ])
  }

  // ------------------------------------------------------------ Claude

  private async chooseClaude(text: string): Promise<void> {
    const cfg = store.get()
    const named = text.trim() ? this.findProject(text.split(/\s+/)[0]) : undefined
    // "/claude NomeDoProjeto" só seleciona; "/claude NomeDoProjeto faça X" seleciona e manda
    this.demandAt = null
    if (named) {
      this.claudeAt = named.id
      const rest = text.trim().split(/\s+/).slice(1).join(' ')
      if (rest) return this.runClaude(named.id, rest)
      await this.say(`🤖 Claude em <b>${escapeHtml(named.name)}</b>. Mande o que ele deve fazer.`)
      return
    }
    const pending = text.trim()
    const buttons = [
      ...cfg.projects.slice(0, 30).map((p) => [
        this.btn(p.name, async () => {
          this.claudeAt = p.id
          if (pending) void this.runClaude(p.id, pending)
          else await this.say(`🤖 Claude em <b>${escapeHtml(p.name)}</b>. Mande o que ele deve fazer.`)
          return p.name
        })
      ]),
      [
        this.btn('🏠 Sem projeto (pasta pessoal)', async () => {
          this.claudeAt = ''
          if (pending) void this.runClaude('', pending)
          else await this.say('🤖 Claude na pasta pessoal. Mande o que ele deve fazer.')
          return 'Pasta pessoal'
        })
      ]
    ]
    await this.say(pending ? '🤖 Em qual projeto o Claude deve fazer isso?' : '🤖 Em qual projeto?', buttons)
  }

  // ------------------------------------------------------------ áudio

  /** Áudio no Telegram: transcreve com o comando configurado e confirma antes de usar como texto */
  async voice(fileId: string): Promise<void> {
    const cmd = store.get().telegram.transcribeCommand.trim()
    if (!cmd) {
      await this.say(
        '🎤 Para usar áudio, configure a transcrição no app: Configurações → Telegram → "Comando de transcrição".'
      )
      return
    }
    await call('sendChatAction', { chat_id: this.chat(), action: 'typing' })
    const file = await downloadTelegramFile(fileId)
    if (!file) return void (await this.say('⚠️ Não consegui baixar o áudio.'))
    const dir = mkdtempSync(join(tmpdir(), 'helice-audio-'))
    const audio = join(dir, file.name.replace(/[^\w.-]/g, '_'))
    writeFileSync(audio, file.data)
    try {
      const text = await transcribe(cmd, audio, dir)
      if (!text) return void (await this.say('⚠️ A transcrição voltou vazia. Confira o comando nas configurações.'))
      const go = this.btn('✅ Mandar', async () => {
        void this.text(text)
        return 'Mandado.'
      })
      await this.say(`🎤 Entendi:\n<i>${escapeHtml(text)}</i>\n\nMando assim? (ou escreva a versão certa)`, [[go, this.btn('✖ Descartar', async () => 'Descartado.')]])
    } catch (e) {
      await this.say('⚠️ A transcrição falhou: ' + escapeHtml((e as Error).message).slice(0, 300))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  // ------------------------------------------------------------ fila

  private async queueCmd(args: string): Promise<void> {
    const [first, ...rest] = args.trim().split(/\s+/)
    if (first && rest.length) {
      const dm = this.d.demands.findByKey(first)
      const p = dm ? undefined : this.findProject(first)
      if (!dm && !p) return void (await this.say(`Não achei a demanda ou o projeto "${escapeHtml(first)}".`))
      const r = this.d.queue.add({ projectId: dm ? dm.projectId : p!.id, demandId: dm?.id, prompt: rest.join(' '), origin: 'telegram' })
      return void (await this.say((r.ok ? '📋 ' : '⚠️ ') + escapeHtml(r.message)))
    }
    const q = this.d.queue.state()
    const icon: Record<string, string> = { pendente: '⏸', rodando: '⏳', feita: '✅', falhou: '❌', cancelada: '⏹' }
    const visible = q.tasks.filter((t) => t.status === 'pendente' || t.status === 'rodando' || (t.endedAt ?? 0) > Date.now() - 24 * 3600_000)
    if (!visible.length) return void (await this.say('Fila vazia. Adicione com /fila WEB-482 o que fazer.'))
    const name = (t: { projectId: string; demandId?: string }) =>
      (t.demandId && this.d.demands.get(t.demandId)?.key) || this.projectsList().find((p) => p.id === t.projectId)?.name || '?'
    const lines = visible.slice(-15).map((t) => `${icon[t.status]} <b>${escapeHtml(name(t))}</b>: ${escapeHtml(t.prompt.slice(0, 80))}`)
    const buttons: Buttons = []
    if (q.tasks.some((t) => t.status === 'pendente')) {
      buttons.push([
        this.btn('▶ Rodar agora', async () => this.d.queue.runNow().message)
      ])
    }
    for (const t of visible.filter((x) => x.status === 'pendente' || x.status === 'rodando').slice(0, 10)) {
      buttons.push([this.btn(`✖ Cancelar: ${name(t)} · ${t.prompt}`.slice(0, 45), async () => (this.d.queue.cancel(t.id), 'Cancelada.'))])
    }
    await this.say(`<b>Fila</b>${q.waiting ? `\n<i>${escapeHtml(q.waiting)}</i>` : ''}\n\n${lines.join('\n')}`, buttons)
  }

  // ------------------------------------------------------------ demandas

  private async chooseDemand(args: string): Promise<void> {
    const [first, ...rest] = args.trim().split(/\s+/)
    const byKey = first ? this.d.demands.findByKey(first) : undefined
    if (byKey) {
      this.demandAt = byKey.id
      this.claudeAt = null
      if (rest.length) return this.sendToDemand(byKey.id, rest.join(' '))
      return this.demandMenu(byKey.id)
    }
    const open = this.d.demands.all().filter((d) => !d.archived && d.status !== 'feita').slice(0, 20)
    if (!open.length) return void (await this.say('Nenhuma demanda aberta. Crie com /nova ou /estudo.'))
    const buttons = open.map((d) => [
      this.btn(`${d.key} · ${d.title || d.jira?.summary || ''}`.slice(0, 50), async () => {
        this.demandAt = d.id
        this.claudeAt = null
        await this.demandMenu(d.id)
        return d.key
      })
    ])
    await this.say('<b>Demandas abertas</b>', buttons)
  }

  private demandSummary(id: string): string {
    const d = this.d.demands.get(id)
    if (!d) return 'Demanda não encontrada.'
    const p = this.projectsList().find((x) => x.id === d.projectId)
    return (
      `📋 <b>${escapeHtml(d.key)}</b> · ${escapeHtml(d.title || d.jira?.summary || '')}\n` +
      `${escapeHtml(p?.name ?? '?')} · etapa: <b>${d.status}</b>${d.hours ? ` · ${d.hours}h` : ''}` +
      (d.sessionId ? '\n(continua a conversa do Claude desta demanda)' : '\n(a primeira mensagem leva o card, o contexto e o desenho)')
    )
  }

  private async sendToDemand(id: string, text: string): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) {
      this.demandAt = null
      return void (await this.say('Essa demanda não existe mais. Use /demandas.'))
    }
    const r = this.d.demands.implement(id, text, false, 'telegram')
    if (!r.ok || !r.runId) return void (await this.say('⚠️ ' + escapeHtml(r.message)))
    this.runs.set(r.runId, { kind: 'claude', title: `${d.key}`, projectKey: `demand:${id}`, lines: [] })
    await call('sendChatAction', { chat_id: this.chat(), action: 'typing' })
    await this.say(`🤖 ${escapeHtml(r.message)} (${escapeHtml(d.key)})`)
  }

  private async runClaude(projectId: string, prompt: string): Promise<void> {
    const p = this.projectsList().find((x) => x.id === projectId)
    if (projectId && !p) {
      this.claudeAt = null
      return this.chooseClaude(prompt)
    }
    const busy = [...this.runs.entries()].find(([id, r]) => r.kind === 'claude' && this.d.runs.isRunning(id))
    if (busy) return void (await this.say('⏳ O Claude ainda está trabalhando no pedido anterior. Use /parar para interromper.'))
    const name = p?.name ?? 'pasta pessoal'
    const runId = this.d.runs.start({
      kind: 'claude',
      tab: 'claude',
      title: `Telegram · ${name}`,
      content: prompt,
      cwd: p?.path ?? homedir(),
      projectId: p?.id,
      resumeSessionId: this.sessions.get(projectId),
      origin: 'telegram'
    })
    this.runs.set(runId, { kind: 'claude', title: name, projectKey: projectId, lines: [] })
    await call('sendChatAction', { chat_id: this.chat(), action: 'typing' })
    await this.say(
      `🤖 Mandei para o Claude em <b>${escapeHtml(name)}</b>.` +
        (this.sessions.has(projectId) ? ' (continuando a conversa; /novo começa outra)' : '') +
        '\nSe ele pedir permissão, os botões chegam aqui.'
    )
  }

  private async stopMine(): Promise<void> {
    const mine = [...this.runs.keys()].filter((id) => this.d.runs.isRunning(id))
    if (!mine.length) return void (await this.say('Nada rodando pelo Telegram.'))
    for (const id of mine) await this.d.runs.stop(id)
    await this.say(`⏹ Interrompi ${mine.length} execução(ões).`)
  }

  // ------------------------------------------------------------ log / histórico

  private async sendLogFor(match: (e: HistoryEntry) => boolean, name: string): Promise<void> {
    const e = this.d.history.latest(match)
    if (!e) return void (await this.say(`Nenhuma execução de ${escapeHtml(name)} no histórico.`))
    const lines = this.d.history.log(e.id).slice(-40)
    await this.say(
      `📜 <b>${escapeHtml(e.title)}</b> · ${STATUS_ICON[e.status]} ${fmt(e.startedAt)}\n<pre>${escapeHtml(tailText(lines, 3400)) || '(sem saída)'}</pre>`
    )
  }

  private async sendLog(q: string): Promise<void> {
    if (q.trim()) {
      const p = this.findProject(q)
      if (p) return this.sendLogFor((e) => e.tab === `project:${p.id}`, p.name)
      const n = norm(q)
      return this.sendLogFor((e) => norm(e.title).includes(n), q)
    }
    return this.sendHistory()
  }

  private async sendHistory(): Promise<void> {
    const list = this.d.history.list().slice(0, 10)
    if (!list.length) return void (await this.say('Histórico vazio.'))
    const lines = list.map(
      (e) =>
        `${STATUS_ICON[e.status]} <b>${escapeHtml(e.title)}</b> · ${fmt(e.startedAt)}${dur(e) ? ' · ' + dur(e) : ''}${e.origin !== 'app' ? ' · via ' + ORIGIN[e.origin] : ''}`
    )
    const buttons = list.map((e, i) => [
      this.btn(`📜 ${i + 1}. ${e.title}`.slice(0, 40), async () => {
        await this.sendLogFor((x) => x.id === e.id, e.title)
        return ''
      })
    ])
    await this.say('<b>Últimas execuções</b>\n\n' + lines.map((l, i) => `${i + 1}. ${l}`).join('\n'), buttons)
  }

  // ------------------------------------------------------------ eventos

  /** Junta a resposta do Claude / saída do script e manda quando terminar */
  // ------------------------------------------------------------ ações da demanda

  /** Resumo + botões com o que dá para fazer nesta demanda */
  private async demandMenu(id: string): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return void (await this.say('Demanda não encontrada.'))
    this.demandAt = id
    this.claudeAt = null
    const b = (t: string, fn: Action) => this.btn(t, fn)
    await this.say(this.demandSummary(id) + '\n\n💬 Ou mande um texto: ele vai para a conversa do Claude desta demanda.', [
      [b('📜 Linha do tempo', async () => void (await this.timeline(id))), b('❓ Perguntar', async () => this.startAsk(id))],
      [b('🔍 Analisar', async () => this.demandRun(id, 'analysis')), b('📐 Desenhar', async () => this.demandRun(id, 'design'))],
      [b('📄 Ver análise', async () => void (await this.showText(id, 'analysis'))), b('📄 Ver desenho', async () => void (await this.showText(id, 'design')))],
      [b('🌿 Branch', async () => this.demandBranch(id)), b('🛠 Implementar', async () => void (await this.implementMenu(id)))],
      [b('🔎 Revisar', async () => this.demandRun(id, 'review')), b('➡ Mudar etapa', async () => void (await this.stageMenu(id)))],
      [b('🧪 Testes da demanda', async () => this.tests(id, 'demanda')), b('🧪 Todos os testes', async () => this.tests(id, 'todos'))],
      [b('📑 Ver contrato de API', async () => void (await this.showContract(id))), b('📑 Montar contrato', async () => this.demandContract(id))],
      [b('✍️ Responder dúvidas', async () => this.answerDoubts(id)), b('✏️ Pedir ajuste', async () => void (await this.adjustMenu(id)))],
      [b('📝 Anotar no contexto', async () => this.addContext(id)), b('⏱ Estimativa', async () => this.setHours(id)), b('✅ Aprovar desenho', async () => this.approveDesign(id))]
    ])
  }

  private async timeline(id: string): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return
    const items = d.timeline.slice(-15)
    const body = items.length ? items.map((t) => `${fmt(t.at)} · ${escapeHtml(t.text)}`).join('\n') : 'Nada ainda.'
    await this.say(`📜 <b>${escapeHtml(d.key)}</b> · linha do tempo\n\n${body}`)
  }

  private async showText(id: string, field: 'analysis' | 'design'): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return
    const t = d[field].trim()
    const name = field === 'analysis' ? 'Análise' : 'Desenho'
    if (!t) return void (await this.say(`${name} ainda não feita. Use os botões da demanda.`))
    await this.say(`📄 <b>${escapeHtml(d.key)}</b> · ${name}\n\n${escapeHtml(t.length > MAX_MSG ? t.slice(0, MAX_MSG) + '\n…(continua no app)' : t)}`)
  }

  private startAsk(id: string): string {
    this.askAt = id
    void this.say('❓ Mande a pergunta (ex: "essa mudança afetou o relatório de vendas?"). O Claude responde sem mexer no código, na mesma conversa da aba Conversa.')
    return 'Pode perguntar.'
  }

  private async askDemand(id: string, q: string): Promise<void> {
    const cards = await this.d.demands.citedCards(id, q).catch(() => '')
    const r = this.d.demands.chat(id, q, 'claude', cards)
    if (!r.ok) return void (await this.say('⚠️ ' + escapeHtml(r.message)))
    const d = this.d.demands.get(id)
    const runId = d?.chatPending?.runId
    if (d && runId) {
      this.runs.set(runId, {
        kind: 'claude',
        title: `${d.key} · conversa`,
        projectKey: `demand:${id}`,
        lines: [],
        summary: () => {
          const last = this.d.demands.get(id)?.chat?.at(-1)
          const t = last?.role === 'ai' ? last.text : ''
          return t.length > MAX_MSG ? t.slice(0, MAX_MSG) + '\n…(continua no app)' : t
        }
      })
    }
    await this.say('🤔 Perguntei ao Claude. A resposta vem aqui e fica na aba Conversa da demanda.')
  }

  /** Acompanha a execução que a demanda acabou de começar e manda o resultado aqui */
  private track(id: string, what: string, summary?: () => string): void {
    const d = this.d.demands.get(id)
    const b = this.d.demands.busyList().find((x) => x.demandId === id)
    if (!d || !b?.runId) return
    this.runs.set(b.runId, { kind: 'claude', title: `${d.key} · ${what}`, projectKey: `demand:${id}`, lines: [], summary })
  }

  private async demandRun(id: string, what: 'analysis' | 'design' | 'review', feedback = ''): Promise<string> {
    const d = this.d.demands.get(id)
    if (!d) return 'Demanda não encontrada.'
    await this.d.demands.readyRefs(id)
    const r = what === 'review' ? await this.d.demands.review(id) : this.d.demands.analyze(id, what, feedback)
    if (!r.ok) {
      await this.say('⚠️ ' + escapeHtml(r.message))
      return 'Não deu.'
    }
    const label = what === 'analysis' ? 'análise' : what === 'design' ? 'desenho' : 'revisão'
    this.track(id, label, () => {
      const now = this.d.demands.get(id)
      const t = (what === 'review' ? now?.review?.text : what === 'analysis' ? now?.analysis : now?.design)?.trim() ?? ''
      return t ? (t.length > MAX_MSG ? t.slice(0, MAX_MSG) + '\n…(continua no app)' : t) : ''
    })
    await this.say(`⏳ ${escapeHtml(r.message)} Mando o resultado aqui quando terminar.`)
    return 'Começou.'
  }

  private async tests(id: string, scope: 'demanda' | 'todos'): Promise<string> {
    const d = this.d.demands.get(id)
    if (!d || !this.d.runTests) return 'Indisponível.'
    const r = await this.d.runTests(d.projectId, scope, id)
    if (!r.ok || !r.runId) {
      await this.say('⚠️ ' + escapeHtml(r.message))
      return 'Não deu.'
    }
    this.runs.set(r.runId, { kind: 'script', title: `Testes · ${d.key}`, projectKey: `demand:${id}`, lines: [] })
    await this.say(`🧪 ${escapeHtml(r.message)} Mando o resultado aqui.`)
    return 'Rodando.'
  }

  private async showContract(id: string): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return
    if (!d.contract?.endpoints.length) return void (await this.say('Sem contrato de API ainda. Use 📑 Montar contrato.'))
    const t = contractMarkdown(d.key, d.contract)
    await this.say(`<pre>${escapeHtml(t.length > MAX_MSG ? t.slice(0, MAX_MSG) + '\n…(continua no app)' : t)}</pre>`)
  }

  private async demandContract(id: string): Promise<string> {
    await this.d.demands.readyRefs(id)
    const r = this.d.demands.contract(id)
    if (!r.ok) {
      await this.say('⚠️ ' + escapeHtml(r.message))
      return 'Não deu.'
    }
    this.track(id, 'contrato de API', () => {
      const c = this.d.demands.get(id)?.contract
      const t = c?.endpoints.length ? contractMarkdown(this.d.demands.get(id)!.key, c) : ''
      return t.length > MAX_MSG ? t.slice(0, MAX_MSG) + '\n…(continua no app)' : t
    })
    await this.say(`⏳ ${escapeHtml(r.message)} Mando o contrato aqui quando terminar.`)
    return 'Começou.'
  }

  private async demandBranch(id: string): Promise<string> {
    const r = await this.d.demands.branch(id, {})
    await this.say(`${r.ok ? '🌿' : '⚠️'} ${escapeHtml(r.message)}`)
    return r.ok ? 'Pronto.' : 'Não deu.'
  }

  private async implementMenu(id: string, extra = ''): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return
    const warn = d.designApproved ? '' : '\n⚠️ O desenho ainda não foi aprovado.'
    const prompt =
      'Pode implementar seguindo o desenho aprovado.' +
      (extra ? `\n\nInstruções do dev para esta implementação (valem mais que o desenho onde conflitarem):\n${extra}` : '') +
      '\nAo terminar, diga o que mudou e como testar.'
    await this.say(
      `🛠 Implementar <b>${escapeHtml(d.key)}</b>${extra ? ` com as instruções:\n<i>${escapeHtml(extra.slice(0, 600))}</i>\n` : ''}: agora na conversa, ou pela fila (roda quando você estiver Ausente, na cópia separada se ligada)?${warn}`,
      [
      ...(extra
        ? []
        : [
            [
              this.btn('✍️ Com instruções ("faz assim, faz assado")', async () => {
                void (async () => {
                  await this.say('✍️ Mande as instruções (ex: "use o DataTable que já existe, sem rota nova; valide o CPF no submit").')
                  const t = (await this.ask('instruções da implementação')).trim()
                  if (t) await this.implementMenu(id, t)
                })()
                return 'Mande as instruções.'
              })
            ]
          ]),
      [
        this.btn('▶ Agora', async () => {
          await this.sendToDemand(id, prompt)
          return 'Mandei.'
        }),
        this.btn('🗂 Pela fila', async () => {
          const r = this.d.queue.add({ projectId: d.projectId, demandId: id, prompt, origin: 'telegram' })
          await this.say(`${r.ok ? '🗂' : '⚠️'} ${escapeHtml(r.message)}`)
          return r.ok ? 'Na fila.' : 'Não deu.'
        })
      ]
    ])
  }

  // ------------------------------------------------------------ mexer na demanda pelo Telegram

  /** Pede um texto e roda fn com ele (sem prender o botão) */
  private prompt(question: string, label: string, fn: (t: string) => Promise<void>): string {
    void (async () => {
      await this.say(question)
      const t = (await this.ask(label)).trim()
      if (t) await fn(t)
    })()
    return 'Mande o texto.'
  }

  private answerDoubts(id: string): string {
    const d = this.d.demands.get(id)
    if (!d) return 'Demanda não encontrada.'
    const q = openQuestions(d)
    const list = [
      ...(q.analysis.length ? ['<b>Dúvidas da análise</b>', ...q.analysis.map((x, i) => `${i + 1}. ${escapeHtml(x)}`)] : []),
      ...(q.design.length ? [...(q.analysis.length ? [''] : []), '<b>Pendências do desenho</b>', ...q.design.map((x, i) => `${q.analysis.length + i + 1}. ${escapeHtml(x)}`)] : [])
    ]
    const intro = list.length ? list.join('\n') + '\n\n' : 'Não achei dúvidas listadas na análise nem pendências no desenho. Pode responder livre mesmo.\n\n'
    return this.prompt(
      `✍️ <b>${escapeHtml(d.key)}</b>\n\n${intro}Mande as respostas (pode numerar: "1. sim, só admin  2. pode paginar de 50").`,
      'respostas do refinamento',
      async (t) => {
        const cur = this.d.demands.get(id)
        if (!cur) return
        const stamp = new Date().toLocaleDateString('pt-BR')
        const doubtsAnswers = [(cur.doubtsAnswers ?? '').trim(), `(${stamp}, pelo Telegram)\n${t}`].filter(Boolean).join('\n\n')
        this.d.demands.save({ ...cur, doubtsAnswers })
        this.d.demands.noteFor(id, 'Respostas do refinamento adicionadas pelo Telegram')
        await this.say('✅ Respostas guardadas: entram nas próximas análises, no desenho e na implementação.', [
          [
            this.btn('🔍 Refazer a análise com elas', async () => this.demandRun(id, 'analysis')),
            ...(cur.design.trim() ? [this.btn('📐 Refazer o desenho', async () => this.demandRun(id, 'design'))] : [])
          ]
        ])
      }
    )
  }

  private async adjustMenu(id: string): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return
    const go = (what: 'analysis' | 'design') =>
      this.prompt(
        `✏️ O que mudar ${what === 'analysis' ? 'na análise' : 'no desenho'} de <b>${escapeHtml(d.key)}</b>? (ex: "o filtro já existe no back", "use um modal em vez de página nova")`,
        'ajuste',
        async (t) => void (await this.demandRun(id, what, t))
      )
    const rows: Buttons = [[]]
    if (d.analysis.trim()) rows[0].push(this.btn('🔍 Na análise', async () => go('analysis')))
    if (d.design.trim()) rows[0].push(this.btn('📐 No desenho', async () => go('design')))
    if (!rows[0].length) return void (await this.say('Ainda não tem análise nem desenho para ajustar.'))
    await this.say('✏️ Ajustar o quê? A IA refaz a partir da versão atual; a anterior fica no app para comparar.', rows)
  }

  private addContext(id: string): string {
    const d = this.d.demands.get(id)
    if (!d) return 'Demanda não encontrada.'
    return this.prompt(`📝 O que anotar no contexto de <b>${escapeHtml(d.key)}</b>? Entra nas próximas análises, desenho e implementação.`, 'anotação', async (t) => {
      const cur = this.d.demands.get(id)
      if (!cur) return
      const context = [(cur.context || '').trimEnd(), `---\nPelo Telegram (${new Date().toLocaleDateString('pt-BR')}):\n${t}`].filter(Boolean).join('\n\n')
      this.d.demands.save({ ...cur, context })
      await this.say('📝 Anotado no contexto.')
    })
  }

  private setHours(id: string): string {
    const d = this.d.demands.get(id)
    if (!d) return 'Demanda não encontrada.'
    const now = d.hours ? `Hoje: ${d.hours}h.` : d.aiHours ? `A IA sugeriu ${d.aiHours}h.` : 'Sem estimativa ainda.'
    return this.prompt(`⏱ Estimativa de <b>${escapeHtml(d.key)}</b> em horas? ${now}`, 'horas', async (t) => {
      const h = Number(t.replace(',', '.').replace(/[^\d.]/g, ''))
      const cur = this.d.demands.get(id)
      if (!cur || !Number.isFinite(h) || h <= 0 || h > 2000) return void (await this.say('Não entendi o número. Use ⏱ de novo.'))
      this.d.demands.save({ ...cur, hours: h, status: cur.status === 'nova' ? 'estimada' : cur.status })
      await this.say(`⏱ ${escapeHtml(cur.key)}: ${h}h.`)
    })
  }

  private async approveDesign(id: string): Promise<string> {
    const d = this.d.demands.get(id)
    if (!d) return 'Demanda não encontrada.'
    if (!d.design.trim()) {
      await this.say('Ainda não tem desenho para aprovar.')
      return 'Sem desenho.'
    }
    this.d.demands.save({ ...d, designApproved: true, status: d.status === 'nova' || d.status === 'estimada' ? 'desenhada' : d.status })
    this.d.demands.noteFor(id, 'Desenho aprovado pelo Telegram')
    await this.say(`✅ Desenho de <b>${escapeHtml(d.key)}</b> aprovado.`, [[this.btn('🛠 Implementar', async () => void (await this.implementMenu(id)))]])
    return 'Aprovado.'
  }

  private async stageMenu(id: string): Promise<void> {
    const d = this.d.demands.get(id)
    if (!d) return
    const labels: Record<string, string> = { nova: 'Nova', estimada: 'Estimada', desenhada: 'Desenhada', dev: 'Em dev', teste: 'Em teste', beta: 'Beta', feita: 'Feita' }
    const rows = Object.entries(labels).map(([st, label]) =>
      this.btn(`${d.status === st ? '● ' : ''}${label}`, async () => {
        const cur = this.d.demands.get(id)
        if (!cur) return 'Demanda não encontrada.'
        this.d.demands.save({ ...cur, status: st as Demand['status'] })
        await this.say(`➡ <b>${escapeHtml(cur.key)}</b> agora está em <b>${label}</b>.`)
        return label
      })
    )
    await this.say(`Etapa de <b>${escapeHtml(d.key)}</b> (atual: ${labels[d.status] ?? d.status}). No app, mudar a etapa também oferece mover o card no Jira.`, [rows.slice(0, 4), rows.slice(4)])
  }

  // ------------------------------------------------------------ /nova e /estudo

  private async newDemand(args: string, study: boolean): Promise<void> {
    const ps = this.projectsList().filter((p) => p.path)
    if (!ps.length) return void (await this.say('Nenhum projeto cadastrado.'))
    const create = async (projectId: string, text: string): Promise<void> => {
      const t = text.trim()
      const isCard = !study && /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(t)
      if (!t) return void (await this.say('Nada criado: faltou o número do card ou o título.'))
      if (isCard && this.d.demands.findByKey(t)) {
        await this.say(`Já existe a demanda ${escapeHtml(t.toUpperCase())}.`)
        return this.demandMenu(this.d.demands.findByKey(t)!.id)
      }
      const draft = { id: randomBytes(8).toString('hex'), projectId, key: isCard ? t.toUpperCase() : '', title: isCard ? '' : t, noCard: !isCard } as Demand
      const list = this.d.demands.save(draft)
      const d = list.find((x) => x.id === draft.id)
      if (!d) return void (await this.say('⚠️ Não consegui criar.'))
      if (isCard) {
        const r = await this.d.demands.fetchJira(d.id)
        if (!r.ok) await this.say('ℹ️ ' + escapeHtml(r.message))
      }
      await this.say(`✅ ${d.noCard ? 'Estudo' : 'Demanda'} <b>${escapeHtml(d.key)}</b> criado${d.noCard ? '' : 'a'}.`)
      await this.demandMenu(d.id)
    }
    const pick = async (projectId: string): Promise<void> => {
      if (args.trim()) return create(projectId, args)
      const p = ps.find((x) => x.id === projectId)
      await this.say(
        study
          ? `🧪 Estudo em <b>${escapeHtml(p?.name ?? '')}</b>: mande o título (ex: "entender o fluxo de checkout").`
          : `📋 Nova demanda em <b>${escapeHtml(p?.name ?? '')}</b>: mande o número do card (ex: WEB-482), ou um título para criar como estudo.`
      )
      const text = await this.ask(study ? 'título do estudo' : 'número do card')
      await create(projectId, text)
    }
    if (ps.length === 1) return pick(ps[0].id)
    await this.say(
      study ? '🧪 Novo estudo: em qual projeto?' : '📋 Nova demanda: em qual projeto?',
      ps.map((p) => [
        this.btn(p.name, async () => {
          await pick(p.id)
          return p.name
        })
      ])
    )
  }

  // ------------------------------------------------------------ /revisarpr

  private async reviewPrCmd(args: string): Promise<void> {
    const ps = this.projectsList().filter((p) => p.path)
    if (!ps.length) return void (await this.say('Nenhum projeto cadastrado.'))
    const go = async (projectId: string, ref: string): Promise<void> => {
      const r = await this.d.demands.createPrReview(projectId, ref)
      if (!r.ok || !r.id) return void (await this.say('⚠️ ' + escapeHtml(r.message)))
      const id = r.id
      this.track(id, 'revisão', () => {
        const t = this.d.demands.get(id)?.review?.text?.trim() ?? ''
        return t.length > MAX_MSG ? t.slice(0, MAX_MSG) + '\n…(continua no app)' : t
      })
      await this.say(`🔎 ${escapeHtml(r.message)} Mando a revisão aqui quando terminar; no app dá para publicar no PR.`)
    }
    const pick = async (projectId: string): Promise<void> => {
      if (args.trim()) return go(projectId, args)
      await this.say('🔎 Mande o número do PR (ex: 123) ou o link dele.')
      await go(projectId, await this.ask('número do PR'))
    }
    // Link do GitHub: acha o projeto pelo nome do repositório no link, se der
    const repo = args.match(/github\.com\/[^/]+\/([^/]+)\/pull/)?.[1]?.toLowerCase()
    const byRepo = repo ? ps.find((p) => p.path.toLowerCase().replace(/\\/g, '/').endsWith('/' + repo)) : undefined
    if (byRepo) return pick(byRepo.id)
    if (ps.length === 1) return pick(ps[0].id)
    await this.say(
      '🔎 Revisar PR: de qual projeto?',
      ps.map((p) => [
        this.btn(p.name, async () => {
          await pick(p.id)
          return p.name
        })
      ])
    )
  }

  // ------------------------------------------------------------ /branch

  private async chooseBranchProject(): Promise<void> {
    const ps = this.projectsList().filter((p) => p.path)
    if (!ps.length) return void (await this.say('Nenhum projeto cadastrado.'))
    const names = await Promise.all(ps.map((p) => getGitBranch(p.path)))
    await this.say(
      '🌿 <b>Branches</b>\n' + ps.map((p, i) => `${escapeHtml(p.name)}: <code>${escapeHtml(names[i] ?? 'sem git')}</code>`).join('\n'),
      ps
        .filter((_, i) => names[i])
        .map((p) => [
          this.btn(`🌿 ${p.name}`, async () => {
            await this.branchMenu(p.id)
            return p.name
          })
        ])
    )
  }

  private async branchMenu(projectId: string): Promise<void> {
    const p = this.projectsList().find((x) => x.id === projectId)
    if (!p) return
    const [cur, list] = await Promise.all([getGitBranch(p.path), gitBranches(p)])
    const others = list.filter((b) => b !== cur).slice(0, 10)
    const rows: Buttons = [
      [
        this.btn('⬇ Puxar do remoto', async () => {
          const r = await gitPull(p)
          await this.say(`${r.ok ? '⬇' : '⚠️'} ${escapeHtml(p.name)}: ${escapeHtml(r.message)}`)
          return r.ok ? 'Pronto.' : 'Não deu.'
        })
      ],
      ...others.map((b) => [
        this.btn(`↪ ${b}`.slice(0, 60), async () => {
          const r = await gitCheckout(p, b)
          await this.say(`${r.ok ? '↪' : '⚠️'} ${escapeHtml(p.name)}: ${escapeHtml(r.message)}`)
          return r.ok ? b : 'Não deu.'
        })
      ])
    ]
    await this.say(`🌿 <b>${escapeHtml(p.name)}</b> está em <code>${escapeHtml(cur ?? '?')}</code>. Trocar para (mais recentes primeiro):`, rows)
  }

  handleRunEvent(e: RunEvent): void {
    const r = this.runs.get(e.runId)
    if (!r) return
    if (e.type === 'session' && r.kind === 'claude' && !r.projectKey.startsWith('demand:')) this.sessions.set(r.projectKey, e.sessionId)
    if (e.type === 'lines') {
      for (const l of e.lines) {
        if (r.kind === 'claude' ? l.kind === 'claude' : l.kind !== 'info') r.lines.push(l.text)
      }
      if (r.lines.length > 400) r.lines.splice(0, r.lines.length - 400)
    }
    if (e.type === 'error') r.lines.push('⚠️ ' + e.message)
    if (e.type !== 'exit') return
    this.runs.delete(e.runId)
    if (r.kind === 'claude' && r.summary && !e.killed && e.code === 0) {
      // Análise/desenho/revisão: espera a demanda gravar e manda o documento pronto (não o fim do log)
      const summary = r.summary
      setTimeout(() => {
        const body = summary() || tailText(r.lines) || '(sem resposta em texto)'
        void this.say(`🤖 <b>${escapeHtml(r.title)}</b> pronta\n\n${escapeHtml(body)}`)
      }, 1500)
      return
    }
    if (r.kind === 'claude') {
      const body = tailText(r.lines) || (e.killed ? '(interrompido)' : '(sem resposta em texto)')
      void this.say(`🤖 <b>${escapeHtml(r.title)}</b>${e.code === 0 || e.killed ? '' : ' · ❌ falhou'}\n\n${escapeHtml(body)}`)
      return
    }
    const ok = !e.killed && e.code === 0
    const head = `${e.killed ? '⏹' : ok ? '✅' : '❌'} <b>${escapeHtml(r.title)}</b> ${e.killed ? 'interrompido' : ok ? 'terminou' : `falhou (código ${e.code ?? '?'})`}`
    const tail = r.lines.slice(-15)
    void this.say(head + (tail.length ? `\n<pre>${escapeHtml(tailText(tail, 3000))}</pre>` : ''))
  }
}

/**
 * Roda o comando de transcrição. {{arquivo}} vira o caminho do áudio (entre aspas).
 * Usa o que o comando imprimir; se não imprimir nada, lê o .txt que ele tiver gravado na pasta (ex: whisper).
 */
export function transcribe(command: string, audio: string, dir: string, timeoutMs = 300_000): Promise<string> {
  const full = command.includes('{{arquivo}}') ? command.split('{{arquivo}}').join(`"${audio}"`) : `${command} "${audio}"`
  return new Promise((resolve, reject) => {
    const child = spawnShell(full, dir)
    let out = ''
    let err = ''
    child.stdout?.on('data', (b) => (out += b))
    child.stderr?.on('data', (b) => (err += b))
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('demorou mais de 5 minutos'))
    }, timeoutMs)
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0 && !out.trim()) return reject(new Error(err.trim().split('\n').slice(-2).join(' ') || `saiu com código ${code}`))
      let text = cleanTranscript(out)
      if (!text) {
        const txt = readdirSync(dir).find((f) => f.endsWith('.txt'))
        if (txt) text = cleanTranscript(readFileSync(join(dir, txt), 'utf8'))
      }
      resolve(text)
    })
  })
}

/** Tira marcas de tempo do whisper ("[00:00.000 --> 00:03.000]") e espaços sobrando */
export function cleanTranscript(s: string): string {
  return s
    .split('\n')
    .map((l) => l.replace(/^\s*\[[\d:.]+\s*-->\s*[\d:.]+\]\s*/, '').trim())
    .filter((l) => l && !/^(Detecting language|Detected language)/i.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}
