// "Mandar para testes": junta a branch da demanda na branch de testes (ex: homolog) do remoto da empresa e envia.
// Faz tudo numa cópia temporária (worktree): a sua pasta e a branch em que você está não mudam.
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { OpResult, Project } from '../shared/types'
import { fetchRemoteBranch, git, remotesOf } from './git'

const SAFE_BRANCH = /^[\w./-]+$/

export type TestStage = 'testes' | 'beta'

/** Branch de testes (variável branch_testes) ou de beta (branch_beta) do projeto; '' se não configurada */
export function testBranchOf(p: Project, stage: TestStage = 'testes'): string {
  const v = p.vars.find((x) => x.key === `branch_${stage}`)?.value.trim() ?? ''
  return SAFE_BRANCH.test(v) && !v.startsWith('-') ? v : ''
}

/** dryRun: só confere se junta sem conflito (nada é enviado) */
export async function mergeIntoTestBranch(
  p: Project,
  from: string,
  stage: TestStage = 'testes',
  dryRun = false
): Promise<OpResult & { conflicts?: string[] }> {
  const target = testBranchOf(p, stage)
  const label = from
  if (!target) return { ok: false, message: `Configure a branch de ${stage} do projeto (variável branch_${stage}, ex: ${stage === 'beta' ? 'beta' : 'homolog'}).` }
  if (!SAFE_BRANCH.test(from) || from.startsWith('-')) return { ok: false, message: 'Branch inválida.' }
  if (from === target) return { ok: false, message: 'A branch da demanda é a própria branch de testes.' }
  if (!(await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${from}`], 4000)).ok) {
    return { ok: false, message: `A branch ${from} não existe neste PC.` }
  }
  const { company } = remotesOf(p)
  if (!(await fetchRemoteBranch(p, company, target))) return { ok: false, message: `Não consegui buscar ${company}/${target} (a branch existe lá?).` }
  // Aviso: o que está sem commit não vai junto
  const cur = (await git(p.path, ['rev-parse', '--abbrev-ref', 'HEAD'], 4000)).out.trim()
  const dirty = cur === from && !!(await git(p.path, ['status', '--porcelain'], 8000)).out.trim()
  const dir = mkdtempSync(join(tmpdir(), 'helice-testes-'))
  const cleanup = async () => {
    await git(p.path, ['worktree', 'remove', '--force', dir], 60_000)
    await git(p.path, ['worktree', 'prune'], 10_000)
    rmSync(dir, { recursive: true, force: true })
  }
  try {
    const add = await git(p.path, ['worktree', 'add', '--detach', dir, `refs/remotes/${company}/${target}`], 120_000)
    if (!add.ok) return { ok: false, message: `Não consegui preparar a cópia: ${add.out.split('\n').slice(-1)[0]}` }
    const already = await git(dir, ['merge-base', '--is-ancestor', from, 'HEAD'], 10_000)
    if (already.ok) return { ok: true, message: `A ${target} já tem tudo da ${from}.` }
    const m = await git(dir, ['merge', '--no-ff', '--no-edit', '-m', `Merge ${label} em ${target}`, from], 120_000)
    if (!m.ok) {
      const conflicts = (await git(dir, ['diff', '--name-only', '--diff-filter=U'], 10_000)).out.split('\n').filter(Boolean)
      await git(dir, ['merge', '--abort'], 20_000)
      return {
        ok: false,
        message: conflicts.length
          ? `A ${from} conflita com a ${target} em ${conflicts.length} arquivo(s): ${conflicts.slice(0, 6).join(', ')}${conflicts.length > 6 ? '…' : ''}. ${dryRun ? 'Resolva antes de mandar.' : 'Nada foi enviado; resolva no terminal ou atualize a branch antes.'}`
          : `O merge falhou: ${m.out.split('\n').slice(-2).join(' ')}`,
        conflicts
      }
    }
    if (dryRun) return { ok: true, message: `A ${from} junta na ${target} sem conflito.${dirty ? ' (O que está sem commit não conta.)' : ''}` }
    const push = await git(dir, ['push', company, `HEAD:refs/heads/${target}`], 180_000)
    if (!push.ok) return { ok: false, message: `O merge deu certo, mas o push para ${company}/${target} falhou: ${push.out.split('\n').slice(-2).join(' ')}` }
    return { ok: true, message: `${from} juntada na ${target} (${company}) e enviada.${dirty ? ' Atenção: o que estava sem commit não foi junto.' : ''}` }
  } finally {
    await cleanup()
  }
}
