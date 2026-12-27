import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseIntent } from '../src/shared/intent'

test('comandos falados: deploy, abrir, arquivar, aguardando', () => {
  const [d] = parseIntent('Sobe o card MAS-7667 em HMG hub, front e back.')
  assert.equal(d.kind, 'deploy')
  if (d.kind === 'deploy') {
    assert.equal(d.card, 'MAS-7667')
    assert.equal(d.environment, 'HMG hub')
    assert.match(d.summary, /front e back/)
  }
  // ditado costuma sair sem hífen
  const [d2] = parseIntent('subir mas 7667 em beta')
  assert.ok(d2.kind === 'deploy' && d2.card === 'MAS-7667' && d2.environment === 'beta')
  assert.deepEqual(parseIntent('abre a demanda WEB-482'), [{ kind: 'open', key: 'WEB-482' }])
  assert.deepEqual(parseIntent('arquiva a WEB-482'), [{ kind: 'archive', key: 'WEB-482' }])
  assert.deepEqual(parseIntent('WEB-482 aguardando code review'), [{ kind: 'wait', key: 'WEB-482', reason: 'review' }])
  assert.deepEqual(parseIntent('oi'), [])
})
