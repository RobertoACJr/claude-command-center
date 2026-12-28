import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { LocalPatch, OpResult, Project } from '../shared/types'
import { git } from './git'

/**
 * Patches locais por projeto: ajustes que você usa só na sua máquina (ex: apontar para a API local,
 * desligar um login) guardados fora do git. Dá para tirar antes de commitar e pôr de volta depois.
 * Ficam em <dados do app>/patches/<projeto>/<nome>.patch.
 */
const SAFE = /^[\w .-]{1,60}$/

function dirOf(root: string, p: Project): string {
  return join(root, 'patches', p.id.replace(/[^\w-]/g, '_'))
}

/** O patch está aplicado agora? (dá para desfazer = está aplicado) */
async function applied(p: Project, file: string): Promise<boolean> {
  return (await git(p.path, ['apply', '--check', '--reverse', file], 10_000)).ok
}

export async function patchList(root: string, p: Project): Promise<LocalPatch[]> {
  const dir = dirOf(root, p)
  if (!existsSync(dir)) return []
  const out: LocalPatch[] = []
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.patch')).sort()) {
    const file = join(dir, f)
    const text = readFileSync(file, 'utf8')
    const files = [...text.matchAll(/^diff --git a\/(\S+) b\//gm)].map((m) => m[1])
    out.push({ name: f.replace(/\.patch$/, ''), files, at: statSync(file).mtimeMs, applied: await applied(p, file) })
  }
  return out
}

/** Guarda as mudanças atuais (só dos arquivos escolhidos, ou todas) como um patch; com `remove`, tira elas do código */
export async function patchSave(root: string, p: Project, name: string, files: string[], remove: boolean): Promise<OpResult> {
  name = name.trim()
  if (!SAFE.test(name)) return { ok: false, message: 'Nome inválido (use letras, números, espaço, ponto ou traço).' }
  const paths = files.filter((f) => f && !f.startsWith('-') && !f.includes('..'))
  const diff = await git(p.path, ['diff', '--binary', 'HEAD', '--', ...paths], 30_000)
  if (!diff.ok) return { ok: false, message: 'Não consegui ler as mudanças: ' + diff.out.slice(-200) }
  if (!diff.out.trim()) return { ok: false, message: 'Nada mudado nesses arquivos (arquivos novos, ainda não adicionados ao git, não entram).' }
  const dir = dirOf(root, p)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${name}.patch`)
  writeFileSync(file, diff.out.endsWith('\n') ? diff.out : diff.out + '\n')
  if (remove) {
    const r = await git(p.path, ['apply', '--reverse', file], 30_000)
    if (!r.ok) return { ok: true, message: `Patch "${name}" salvo, mas não consegui tirar do código: ${r.out.slice(-200)}` }
  }
  return { ok: true, message: `Patch "${name}" salvo${remove ? ' e tirado do código' : ''}.` }
}

/** Põe (on) ou tira (off) o patch do código */
export async function patchToggle(root: string, p: Project, name: string, on: boolean): Promise<OpResult> {
  if (!SAFE.test(name)) return { ok: false, message: 'Nome inválido.' }
  const file = join(dirOf(root, p), `${name}.patch`)
  if (!existsSync(file)) return { ok: false, message: 'Patch não encontrado.' }
  // Aplica direto na pasta; se o código mudou em volta, tenta o merge de 3 vias
  let r = await git(p.path, on ? ['apply', file] : ['apply', '--reverse', file], 30_000)
  if (!r.ok && on) r = await git(p.path, ['apply', '--3way', file], 30_000)
  if (!r.ok) return { ok: false, message: `${on ? 'Não deu para aplicar' : 'Não deu para tirar'} "${name}": ${r.out.split('\n').slice(-3).join(' ')}` }
  return { ok: true, message: on ? `Patch "${name}" aplicado.` : `Patch "${name}" tirado do código (continua guardado).` }
}

export function patchDelete(root: string, p: Project, name: string): OpResult {
  if (!SAFE.test(name)) return { ok: false, message: 'Nome inválido.' }
  rmSync(join(dirOf(root, p), `${name}.patch`), { force: true })
  return { ok: true, message: `Patch "${name}" apagado.` }
}
