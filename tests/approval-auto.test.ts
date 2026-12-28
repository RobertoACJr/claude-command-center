import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isRisky } from '../src/main/approval'
import { contractChanges, integratePrompt } from '../src/shared/contract'

test('aprovar tudo: push, apagar e reset continuam perguntando', () => {
  for (const c of ['git push origin x', 'git reset --hard HEAD~1', 'rm -rf dist', 'sudo apt install x', 'git clean -fd', 'git branch -D velha']) assert.equal(isRisky('Bash', { command: c }), true, c)
  for (const c of ['npm test', 'git status', 'git commit -m x', 'ls -la', 'npx tsc --noEmit']) assert.equal(isRisky('Bash', { command: c }), false, c)
  assert.equal(isRisky('Edit', { file_path: 'a.ts' }), false)
})

test('integrar contrato: diz o que mudou desde a última integração', () => {
  const ep = (m: string, p: string, response = '{}') => ({ id: p, method: m as any, path: p, purpose: '', request: '', response, errors: '', status: 'existe' as const, backNote: '', agreed: false })
  const prev = { endpoints: [ep('GET', '/a'), ep('GET', '/b'), ep('POST', '/c')], notes: '', updatedAt: 1, generatedAt: 1 }
  const cur = { endpoints: [ep('GET', '/a'), ep('GET', '/b', '{"total":1}'), ep('PUT', '/d')], notes: '', updatedAt: 2, generatedAt: 1 }
  assert.deepEqual(contractChanges(prev, cur), { added: ['PUT /d'], removed: ['POST /c'], changed: ['GET /b'] })
  const p = integratePrompt('MAS-1', cur, prev, 'front')
  assert.match(p, /Novos: PUT \/d/)
  assert.match(p, /Alterados: GET \/b/)
  assert.match(p, /Removidos do contrato: POST \/c/)
  assert.match(p, /chamadas à API do front/)
  assert.match(integratePrompt('MAS-1', cur, null, 'back'), /Primeira integração/)
})
