import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeRuns, tempDir, useTempUserData } from './helpers'

useTempUserData()
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DemandManager, normDemand, demandContext } = require('../src/main/demands') as typeof import('../src/main/demands')

test('tipos de demanda: aceita os cinco e cai em funcionalidade no resto', () => {
  for (const t of ['feature', 'melhoria', 'bug', 'refatoracao', 'tarefa']) assert.equal(normDemand({ key: 'A-1', type: t as any }).type, t)
  assert.equal(normDemand({ key: 'A-1', type: 'xpto' as any }).type, 'feature')
})

test('o tipo e as respostas do refinamento entram no contexto do Claude', () => {
  const ctx = demandContext(normDemand({ key: 'A-1', type: 'refatoracao' as any, doubtsAnswers: 'O filtro vale só para admin.' }))
  assert.match(ctx, /## Tipo da demanda/)
  assert.match(ctx, /comportamento/i)
  assert.match(ctx, /## Respostas do refinamento/)
  assert.match(ctx, /só para admin/)
  assert.doesNotMatch(demandContext(normDemand({ key: 'A-2' })), /Respostas do refinamento/)
})

test('dúvidas editadas e respostas são gravadas; análise editada à mão fica na linha do tempo', () => {
  const m = new DemandManager(tempDir(), fakeRuns() as any, () => {})
  m.save(normDemand({ id: 'x', key: 'A-3', doubtsText: '- pode?', doubtsAnswers: 'pode' }))
  assert.equal(m.get('x')!.doubtsText, '- pode?')
  assert.equal(m.get('x')!.doubtsAnswers, 'pode')
  // A tela não consegue sobrescrever a análise pelo save comum
  m.save({ ...m.get('x')!, analysis: 'hack' })
  assert.equal(m.get('x')!.analysis, '')
  assert.equal(m.setText('x', 'analysis', '## Nova análise').ok, true)
  assert.equal(m.get('x')!.analysis, '## Nova análise')
  assert.match(m.get('x')!.timeline.at(-1)!.text, /editada à mão/)
})
