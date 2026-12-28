import { test } from 'node:test'
import assert from 'node:assert/strict'

test('acrescentar fases: o plano atual fica e as novas vão para o fim, com desfazer', async () => {
  const { appendPhases, appendPrompt, normPhase } = await import('../src/main/plan')
  const old = { phases: [normPhase({ title: 'A', prompt: 'a', status: 'feita' }), normPhase({ title: 'B', prompt: 'b', status: 'pendente' })], mode: 'manual' as const, running: false, createdAt: 1 }
  const out = appendPhases(old as any, [normPhase({ title: 'C', prompt: 'c', status: 'pendente' })])
  assert.deepEqual(out.phases.map((p) => p.title), ['A', 'B', 'C'])
  assert.equal(out.phases[1].status, 'pendente')
  assert.equal(out.phases[2].round, 2)
  assert.ok(out.prev)
  const prompt = appendPrompt('CTX', { design: 'desenho', plan: old as any }, 'exportar CSV')
  assert.match(prompt, /\[pendente\] B/)
  assert.match(prompt, /ACRESCENTAR[\s\S]*exportar CSV/)
  assert.doesNotMatch(prompt, /Divida a implementação/)
  assert.match(prompt, /estPct/)
})
