// Botão "Rodar testes": da demanda (só os testes ligados aos arquivos que ela mudou) ou do projeto inteiro.
import type { Demand, OpResult, Project, RunEvent, TestResult } from '../shared/types'
import { git, gitInfo, remotesOf } from './git'
import type { RunManager } from './runner'

/** Arquivos que costumam ter teste (código), sem lock, imagem, markdown… */
const CODE = /\.(m?[jt]sx?|vue|svelte|php|py|rb|go|rs|java|kt|cs|dart|ex|exs)$/i

/** Aspas duplas valem no bash, no cmd e no PowerShell. Nomes com aspas, $ ou crase (raros) ficam de fora */
const q = (f: string) => `"${f}"`
const SAFE_NAME = /^[^"$`]+$/

/** Comando dos testes da demanda: troca {arquivos} pelos arquivos alterados */
export function relatedCommand(template: string, files: string[]): string {
  const list = files.filter((f) => SAFE_NAME.test(f)).map(q).join(' ')
  return template.includes('{arquivos}') ? template.split('{arquivos}').join(list) : `${template} ${list}`
}

/** Testes do projeto: testCommand, senão o comando de verificação */
export function allTestsCommand(p: Project): string {
  return (p.testCommand || p.checkCommand || '').trim()
}

/** Arquivos que a demanda mudou: commits da branch contra a principal + o que está sem commit (se estiver nela) */
export async function demandFiles(p: Project, d: Demand): Promise<string[]> {
  const { company } = remotesOf(p)
  const cur = (await git(p.path, ['rev-parse', '--abbrev-ref', 'HEAD'], 4000)).out.trim()
  const has = (await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${d.key}`], 4000)).ok
  const files = new Set<string>()
  if (has) {
    const info = await gitInfo(p)
    const remoteBase = info && (await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/remotes/${company}/${info.base}`], 4000)).ok
    const base = info ? (remoteBase ? `${company}/${info.base}` : info.base) : 'HEAD'
    const r = await git(p.path, ['diff', '--name-only', '--diff-filter=d', `${base}...${d.key}`], 20_000)
    if (r.ok) r.out.split('\n').forEach((f) => f.trim() && files.add(f.trim()))
  }
  if (cur === d.key || !has) {
    const st = await git(p.path, ['status', '--porcelain'], 8000)
    for (const l of st.out.split('\n')) {
      const f = l.slice(3).trim().replace(/^.* -> /, '')
      if (f && !l.startsWith(' D') && !l.startsWith('D ')) files.add(f.replace(/^"|"$/g, ''))
    }
  }
  return [...files].filter((f) => CODE.test(f))
}

export class TestRunner {
  private running = new Map<string, { demandId?: string; projectId: string; scope: TestResult['scope']; command: string; out: string[]; startedAt: number }>()

  constructor(
    private d: {
      runs: RunManager
      projects: () => Project[]
      demand: (id: string) => Demand | undefined
      /** Guarda o resultado na demanda (linha do tempo + último resultado) */
      saveResult: (demandId: string, r: TestResult) => void
      onProjectResult?: (projectId: string, r: TestResult) => void
    }
  ) {}

  async run(projectId: string, scope: TestResult['scope'], demandId?: string): Promise<OpResult & { runId?: string }> {
    const p = this.d.projects().find((x) => x.id === projectId)
    if (!p?.path) return { ok: false, message: 'Projeto não encontrado.' }
    const dm = demandId ? this.d.demand(demandId) : undefined
    if (demandId && !dm) return { ok: false, message: 'Demanda não encontrada.' }
    if ([...this.running.values()].some((r) => r.projectId === projectId)) return { ok: false, message: 'Os testes deste projeto já estão rodando.' }
    let command = allTestsCommand(p)
    let detail = 'todos os testes'
    if (scope === 'demanda') {
      if (!dm) return { ok: false, message: 'Escolha a demanda.' }
      const files = await demandFiles(p, dm)
      const tpl = (p.testRelatedCommand || '').trim()
      if (!files.length) return { ok: false, message: 'A demanda ainda não mudou nenhum arquivo de código.' }
      if (tpl) {
        command = relatedCommand(tpl, files)
        detail = `testes ligados a ${files.length} arquivo(s)`
      } else detail = 'todos os testes (configure no projeto o comando dos testes relacionados para rodar só os da demanda)'
    }
    if (!command) return { ok: false, message: 'Configure no projeto o comando de testes (ex: npm test).' }
    const runId = this.d.runs.start({
      kind: 'terminal',
      tab: dm ? `demand:${dm.id}` : `project:${p.id}`,
      title: `Testes · ${dm?.key ?? p.name}`,
      content: command,
      cwd: p.path,
      projectId: p.id,
      origin: dm ? 'demanda' : 'projeto'
    })
    this.running.set(runId, { demandId: dm?.id, projectId: p.id, scope, command, out: [], startedAt: Date.now() })
    return { ok: true, message: `Rodando ${detail}…`, runId }
  }

  isRunning(projectId: string): boolean {
    return [...this.running.values()].some((r) => r.projectId === projectId)
  }

  handleRunEvent(e: RunEvent): void {
    const r = this.running.get(e.runId)
    if (!r) return
    if (e.type === 'lines') {
      for (const l of e.lines) if (l.kind !== 'info') r.out.push(l.text)
      if (r.out.length > 600) r.out.splice(0, r.out.length - 600)
      return
    }
    if (e.type !== 'exit') return
    this.running.delete(e.runId)
    const res: TestResult = {
      ok: !e.killed && e.code === 0,
      killed: !!e.killed,
      at: Date.now(),
      ms: Date.now() - r.startedAt,
      scope: r.scope,
      command: r.command,
      output: r.out.join('\n').slice(-6000)
    }
    if (r.demandId) this.d.saveResult(r.demandId, res)
    else this.d.onProjectResult?.(r.projectId, res)
  }
}
