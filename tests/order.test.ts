import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reorder, sortDemands } from '../src/shared/order'

const d = (key: string, o: Record<string, unknown> = {}) => ({ id: key, key, updatedAt: 0, ...o }) as any

test('ordem por prioridade: alta, normal, depois, pausadas no fim; dentro, o rank', () => {
  const list = [d('A', { paused: { at: 1 }, priority: 'alta' }), d('B', { priority: 'baixa' }), d('C'), d('D', { priority: 'alta' }), d('E', { rank: 10 }), d('F', { rank: 5 })]
  assert.deepEqual(sortDemands(list).map((x) => x.key), ['D', 'F', 'E', 'C', 'B', 'A'])
  assert.deepEqual(sortDemands([d('WEB-10'), d('WEB-9')], 'card').map((x) => x.key), ['WEB-9', 'WEB-10'])
})

test('arrastar para cima de outro: nova ordem, salva só o que mudou', () => {
  const list = [d('A', { rank: 10 }), d('B', { rank: 20 }), d('C', { rank: 30 })]
  assert.deepEqual(reorder(list, 'C', 'A'), [
    { id: 'C', rank: 10 },
    { id: 'A', rank: 20 },
    { id: 'B', rank: 30 }
  ])
  assert.deepEqual(reorder(list, 'A', 'B'), [])
})
