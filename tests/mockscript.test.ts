import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mockInitScript, mocksFrom, pathRegex } from '../src/shared/mockscript'

test('caminho do contrato vira regex que casa o fim da URL', () => {
  const re = new RegExp(pathRegex('/api/pedidos/{id}'))
  assert.ok(re.test('/v1/api/pedidos/42'))
  assert.ok(re.test('/api/pedidos/42/'))
  assert.ok(!re.test('/api/pedidos/42/itens'))
  assert.ok(new RegExp(pathRegex('/pedidos/:id?x=1')).test('/pedidos/7'))
})

test('mocks do contrato + extras (extra substitui o mesmo método e caminho)', () => {
  const contract = {
    endpoints: [
      { method: 'GET', path: '/api/pedidos', response: '[{"id":1}]' },
      { method: 'POST', path: '/api/pedidos', response: 'cria o pedido' }
    ],
    notes: '',
    updatedAt: 0,
    generatedAt: 0
  } as any
  const r = mocksFrom(contract, '[{"method":"get","path":"/api/pedidos","body":[]},{"path":"/api/me","body":{"nome":"Ana"}}]')
  assert.equal(r.error, undefined)
  assert.deepEqual(r.mocks.map((m) => `${m.method} ${m.path} ${JSON.stringify(m.body)}`), ['GET /api/pedidos []', 'GET /api/me {"nome":"Ana"}'])
  assert.match(mocksFrom(contract, '{x').error ?? '', /JSON inválido/)
})

test('script de mock responde fetch e deixa o resto passar', async () => {
  const calls: string[] = []
  const g: any = {
    location: { href: 'http://localhost:4200/' },
    sessionStorage: { getItem: () => null, setItem: () => undefined },
    console: { info: () => undefined },
    fetch: async (u: string) => {
      calls.push(String(u))
      return 'rede'
    },
    XMLHttpRequest: function () {},
    Response: class {
      constructor(public body: string, public init: any) {}
    },
    URL,
    ProgressEvent: class {}
  }
  g.window = g
  g.XMLHttpRequest.prototype = { open() {}, send() {}, setRequestHeader() {} }
  const src = mockInitScript([{ method: 'GET', path: '/api/me', status: 200, body: { nome: 'Ana' } }])
  new Function('window', 'location', 'sessionStorage', 'console', 'XMLHttpRequest', 'Response', 'URL', 'ProgressEvent', 'fetch', src)(
    g, g.location, g.sessionStorage, g.console, g.XMLHttpRequest, g.Response, URL, g.ProgressEvent, g.fetch
  )
  const r = await g.fetch('http://api.x/v1/api/me')
  assert.equal(r.body, '{"nome":"Ana"}')
  assert.equal(await g.fetch('/outra'), 'rede')
  assert.deepEqual(calls, ['/outra'])
  assert.match(g.__heliceMock.add('POST', '/api/x', 201, { ok: true }), /mock criado/)
})
