import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractQuestions, pendingQuestions, questionsForSharing } from '../src/shared/questions'

test('perguntas: separa a seção e acha as soltas no fim', () => {
  const t = 'Corrigi o filtro em pedidos.ts.\n\n### Perguntas para você\n1. O botão limpar deve zerar a data também?\n2. Mantém a ordenação?\n\n### Como conferir\nAbra /pedidos'
  const r = extractQuestions(t)
  assert.deepEqual(r.questions, ['O botão limpar deve zerar a data também?', 'Mantém a ordenação?'])
  assert.doesNotMatch(r.body, /botão limpar/)
  assert.match(r.body, /Como conferir/)
  const solto = extractQuestions('Feito.\n\nQuer que eu também ajuste a tela de detalhes?')
  assert.deepEqual(solto.questions, ['Quer que eu também ajuste a tela de detalhes?'])
  assert.deepEqual(extractQuestions('```\nif (a?) b\nx?\n```\nPronto.').questions, [])
  assert.deepEqual(pendingQuestions({ devLog: [{ role: 'ai', text: t, at: 1 }] }).length, 2)
  assert.deepEqual(pendingQuestions({ devLog: [{ role: 'ai', text: t, at: 1 }, { role: 'user', text: 'sim', at: 2 }] }), [])
})

test('perguntas para mandar a alguém: card, título e lista, sem marcação', () => {
  const d = { key: 'MAS-1', title: 'Filtro', jira: null } as any
  assert.equal(questionsForSharing(d, ['Zera a `data`?', '**Mantém** a ordem?']), 'MAS-1 · Filtro\n\n1. Zera a data?\n2. Mantém a ordem?')
  assert.equal(questionsForSharing(d, ['Só uma?']), 'MAS-1 · Filtro\n\nSó uma?')
})
