// Cards do Jira atribuídos a você que ainda não viraram demanda (aparecem como sugestão nas Demandas)
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { Demand, JiraSuggestion, Project } from '../shared/types'
import type { JiraAssigned } from './jira'
import { writeFileAtomic } from './fsutil'

/** Prefixo do card: WEB-12 → WEB */
const prefix = (key: string) => key.split('-')[0]

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'the', 'of'])
/** "Hub de Vendas" e "hubvendas" viram a mesma coisa: sem acento, sem espaço, sem "de/da/do" */
export function normName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .join('')
}

/** Projeto pelo campo Projeto do Jira: os nomes configurados no projeto, senão o nome do projeto */
export function projectByJiraField(values: string[], projects: Pick<Project, 'id' | 'name' | 'jiraNames'>[]): string {
  const want = values.map(normName).filter(Boolean)
  if (!want.length) return ''
  const names = (p: Pick<Project, 'name' | 'jiraNames'>) => {
    const custom = (p.jiraNames ?? '').split(',').map(normName).filter(Boolean)
    return custom.length ? custom : [normName(p.name)]
  }
  const hit = projects.filter((p) => names(p).some((n) => want.includes(n)))
  return hit.length === 1 ? hit[0].id : ''
}

/** Tira os que já são demanda ou que você dispensou; projeto pelo campo Projeto do card, senão pelo prefixo das demandas que já existem */
export function suggestFromAssigned(
  issues: JiraAssigned[],
  demands: Pick<Demand, 'key' | 'projectId'>[],
  dismissed: Set<string>,
  projects: Array<Pick<Project, 'id'> & Partial<Pick<Project, 'name' | 'jiraNames'>>>
): JiraSuggestion[] {
  const have = new Set(demands.map((d) => d.key.toUpperCase()))
  const byPrefix = new Map<string, Map<string, number>>()
  for (const d of demands) {
    if (!projects.some((p) => p.id === d.projectId)) continue
    const m = byPrefix.get(prefix(d.key)) ?? new Map<string, number>()
    m.set(d.projectId, (m.get(d.projectId) ?? 0) + 1)
    byPrefix.set(prefix(d.key), m)
  }
  return issues
    .filter((i) => !have.has(i.key.toUpperCase()) && !dismissed.has(i.key.toUpperCase()))
    .map((i) => {
      const jiraProject = (i.project ?? []).join(' / ')
      // 1º o campo Projeto do card (se ele tem valor e não bate com nenhum projeto, fica para você escolher)
      if (i.project?.length) {
        const byField = projectByJiraField(i.project, projects.map((p) => ({ id: p.id, name: p.name ?? '', jiraNames: p.jiraNames })))
        return { key: i.key, summary: i.summary, status: i.status, projectId: byField, jiraProject, via: byField ? ('campo' as const) : undefined }
      }
      const m = byPrefix.get(prefix(i.key))
      // O projeto com mais demandas desse prefixo; sem nenhuma: único projeto cadastrado, senão escolher
      const best = m ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : projects.length === 1 ? projects[0].id : ''
      return { key: i.key, summary: i.summary, status: i.status, projectId: best, via: m ? ('prefixo' as const) : best ? ('unico' as const) : undefined }
    })
}

const keys = (v: unknown) => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.toUpperCase()) : [])

/** Cards dispensados ("não sugerir mais") e já avisados, guardados só neste PC */
export class JiraDismissed {
  private file: string
  private set: Set<string>
  private seen: Set<string>
  constructor(base: string) {
    this.file = join(base, 'jira-sugestoes.json')
    let raw: { dismissed?: unknown; seen?: unknown } = {}
    try {
      if (existsSync(this.file)) raw = JSON.parse(readFileSync(this.file, 'utf8')) ?? {}
    } catch {
      raw = {}
    }
    this.set = keys(raw.dismissed)
    this.seen = keys(raw.seen)
  }
  all(): Set<string> {
    return this.set
  }
  add(key: string): void {
    this.set.add(key.toUpperCase())
    this.save()
  }
  /** Os que ainda não foram avisados (e marca como avisados) */
  unseen(list: string[]): string[] {
    const out = list.filter((k) => !this.seen.has(k.toUpperCase()))
    if (out.length) {
      for (const k of out) this.seen.add(k.toUpperCase())
      this.save()
    }
    return out
  }
  private save(): void {
    try {
      writeFileAtomic(this.file, JSON.stringify({ dismissed: [...this.set].slice(-500), seen: [...this.seen].slice(-500) }))
    } catch {
      /* só não lembra */
    }
  }
}
