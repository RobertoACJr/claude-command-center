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

test('tipos novos, status em revisão, aguardando, arquivada e oculta', () => {
  for (const t of ['hotfix', 'investigacao', 'suporte', 'documentacao', 'testes']) assert.equal(normDemand({ key: 'A-1', type: t as any }).type, t)
  assert.equal(normDemand({ key: 'A-1', status: 'revisao' as any }).status, 'revisao')
  const d = normDemand({ key: 'A-1', waiting: { reason: 'review', at: 5, note: '  o Zé  ' } as any, archived: { at: 9 } as any, hidden: true })
  assert.deepEqual(d.waiting, { reason: 'review', at: 5, note: 'o Zé' })
  assert.deepEqual(d.archived, { at: 9 })
  assert.equal(d.hidden, true)
  assert.equal(normDemand({ key: 'A-1', waiting: { reason: 'xpto', at: 1 } as any }).waiting, null)
  // Hotfix usa a investigação de causa do bug
  assert.match(demandContext(normDemand({ key: 'A-1', type: 'hotfix' as any, context: 'quebrou' })), /Como reproduzir/)
  // Esperando outros não conta como parada; aparece no fim do dia
  const { buildDayEnd } = require('../src/main/daily') as typeof import('../src/main/daily')
  const now = Date.now()
  const txt = buildDayEnd({
    now,
    staleDays: 3,
    queue: [],
    demands: [normDemand({ key: 'W-9', status: 'dev' as any, createdAt: now - 9 * 86_400_000, waiting: { reason: 'resposta', at: now - 2 * 86_400_000, note: 'PO' } as any })]
  })
  assert.match(txt, /Esperando outros:\n- W-9: aguardando resposta \(PO\) há 2 dia/)
  assert.doesNotMatch(txt, /parada há/)
})

test('documentos: ler e editar só os da própria demanda', () => {
  const m = new DemandManager(tempDir(), fakeRuns() as any, () => {})
  m.save(normDemand({ id: 'dd', key: 'D-1' }))
  assert.equal(m.addDoc('dd', 'nota.md', '# Oi\n\ntexto').ok, true)
  const doc = m.get('dd')!.docs![0]
  assert.equal(m.readDoc('dd', doc.id).text, '# Oi\n\ntexto')
  assert.equal(m.writeDoc('dd', doc.id, '# Oi\r\n\r\nnovo').ok, true)
  assert.equal(m.readDoc('dd', doc.id).text, '# Oi\n\nnovo')
  assert.equal(m.readDoc('dd', 'outro').ok, false)
  assert.equal(m.writeDoc('dd', doc.id, '   ').ok, false)
})
