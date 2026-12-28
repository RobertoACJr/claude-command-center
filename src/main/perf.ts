import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { PerfEntry } from '../shared/types'

/** Guarda as medições das últimas execuções do Claude (para o painel "Desempenho dos agentes") */
export class PerfLog {
  private list: PerfEntry[] = []
  private file: string
  constructor(dir: string) {
    this.file = join(dir, 'perf.json')
    try {
      if (existsSync(this.file)) this.list = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!Array.isArray(this.list)) this.list = []
    } catch {
      this.list = []
    }
  }
  add(e: PerfEntry): void {
    this.list = [...this.list, e].slice(-150)
    try {
      writeFileSync(this.file, JSON.stringify(this.list))
    } catch {
      /* sem disco: fica só na memória */
    }
  }
  all(): PerfEntry[] {
    return this.list
  }
  clear(): void {
    this.list = []
    try {
      writeFileSync(this.file, '[]')
    } catch {
      /* ignora */
    }
  }
}

const med = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

export interface PerfSummary {
  runs: number
  startupMs: number | null
  totalMs: number | null
  apiMs: number | null
  waitMs: number | null
  contextTokens: number | null
  mcp: Array<{ name: string; runs: number }>
  tips: string[]
}

/** Resumo das medições + o que dá para fazer (em português simples) */
export function summarizePerf(list: PerfEntry[]): PerfSummary {
  const nums = (f: (e: PerfEntry) => number | null) => list.map(f).filter((x): x is number => typeof x === 'number')
  const startup = med(nums((e) => e.startupMs))
  const total = med(nums((e) => e.totalMs))
  const api = med(nums((e) => e.apiMs))
  const wait = med(nums((e) => e.waitMs))
  const ctx = med(nums((e) => e.contextTokens))
  const count = new Map<string, number>()
  for (const e of list) for (const m of e.mcp) count.set(m, (count.get(m) ?? 0) + 1)
  const mcp = [...count].map(([name, runs]) => ({ name, runs })).sort((a, b) => b.runs - a.runs)
  const tips: string[] = []
  if (list.length < 3) tips.push('Poucas execuções medidas ainda: use normalmente e volte aqui depois.')
  if (startup !== null && startup > 6000)
    tips.push(
      `O Claude leva ~${Math.round(startup / 1000)}s só para começar cada execução. O normal é 2–4s. ${
        mcp.length ? `Os servidores MCP carregados em toda execução pesam: ${mcp.map((m) => m.name).join(', ')}. Desligue os que não usa no claude.ai (Configurações → Conectores) ou no ~/.claude.json.` : 'Confira plugins e hooks no ~/.claude.'
      }`
    )
  const waits = list.filter((e) => e.waitMs > 60_000).length
  if (waits >= 2) tips.push(`${waits} execução(ões) ficaram mais de 1 min paradas esperando você aprovar. Use "Sempre" nas aprovações repetidas ou "Tudo até terminar" nas fases.`)
  if (ctx !== null && ctx > 60_000)
    tips.push(`O contexto começa grande (~${Math.round(ctx / 1000)}k tokens): respostas mais lentas e mais caras. Compacte conversas longas (botão "conversa longa") e anexe só os documentos necessários.`)
  const resumedBig = list.filter((e) => e.resumed && (e.contextTokens ?? 0) > 120_000).length
  if (resumedBig) tips.push(`${resumedBig} execução(ões) continuaram uma sessão já enorme (>120k tokens). Compactar a conversa da implementação deixa as próximas bem mais rápidas.`)
  if (total !== null && api !== null && total - api > 20_000)
    tips.push(`Em média ${Math.round((total - api) / 1000)}s de cada execução são fora da API (comandos, testes, builds que o Claude roda). Testes e builds lentos do projeto deixam o agente lento.`)
  if (!tips.length) tips.push('Nada fora do normal: o tempo é quase todo do próprio modelo pensando e respondendo.')
  return { runs: list.length, startupMs: startup, totalMs: total, apiMs: api, waitMs: wait, contextTokens: ctx, mcp, tips }
}
