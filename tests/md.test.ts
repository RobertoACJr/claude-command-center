import { test } from 'node:test'
import assert from 'node:assert/strict'
const { parseMd, parseInline, splitRow } = require('../src/shared/md') as typeof import('../src/shared/md')

test('markdown: tabela com código e barra escapada, negrito, linha e lista numerada', () => {
  const b = parseMd(
    '---\n## Desenho\n| Achado | Onde |\n|---|:---:|\n| A `a|b` **não** | `x.js:9` |\n| só uma\n\n1. um\n2. dois\n- [x] feito'
  )
  assert.deepEqual(b.map((x) => x.t), ['hr', 'h', 'table', 'gap', 'li', 'li', 'li'])
  const t = b[2] as any
  assert.equal(t.rows.length, 2)
  assert.equal(t.align[1], 'c')
  assert.deepEqual(t.rows[0][0].map((x: any) => x.t), ['text', 'code', 'text', 'b'])
  assert.equal(t.rows[1].length, 2, 'linha curta completa as colunas')
  assert.equal((b[4] as any).num, '1')
  assert.equal((b[6] as any).check, true)
  assert.deepEqual(splitRow('| a \\| b | c |'), ['a | b', 'c'])
})

test('markdown inline: nome_com_sublinhado não vira itálico; link só http', () => {
  assert.deepEqual(parseInline('get_venda_json'), [{ t: 'text', v: 'get_venda_json' }])
  assert.equal(parseInline('*itálico* e _também_').filter((x) => x.t === 'i').length, 2)
  assert.equal(parseInline('[doc](https://x.com)')[0].t, 'link')
  assert.equal(parseInline('[x](javascript:alert(1))')[0].t, 'text')
  assert.equal(parseInline('2 * 3 * 4').length, 1, 'asterisco com espaço é texto')
})
