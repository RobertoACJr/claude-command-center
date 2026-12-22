import type { AutomationRule, DeployAlert, Project, Script, WatcherShortcut } from './types'

/** Funções de variáveis usadas tanto pela interface quanto pelo main process */

export const VAR_RE = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g
export const PROJECT_PREFIX = 'projeto.'

/** Nomes únicos de {{variaveis}} na ordem em que aparecem */
export function extractVariables(text: string): string[] {
  const seen = new Set<string>()
  for (const m of text.matchAll(VAR_RE)) seen.add(m[1])
  return [...seen]
}

export function fillVariables(text: string, values: Record<string, string>): string {
  return text.replace(VAR_RE, (_all, name: string) => values[name] ?? '')
}

/** Variáveis que o usuário digita na hora (tudo que não é {{projeto.x}}) */
export function extractUserVariables(text: string): string[] {
  return extractVariables(text).filter((v) => !v.startsWith(PROJECT_PREFIX))
}

/** Chaves de {{projeto.x}} usadas no texto (sem o prefixo) */
export function extractProjectKeys(text: string): string[] {
  return extractVariables(text)
    .filter((v) => v.startsWith(PROJECT_PREFIX))
    .map((v) => v.slice(PROJECT_PREFIX.length))
}

/** Valores {{projeto.x}} de um projeto: as variáveis dele + nome/pasta embutidos */
export function projectValues(p: Project): Record<string, string> {
  const out: Record<string, string> = {
    [PROJECT_PREFIX + 'nome']: p.name,
    [PROJECT_PREFIX + 'pasta']: p.path
  }
  for (const v of p.vars) out[PROJECT_PREFIX + v.key] = v.value
  return out
}

/** Quais {{projeto.x}} do script este projeto não define */
export function missingProjectKeys(text: string, p: Project): string[] {
  const vals = projectValues(p)
  return extractProjectKeys(text).filter((k) => !(PROJECT_PREFIX + k in vals))
}

/** Valores que um pedido do Vigia preenche nos scripts e nas respostas */
export function alertValues(a: DeployAlert, projectName = ''): Record<string, string> {
  return {
    card: a.card,
    ticket: a.card,
    issue: a.card,
    branch: a.branch,
    ambiente: a.environment,
    environment: a.environment,
    env: a.environment,
    solicitante: a.requester,
    requester: a.requester,
    resumo: a.summary,
    projeto: projectName || a.projectHint
  }
}

/** Trava fixa: nada roda sozinho em produção, nem que uma regra peça */
const PROD_RE = /\b(prod|produ[cç][aã]o|production|prd|live|main|master)\b/i
export function isProdEnv(env: string): boolean {
  return PROD_RE.test(env.trim())
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

/**
 * Associa o projeto citado no pedido a um projeto cadastrado.
 * Compara com o nome do projeto e com a variável "apelidos" (separados por vírgula).
 */
export function matchProject(hint: string, projects: Project[]): Project | undefined {
  const h = norm(hint)
  if (!h) return undefined
  for (const p of projects) {
    const names = [p.name, ...(p.vars.find((v) => v.key === 'apelidos')?.value.split(',') ?? [])].map(norm).filter(Boolean)
    if (names.some((n) => n === h)) return p
  }
  for (const p of projects) {
    const n = norm(p.name)
    if (n.length >= 3 && (h.includes(n) || n.includes(h))) return p
  }
  return undefined
}

/** Ambientes da regra casam com o do pedido? ("*" = qualquer) */
export function envMatches(rule: AutomationRule, env: string): boolean {
  const list = rule.environments
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  if (list.includes('*')) return true
  const e = env.trim().toLowerCase()
  return !!e && list.some((x) => x === e || e.includes(x))
}

/** Primeira regra ativa que casa com o pedido */
export function findRule(a: DeployAlert, rules: AutomationRule[]): AutomationRule | undefined {
  return rules.find((r) => r.enabled && envMatches(r, a.environment) && (!r.projectId || r.projectId === a.projectId))
}

const words = (s: string): string[] =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

type ShortcutAlert = Pick<DeployAlert, 'environment' | 'projectHint' | 'summary' | 'projectId' | 'card' | 'branch' | 'missing'>

/**
 * Aplica os atalhos do time ("beta hub" = projeto X, ambiente beta) e deduz a branch pelo card.
 * O atalho casa quando todas as palavras dele aparecem no ambiente, projeto ou resumo do pedido;
 * o mais específico (mais palavras) ganha. Tira de "faltou" o que o atalho resolveu.
 */
export function applyShortcuts<A extends ShortcutAlert>(a: A, shortcuts: WatcherShortcut[], projects: Project[], cardBranch: string): A {
  const out = { ...a, missing: [...a.missing] }
  const have = new Set(words(`${a.environment} ${a.projectHint} ${a.summary}`))
  const hit = shortcuts
    .map((s) => ({ s, w: words(s.phrase) }))
    .filter((x) => x.w.length && x.w.every((t) => have.has(t)))
    .sort((x, y) => y.w.length - x.w.length)[0]?.s
  if (hit) {
    const p = projects.find((x) => x.id === hit.projectId)
    if (p) {
      out.projectId = p.id
      if (!out.projectHint) out.projectHint = p.name
      out.missing = out.missing.filter((m) => !/projet|repo/i.test(m))
    }
    if (hit.environment) {
      out.environment = hit.environment
      out.missing = out.missing.filter((m) => !/ambiente|environment/i.test(m))
    }
  }
  const tpl = cardBranch.trim()
  if (!out.branch && out.card && tpl) {
    out.branch = tpl.replace(/\{\{\s*card\s*\}\}/g, out.card)
    out.missing = out.missing.filter((m) => !/branch/i.test(m))
  }
  return out
}

/**
 * Sem regra para o pedido: tenta achar sozinho o script certo. Só scripts do projeto do pedido
 * (ou os que perguntam o projeto) cujo nome cita o ambiente (ex: "Atualizar beta"). Se ficar
 * em dúvida (nenhum ou mais de um), não escolhe.
 */
export function guessScript(a: Pick<DeployAlert, 'projectId' | 'environment'>, scripts: Script[]): Script | undefined {
  const env = words(a.environment)
  if (!env.length) return undefined
  // Sem projeto identificado: qualquer script de projeto vale (se só um citar o ambiente, é ele)
  const pool = scripts.filter((s) => (s.target.kind === 'project' && (!a.projectId || s.target.projectId === a.projectId)) || s.target.kind === 'ask')
  const hits = pool.filter((s) => {
    const n = new Set(words(s.name))
    return env.every((w) => n.has(w))
  })
  // Prefere o do próprio projeto
  const own = hits.filter((s) => s.target.kind === 'project')
  if (own.length === 1) return own[0]
  return hits.length === 1 ? hits[0] : undefined
}

/**
 * "front e back", "os dois", "ambos", "web e api": o pedido vale também para os projetos
 * vinculados ao projeto identificado (ex: hubvendas-web ↔ hubvendas-api).
 */
export function alsoProjects(a: Pick<DeployAlert, 'environment' | 'projectHint' | 'summary' | 'projectId'>, projects: Project[]): string[] {
  const p = projects.find((x) => x.id === a.projectId)
  if (!p?.linkedProjectIds?.length) return []
  const w = new Set(words(`${a.environment} ${a.projectHint} ${a.summary}`))
  const both =
    (w.has('front') && (w.has('back') || w.has('backend') || w.has('api'))) ||
    (w.has('web') && w.has('api')) ||
    w.has('ambos') ||
    w.has('ambas') ||
    ((w.has('dois') || w.has('duas')) && ['os', 'nos', 'as', 'nas'].some((x) => w.has(x))) ||
    (w.has('frontend') && w.has('backend'))
  if (!both) return []
  return p.linkedProjectIds.filter((id) => id !== p.id && projects.some((x) => x.id === id))
}
