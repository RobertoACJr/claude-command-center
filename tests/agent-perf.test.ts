import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizePerf } from '../src/main/perf'

test('desempenho: medianas e dicas do que deixa os agentes lentos', () => {
  const e = (o: object) => ({ at: 1, title: 't', startupMs: 12_000, totalMs: 90_000, apiMs: 40_000, contextTokens: 150_000, turns: 5, model: 'm', mcp: ['gmail', 'drive'], tools: 80, resumed: true, waitMs: 120_000, ...o })
  const s = summarizePerf([e({}), e({ startupMs: 10_000 }), e({ startupMs: 14_000 })])
  assert.equal(s.runs, 3)
  assert.equal(s.startupMs, 12_000)
  assert.deepEqual(s.mcp[0], { name: 'gmail', runs: 3 })
  const all = s.tips.join('\n')
  assert.match(all, /só para começar/)
  assert.match(all, /gmail, drive/)
  assert.match(all, /esperando você aprovar/)
  assert.match(all, /Compact/)
  assert.match(all, /fora da API/)
  const ok = summarizePerf([e({ startupMs: 2000, waitMs: 0, contextTokens: 20_000, resumed: false, totalMs: 30_000, apiMs: 25_000 }), e({ startupMs: 2000, waitMs: 0, contextTokens: 20_000, resumed: false, totalMs: 30_000, apiMs: 25_000 }), e({ startupMs: 2000, waitMs: 0, contextTokens: 20_000, resumed: false, totalMs: 30_000, apiMs: 25_000 })])
  assert.match(ok.tips[0], /Nada fora do normal/)
})
