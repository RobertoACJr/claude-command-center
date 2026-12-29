import { test } from 'node:test'
import assert from 'node:assert/strict'
import { focusFirst, isOnBranch } from '../src/shared/order'

test('demanda em foco: a da branch atual', () => {
  assert.equal(isOnBranch({ key: 'MAS-7667' }, 'MAS-7667'), true)
  assert.equal(isOnBranch({ key: 'MAS-7667' }, 'feature/mas-7667-login'), true)
  assert.equal(isOnBranch({ key: 'MAS-76' }, 'feature/MAS-7667'), false)
  assert.equal(isOnBranch({ key: 'MAS-7667' }, 'main'), false)
  assert.equal(isOnBranch({ key: 'MAS-7667' }, null), false)
  assert.deepEqual(focusFirst([{ key: 'A-1' }, { key: 'B-2' }, { key: 'C-3' }], 'B-2').map((d) => d.key), ['B-2', 'A-1', 'C-3'])
})
