import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BranchFollower } from '../src/main/follow'
import { prStatusOf } from '../src/main/demands'

test('jornada segue a branch e volta depois da inatividade, mas não depois de parar à mão', async () => {
  let branch = 'main'
  let active: string | null = null
  const started: string[] = []
  const p = { id: 'p', name: 'web', path: '/x' } as any
  const ds = [{ id: 'a', key: 'WEB-1', projectId: 'p', status: 'dev' }, { id: 'b', key: 'WEB-2', projectId: 'p', status: 'dev' }] as any
  const f = new BranchFollower({ branchOf: async () => branch, projects: () => [p], demands: () => ds, active: () => active, start: (d) => (started.push(d.key), (active = d.id)) })
  await f.tick(true) // primeira leitura: não conta como troca
  assert.deepEqual(started, [])
  branch = 'feature/WEB-1'
  const r = await f.tick(true)
  assert.equal(r.changed?.demand.key, 'WEB-1')
  assert.deepEqual(started, ['WEB-1'])
  active = null // pausou por inatividade
  await f.tick(false) // ainda parado no PC
  assert.deepEqual(started, ['WEB-1'])
  await f.tick(true) // voltou
  assert.deepEqual(started, ['WEB-1', 'WEB-1'])
  active = null
  f.stoppedByUser()
  await f.tick(true)
  assert.deepEqual(started, ['WEB-1', 'WEB-1'])
  branch = 'WEB-2'
  await f.tick(true)
  assert.deepEqual(started, ['WEB-1', 'WEB-1', 'WEB-2'])
})

test('situação do PR: revisão e checks', () => {
  assert.deepEqual(prStatusOf({ state: 'OPEN', isDraft: false, reviewDecision: 'APPROVED', statusCheckRollup: [{ conclusion: 'SUCCESS', status: 'COMPLETED' }] }, 5), { state: 'OPEN', draft: false, review: 'APPROVED', checks: 'ok', at: 5 })
  assert.equal(prStatusOf({ state: 'OPEN', statusCheckRollup: [{ conclusion: 'FAILURE', status: 'COMPLETED' }, { status: 'IN_PROGRESS' }] })!.checks, 'fail')
  assert.equal(prStatusOf({ state: 'OPEN', statusCheckRollup: [{ status: 'IN_PROGRESS', conclusion: '' }] })!.checks, 'pending')
  assert.equal(prStatusOf({ state: 'OPEN', statusCheckRollup: [] })!.checks, '')
  assert.equal(prStatusOf({ state: 'X' }), null)
})
