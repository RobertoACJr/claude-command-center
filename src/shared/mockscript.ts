import type { ApiContract } from './types'
import { mockOf } from './contract'

export interface ApiMock {
  method: string
  path: string
  status: number
  body: unknown
}

/** "/api/pedidos/{id}" ou "/pedidos/:id" → regex que casa o fim do caminho (a base da API pode mudar) */
export function pathRegex(path: string): string {
  const clean = path.trim().split('?')[0].replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '')
  const parts = clean.split('/').map((seg) => (/^(\{[^}]+\}|:[\w-]+)$/.test(seg) ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  return `${parts.join('/')}/?$`
}

/** Mocks a partir do contrato (endpoints com resposta em JSON) + os extras que você escreveu */
export function mocksFrom(contract: ApiContract | null | undefined, extra: string): { mocks: ApiMock[]; error?: string } {
  const mocks: ApiMock[] = []
  for (const e of contract?.endpoints ?? []) {
    const body = mockOf(e)
    if (body !== undefined && e.path.trim()) mocks.push({ method: e.method, path: e.path, status: 200, body })
  }
  if (extra.trim()) {
    try {
      const arr = JSON.parse(extra)
      if (!Array.isArray(arr)) return { mocks, error: 'Mocks extras: precisa ser uma lista JSON [{ "method", "path", "status", "body" }].' }
      for (const x of arr) {
        if (!x || typeof x.path !== 'string') continue
        // Extra com o mesmo método+caminho substitui o do contrato
        const m = { method: String(x.method ?? 'GET').toUpperCase(), path: x.path, status: Number(x.status) || 200, body: x.body ?? null }
        const i = mocks.findIndex((o) => o.method === m.method && o.path === m.path)
        if (i >= 0) mocks[i] = m
        else mocks.push(m)
      }
    } catch (e) {
      return { mocks, error: `Mocks extras: JSON inválido (${(e as Error).message}).` }
    }
  }
  return { mocks }
}

/**
 * Script que roda na página antes do app (--init-script do Playwright): troca fetch e XMLHttpRequest
 * para responder os caminhos com mock. O resto vai para a rede normal. O Claude pode criar mocks na
 * hora com window.__heliceMock.add(método, caminho, status, corpo) (ficam até o fim do teste).
 */
export function mockInitScript(mocks: ApiMock[]): string {
  const data = JSON.stringify(mocks.map((m) => ({ method: m.method.toUpperCase(), re: pathRegex(m.path), path: m.path, status: m.status, body: m.body })))
  return `(() => {
  const KEY = 'helice-mocks'
  let extra = []
  try { extra = JSON.parse(sessionStorage.getItem(KEY) || '[]') } catch {}
  const MOCKS = ${data}.concat(extra)
  const find = (method, url) => {
    try {
      const u = new URL(String(url), location.href)
      const m = String(method || 'GET').toUpperCase()
      for (let i = MOCKS.length - 1; i >= 0; i--) if (MOCKS[i].method === m && new RegExp(MOCKS[i].re).test(u.pathname)) return MOCKS[i]
    } catch {}
    return null
  }
  const toRe = (p) => String(p).split('?')[0].replace(/^https?:\\/\\/[^/]+/i, '').replace(/\\/+$/, '').split('/').map((s) => /^(\\{[^}]+\\}|:[\\w-]+)$/.test(s) ? '[^/]+' : s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&')).join('/') + '/?$'
  window.__heliceMock = {
    list: () => MOCKS.map((m) => m.method + ' ' + m.path + ' → ' + m.status),
    add: (method, path, status, body) => {
      const m = { method: String(method).toUpperCase(), path, re: toRe(path), status: Number(status) || 200, body }
      MOCKS.push(m)
      extra.push(m)
      try { sessionStorage.setItem(KEY, JSON.stringify(extra)) } catch {}
      return 'mock criado: ' + m.method + ' ' + path
    }
  }
  const log = (m, url) => { try { console.info('[helice-mock]', m.method, String(url), '→', m.status) } catch {} }
  const json = (m) => JSON.stringify(m.body === undefined ? null : m.body)
  const of = window.fetch && window.fetch.bind(window)
  if (of) window.fetch = function (input, init) {
    const url = typeof input === 'string' || input instanceof URL ? input : input && input.url
    const method = (init && init.method) || (input && input.method) || 'GET'
    const m = find(method, url)
    if (!m) return of(input, init)
    log(m, url)
    return Promise.resolve(new Response(json(m), { status: m.status, headers: { 'content-type': 'application/json' } }))
  }
  const P = XMLHttpRequest.prototype
  const open = P.open, send = P.send, setH = P.setRequestHeader
  P.open = function (method, url) { this.__hm = find(method, url); this.__hu = url; return open.apply(this, arguments) }
  P.setRequestHeader = function () { if (this.__hm) return; return setH.apply(this, arguments) }
  P.send = function (body) {
    const m = this.__hm
    if (!m) return send.apply(this, arguments)
    log(m, this.__hu)
    const text = json(m)
    const def = (k, v) => { try { Object.defineProperty(this, k, { configurable: true, get: () => v }) } catch {} }
    def('readyState', 4); def('status', m.status); def('statusText', m.status < 400 ? 'OK' : 'Error')
    def('responseText', text); def('response', this.responseType === 'json' ? JSON.parse(text) : text)
    try { def('responseURL', new URL(String(this.__hu), location.href).href) } catch {}
    this.getAllResponseHeaders = () => 'content-type: application/json\\r\\n'
    this.getResponseHeader = (h) => (/content-type/i.test(h) ? 'application/json' : null)
    setTimeout(() => { for (const t of ['readystatechange', 'load', 'loadend']) this.dispatchEvent(new ProgressEvent(t)) }, 5)
  }
})();
`
}
