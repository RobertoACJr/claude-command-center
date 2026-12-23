import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()

test('guardar e trocar de branch, listar, recuperar e apagar o guardado', async () => {
  const { stashAndCheckout, stashList, stashApply, stashDrop } = await import('../src/main/git')
  const dir = mkdtempSync(join(tmpdir(), 'stash-'))
  g(dir, 'init', '-q', '-b', 'main')
  g(dir, 'config', 'user.email', 't@t')
  g(dir, 'config', 'user.name', 't')
  writeFileSync(join(dir, 'a.txt'), 'v1\n')
  g(dir, 'add', '.')
  g(dir, 'commit', '-q', '-m', 'init')
  g(dir, 'branch', 'MAS-1')
  const p = { id: 'p', name: 'p', path: dir, vars: [] } as any
  // alteração + arquivo novo na main
  writeFileSync(join(dir, 'a.txt'), 'mexido\n')
  writeFileSync(join(dir, 'novo.txt'), 'n\n')
  const r = await stashAndCheckout(p, 'MAS-1')
  assert.equal(r.ok, true, r.message)
  assert.equal(g(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'MAS-1')
  assert.equal(g(dir, 'status', '--porcelain'), '')
  const list = await stashList(p)
  assert.equal(list.length, 1)
  assert.equal(list[0].branch, 'main')
  assert.match(list[0].message, /main → MAS-1/)
  // volta para a main e recupera
  g(dir, 'checkout', '-q', 'main')
  const back = await stashApply(p, list[0].ref, true)
  assert.equal(back.ok, true, back.message)
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8').trim(), 'mexido')
  assert.equal((await stashList(p)).length, 0)
  // ref inválida não passa
  assert.equal((await stashDrop(p, 'stash@{0}; rm -rf /')).ok, false)
  // branch que não existe: não troca e devolve o que guardou
  const bad = await stashAndCheckout(p, 'nao-existe')
  assert.equal(bad.ok, false)
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8').trim(), 'mexido')
  assert.equal((await stashList(p)).length, 0)
})
