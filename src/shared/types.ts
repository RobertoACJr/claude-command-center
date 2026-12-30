export type PresenceStatus = 'on' | 'off'

export interface ProjectVar {
  key: string
  value: string
}

export interface Project {
  id: string
  name: string
  path: string
  /** Ligar o Claude Remote Control automaticamente no modo Ausente */
  remoteEnabled: boolean
  createdAt: number
  /** Como executar o projeto (ex: npm run dev). Vazio = projeto sem execução */
  runCommand: string
  /** Executar num terminal do sistema (continua rodando quando o Hélice fecha ou atualiza) */
  runExternal?: boolean
  /** Porta para checar se está no ar (opcional) */
  port: number | null
  /** Variáveis do projeto, usadas em ações globais como {{projeto.chave}} */
  vars: ProjectVar[]
  /** Como o Claude lida com permissões neste projeto */
  claudeMode: ClaudeMode
  /** Regras "sempre permitir" (formato do Claude Code, ex: Bash(git status:*)) */
  allowedTools: string[]
  /** Arquivos-guia do projeto, relativos à pasta (ex: docs/STYLE_GUIDE.md): as IAs leem e seguem */
  guides: string[]
  /** Comando de verificação (ex: npm run lint && npm test): roda no fim de cada tarefa da fila */
  checkCommand: string
  /** Nomes deste projeto no campo Projeto do Jira, separados por vírgula (ex: Hub de Vendas). Vazio = compara com o nome daqui */
  jiraNames?: string
  /** Botão "Rodar testes" (todos). Vazio = usa o comando de verificação */
  testCommand?: string
  /** Testes da demanda: só os ligados aos arquivos alterados ({arquivos}), ex: npx vitest related {arquivos} --run */
  testRelatedCommand?: string
  /** Tipo do projeto: libera recursos próprios (front: prints e erros do navegador; back: checagem da API) */
  kind: ProjectKind
  /** Endereço local do projeto rodando (ex: http://localhost:5173) */
  localUrl: string
  /** Front: caminhos das telas (ex: /pedidos). Back: "GET /health 200" (método, caminho, status esperado) */
  routes: string[]
  /** Front: tirar também o print em largura de celular (390px) */
  mobileShots: boolean
  /** Arquivo de memória do projeto, onde ficam os aprendizados (o Claude lê sozinho). Padrão: CLAUDE.md */
  memoryFile: string
  /**
   * Projetos ligados: executar este também executa eles (ex.: o front liga o back) e parar desliga
   * os que subiram junto. A branch da demanda também vai para eles quando existir lá.
   */
  linkedProjectIds: string[]
  /**
   * Comando para derrubar o projeto, rodado depois de parar o processo (ex.: docker compose stop).
   * Vazio = só interrompe o processo. Também vale quando o projeto está rodando fora do app.
   */
  stopCommand: string
  /** Quanto esperar o processo sair sozinho antes de forçar (segundos) */
  stopTimeoutSec: number
  /** Ao ficar Ausente, parar este projeto (se a fila não estiver usando) e religar ao voltar */
  awayStop: boolean
  /** Endereço que diz se o projeto está saudável (ex.: http://localhost:8000/up). Vazio = só a porta */
  healthUrl: string
  /** Comando do Compose (ex.: "docker compose", "docker compose -f docker/dev.yml") */
  dockerCommand: string
  /** Atalhos de comando dentro dos containers (ex.: php artisan migrate no serviço app) */
  dockerCommands: DockerCommand[]
  /** Onde fica o log da aplicação, para o botão Log e os alertas de erro */
  logSource: LogSource
  /** Avisar (sino e, no Ausente, Telegram) quando aparecer erro no log */
  logAlerts: boolean
  /** Conta das IAs que este projeto usa ('' = a conta padrão do PC) */
  accountId?: string
}

export interface DockerCommand {
  id: string
  name: string
  /** Serviço do compose onde roda */
  service: string
  command: string
}

export type LogSourceKind = 'none' | 'docker' | 'file' | 'command'

export interface LogSource {
  kind: LogSourceKind
  /** docker: serviço do compose */
  service: string
  /** file: caminho do arquivo (relativo à pasta do projeto ou absoluto) */
  path: string
  /** command: comando que fica mostrando o log */
  command: string
}

/** Um serviço do docker compose do projeto */
export interface DockerService {
  name: string
  /** running, exited, created, restarting, paused, … ou 'none' (nunca criado) */
  state: string
  /** Texto do docker (ex.: "Up 3 minutes (healthy)") */
  status: string
  container: string
  ports: string
  cpu?: string
  mem?: string
}

export interface DockerStatus {
  /** Tem arquivo do compose (ou o comando do compose respondeu) */
  compose: boolean
  ok: boolean
  message?: string
  services: DockerService[]
}

/** Perfil de trabalho: um clique sobe vários projetos */
/**
 * Conta das IAs (ex: Empresa, Pessoal). Cada conta tem a própria pasta de login do Claude
 * (CLAUDE_CONFIG_DIR) e, se quiser, do Codex (CODEX_HOME). '' = a pasta padrão.
 */
export interface AccountProfile {
  id: string
  name: string
  /** Pasta de login do Claude (ex: ~/.claude-pessoal); '' = a padrão (~/.claude) */
  claudeDir: string
  /** Pasta de login do Codex (ex: ~/.codex-pessoal); '' = a padrão */
  codexDir: string
}

export interface WorkProfile {
  id: string
  name: string
  projectIds: string[]
  /** Subir também os projetos ligados a cada um */
  withLinked: boolean
}

/** Quem está usando uma porta */
export interface PortOwner {
  pid: number
  name: string
}

export type ProjectKind = 'front' | 'back' | 'fullstack' | 'outro'

// ---------------------------------------------------------------- Telas e checagem da API

export interface ShotItem {
  route: string
  /** Largura usada (1280 = desktop, 390 = celular) */
  width: number
  /** Arquivo PNG (front) */
  file?: string
  /** Miniatura leve (JPEG ~480px) para as listas */
  thumb?: string
  /** Erros no console e requisições que falharam (front) */
  errors: string[]
  /** Back: status recebido e esperado */
  status?: number | null
  expected?: number
  ms?: number
  ok: boolean
}

/** Um conjunto de prints (front) e/ou checagens da API (back) */
export interface ShotSet {
  id: string
  at: number
  label: string
  projectId: string
  demandId?: string
  taskId?: string
  kind: 'telas' | 'api'
  items: ShotItem[]
  /** Por que não rodou (ex: projeto fora do ar) */
  error?: string
  /** Espaço em disco ocupado pelas imagens */
  bytes?: number
}

// ---------------------------------------------------------------- Comentários do PR

export interface PrComment {
  id: string
  author: string
  body: string
  /** Comentário numa linha do código */
  path?: string
  line?: number | null
  at: string
  url?: string
  kind: 'geral' | 'revisao' | 'linha'
}

/**
 * ask      = pergunta no app (e no Telegram, se Ausente) o que não estiver liberado
 * edits    = pode editar arquivos sem perguntar; comandos ainda perguntam
 * readonly = nada que precise de permissão (bloqueia sem perguntar)
 */
/** ask = pergunta · edits = edita sem perguntar · all = não pergunta nada · readonly = só leitura */
export type ClaudeMode = 'ask' | 'edits' | 'all' | 'readonly'

export interface ClaudePerms {
  claudeMode: ClaudeMode
  allowedTools: string[]
}

/** run = permite tudo até esta execução do Claude terminar */
/** demand = tudo nesta demanda (até desligar); all = tudo em qualquer demanda por 2h */
export type ApprovalDecision = 'allow' | 'deny' | 'always' | 'run' | 'demand' | 'all'

/** Pedido de permissão do Claude esperando você */
export interface ApprovalRequest {
  id: string
  runId: string
  projectId: string
  /** Nome do projeto ou "Global" */
  scopeName: string
  toolName: string
  /** Resumo legível (ex: o comando do Bash, o arquivo do Edit) */
  summary: string
  /** Entrada completa da ferramenta, para conferir */
  detail: string
  /** Regra que "Sempre permitir" vai gravar */
  rule: string
  createdAt: number
  /** Demanda da execução (para "tudo nesta demanda") */
  demandId?: string
  /** Pedido arriscado (push, apagar, reset): pergunta mesmo com "aprovar tudo" ligado */
  risky?: boolean
}

export type ScriptType = 'terminal' | 'claude' | 'gemini' | 'codex'

/** IAs que o app sabe chamar */
export type AiProvider = 'claude' | 'gemini'

export type ScriptTarget =
  /** Script do projeto: aparece dentro do card do projeto */
  | { kind: 'project'; projectId: string }
  /** Ação global: pergunta o projeto na hora de rodar e usa as variáveis dele */
  | { kind: 'ask' }
  | { kind: 'custom'; path: string }
  | { kind: 'global' }

export interface Script {
  id: string
  name: string
  type: ScriptType
  target: ScriptTarget
  content: string
  createdAt: number
  /** Ícone escolhido (nome da lista do app); vazio = o do tipo */
  icon?: string
  /** Favorito: aparece como botão só com o ícone com a lista recolhida */
  favorite?: boolean
}

export type ConsoleMode = 'terminal' | 'claude' | 'gemini' | 'codex'

/** IAs que o Hélice pode usar */
export type AiId = 'claude' | 'gemini' | 'codex'

export interface UiState {
  consoleExpanded: boolean
  consoleMode: ConsoleMode
  /**
   * Quais IAs aparecem nos seletores (console, scripts, demandas, revisão, Vigia).
   * É deste PC (não sincroniza): cada computador tem as suas instaladas.
   */
  ais: Record<AiId, boolean>
  /** Terminais guardam só as últimas linhas de cada aba (deste PC) */
  shortHistory: boolean
  /** Versão do padrão do histórico curto (2 = curto por padrão) */
  histV?: number
}

export interface GeneralPrefs {
  /** Fechar a janela só esconde (app continua na bandeja) */
  closeToTray: boolean
  /** Abrir junto com o sistema */
  openAtLogin: boolean
  /** Já mostrou o aviso "continuo rodando na bandeja" */
  trayHintShown: boolean
  /** Ao ficar Ausente, desligar os monitores (o PC continua ligado) */
  displaysOffOnAway?: boolean
  /** Aprovar tudo (qualquer demanda) até esta hora; 0 = desligado */
  approveAllUntil?: number
  /** A jornada segue a branch: troca de branch troca a demanda contada, e volta a contar depois de pausar por inatividade */
  worklogFollowBranch?: boolean
  /** Modo "Por perto": alarme na saída de áudio escolhida, repetindo até você resolver */
  nearby: NearbyConfig
  /** Bloquear a tela antes de desligar os monitores */
  lockOnDisplaysOff?: boolean
  /** Posição e tamanho da janela flutuante */
  miniBounds?: { x: number; y: number; width: number; height: number }
  /** Notificação do sistema (canto da tela) além do sino do app */
  desktopNotifications: boolean
  /** Avisar quando um script terminar */
  notifyScriptDone: boolean
  /** Jornadas: pausar o cronômetro depois de tantos minutos sem mexer no PC (0 = nunca) */
  idlePauseMin: number
  /** Editor do botão "Abrir no editor" ('' = o primeiro encontrado; 'custom' = comando próprio) */
  editor: string
  /** Comando próprio do editor: {pasta}, {arquivo} e {linha} */
  editorCommand: string
  /** O que avisa onde (cada tipo de aviso: notificação do sistema e Telegram) */
  notify: Record<NotificationKind, NotifyPref>
  /** Demanda aberta sem nada novo na linha do tempo há tantos dias aparece como parada (0 = não avisar) */
  staleDays: number
}

/** Onde um tipo de aviso aparece (o sino do app sempre recebe) */
export interface NotifyPref {
  /** Notificação do sistema (com a janela fora de foco) */
  desktop: boolean
  /** Telegram: nunca, só quando Ausente, ou sempre */
  telegram: 'nunca' | 'ausente' | 'sempre'
}

/** Editor encontrado (ou não) neste PC */
export interface EditorInfo {
  id: string
  label: string
  found: boolean
}

/** Card do Jira atribuído a você, sem demanda ainda */
export interface JiraSuggestion {
  key: string
  summary: string
  status: string
  /** Projeto provável (pelo campo Projeto do card ou pelas demandas com o mesmo prefixo; '' = escolher) */
  projectId: string
  /** Valor do campo Projeto no Jira (ex: "Hub de Vendas") */
  jiraProject?: string
  /** Como o projeto foi escolhido */
  via?: 'campo' | 'prefixo' | 'unico'
}

/** Arquivo alterado (tela de mudanças) */
export interface DiffFile {
  path: string
  oldPath?: string
  /** M alterado · A novo · D apagado · R renomeado · ? novo sem git add */
  status: 'M' | 'A' | 'D' | 'R' | '?'
  add: number | null
  del: number | null
  binary: boolean
}

export interface DiffSummary {
  ok: boolean
  message?: string
  /** local = pasta × último commit · base = pasta × onde a branch saiu da principal · commit = um commit do histórico */
  mode: 'local' | 'base' | 'commit'
  ref: string
  /** Modo commit: o próprio commit (o diff é ref → to) */
  to?: string
  refLabel: string
  branch: string | null
  files: DiffFile[]
}

/** Um commit do histórico (tela de mudanças → Histórico) */
export interface GitLogEntry {
  hash: string
  short: string
  author: string
  /** "há 2 horas" */
  when: string
  at: number
  subject: string
  /** Já está no remoto (false = só no seu PC, falta push) */
  pushed: boolean
  merge: boolean
}

export interface DiffText {
  text: string
  binary: boolean
  truncated: boolean
  error?: string
}

export type NotificationKind = 'pedido' | 'permissao' | 'projeto' | 'script' | 'atualizacao' | 'vigia' | 'remote' | 'demanda' | 'fila' | 'custos' | 'sistema'

/** Para onde o clique na notificação leva */
export type NotificationTarget = 'alerts' | 'terminals' | 'settings' | 'queue' | 'costs' | `tab:${string}` | `demand:${string}`

export interface AppNotification {
  id: string
  at: number
  kind: NotificationKind
  title: string
  body: string
  target?: NotificationTarget
  read: boolean
}

// ---------- Fase 3: integrações, Telegram, Vigia ----------

export type IntegrationId = 'github' | 'jira' | 'gchat'

/** Resultado do teste de uma integração: uma linha por coisa verificada */
export interface IntegrationCheck {
  /** ok = funcionando · warn = opcional/atenção · fail = não funciona · off = não configurado */
  lines: Array<{ state: 'ok' | 'warn' | 'fail' | 'off'; label: string; detail: string }>
  at: number
}

/** Nomes com prefixo ccc- para nunca sobrescrever MCPs que você já tenha */
export const MCP_NAMES: Record<IntegrationId, string> = {
  github: 'ccc-github',
  jira: 'ccc-jira',
  gchat: 'ccc-gchat'
}

/** Chaves do cofre de segredos (valores nunca voltam para a interface) */
export type SecretKey = 'github.pat' | 'jira.token' | 'gchat.clientSecret' | 'gchat.customJson' | 'telegram.token' | 'openai.key'

export interface IntegrationsConfig {
  github: { enabled: boolean; readOnly: boolean }
  jira: {
    enabled: boolean
    url: string
    email: string
    /** Campo do card que diz o projeto (ex: "Projeto"); usado para pôr a sugestão no projeto certo. '' = não usar */
    projectField: string
  }
  gchat: {
    enabled: boolean
    mode: 'official' | 'custom'
    clientId: string
    callbackPort: number
    /** Só modo custom: ferramentas de LEITURA que o Vigia pode usar (ex: list_messages) */
    readTools: string
    /** Só modo custom: a ferramenta que ENVIA mensagem (usada só para as respostas cadastradas) */
    sendTool: string
  }
  lastApplied: Partial<Record<IntegrationId, { ok: boolean; at: number; message: string }>>
}

export interface TelegramConfig {
  chatId: string
  /** Botões (Aprovar/Descartar/Rodar) e comandos (/status, /ausente…) no Telegram */
  interactive: boolean
  /** Comando que transcreve áudio para texto ({{arquivo}} = caminho do áudio). Vazio = áudio desligado */
  transcribeCommand: string
  /** No modo Ausente, manda também os avisos do sino (projeto caiu, script terminou, Vigia, atualização) */
  forwardNotifications: boolean
  /** Manda o relatório da semana (horas por demanda) toda sexta às 17h */
  weeklyReport: boolean
  /** Resumo do fim do dia (o que andou, o que está parado, o que espera você) nesse horário 'HH:MM' ('' = desligado) */
  dayEndAt: string
  /** Ligação de voz pelo Telegram (CallMeBot, serviço externo e não oficial) */
  call: CallConfig
}

/** Ligação pelo Telegram via CallMeBot: o robô liga e lê um texto curto */
export interface CallConfig {
  enabled: boolean
  /** Seu @usuario do Telegram (ou o número com +55…) */
  user: string
  /** Voz (ex: pt-BR-Standard-A) */
  lang: string
  /** Ligar quando o pedido vier marcado como urgente */
  onUrgent: boolean
  /** Ligar quando escrever uma pessoa/espaço importante (Vigia) */
  onImportant: boolean
  /** Só ligar quando você estiver Ausente */
  onlyAway: boolean
}

export interface WatcherConfig {
  /** Toggle "Monitorar Google Chat" do header */
  enabled: boolean
  /** Liga sozinho quando o status vai para OFF */
  autoWhenOff: boolean
  intervalMin: number
  /** Espaços/pessoas para focar (texto livre que vai no prompt) */
  focus: string
  /** Modelo para o ciclo (vazio = padrão do provedor) */
  model: string
  /** Qual IA lê o Google Chat (Gemini poupa os tokens do Claude) */
  provider: AiProvider
  lastCheckAt: number | null
  /** IDs de mensagens já alertadas (dedupe) */
  seen: string[]
  /** Também procurar perguntas e menções a você (além de pedidos de deploy) */
  questions: boolean
  /** Como te chamam no chat (nome, apelido, @), para achar as menções */
  myName: string
  /** Pessoas ou espaços importantes, separados por vírgula: sempre avisam (e podem ligar) */
  important: string
  /** Ferramentas de LEITURA a mais do MCP do Chat que você liberou (nomes que o servidor usa) */
  extraReadTools: string[]
  /** E-mails das pessoas cujas DMs o Vigia sempre confere (quem costuma te pedir coisas) */
  dmPeople: string[]
  /** Você desligou o Vigia durante este Ausente: não religa sozinho até você voltar */
  awayOff?: boolean
  /** Atalhos do jeito que o time fala (ex: "beta hub" = projeto hubvendas-web, ambiente beta) */
  shortcuts: WatcherShortcut[]
  /** Nome da branch quando o pedido só cita o card ('{{card}}' = o próprio código; vazio = não deduz) */
  cardBranch: string
}

export interface WatcherShortcut {
  id: string
  /** Como falam no chat (ex: "beta hub") */
  phrase: string
  /** Projeto cadastrado ('' = não muda) */
  projectId: string
  /** Ambiente que isso significa (ex: "beta"; '' = não muda) */
  environment: string
}

export type AlertStatus = 'pending' | 'approved' | 'dismissed'

export type Urgency = 'baixa' | 'normal' | 'alta'

export interface DeployAlert {
  id: string
  /** Quando foi aprovado/descartado (a barra continua aberta um tempo para responder no chat) */
  resolvedAt?: number
  /** deploy = pedido de deploy/ambiente · pergunta = pergunta ou menção a você */
  kind?: 'deploy' | 'pergunta'
  /** Rascunho de resposta que a IA escreveu (perguntas); só sai com a sua aprovação */
  draft?: string
  /** Quem escreveu (ou o espaço) está na sua lista de importantes */
  important?: boolean
  /** O que ficou faltando no pedido (ex: "ambiente não informado") */
  missing: string[]
  urgency: Urgency
  /** Projeto/repo citado na mensagem, como a IA entendeu */
  projectHint: string
  /** Projeto cadastrado que o app associou (vazio = nenhum) */
  /** Projetos a mais do mesmo pedido ("front e back": os vinculados ao projeto) */
  alsoProjectIds?: string[]
  projectId: string
  /** IDs para responder na conversa certa */
  spaceId: string
  threadId: string
  /** Regra de automação que casou com o pedido */
  ruleId: string
  telegramMessageId: number | null
  /** Histórico curto do que aconteceu com o pedido */
  history: string[]
  createdAt: number
  messageId: string
  requester: string
  card: string
  branch: string
  environment: string
  summary: string
  space: string
  link: string
  messageTime: string
  status: AlertStatus
  telegram: 'sent' | 'failed' | 'off'
}

/** Resposta pronta para mandar no Google Chat. Variáveis: {{solicitante}} {{card}} {{branch}} {{ambiente}} {{projeto}} */
export interface ReplyTemplate {
  id: string
  name: string
  text: string
  /** Enviar sozinha assim que o pedido é detectado (ex: "Recebido!") */
  autoOnDetect: boolean
}

/**
 * suggest  = só sugere o script no card do pedido
 * telegram = Telegram ganha o botão "Aprovar e rodar"
 * auto     = roda sozinho ao detectar (nunca em produção)
 */
export type RuleMode = 'suggest' | 'telegram' | 'auto'

export interface AutomationRule {
  id: string
  name: string
  enabled: boolean
  /** Ambientes separados por vírgula; * = qualquer (exceto produção no modo auto) */
  environments: string
  /** Projeto específico ('' = qualquer) */
  projectId: string
  scriptId: string
  mode: RuleMode
  /** Resposta enviada no chat quando o pedido é aprovado ('' = nenhuma) */
  replyOnApproveId: string
}

/** Ditado: falar em vez de digitar em qualquer campo de texto */
export interface DictationConfig {
  enabled: boolean
  /** local = um comando no seu PC (whisper.cpp, whisper do Python); openai = API da OpenAI (manda o áudio para fora) */
  engine: 'local' | 'openai'
  /** Comando local; {arquivo} = o áudio (.wav 16 kHz), {pasta} = pasta temporária */
  command: string
  /** Idioma (ex: pt) */
  language: string
}

export interface AiConfig {
  /** Comando do Gemini CLI (ex: gemini, ou um caminho completo) */
  geminiCommand: string
  /** Comando do Codex CLI / ChatGPT (ex: codex) */
  codexCommand: string
  /** Modelo do Claude nas tarefas normais ('' = o padrão do Claude Code) */
  claudeModel: ClaudeModel
  /** Esforço do Claude nas tarefas normais ('' = o padrão) */
  claudeEffort: ClaudeEffort
  /** Economia automática: tarefas leves (análise, revisão, fases leves) usam o modelo/esforço abaixo */
  economy: boolean
  lightModel: ClaudeModel
  lightEffort: ClaudeEffort
  /** Até quantos % da janela de 5h a fila e as fases podem usar (100 = até o limite) */
  sessionCapPct: number
  /** Avisar quando a janela de 5h passar desta porcentagem (0 = nunca) */
  paceWarnPct: number
  /** Linha de status do Claude ligada pelo Hélice (lê os limites também das sessões interativas) */
  statusLine: boolean
  /** Ditado (microfone nos campos de texto) */
  dictation: DictationConfig
  /** Modelo/esforço por ação (vazio = segue o geral/economia) */
  actionModels: Partial<Record<AiAction, ActionModel>>
}

/** Ações do app que chamam o Claude, cada uma pode ter o seu modelo */
export type AiAction = 'analysis' | 'design' | 'plan' | 'implement' | 'chat' | 'review' | 'contract' | 'browsertest' | 'watcher' | 'reply' | 'commit' | 'console'
export interface ActionModel {
  model: ClaudeModel
  effort: ClaudeEffort
}
export const AI_ACTIONS: Array<[AiAction, string]> = [
  ['analysis', 'Análise e estimativa'],
  ['design', 'Desenho'],
  ['plan', 'Plano por fases'],
  ['implement', 'Implementação (demanda e fila)'],
  ['chat', 'Conversa da demanda'],
  ['review', 'Revisão de código'],
  ['contract', 'Contrato de API'],
  ['browsertest', 'Teste no navegador'],
  ['watcher', 'Vigia (ler o Google Chat)'],
  ['reply', 'Responder no chat'],
  ['commit', 'Mensagem de commit'],
  ['console', 'Console, Telegram e scripts']
]

export type ClaudeModel = '' | 'opus' | 'sonnet' | 'haiku' | 'fable'
export type ClaudeEffort = '' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
/** Peso da tarefa: leve pode usar o modelo/esforço econômico */
export type TaskTier = 'light' | 'heavy'

/** Conta logada numa ferramenta (nunca traz token) */
export interface AccountInfo {
  service: 'claude' | 'codex' | 'gemini'
  /** Conta do app ('' = padrão do PC) */
  accountId?: string
  /** E-mail (ou "Chave de API"); null = sem login */
  who: string | null
  name?: string
  org?: string
  plan?: string
  note?: string
  /** Arquivo de onde veio */
  source: string
}

/** Contas que um projeto usa */
export interface ProjectAccounts {
  git: {
    name: string | null
    email: string | null
    /** De onde vem o e-mail: só deste projeto, global (do seu usuário) ou do sistema */
    scope: 'projeto' | 'global' | 'sistema' | null
    /** host/dono/repo do origin */
    remote: string | null
    ssh: boolean
  }
  /** Conta do Claude usada nas execuções deste projeto */
  claude: AccountInfo
}

/** feature = funcionalidade nova · melhoria = evolução do que já existe · bug · refatoracao = muda o código sem mudar o comportamento · tarefa = técnica (dependências, configuração, infra) */
export type DemandType = 'feature' | 'melhoria' | 'bug' | 'hotfix' | 'refatoracao' | 'tarefa' | 'investigacao' | 'suporte' | 'documentacao' | 'testes'

/** Uma janela de uso do Claude (5h ou semana) */
export interface LimitWindow {
  /** Quanto já usou, 0–100 (null = o Claude não informou) */
  pct: number | null
  /** Quando a janela reseta (ms) */
  resetsAt: number | null
  /** ok | aviso (perto do limite) | bloqueado (estourou) */
  status: 'ok' | 'aviso' | 'bloqueado'
  updatedAt: number
}

export interface LimitsState {
  fiveHour: LimitWindow | null
  sevenDay: LimitWindow | null
  /** Até quando a fila e as fases esperam (limite estourado ou acima do teto); null = livre */
  blockedUntil: number | null
  /** Teto da janela de 5h configurado */
  capPct: number
  /** Linha de status ligada */
  statusLine: boolean
  /** Cada conta do app com dados ('' = a padrão do PC) */
  accounts: Array<{ id: string; fiveHour: LimitWindow | null; sevenDay: LimitWindow | null; blockedUntil: number | null }>
}

export type PlanPhaseStatus = 'pendente' | 'agendada' | 'aguardando' | 'rodando' | 'feita' | 'falhou'

/** Uma fase do plano de execução de uma demanda */
export interface PlanPhase {
  id: string
  title: string
  /** O que o Claude deve fazer nesta fase */
  prompt: string
  tier: TaskTier
  /** Custo estimado em % da janela de 5h */
  estPct: number
  status: PlanPhaseStatus
  /** Quando deve começar (agenda) */
  scheduledAt?: number
  queueTaskId?: string
  summary?: string
  error?: string
  /** Uso da janela de 5h quando a fase começou (para medir o custo real) */
  startPct?: number
  startResetsAt?: number | null
  /** Quanto a fase gastou de verdade (% da janela), medido pelo limite */
  realPct?: number
  /** Rodada do planejamento (1 = o primeiro; replanejar acrescenta a 2, 3…) */
  round?: number
}

/** Plano por fases: a demanda é executada aos poucos, respeitando o limite do Claude */
export interface DemandPlan {
  phases: PlanPhase[]
  /** auto = a próxima fase entra sozinha; manual = espera você liberar */
  mode: 'auto' | 'manual'
  /** Plano em execução */
  running: boolean
  createdAt: number
  /** Versão antes do último replanejamento (para desfazer) */
  prev?: Omit<DemandPlan, 'prev'> | null
}

/** Quando cada fase deve começar (simulação das janelas de 5h) */
export interface PlanSlot {
  id: string
  at: number
  /** 0 = janela atual, 1 = depois do próximo reset… */
  window: number
  /** % da janela usada depois desta fase */
  usedAfter: number
}

export interface AppConfig {
  version: 1
  status: PresenceStatus
  /** Desde quando está no status atual */
  statusSince: number
  /** Modo "Por perto" (Online, mas longe da tela): desde quando; 0 = desligado */
  nearbySince: number
  general: GeneralPrefs
  projects: Project[]
  scripts: Script[]
  ui: UiState
  integrations: IntegrationsConfig
  telegram: TelegramConfig
  watcher: WatcherConfig
  alerts: DeployAlert[]
  ai: AiConfig
  /** Permissões do Claude fora de um projeto (console em Global, ações sem projeto) */
  claudeGlobal: ClaudePerms
  replies: ReplyTemplate[]
  rules: AutomationRule[]
  /** Perfis de trabalho (ex.: "Bom dia" sobe back e front) */
  profiles: WorkProfile[]
  /** Contas das IAs (a padrão do PC não entra na lista) */
  accounts: AccountProfile[]
  queue: QueueConfig
  costs: CostsConfig
  sync: SyncConfig
}

export interface SyncConfig {
  enabled: boolean
  /** Repositório git privado (ex: git@github.com:voce/helice-sync.git) */
  repoUrl: string
}

export interface SyncStatus extends SyncConfig {
  running: boolean
  lastAt: number | null
  lastResult: string
  ok: boolean
  /** Nome deste PC no repositório (as pastas dos projetos ficam por PC) */
  machine: string
}

export interface QueueConfig {
  /** Só começa tarefas quando você está Ausente (padrão). Desligado: roda assim que entra na fila */
  onlyAway: boolean
  /** Fila pausada à mão */
  paused: boolean
  /** Tarefas de demanda rodam numa cópia separada do projeto (git worktree), sem mexer na sua pasta */
  useWorktree: boolean
}

export interface CostsConfig {
  /** Limite diário em US$ (0 = sem limite). Passou: pausa fila, Vigia e regras automáticas até o dia seguinte */
  dailyLimitUsd: number
}

/** Token guardado sem proteção na configuração de MCP do Claude Code */
export interface PlainToken {
  server: string
  /** user = ~/.claude.json do seu usuário; local = ~/.claude.json só para uma pasta; project = .mcp.json do projeto */
  scope: 'user' | 'local' | 'project'
  projectPath?: string
  file: string
  /** Onde está o segredo (nomes, nunca os valores) */
  fields: string[]
}

export interface SecretsStatus {
  set: SecretKey[]
  /** false = o SO não oferece cofre (ex: Linux sem keyring): tokens ficam só ofuscados */
  encrypted: boolean
}

export interface SettingsPatch {
  general?: Partial<Omit<GeneralPrefs, 'trayHintShown'>>
  integrations?: Partial<Omit<IntegrationsConfig, 'lastApplied'>>
  telegram?: Partial<Omit<TelegramConfig, 'call'>> & { call?: Partial<CallConfig> }
  watcher?: Partial<Omit<WatcherConfig, 'seen' | 'lastCheckAt'>>
  ai?: Partial<AiConfig>
  claudeGlobal?: Partial<ClaudePerms>
  replies?: ReplyTemplate[]
  rules?: AutomationRule[]
  profiles?: WorkProfile[]
  accounts?: AccountProfile[]
  queue?: Partial<QueueConfig>
  costs?: Partial<CostsConfig>
  sync?: Partial<SyncConfig>
  /** string = grava, null = apaga, ausente = mantém */
  secrets?: Partial<Record<SecretKey, string | null>>
}

export interface OpResult {
  ok: boolean
  message: string
  data?: Record<string, string>
}

export type WatcherPhase = 'off' | 'idle' | 'checking' | 'blocked'

export interface WatcherState {
  phase: WatcherPhase
  /** Por que está ligado/desligado/bloqueado */
  reason: string
  nextAt: number | null
  lastResult: string | null
}

/** Uma mensagem que o Vigia leu num ciclo e o que fez com ela */
export interface WatcherScanItem {
  space: string
  from: string
  time: string
  text: string
  /** pedido / pergunta / ignorada: … */
  verdict: string
}

/** O que o Vigia leu em cada verificação (as últimas ficam guardadas neste PC) */
export interface WatcherCycle {
  at: number
  /** Desde quando ele procurou */
  since: number
  ok: boolean
  error?: string
  found: number
  scanned: WatcherScanItem[]
  /** Ferramentas que a IA tentou usar e foram bloqueadas (ex: nome de ferramenta de leitura que o app não conhecia) */
  denied?: string[]
  /** O que a IA disse que conseguiu ou não ler */
  notes?: string
}

export interface AppLog {
  kind: 'info' | 'error' | 'success' | 'tool'
  text: string
}

// ---------- Fase 2: execução ----------

export interface UpdateState {
  /** available = tem versão nova e ainda não baixou (no .deb o download não começa sozinho) */
  phase: 'idle' | 'disabled' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'
  current: string
  version?: string
  percent?: number
  message?: string
  checkedAt?: number
  /** Como o app foi instalado (no .deb dá para atualizar pelo terminal, mais rápido) */
  kind?: 'appimage' | 'deb' | 'windows' | 'mac' | 'other'
  /** Velocidade do download (bytes/s), tamanho e quanto já baixou */
  speed?: number
  total?: number
  transferred?: number
}

export interface ToolCheck {
  id: 'claude' | 'git' | 'gh' | 'gemini' | 'codex' | 'uv' | 'google-chat-mcp'
  installed: boolean
  /** Versão / observação */
  detail: string
  /** undefined = não dá para saber */
  loggedIn?: boolean
}

/** Comandos que o app pode abrir num terminal do sistema (lista fechada) */
export type TerminalPreset = 'remote-control' | 'claude' | 'gemini' | 'codex' | 'gchat-login' | 'gh-login'

/** Cada aba do painel de Terminais */
export type TabKey = string // 'console' | 'claude' | 'system' | `script:${id}` | `project:${id}`

export interface RunRequest {
  kind: ScriptType
  /** Aba onde a saída aparece */
  tab: TabKey
  /** Título da aba */
  title: string
  /** Texto do script/comando, ainda com {{variaveis}} */
  content: string
  /** Valores das {{variaveis}}. Ausente = texto literal (console), sem substituição */
  variables?: Record<string, string>
  cwd: string
  label?: string
  /** Só para kind=claude: retoma uma sessão anterior (conversa contínua no console) */
  resumeSessionId?: string
  /** Terminal com stdin aberto (dá para digitar para o processo) */
  interactive?: boolean
  /** Projeto da execução (para as permissões do Claude); vazio = Global */
  projectId?: string
  /** Quem disparou (vai para o histórico). Padrão: app */
  origin?: RunOrigin
  /** Claude sem ferramentas de escrita (análise) */
  readOnly?: boolean
  /** Pastas extras que o Claude pode ler (ex: projeto da API) */
  addDirs?: string[]
  /** Peso da tarefa (economia automática). Padrão: leve se readOnly, senão normal */
  tier?: TaskTier
  /** Que ação é (para o modelo por ação). Ausente = console */
  action?: AiAction
  /** Servidores MCP a mais só desta execução (arquivos de config) */
  mcpConfigs?: string[]
  /** Ferramentas liberadas a mais no só leitura (ex: o navegador do teste) */
  extraAllowedTools?: string[]
}

/** Estado do git de um projeto (card) */
export interface GitInfo {
  branch: string | null
  /** Remoto que a branch acompanha (ex: origin/WEB-482); null = nunca deu push */
  upstream: string | null
  ahead: number
  behind: number
  /** Arquivos alterados/novos sem commit */
  changed: number
  conflicts: number
  lastCommit: { hash: string; subject: string; when: string } | null
  /** Branch principal (variável branch_principal ou a do remoto) */
  base: string
}

// ---------------------------------------------------------------- Demandas

/** Etapas de uma demanda (card do Jira) */
export type DemandStatus = 'nova' | 'estimada' | 'desenhada' | 'dev' | 'revisao' | 'teste' | 'beta' | 'feita'

/** Por que a demanda está esperando (fica como selo, sem mudar a etapa) */
export type DemandWaitReason = 'fila' | 'resposta' | 'review' | 'deploy' | 'dependencia' | 'bloqueada'

/** IA que estima e desenha (a implementação é sempre com o Claude) */
export type DemandAi = 'claude' | 'codex' | 'gemini'

export interface DemandDoc {
  id: string
  name: string
  file: string
  size: number
  at: number
}

export interface DevLogEntry {
  role: 'user' | 'ai'
  text: string
  at: number
  /** Ações do Claude nessa resposta (Edit: src/x.ts, Bash: npm test…) */
  tools?: string[]
  failed?: boolean
  /** De onde veio a mensagem (app, Telegram, fila, conversa…) */
  origin?: string
  /** Imagens anexadas à mensagem (prints) */
  images?: string[]
}

export interface ChatMsg {
  role: 'user' | 'ai'
  /** Quem respondeu (ou para quem foi a pergunta) */
  ai: DemandAi
  text: string
  at: number
  /** Resposta que não veio (interrompida ou erro) */
  failed?: boolean
}

export interface DemandJira {
  summary: string
  status: string
  type: string
  priority: string
  description: string
  comments: Array<{ author: string; at: string; body: string }>
  attachments: string[]
  url: string
  fetchedAt: number
  /** Cards ligados: pai/épico, subtarefas, filhos e vínculos ("bloqueia", "relacionado a"…) */
  related?: JiraRelated[]
  /** Cards relacionados que você mandou o Claude resolver (ex: bugs dos testes abertos como filhos) */
  fixes?: Array<{ key: string; at: number; via: 'agora' | 'fila' }>
  /** Quando não vieram filhos: o que o Jira respondeu na busca (para entender o porquê) */
  kidsNote?: string
}

export interface JiraRelated {
  key: string
  /** Como se liga a este card (ex: "pai", "subtarefa", "filho do épico", "bloqueia", "é bloqueado por") */
  rel: string
  summary: string
  status: string
  type: string
  /** Começo da descrição */
  description: string
  url: string
}

export interface Demand {
  id: string
  projectId: string
  /** Número do card (ex: WEB-482); também é o nome da branch */
  key: string
  title: string
  status: DemandStatus
  jira: DemandJira | null
  /** Texto do chat, anotações, o que mais ajudar */
  context: string
  /** Transcrição da call de apresentação (colada) */
  transcript: string
  /** Outros projetos que a IA pode LER para conferir (ex: a API) */
  refProjectIds: string[]
  ai: DemandAi
  /** Análise da IA: entendimento, o que muda, dúvidas, riscos, estimativa */
  analysis: string
  /** Sugestão da IA em horas */
  aiHours: number | null
  /** Sua estimativa em horas */
  hours: number | null
  /** Desenho do que vai ser implementado (editável) */
  design: string
  designApproved: boolean
  /** Conversa do Claude desta demanda */
  sessionId: string | null
  /** Resumo da sessão de implementação compactada: entra no começo da próxima sessão */
  devSummary?: { text: string; at: number; turns: number } | null
  /** Resumo da Conversa compactada (até a mensagem `upto`); as sessões dos agentes recomeçam dele */
  chatSummary?: { text: string; at: number; upto: number } | null
  /** Última revisão com IA (rascunho até publicar) */
  review: DemandReview | null
  reviewAi: ReviewAi
  /** Conversa do Claude na cópia da fila (outra pasta = outra conversa) */
  queueSessionId: string | null
  /** PR aberto pelo app */
  prUrl: string | null
  /** Quando a etapa mudou (para estimado × real) */
  statusLog: Array<{ at: number; status: DemandStatus }>
  /** Tipo (muda o que a IA procura na análise, no desenho e na implementação) */
  type: DemandType
  /** Mensagem das dúvidas para o refinamento, do jeito que você editou */
  doubtsText?: string
  /** O que o time respondeu às dúvidas (entra na próxima análise e no desenho) */
  doubtsAnswers?: string
  /** Checklist do "Como testar" (sai do desenho; você marca o que já testou; vai para o PR) */
  testChecklist?: Array<{ text: string; done: boolean }>
  /** Conversa pode alterar arquivos (só o Claude; cada mudança passa pela sua aprovação como na implementação) */
  chatCanEdit?: boolean
  /** Erros, inconsistências e melhorias achados nos testes (corrigidos na branch da demanda) */
  findings?: DemandFinding[]
  /** Prioridade (padrão normal); "baixa" = deixar para depois */
  priority?: DemandPriority
  /** Ordem que você arrastou no quadro (menor primeiro) */
  rank?: number
  /** Pausada: não está sendo feita agora (vai para o fim das listas) */
  paused?: { at: number; note?: string } | null
  /** Esperando algo (fila do time, resposta, code review, deploy, outro time, bloqueio) */
  waiting?: { reason: DemandWaitReason; at: number; note?: string } | null
  /** Arquivada: sai do quadro e das listas (fica na lista de arquivadas, dá para voltar) */
  archived?: { at: number } | null
  /** Oculta: some do painel principal e da janela flutuante, mas continua no quadro */
  hidden?: boolean
  /** Aprovar tudo nas execuções desta demanda (menos o arriscado), até você desligar */
  autoApprove?: boolean
  /** Endereço para o teste no navegador (ex: http://localhost:4200) */
  testUrl?: string
  /** Mocks extras do teste no navegador (JSON) e se o mock está ligado */
  testMocks?: string
  testMock?: boolean
  /** Testes no navegador feitos pelo Claude (com prints) */
  browserTests?: BrowserTest[]
  /** Conversa da implementação (o que você mandou e o que o Claude respondeu), para ler na aba Implementação */
  devLog?: DevLogEntry[]
  /** Link de acompanhamento (gist secreto do GitHub) para o chefe/time ver o andamento */
  share?: { gistId: string; url: string; auto: boolean; at: number } | null
  /** Contrato de API (front ⇄ back); igual em todas as demandas do mesmo card */
  contract?: ApiContract | null
  /** O que você escreveu para a IA levar em conta ao montar/ajustar o contrato */
  contractContext?: string
  /** Último contrato integrado no código desta demanda (para dizer o que mudou desde então) */
  contractIntegrated?: { at: number; contract: ApiContract } | null
  /** Último resultado do botão Rodar testes */
  lastTest?: TestResult | null
  /** Revisão de PR de outra pessoa (a demanda existe só para revisar esse PR) */
  prReview?: { number: number; url: string; author: string; head: string; base: string } | null
  /** Versão anterior da análise e do desenho (quando a IA refaz), para comparar */
  analysisPrev?: { text: string; at: number } | null
  designPrev?: { text: string; at: number } | null
  /** Prints e imagens colados na demanda (arquivos na pasta de dados do app) */
  images: string[]
  /** Documentos anexados (artefato copiado do claude.ai, .md, .txt, .html…): o texto vai junto para a IA */
  docs?: DemandDoc[]
  /** Comentários do PR já mandados para o Claude */
  prCommentsDone: string[]
  /** Situação do PR no GitHub (atualizada a cada 10 min) */
  prStatus?: PrStatus | null
  timeline: Array<{ at: number; text: string }>
  /** Plano por fases (execução compassada) */
  plan?: DemandPlan | null
  /** Estudo: ainda sem card no Jira (número ESTUDO-n; liga a um card depois) */
  noCard?: boolean
  /** Perguntas sobre o que foi feito (o Claude responde sem mexer no código) */
  qa?: Array<{ q: string; a: string; at: number }>
  /** Conversa da demanda (aba Conversa): dúvidas pontuais com o Claude ou outro agente, sem mexer no código */
  chat?: ChatMsg[]
  /** Sessão de cada agente na conversa (continua de onde parou) */
  chatSessions?: Partial<Record<DemandAi, string>>
  /** Resposta em andamento na conversa */
  chatPending?: { runId: string; ai: DemandAi; at: number } | null
  createdAt: number
  updatedAt: number
}

/** O que a IA está fazendo agora numa demanda */
export interface DemandBusy {
  demandId: string
  what: 'jira' | 'analysis' | 'design' | 'dev' | 'branch' | 'review' | 'plan' | 'ask' | 'contract' | 'plancheck' | 'browsertest' | 'compact'
  runId?: string
}

/** Quem disparou uma execução */
export type RunOrigin = 'app' | 'telegram' | 'pedido' | 'projeto' | 'demanda' | 'fila'

/** Uma execução registrada no histórico (fica só no seu PC, na pasta do app) */
export interface HistoryEntry {
  id: string
  tab: TabKey
  title: string
  kind: ScriptType
  cwd: string
  projectId?: string
  origin: RunOrigin
  startedAt: number
  endedAt?: number
  status: 'running' | 'ok' | 'error' | 'stopped'
  code: number | null
  lineCount: number
  /** Custo estimado (Claude informa em US$; Gemini/ChatGPT só tokens) */
  costUsd?: number | null
  tokens?: number | null
}

// ---------------------------------------------------------------- Custos

export type CostSource = 'app' | 'telegram' | 'pedido' | 'projeto' | 'demanda' | 'fila' | 'vigia' | 'resposta'

export interface CostEntry {
  at: number
  source: CostSource
  ai: 'claude' | 'gemini' | 'codex'
  title: string
  projectId?: string
  demandId?: string
  runId?: string
  /** US$ estimado (equivalente da API; no plano Pro/Max não é cobrado à parte) */
  usd: number | null
  tokens: number | null
}

export interface CostGuard {
  todayUsd: number
  limitUsd: number
  /** Passou do limite hoje: automações pausadas */
  over: boolean
  /** Você liberou hoje mesmo passando do limite */
  overridden: boolean
}

// ---------------------------------------------------------------- Fila

export type QueueStatus = 'pendente' | 'rodando' | 'feita' | 'falhou' | 'cancelada'

export interface QueueTask {
  id: string
  projectId: string
  /** Tarefa de uma demanda: roda na conversa e na branch dela */
  demandId?: string
  prompt: string
  status: QueueStatus
  createdAt: number
  startedAt?: number
  endedAt?: number
  runId?: string
  /** Resposta final do Claude (resumida) */
  summary?: string
  /** Por que falhou / não começou */
  error?: string
  costUsd?: number | null
  origin: 'app' | 'telegram'
  /** Já entrou num resumo enviado */
  reported?: boolean
  /** Rodando: o Claude trabalhando ou o comando de verificação */
  phase?: 'trabalhando' | 'verificando'
  /** Pasta onde rodou (cópia da fila) */
  cwd?: string
  /** Commit local que o app fez na cópia da fila */
  committed?: boolean
  /** Resultado do comando de verificação do projeto */
  check?: { command: string; ok: boolean; output: string }
  /** Prints/checagem da API depois da tarefa (resumo de cada conjunto) */
  shots?: string[]
  shotSetIds?: string[]
  /** Algum conjunto depois da tarefa teve erro */
  shotsFailed?: boolean
  /** Aviso da preparação (ex: dependências da cópia diferentes do projeto) */
  warning?: string
  /** Não começa antes disso (agenda das fases ou espera do reset do limite) */
  notBefore?: number
  /** Fase do plano da demanda (roda na hora agendada, mesmo com você Online) */
  planPhaseId?: string
  tier?: TaskTier
}

/** Situação da cópia da fila de uma demanda */
/** Um endpoint do contrato entre front e back */
export interface ApiEndpoint {
  id: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  /** Para que o front usa */
  purpose: string
  /** O que o front envia (query, params, corpo; JSON de exemplo ou descrição) */
  request: string
  /** O que espera de volta (JSON de exemplo ou descrição) */
  response: string
  /** Erros possíveis e como o front trata */
  errors: string
  /** existe no back / precisa mudar / precisa criar / a confirmar */
  status: 'existe' | 'mudar' | 'criar' | 'duvida'
  /** Divergência achada no back (ex: devolve valor_total, o front espera total) */
  backNote: string
  /** Combinado com quem faz o back */
  agreed: boolean
}

export interface ContractOpts {
  /** Contexto escrito por você: vale mais que o que a IA deduzir */
  note?: string
  /** Prints (Swagger, conversa com o back, tela…) */
  images?: string[]
  /** Ajusta o contrato atual em vez de montar outro do zero */
  adjust?: boolean
}

export interface ApiContract {
  endpoints: ApiEndpoint[]
  notes: string
  updatedAt: number
  /** Quando a IA montou (0 = feito à mão) */
  generatedAt: number
}

/** Projeto relacionado (ex: o back) e a branch do card nele */
export interface RelatedBranch {
  projectId: string
  name: string
  /** Branch em que a pasta está agora */
  current: string | null
  /** A branch do card existe lá (local ou no remoto da empresa) */
  exists: boolean
  where: 'local' | 'remoto' | null
  /** Arquivos alterados sem commit na pasta */
  changed: number
  isGit: boolean
}

/** Conversa do Claude Code gravada no PC (~/.claude/projects) */
export interface ClaudeSession {
  id: string
  file: string
  configDir: string
  startedAt: number
  updatedAt: number
  size: number
  /** Primeira mensagem do dev */
  firstPrompt: string
  summary: string
  branch: string
  cwd: string
  /** Na demanda: de onde é essa sessão */
  role?: 'implementação' | 'fila' | 'conversa' | 'branch'
}

export interface ClaudeSessionMsg {
  role: 'user' | 'assistant'
  text: string
  /** Ferramentas usadas na fala (Bash: npm test, Edit: src/x.ts…) */
  tools: string[]
  at: number
}

export interface DemandQueueCopy {
  dir: string
  exists: boolean
  /** Commits da fila que ainda não estão na branch do card */
  ahead: number
  /** Espaço ocupado pela cópia (sem contar o node_modules emprestado) */
  bytes: number
}

/** Rascunho do PR montado a partir do card, desenho e revisão */
export interface PrDraft {
  title: string
  body: string
  base: string
}

/** Estimado × real de uma demanda */
/** Um período trabalhando numa demanda (jornada) */
export interface WorkSession {
  id: string
  demandId: string
  /** Número do card (ex.: MAS-123) */
  key: string
  title: string
  projectId: string
  start: number
  /** null = em andamento */
  end: number | null
  /** Já lançado como horas no Jira */
  jiraLogged?: boolean
  /** Como terminou, quando não foi você (ex.: "Ausente", "15 min sem mexer no PC") */
  note?: string
}

export interface WorkLogState {
  active: WorkSession | null
  /** Últimos 90 dias, mais recentes primeiro */
  sessions: WorkSession[]
}

export interface JiraTransition {
  id: string
  name: string
  to: string
}

export type DemandPriority = 'alta' | 'normal' | 'baixa'

/** Algo achado testando a demanda: vai para o Claude corrigir na mesma branch */
/** Patch local guardado pelo app (ajuste só seu, fora do git) */
export interface LocalPatch {
  name: string
  files: string[]
  at: number
  /** Está aplicado no código agora */
  applied: boolean
}

export interface DemandFinding {
  id: string
  at: number
  kind: 'erro' | 'inconsistencia' | 'melhoria'
  text: string
  /** Print (arquivo na pasta da demanda) */
  shot?: string
  /** aberto → corrigindo (mandado ao Claude) → conferir (ele terminou) → resolvido; ou descartado */
  status: 'aberto' | 'corrigindo' | 'conferir' | 'resolvido' | 'descartado'
  /** Execução que está corrigindo (para virar "conferir" quando terminar) */
  fixRunId?: string
  /** De onde veio (ex: teste no navegador de tal hora) */
  source?: string
}

/** Um teste no navegador feito pelo Claude (Playwright) */
export interface BrowserTest {
  id: string
  at: number
  url: string
  /** Rodou com a API em mock (quantos endpoints) */
  mocked?: number
  /** null = ainda rodando ou sem resultado */
  ok: boolean | null
  summary: string
  steps: Array<{ step: string; ok: boolean; note?: string }>
  /** Prints (arquivos na pasta da demanda) */
  shots: string[]
}

/** Resultado de uma rodada de testes */
export interface TestResult {
  ok: boolean
  killed: boolean
  at: number
  ms: number
  /** demanda = só os ligados aos arquivos da demanda; todos = o projeto inteiro */
  scope: 'demanda' | 'todos'
  command: string
  /** Fim da saída (para mostrar e mandar ao Claude) */
  output: string
}

export interface DemandTiming {
  demandId: string
  key: string
  title: string
  estimateHours: number | null
  /** Dias úteis entre começar (Em dev) e terminar (Feita) — ou até hoje, se não terminou */
  realDays: number | null
  done: boolean
  /** Tipo da demanda (para ver o quanto a estimativa erra por tipo) */
  type?: DemandType
  startedAt: number | null
  doneAt: number | null
}

export interface QueueState {
  tasks: QueueTask[]
  /** Por que a fila não está andando agora (null = andando ou vazia) */
  waiting: string | null
}

// ---------------------------------------------------------------- Revisão

export type ReviewAi = 'claude' | 'codex' | 'gemini' | 'dupla'

export interface DemandReview {
  at: number
  ai: ReviewAi
  base: string
  /** Commit revisado (HEAD na hora) */
  commit: string
  /** O que entrou: commits da branch + alterações ainda sem commit */
  scope: string
  text: string
  /** Já publicado como comentário no PR */
  publishedAt?: number
}

export type RunLineKind = 'stdout' | 'stderr' | 'claude' | 'tool' | 'info'

export type RunEvent =
  | {
      runId: string
      tab: TabKey
      type: 'start'
      title: string
      kind: ScriptType
      startedAt: number
      cwd?: string
      projectId?: string
      origin?: RunOrigin
    }
  | { runId: string; tab: TabKey; type: 'lines'; lines: Array<{ kind: RunLineKind; text: string }> }
  | { runId: string; tab: TabKey; type: 'session'; sessionId: string }
  | { runId: string; tab: TabKey; type: 'usage'; costUsd: number | null; tokens: number | null; perf?: RunPerf }
  | {
      runId: string
      tab: TabKey
      type: 'limit'
      /** Conta do app ('' = padrão do PC) */
      account: string
      window: 'five_hour' | 'seven_day' | null
      status: LimitWindow['status']
      resetsAt: number | null
      pct: number | null
    }
  | { runId: string; tab: TabKey; type: 'exit'; code: number | null; signal: string | null; killed: boolean }
  | { runId: string; tab: TabKey; type: 'error'; message: string }

export interface PrStatus {
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  draft: boolean
  /** APPROVED, CHANGES_REQUESTED, REVIEW_REQUIRED ou vazio */
  review: string
  /** Checks/CI: ok, fail, pending ou vazio (sem CI) */
  checks: 'ok' | 'fail' | 'pending' | ''
  at: number
}

export interface NearbyConfig {
  /** deviceId da saída de áudio do alarme ('' = a padrão do sistema) e o nome dela */
  deviceId: string
  deviceLabel: string
  /** 0 a 1 */
  volume: number
  /** De quanto em quanto tempo o alarme repete enquanto ninguém resolve (s) */
  repeatSec: number
  /** Uma voz fala o que aconteceu (sai na saída padrão: o fone) */
  voice: boolean
  /** Libera sozinho o que não é arriscado (push, apagar e reset continuam esperando você) */
  autoApprove: boolean
  /** Manda também no Telegram (permissões com botões) */
  telegram: boolean
}

/** Medições de uma execução do Claude (para achar o que deixa os agentes lentos) */
export interface RunPerf {
  /** Do início do processo até o Claude estar pronto (carregar MCPs, plugins, sessão) */
  startupMs: number | null
  /** Tempo total e só falando com a API */
  totalMs: number | null
  apiMs: number | null
  /** Tamanho do contexto na 1ª chamada (tokens) */
  contextTokens: number | null
  turns: number | null
  model: string
  /** Servidores MCP conectados e quantas ferramentas a sessão tinha */
  mcp: string[]
  tools: number | null
  resumed: boolean
}

export interface PerfEntry extends RunPerf {
  at: number
  title: string
  /** Tempo parado esperando você aprovar algo */
  waitMs: number
}

/** Estado de execução de um projeto (botão ▶/■ do card) */
export interface ProjectRunState {
  projectId: string
  /** stopping = você pediu para parar e o processo ainda está fechando */
  state: 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed' | 'external'
  runId?: string
  startedAt?: number
  exitCode?: number | null
  /** true/false se o projeto tem porta configurada; null = sem porta */
  portOpen: boolean | null
  /** Resposta do endereço de saúde: true = respondeu, false = não, undefined = sem endereço */
  healthy?: boolean
}

export type RemoteState = 'starting' | 'active' | 'needs-setup' | 'error' | 'stopping'

export interface RemoteSession {
  projectId: string
  projectName: string
  state: RemoteState
  url?: string
  message?: string
  pid?: number
  startedAt: number
  /** Últimas linhas de saída do processo (para diagnóstico) */
  tail: string[]
  /** Outro `claude remote-control` já serve esta pasta: o pid dele e se foi o Hélice que abriu */
  other?: { pid: number; ours: boolean }
}

export interface CommandCenterApi {
  // Aprovação de permissões do Claude
  onApprovalRequest(cb: (r: ApprovalRequest) => void): () => void
  onApprovalResolved(cb: (id: string) => void): () => void
  respondApproval(id: string, decision: ApprovalDecision): Promise<void>
  pendingApprovals(): Promise<ApprovalRequest[]>

  // Atualização e configuração
  updateState(): Promise<UpdateState>
  onUpdateState(cb: (s: UpdateState) => void): () => void
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  /** Baixa a versão nova agora (quando não começou sozinho) */
  downloadUpdate(): Promise<void>
  /** Ubuntu (.deb): baixa e instala a última versão num terminal (pede a senha lá) */
  updateViaTerminal(): Promise<OpResult>
  /** Fecha e abre o app de novo (ex: depois de atualizar pelo terminal) */
  /** Histórico local do Claude Code de um projeto (ou só o da demanda) */
  claudeSessions(projectId: string, demandId?: string): Promise<ClaudeSession[]>
  claudeSessionRead(file: string): Promise<ClaudeSessionMsg[]>
  /** Continua a sessão no terminal do sistema (claude --resume) */
  claudeSessionResume(projectId: string, id: string, configDir: string, cwd?: string): Promise<OpResult>
  /** Traz a conversa para a demanda (ou cria um estudo com ela se demandId for null) */
  claudeSessionImport(projectId: string, demandId: string | null, file: string): Promise<OpResult & { id?: string }>
  restartApp(): Promise<void>
  /** O que está rodando e seria interrompido ao fechar/reiniciar (vazio = nada) */
  appBusy(): Promise<string[]>
  exportConfig(): Promise<OpResult>
  /** Faz o backup de hoje e abre a pasta dos backups automáticos */
  openBackups(): Promise<OpResult>
  importConfig(): Promise<OpResult>

  // Assistente de configuração
  checkTools(): Promise<ToolCheck[]>
  platform(): Promise<'linux' | 'win32' | 'darwin'>

  // Melhorias
  runInput(runId: string, text: string): Promise<boolean>
  /** Abre o terminal do sistema na pasta; preset roda um comando conhecido (ex: configuração do Remote Control) */
  openSystemTerminal(cwd: string, preset?: TerminalPreset): Promise<OpResult>

  // Fase 6
  sendReply(alertId: string, replyId: string): Promise<OpResult>
  geminiCheck(): Promise<OpResult>
  geminiSetup(): Promise<OpResult>

  // Fase 5
  /** group: sobe também os projetos ligados (o back antes, esperando ele responder) */
  /** external: abre no terminal do sistema (não para quando o Hélice fecha) */
  projectStart(projectId: string, opts?: { group?: boolean; external?: boolean }): Promise<OpResult>
  /** group: para também os ligados */
  projectStop(projectId: string, opts?: { group?: boolean }): Promise<OpResult>
  /** Atualiza este projeto e os ligados: com a branch de mesmo nome no remoto da empresa, ou com a principal */
  projectsSyncBranches(projectId: string, target: 'branch' | 'main'): Promise<OpResult>
  dockerStatus(projectId: string): Promise<DockerStatus>
  /** Abre o terminal do sistema dentro do container */
  dockerShell(projectId: string, service: string): Promise<OpResult>
  dockerRestart(projectId: string, service: string): Promise<OpResult>
  /** Roda um comando no container; a saída vai para a aba do projeto */
  dockerExec(projectId: string, service: string, command: string): Promise<OpResult>
  /** Começa a mostrar o log da aplicação (aba applog:<id>) */
  logOpen(projectId: string, override?: Partial<LogSource>): Promise<OpResult & { tab?: string }>
  logClose(projectId: string): Promise<void>
  /** Manda um trecho do log para o Claude explicar (só leitura); a resposta vai para a aba claude */
  logAnalyze(projectId: string, text: string): Promise<OpResult>
  portOwner(port: number): Promise<PortOwner | null>
  portKill(port: number): Promise<OpResult>
  /** Arquivos .env.* do projeto e qual está em uso */
  envProfiles(projectId: string): Promise<{ files: string[]; active: string | null }>
  envSwitch(projectId: string, file: string): Promise<OpResult>
  profileRun(profileId: string): Promise<OpResult>
  /** Tokens sem proteção (MCPs do Claude Code) e se o cofre do app está criptografado */
  tokenCheck(): Promise<{ plain: PlainToken[]; encrypted: boolean }>
  tokenRemove(t: Pick<PlainToken, 'server' | 'scope' | 'projectPath'>): Promise<OpResult>
  /** Sugestões para o cadastro a partir da pasta (compose, serviços, log do Laravel, comandos) */
  projectSuggest(path: string, dockerCommand?: string): Promise<{ compose: boolean; services: string[]; logPath?: string; commands: Array<{ name: string; command: string }> }>
  saveProfiles(profiles: WorkProfile[]): Promise<AppConfig>
  projectRestart(projectId: string): Promise<OpResult>
  projectStates(): Promise<ProjectRunState[]>
  onProjectStates(cb: (s: ProjectRunState[]) => void): () => void
  remoteSetManual(projectId: string, on: boolean): Promise<void>
  /** keepRemote: ao voltar para Online, manter as sessões remotas abertas */
  setPresence(status: PresenceStatus, opts?: { keepRemote?: boolean }): Promise<AppConfig>
  onShowWindowRequest(cb: (what: NotificationTarget | 'go-online') => void): () => void

  /** Quais arquivos-guia existem na pasta do projeto */
  checkGuides(projectPath: string, guides: string[]): Promise<boolean[]>

  // Git no card do projeto
  gitInfo(projectId: string): Promise<GitInfo | null>
  gitPull(projectId: string): Promise<OpResult>
  gitBranches(projectId: string): Promise<string[]>
  gitCheckout(projectId: string, branch: string): Promise<OpResult>
  /** Guarda as alterações (stash, com os arquivos novos) e troca de branch; se não trocar, devolve */
  gitStashCheckout(projectId: string, branch: string): Promise<OpResult>
  gitStashList(projectId: string): Promise<Array<{ ref: string; branch: string; message: string; when: string }>>
  /** Traz de volta um guardado; pop = tira da lista se der certo */
  gitStashApply(projectId: string, ref: string, pop: boolean): Promise<OpResult & { conflicts?: string[] }>
  gitStashDrop(projectId: string, ref: string): Promise<OpResult>
  /** Patches locais do projeto (ajustes só seus, fora do git) */
  patchList(projectId: string): Promise<LocalPatch[]>
  patchSave(projectId: string, name: string, files: string[], remove: boolean): Promise<OpResult>
  patchToggle(projectId: string, name: string, on: boolean): Promise<OpResult>
  patchDelete(projectId: string, name: string): Promise<OpResult>
  demandUpdateBase(id: string): Promise<OpResult>

  // Demandas
  demands(): Promise<Demand[]>
  onDemands(cb: (list: Demand[], busy: DemandBusy[]) => void): () => void
  demandsBusy(): Promise<DemandBusy[]>
  saveDemand(d: Demand): Promise<Demand[]>
  deleteDemand(id: string): Promise<Demand[]>
  demandFetchJira(id: string): Promise<OpResult>
  /** feedback: refaz a partir da versão atual aplicando o ajuste pedido */
  demandAnalyze(id: string, what: 'analysis' | 'design', feedback?: string): Promise<OpResult>
  demandImplement(id: string, message: string, fresh?: boolean, images?: string[]): Promise<OpResult>
  /** Guarda um print colado na mensagem da implementação (não entra na lista de prints da demanda) */
  demandMsgImage(id: string, dataUrl: string): Promise<OpResult & { file?: string }>
  demandBranch(
    id: string,
    opts: { base?: string; createOnCompany?: boolean; linked?: boolean }
  ): Promise<OpResult & { needsCompanyBranch?: boolean; linked?: Array<{ project: string; ok: boolean; message: string }> }>
  demandStop(id: string): Promise<void>
  demandReview(id: string): Promise<OpResult>
  demandSaveReview(id: string, text: string): Promise<void>
  demandPublishReview(id: string): Promise<OpResult>
  demandQueueCopy(id: string): Promise<DemandQueueCopy | null>
  demandBringQueue(id: string): Promise<OpResult>
  demandRemoveQueueCopy(id: string): Promise<OpResult>
  demandPrDraft(id: string): Promise<PrDraft | null>
  demandCreatePr(id: string, pr: { title: string; body: string; draft: boolean }): Promise<OpResult>
  demandTimings(): Promise<DemandTiming[]>
  /** Jornadas: tempo em cada demanda */
  worklogState(): Promise<WorkLogState>
  limitsState(): Promise<LimitsState>
  /** Cards do Jira atribuídos a você que ainda não viraram demanda (da última sincronização) */
  jiraSuggestions(): Promise<JiraSuggestion[]>
  onJiraSuggestions(cb: (list: JiraSuggestion[]) => void): () => void
  /** Não sugerir mais este card */
  jiraDismiss(key: string): Promise<JiraSuggestion[]>
  /** Manda um texto (ex: o rascunho, editado ou não) na conversa do pedido */
  alertSendText(alertId: string, text: string): Promise<OpResult>
  /** Liga agora pelo Telegram para testar */
  callTest(): Promise<OpResult>
  /** Mudanças do projeto (tela de mudanças) */
  diffSummary(projectId: string, mode: 'local' | 'base'): Promise<DiffSummary>
  diffFile(projectId: string, file: DiffFile, ref: string, to?: string): Promise<DiffText>
  /** Histórico da branch atual (últimos commits) */
  gitLog(projectId: string): Promise<OpResult & { entries?: GitLogEntry[]; branch?: string }>
  /** Arquivos de um commit do histórico */
  commitSummary(projectId: string, hash: string): Promise<DiffSummary>
  /** Commit dos arquivos marcados (mensagem com o número do card, se for demanda) */
  commitFiles(projectId: string, files: string[], message: string, demandKey?: string): Promise<OpResult>
  /** A IA sugere a mensagem do commit a partir do diff */
  commitSuggest(projectId: string, files: string[], demandKey?: string, title?: string): Promise<OpResult & { text?: string }>
  /** Push da branch atual */
  pushBranch(projectId: string): Promise<OpResult>
  /** Editores encontrados neste PC */
  editors(): Promise<EditorInfo[]>
  /** Abre o projeto (ou um arquivo dele, na linha) no editor */
  openEditor(projectId: string, file?: string, line?: number): Promise<OpResult>
  /** Contas logadas nas IAs deste PC */
  accounts(): Promise<AccountInfo[]>
  projectAccounts(projectId: string): Promise<ProjectAccounts | null>
  /** Abre o terminal para fazer login numa conta do app */
  accountLogin(accountId: string, tool: 'claude' | 'codex'): Promise<OpResult>
  onLimits(cb: (s: LimitsState) => void): () => void
  /** Liga/desliga a linha de status do Claude (mexe só na chave statusLine do ~/.claude/settings.json) */
  statuslineSet(on: boolean): Promise<OpResult>
  statuslineInstalled(): Promise<boolean>
  /** append: só acrescenta as fases pedidas em `extra`, sem replanejar */
  planGenerate(demandId: string, extra?: string, append?: boolean): Promise<OpResult>
  planEdit(demandId: string, plan: DemandPlan | null): Promise<OpResult>
  planStart(demandId: string): Promise<OpResult>
  planPause(demandId: string): Promise<OpResult>
  planRelease(demandId: string): Promise<OpResult>
  /** Desfaz o último replanejamento */
  planUndoReplan(demandId: string): Promise<OpResult>
  /** Janela flutuante (fica por cima) para acompanhar uma demanda */
  miniOpen(demandId?: string): Promise<void>
  miniClose(): Promise<void>
  /** Relatório de falhas (log do que aconteceu ao abrir/fechar e erros fatais) */
  crashReport(): Promise<{ log: string; file: string; dumps: string[]; dumpsDir: string }>
  crashOpenDir(): Promise<void>
  crashCopy(): Promise<OpResult>
  /** Desliga os monitores agora (o PC continua ligado) */
  displaysOff(): Promise<OpResult>
  /** Transcreve um áudio (.wav 16 kHz mono) com o motor do ditado */
  transcribe(wav: ArrayBuffer): Promise<OpResult & { text?: string }>
  /** Desempenho dos agentes: medianas, servidores MCP e dicas */
  perfSummary(): Promise<{ runs: number; startupMs: number | null; totalMs: number | null; apiMs: number | null; waitMs: number | null; contextTokens: number | null; mcp: Array<{ name: string; runs: number }>; tips: string[]; recent: PerfEntry[] }>
  perfClear(): Promise<void>
  /** Aprovar tudo em qualquer demanda por N minutos (0 = desligar) */
  approveAllFor(minutes: number): Promise<void>
  /** Atualiza agora a situação dos PRs (aprovado, mudanças, CI) */
  refreshPrStatus(): Promise<void>
  /** Últimas linhas de uma execução (até 300) */
  runTail(runId: string): Promise<Array<{ kind: string; text: string }>>
  /** O que está rodando agora */
  runActive(): Promise<Array<{ runId: string; tab: string; title: string }>>
  /** Abre a janela principal (numa demanda, por exemplo) */
  miniShowMain(target?: NotificationTarget): Promise<void>
  onMiniDemand(cb: (demandId: string) => void): () => void
  /** A IA confere no código quais fases do plano já foram feitas (e marca) */
  planCheck(demandId: string): Promise<OpResult>
  /** Compacta a conversa (dev = implementação; chat = Conversa): a IA resume e a próxima mensagem começa uma sessão nova com o resumo */
  demandCompact(demandId: string, which: 'dev' | 'chat'): Promise<OpResult>
  /** O Claude abre o navegador (Playwright), testa a demanda e tira prints */
  /** mock: responde a API com os exemplos do Contrato (+ extraMocks em JSON), sem precisar do back */
  demandBrowserTest(demandId: string, opts: { url: string; instructions: string; headed: boolean; mock?: boolean; extraMocks?: string }): Promise<OpResult>
  demandRemoveBrowserTest(demandId: string, testId: string): Promise<OpResult>
  /** Ajustes (erros/melhorias achados nos testes) */
  findingAdd(demandId: string, f: { kind: DemandFinding['kind']; text: string; shot?: string; source?: string }): Promise<OpResult>
  findingUpdate(demandId: string, findingId: string, patch: Partial<Pick<DemandFinding, 'kind' | 'text' | 'status'>>): Promise<OpResult>
  findingRemove(demandId: string, findingId: string): Promise<OpResult>
  /** Manda os ajustes escolhidos para o Claude corrigir (agora, na implementação; ou pela fila) */
  findingsFix(demandId: string, ids: string[], via: 'agora' | 'fila'): Promise<OpResult>
  /** Marca uma fase como feita (fez por fora) ou volta para pendente */
  planMark(demandId: string, phaseId: string, done: boolean): Promise<OpResult>
  planPreview(demandId: string): Promise<PlanSlot[]>
  /** Estudo vira demanda: liga ao card do Jira (troca o número e puxa o card) */
  demandLinkCard(demandId: string, key: string): Promise<OpResult>
  /** Pergunta ao Claude da demanda sobre o que foi feito, sem alterar nada */
  demandAsk(demandId: string, question: string): Promise<OpResult>
  /** Grava a análise depois de você editar em tela cheia (só o app escreve nela) */
  demandSetText(demandId: string, field: 'analysis', text: string): Promise<OpResult>
  /** Mandar o Claude resolver um card relacionado (ex: bug achado nos testes, aberto como filho): agora ou pela fila */
  demandFixRelated(demandId: string, key: string, via: 'agora' | 'fila'): Promise<OpResult>
  /** Projetos relacionados (ex: o back) e a branch do card em cada um */
  demandRelated(demandId: string): Promise<RelatedBranch[]>
  /** A IA monta (ou refaz) o contrato de API, conferindo o back relacionado */
  /** `received`: contrato que mandaram (.md/.json/.yaml) — a IA converte e confere no código */
  demandContract(demandId: string, received?: { name: string; text: string }, opts?: ContractOpts): Promise<OpResult>
  /** Manda a implementação de cada demanda varrer o código e ajustar ao contrato atual */
  demandIntegrateContract(demandIds: string[], extra?: string): Promise<OpResult>
  /** Planejamento em .md: salvar (para alguém revisar) e importar o arquivo editado */
  demandExportMd(demandId: string): Promise<OpResult>
  /** Link de acompanhamento: cria/atualiza o gist secreto; auto = atualiza sozinho quando a demanda muda */
  demandShare(demandId: string, opts: { auto?: boolean; remove?: boolean }): Promise<OpResult & { url?: string }>
  demandImportMd(demandId: string): Promise<OpResult>
  /** Põe o projeto relacionado na branch do card */
  demandRelatedCheckout(demandId: string, projectId: string): Promise<OpResult>
  /** Conversa da demanda: manda a mensagem para o agente escolhido (só leitura) */
  demandChat(demandId: string, text: string, ai: DemandAi): Promise<OpResult>
  demandChatStop(demandId: string): Promise<OpResult>
  /** Apaga a conversa (e começa sessões novas) */
  demandChatClear(demandId: string): Promise<OpResult>
  /** Rodar testes: da demanda (scope demanda, precisa do demandId) ou do projeto inteiro */
  runTests(projectId: string, scope: 'demanda' | 'todos', demandId?: string): Promise<OpResult & { runId?: string }>
  /** Revisar o PR de outra pessoa (número ou link): cria a demanda PR-n e começa a revisão */
  demandReviewPr(projectId: string, ref: string): Promise<OpResult & { id?: string }>
  /** Abre o Claude interativo no terminal do sistema, continuando a conversa da demanda (ou com o contexto dela) */
  demandClaudeTerminal(demandId: string): Promise<OpResult>
  /** Junta a branch da demanda na branch de testes do projeto (variável branch_testes) e envia */
  /** dryRun: só confere se junta sem conflito (nada é enviado) */
  demandToTestBranch(demandId: string, stage?: 'testes' | 'beta', dryRun?: boolean): Promise<OpResult & { conflicts?: string[] }>
  /** Relatório da semana em texto (horas por demanda, estimado x registrado) */
  worklogWeekly(): Promise<string>
  /** Confere o status das demandas abertas no Jira e finaliza as concluídas lá */
  jiraSync(): Promise<OpResult>
  worklogStart(demandId: string): Promise<WorkLogState>
  worklogStop(): Promise<WorkLogState>
  worklogDelete(sessionId: string): Promise<WorkLogState>
  /** Corrige início/fim de um período */
  worklogEdit(sessionId: string, start: number, end: number): Promise<WorkLogState>
  /** Lança no Jira o tempo ainda não lançado da demanda naquele dia (AAAA-MM-DD) */
  worklogPush(demandId: string, day: string): Promise<OpResult>
  onWorklog(cb: (s: WorkLogState) => void): () => void
  /** Status atual do card no Jira e para onde pode ir */
  /** `key`: um card relacionado (filho/vinculado) da demanda; sem ele, o card da demanda */
  jiraTransitions(demandId: string, key?: string): Promise<OpResult & { status?: string; transitions?: JiraTransition[] }>
  jiraTransition(demandId: string, transitionId: string, key?: string): Promise<OpResult & { status?: string }>
  /** Resumo para a daily (texto pronto para colar) */
  daily(): Promise<string>
  /** Resumo do fim do dia: o que andou hoje, o que espera você e o que espera outros */
  dayEnd(): Promise<string>
  /** Comando "sobe o card X em Y" vira um pedido na barra de alertas (você aprova antes de rodar) */
  alertFromCommand(c: { card: string; environment: string; project: string; summary: string }): Promise<OpResult>

  // Telas (front) e checagem da API (back)
  shots(scope: { projectId?: string; demandId?: string }): Promise<ShotSet[]>
  takeShots(req: { projectId: string; demandId?: string; label: string }): Promise<OpResult & { sets?: ShotSet[] }>
  shotImage(file: string): Promise<string | null>
  deleteShots(id: string): Promise<void>
  onShots(cb: (set: ShotSet) => void): () => void

  // Comentários do PR, dúvidas, bug e memória
  demandPrComments(id: string): Promise<OpResult & { comments?: PrComment[] }>
  demandSendPrComments(id: string, commentIds: string[], comments: PrComment[], toQueue: boolean): Promise<OpResult>
  demandDoubts(id: string): Promise<string>
  demandCommentJira(id: string, text: string): Promise<OpResult>
  demandAddImage(id: string, dataUrl: string): Promise<OpResult & { file?: string }>
  /** Anexa um documento de texto (artefato colado, .md, .txt, .html…) */
  demandAddDoc(id: string, name: string, text: string): Promise<OpResult>
  demandRemoveDoc(id: string, docId: string): Promise<OpResult>
  /** Lê / edita um documento anexado; HTML abre numa janela isolada (scripts rodam, sem acesso ao app) */
  demandReadDoc(id: string, docId: string): Promise<OpResult & { text?: string }>
  demandWriteDoc(id: string, docId: string, text: string): Promise<OpResult>
  demandOpenDoc(id: string, docId: string): Promise<OpResult>
  /** Texto da área de transferência (para colar um artefato copiado) */
  readClipboard(): Promise<string>
  demandRemoveImage(id: string, file: string): Promise<void>
  projectLearn(projectId: string, lesson: string): Promise<OpResult>

  // Sincronizar entre PCs
  syncStatus(): Promise<SyncStatus>
  syncNow(): Promise<OpResult>
  onSync(cb: (s: SyncStatus) => void): () => void

  // Fila de tarefas
  queue(): Promise<QueueState>
  onQueue(cb: (q: QueueState) => void): () => void
  queueAdd(t: { projectId: string; demandId?: string; prompt: string }): Promise<OpResult>
  queueCancel(id: string): Promise<void>
  queueRemove(id: string): Promise<void>
  queueRetry(id: string): Promise<void>
  queueMove(id: string, dir: -1 | 1): Promise<void>
  queueRunNow(): Promise<OpResult>
  queueClearDone(): Promise<void>

  // Custos
  costs(): Promise<CostEntry[]>
  costGuard(): Promise<CostGuard>
  onCosts(cb: (guard: CostGuard) => void): () => void
  costOverrideToday(): Promise<CostGuard>

  // Histórico de execuções
  history(): Promise<HistoryEntry[]>
  historyLog(id: string): Promise<string[]>
  clearHistory(): Promise<void>
  onHistory(cb: (entries: HistoryEntry[]) => void): () => void

  // Central de notificações
  notifications(): Promise<AppNotification[]>
  onNotification(cb: (n: AppNotification) => void): () => void
  markNotificationsRead(): Promise<void>
  clearNotifications(): Promise<void>

  // Fase 2
  run(req: RunRequest): Promise<string>
  stop(runId: string): Promise<void>
  onRunEvent(cb: (e: RunEvent) => void): () => void
  remoteList(): Promise<RemoteSession[]>
  remoteRestart(projectId: string): Promise<void>
  /** Encerra o outro remote-control desta pasta (só se foi aberto pelo Hélice) e religa */
  remoteStopOther(projectId: string): Promise<OpResult>
  onRemoteUpdate(cb: (sessions: RemoteSession[]) => void): () => void
  copyText(text: string): Promise<void>
  openExternal(url: string): Promise<void>

  // Fase 3
  onConfigChanged(cb: (cfg: AppConfig) => void): () => void
  onAppLog(cb: (log: AppLog) => void): () => void
  saveSettings(patch: SettingsPatch): Promise<AppConfig>
  secretsStatus(): Promise<SecretsStatus>
  mcpApply(id: IntegrationId): Promise<OpResult>
  mcpStatus(id: IntegrationId): Promise<OpResult>
  /** Testa de verdade: conta (API), MCP no Claude e conectores da conta claude.ai */
  integrationCheck(id: IntegrationId): Promise<IntegrationCheck>
  mcpLogin(id: IntegrationId): Promise<OpResult>
  telegramTest(): Promise<OpResult>
  telegramDetectChat(): Promise<OpResult>
  watcherState(): Promise<WatcherState>
  onWatcherState(cb: (s: WatcherState) => void): () => void
  /** Verifica agora; com o Vigia desligado roda uma vez só (não liga) */
  watcherRunNow(): Promise<OpResult>
  /** Últimas verificações do Vigia: o que leu e por que ignorou */
  watcherCycles(): Promise<WatcherCycle[]>
  /** Verifica de novo olhando as últimas N horas (pega mensagem que tenha passado batido) */
  watcherRescan(hours: number): Promise<OpResult>
  /** Pega o pedido mais recente agora (sem esperar o intervalo; mesmo que já visto) e trata como novo */
  watcherLatest(): Promise<OpResult>
  /** Libera ferramentas de leitura do MCP do Chat que o Vigia tentou usar e foram bloqueadas */
  watcherAllowTools(names: string[]): Promise<OpResult>
  setWatcherEnabled(enabled: boolean): Promise<AppConfig>
  setAlertStatus(id: string, status: AlertStatus): Promise<AppConfig>
  /** Corrige projeto/ambiente/card/branch do pedido; `remember` grava a frase como atalho do Vigia */
  editAlert(id: string, patch: { projectId?: string; environment?: string; card?: string; branch?: string; alsoProjectIds?: string[] }, remember?: string): Promise<AppConfig>
  clearResolvedAlerts(): Promise<AppConfig>

  getConfig(): Promise<AppConfig>
  setStatus(status: PresenceStatus): Promise<AppConfig>
  /** Liga/desliga o modo Por perto (fica Online) */
  setNearby(on: boolean): Promise<AppConfig>
  /** Por perto: eventos que tocam o alarme (plano parou, terminou, esperando liberar) */
  onNearbyEvent(cb: (e: { id: string; demandId: string; text: string }) => void): () => void
  saveProject(project: Project): Promise<AppConfig>
  deleteProject(id: string): Promise<AppConfig>
  saveScript(script: Script): Promise<AppConfig>
  deleteScript(id: string): Promise<AppConfig>
  saveUi(ui: Partial<UiState>): Promise<AppConfig>
  pickFolder(defaultPath?: string): Promise<string | null>
  gitBranch(path: string): Promise<string | null>
  homeDir(): Promise<string>
  configPath(): Promise<string>
}
