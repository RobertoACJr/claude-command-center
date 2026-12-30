import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useTempUserData } from './helpers'

useTempUserData()
const { journalLines } = require('../src/main/crashlog') as typeof import('../src/main/crashlog')

test('relatório de falhas: do journal só entram as linhas que explicam o travamento', () => {
  const raw = [
    '2026-12-29T22:49:05-0400 pc systemd-logind[900]: The system will power off now!',
    '2026-12-29T22:49:05-0400 pc NetworkManager[800]: wifi MinhaRede conectada',
    '2026-12-29T22:49:07-0400 pc kernel: traps: claude-command[1] trap int3'
  ].join('\n')
  const out = journalLines(raw)
  assert.equal(out.length, 2)
  assert.ok(!out.join().includes('MinhaRede'))
})
