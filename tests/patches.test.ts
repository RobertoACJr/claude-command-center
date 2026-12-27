import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')

test('patch local: guardar tirando do código, aplicar, tirar e apagar', async () => {
  const { patchList, patchSave, patchToggle, patchDelete } = await import('../src/main/patches')
  const dir = mkdtempSync(join(tmpdir(), 'patch-'))
  const root = mkdtempSync(join(tmpdir(), 'patch-root-'))
  g(dir, 'init', '-q', '-b', 'main')
  g(dir, 'config', 'user.email', 't@t')
  g(dir, 'config', 'user.name', 't')
  g(dir, 'config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'env.ts'), 'api = "prod"\n')
  writeFileSync(join(dir, 'b.ts'), 'b\n')
  g(dir, 'add', '.')
  g(dir, 'commit', '-q', '-m', 'init')
  const p = { id: 'p1', name: 'p', path: dir, vars: [] } as any
  writeFileSync(join(dir, 'env.ts'), 'api = "localhost"\n')
  writeFileSync(join(dir, 'b.ts'), 'b mexido\n')
  const s = await patchSave(root, p, 'api local', ['env.ts'], true)
  assert.equal(s.ok, true, s.message)
  assert.equal(read(join(dir, 'env.ts')), 'api = "prod"\n')
  assert.equal(read(join(dir, 'b.ts')), 'b mexido\n') // o outro arquivo não foi tocado
  let list = await patchList(root, p)
  assert.equal(list.length, 1)
  assert.deepEqual(list[0].files, ['env.ts'])
  assert.equal(list[0].applied, false)
  assert.equal((await patchToggle(root, p, 'api local', true)).ok, true)
  assert.equal(read(join(dir, 'env.ts')), 'api = "localhost"\n')
  list = await patchList(root, p)
  assert.equal(list[0].applied, true)
  assert.equal((await patchToggle(root, p, 'api local', false)).ok, true)
  assert.equal(read(join(dir, 'env.ts')), 'api = "prod"\n')
  assert.equal((await patchSave(root, p, '../x', [], false)).ok, false)
  patchDelete(root, p, 'api local')
  assert.equal((await patchList(root, p)).length, 0)
})
