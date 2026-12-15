// Projetos relacionados (ex: o back) lidos na branch do card, sem mexer na pasta de quem trabalha neles:
// uma cópia só leitura (git worktree, sem branch) parada no commit da branch WEB-123.
import { existsSync, rmSync } from 'fs'
import { join } from 'path'
import type { OpResult, Project, RelatedBranch } from '../shared/types'
import { fetchRemoteBranch, git, gitCheckout, gitInfo, remotesOf, SAFE_BRANCH } from './git'

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'projeto'

export function snapDir(base: string, p: Project, branch: string): string {
  return join(base, 'relacionados', `${slug(p.name)}-${p.id.slice(0, 6)}-${branch.replace(/[^\w.-]/g, '_')}`)
}

/** Commit da branch no projeto: local, senão no remoto da empresa (busca antes) */
async function branchCommit(p: Project, branch: string, fetch: boolean): Promise<{ commit: string; where: 'local' | 'remoto' } | null> {
  const { company } = remotesOf(p)
  if (fetch) await fetchRemoteBranch(p, company, branch)
  const local = await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`], 4000)
  const remote = await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/remotes/${company}/${branch}^{commit}`], 4000)
  // O que for mais novo: o remoto pode ter commits do colega que a branch local ainda não tem
  if (local.ok && remote.ok) {
    const l = local.out.trim()
    const r = remote.out.trim()
    if (l === r) return { commit: l, where: 'local' }
    const remoteAhead = (await git(p.path, ['merge-base', '--is-ancestor', l, r], 4000)).ok
    return remoteAhead ? { commit: r, where: 'remoto' } : { commit: l, where: 'local' }
  }
  if (local.ok) return { commit: local.out.trim(), where: 'local' }
  if (remote.ok) return { commit: remote.out.trim(), where: 'remoto' }
  return null
}

/**
 * Pasta para a IA ler o projeto relacionado na branch do card:
 * - você já está nessa branch no projeto → a própria pasta (com o que ainda não tem commit);
 * - a branch existe (local ou no remoto) → cópia só leitura atualizada no commit dela;
 * - não existe → null (a IA lê a pasta como está).
 */
export async function relatedSnapshot(p: Project, branch: string, base: string): Promise<{ dir: string; commit: string; own: boolean } | null> {
  if (!p.path || !SAFE_BRANCH.test(branch)) return null
  const info = await gitInfo(p)
  if (!info) return null
  if (info.branch === branch) return { dir: p.path, commit: '', own: true }
  const c = await branchCommit(p, branch, true)
  if (!c) return null
  const dir = snapDir(base, p, branch)
  if (existsSync(dir)) {
    const head = await git(dir, ['rev-parse', 'HEAD'], 4000)
    if (head.ok && head.out.trim() === c.commit) return { dir, commit: c.commit, own: false }
    const r = await git(dir, ['checkout', '--detach', '--force', c.commit], 60_000)
    if (r.ok) return { dir, commit: c.commit, own: false }
    // Cópia estragada: refaz
    await git(p.path, ['worktree', 'remove', '--force', dir], 30_000)
    rmSync(dir, { recursive: true, force: true })
    await git(p.path, ['worktree', 'prune'], 10_000)
  }
  const add = await git(p.path, ['worktree', 'add', '--detach', dir, c.commit], 120_000)
  return add.ok ? { dir, commit: c.commit, own: false } : null
}

export async function removeSnapshot(p: Project, branch: string, base: string): Promise<void> {
  const dir = snapDir(base, p, branch)
  if (!existsSync(dir)) return
  await git(p.path, ['worktree', 'remove', '--force', dir], 30_000)
  rmSync(dir, { recursive: true, force: true })
  await git(p.path, ['worktree', 'prune'], 10_000)
}

/** Situação de um projeto relacionado em relação à branch do card (para a tela) */
export async function relatedStatus(p: Project, branch: string): Promise<RelatedBranch> {
  const info = await gitInfo(p)
  if (!info) return { projectId: p.id, name: p.name, current: null, exists: false, where: null, changed: 0, isGit: false }
  const c = await branchCommit(p, branch, false)
  return { projectId: p.id, name: p.name, current: info.branch, exists: !!c, where: c?.where ?? null, changed: info.changed, isGit: true }
}

/** Põe o projeto relacionado na branch do card (busca do remoto se ainda não tem local) */
export async function checkoutRelated(p: Project, branch: string): Promise<OpResult> {
  if (!SAFE_BRANCH.test(branch)) return { ok: false, message: 'Nome de branch inválido.' }
  const { company } = remotesOf(p)
  await fetchRemoteBranch(p, company, branch)
  const hasLocal = (await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], 4000)).ok
  if (!hasLocal) {
    const hasRemote = (await git(p.path, ['rev-parse', '--verify', '--quiet', `refs/remotes/${company}/${branch}`], 4000)).ok
    if (!hasRemote) return { ok: false, message: `${p.name}: a branch ${branch} não existe (nem local, nem em ${company}).` }
    const r = await git(p.path, ['checkout', '-b', branch, '--track', `${company}/${branch}`], 30_000)
    if (!r.ok) {
      if (/would be overwritten|local changes/i.test(r.out)) return { ok: false, message: `${p.name}: tem alterações sem commit. Faça commit ou stash antes.` }
      return { ok: false, message: `${p.name}: o git recusou: ${r.out.split('\n').slice(-2).join(' ')}` }
    }
    return { ok: true, message: `${p.name}: agora em ${branch} (veio de ${company}).` }
  }
  const r = await gitCheckout(p, branch)
  if (!r.ok) return { ok: false, message: `${p.name}: ${r.message}` }
  // Já tinha local: traz o que o colega subiu (só avança, sem merge)
  const pull = await git(p.path, ['merge', '--ff-only', `${company}/${branch}`], 30_000)
  return { ok: true, message: `${p.name}: agora em ${branch}${pull.ok && !/Already up to date|Já está atualizado/i.test(pull.out) ? ' (atualizada com o remoto)' : ''}.` }
}
