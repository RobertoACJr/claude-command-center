// Contrato de API da demanda: quais endpoints o front usa, o que manda, o que espera de volta e os erros.
import type { ApiContract, ApiEndpoint } from './types'

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
export const EP_STATUS: Record<ApiEndpoint['status'], string> = {
  existe: 'Já existe',
  mudar: 'Precisa mudar',
  criar: 'Precisa criar',
  duvida: 'A confirmar'
}

let n = 0
export const newEndpointId = () => `ep${Date.now().toString(36)}${(n++).toString(36)}`

const str = (v: unknown, max = 20_000) => (typeof v === 'string' ? v : v == null ? '' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v)).slice(0, max)

export function normEndpoint(raw: unknown): ApiEndpoint | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const path = str(o.path ?? o.rota ?? o.url, 400).trim()
  if (!path) return null
  const m = str(o.method ?? o.metodo, 10).toUpperCase().trim()
  const st = str(o.status ?? o.situacao, 20).toLowerCase()
  return {
    id: typeof o.id === 'string' && o.id ? o.id : newEndpointId(),
    method: (METHODS as readonly string[]).includes(m) ? (m as ApiEndpoint['method']) : 'GET',
    path,
    purpose: str(o.purpose ?? o.para ?? o.objetivo, 1000).trim(),
    request: str(o.request ?? o.envia ?? o.body).trim(),
    response: str(o.response ?? o.resposta ?? o.retorno).trim(),
    errors: str(o.errors ?? o.erros).trim(),
    status: st.startsWith('exist') ? 'existe' : st.startsWith('mud') || st.startsWith('alter') ? 'mudar' : st.startsWith('cri') || st.startsWith('nov') ? 'criar' : 'duvida',
    backNote: str(o.backNote ?? o.back ?? o.divergencia, 4000).trim(),
    agreed: o.agreed === true
  }
}

export function normContract(raw: unknown): ApiContract | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const eps = Array.isArray(o.endpoints) ? (o.endpoints as unknown[]).map(normEndpoint).filter((x): x is ApiEndpoint => !!x).slice(0, 80) : []
  return {
    endpoints: eps,
    notes: str(o.notes ?? o.observacoes, 10_000).trim(),
    updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : Date.now(),
    generatedAt: typeof o.generatedAt === 'number' ? o.generatedAt : 0
  }
}

/** JSON que a IA devolve (entre os marcadores ou solto, com ou sem ```json) */
export function parseContractJson(text: string): ApiContract | null {
  const t = text.replace(/```(?:json)?/g, '')
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    const c = normContract(JSON.parse(t.slice(a, b + 1)))
    return c && c.endpoints.length ? c : null
  } catch {
    return null
  }
}

const block = (s: string) => (s.trim() ? (/^[[{]/.test(s.trim()) ? '```json\n' + s.trim() + '\n```' : s.trim()) : '_(não definido)_')

/** Para mandar ao back (Chat, Jira, PR) */
export function contractMarkdown(key: string, c: ApiContract): string {
  const head = [`## Contrato de API · ${key}`, '', '| | Endpoint | Para quê | Situação |', '|---|---|---|---|']
  for (const e of c.endpoints) head.push(`| ${e.agreed ? '✔' : ''} | \`${e.method} ${e.path}\` | ${e.purpose.replace(/\|/g, '\\|').replace(/\n/g, ' ')} | ${EP_STATUS[e.status]} |`)
  const body = c.endpoints.map((e) =>
    [
      `### ${e.method} ${e.path}`,
      e.purpose,
      '**O front envia**',
      block(e.request),
      '**O front espera de volta**',
      block(e.response),
      '**Erros e como o front trata**',
      block(e.errors),
      ...(e.backNote ? ['**Observação sobre o back**', e.backNote] : [])
    ]
      .filter((x) => x !== '')
      .join('\n\n')
  )
  return [...head, '', ...(c.notes ? [c.notes, ''] : []), ...body].join('\n')
}

/** Exemplo JSON da resposta (quando a resposta foi escrita como JSON) */
export function mockOf(e: ApiEndpoint): unknown | undefined {
  const t = e.response.trim().replace(/^```(?:json)?|```$/g, '').trim()
  if (!/^[[{]/.test(t)) return undefined
  try {
    return JSON.parse(t)
  } catch {
    return undefined
  }
}

const yamlStr = (s: string) => JSON.stringify(s)

/** Trecho OpenAPI 3 (paths) para quem usa Swagger; exemplos quando a resposta é JSON */
export function contractOpenApi(key: string, c: ApiContract): string {
  const lines = ['openapi: 3.0.3', 'info:', `  title: ${yamlStr(`Contrato ${key}`)}`, '  version: "1"', 'paths:']
  const byPath = new Map<string, ApiEndpoint[]>()
  for (const e of c.endpoints) byPath.set(e.path, [...(byPath.get(e.path) ?? []), e])
  for (const [path, eps] of byPath) {
    lines.push(`  ${yamlStr(path.replace(/:(\w+)/g, '{$1}'))}:`)
    for (const e of eps) {
      lines.push(`    ${e.method.toLowerCase()}:`)
      lines.push(`      summary: ${yamlStr(e.purpose || `${e.method} ${e.path}`)}`)
      lines.push(`      x-situacao: ${yamlStr(EP_STATUS[e.status])}`)
      const params = [...e.path.matchAll(/[:{](\w+)\}?/g)].map((m) => m[1])
      if (params.length) {
        lines.push('      parameters:')
        for (const p of params) lines.push(`        - { name: ${p}, in: path, required: true, schema: { type: string } }`)
      }
      if (e.request.trim() && e.method !== 'GET' && e.method !== 'DELETE') {
        lines.push('      requestBody:', `        description: ${yamlStr(e.request)}`, '        content: { application/json: { schema: { type: object } } }')
      } else if (e.request.trim()) lines.push(`      description: ${yamlStr('Envia: ' + e.request)}`)
      lines.push('      responses:', "        '200':", `          description: ${yamlStr(e.response.slice(0, 2000) || 'OK')}`)
      const mock = mockOf(e)
      if (mock !== undefined) lines.push(`          content: { application/json: { example: ${JSON.stringify(mock)} } }`)
      if (e.errors.trim()) lines.push("        default:", `          description: ${yamlStr(e.errors)}`)
    }
  }
  return lines.join('\n')
}

/** Contrato em texto para o contexto da IA (front e back implementam em cima dele) */
export function contractForContext(c: ApiContract): string {
  return c.endpoints
    .map(
      (e) =>
        `- ${e.method} ${e.path} (${EP_STATUS[e.status]}${e.agreed ? ', combinado com o back' : ''}): ${e.purpose}` +
        (e.request ? `\n  Envia: ${e.request.replace(/\n/g, '\n  ')}` : '') +
        (e.response ? `\n  Espera: ${e.response.replace(/\n/g, '\n  ')}` : '') +
        (e.errors ? `\n  Erros: ${e.errors.replace(/\n/g, '\n  ')}` : '')
    )
    .join('\n') + (c.notes ? `\n\n${c.notes}` : '')
}

const sig = (e: ApiEndpoint) => `${e.method} ${e.path}`
const body = (e: ApiEndpoint) => JSON.stringify([e.request, e.response, e.errors, e.status])

/** O que mudou no contrato desde a última integração (endpoints novos, removidos e alterados) */
export function contractChanges(prev: ApiContract | null | undefined, cur: ApiContract): { added: string[]; removed: string[]; changed: string[] } {
  const before = new Map((prev?.endpoints ?? []).map((e) => [sig(e), e]))
  const now = new Map(cur.endpoints.map((e) => [sig(e), e]))
  return {
    added: [...now.keys()].filter((k) => !before.has(k)),
    removed: [...before.keys()].filter((k) => !now.has(k)),
    changed: [...now.keys()].filter((k) => before.has(k) && body(before.get(k)!) !== body(now.get(k)!))
  }
}

/** Mensagem para o Claude varrer o código da demanda e ajustar a integração ao contrato */
export function integratePrompt(key: string, cur: ApiContract, prev: ApiContract | null | undefined, side: 'front' | 'back' | 'projeto'): string {
  const ch = contractChanges(prev, cur)
  const delta = prev
    ? [
        ch.added.length ? `- Novos: ${ch.added.join(', ')}` : '',
        ch.changed.length ? `- Alterados: ${ch.changed.join(', ')}` : '',
        ch.removed.length ? `- Removidos do contrato: ${ch.removed.join(', ')}` : ''
      ]
        .filter(Boolean)
        .join('\n') || '- Nada mudou nos endpoints desde a última integração: só confira se o código bate.'
    : '- Primeira integração: confira tudo.'
  const what =
    side === 'back'
      ? 'as rotas, validações, DTOs/serializers e respostas de erro do back para atenderem exatamente ao contrato'
      : side === 'front'
        ? 'as chamadas à API do front (URLs, métodos, parâmetros, corpo), os tipos/interfaces, os mapeamentos dos campos, o tratamento dos erros e os mocks'
        : 'as chamadas e/ou rotas do projeto que usam estes endpoints'
  return `## Integração com o contrato de API (${key})
O contrato desta demanda foi atualizado. Varra o código que já foi feito nesta branch e ajuste ${what}.

### O que mudou
${delta}

### Contrato atual
${contractMarkdown(key, cur)}

### Como fazer
- Procure todos os lugares que usam esses endpoints (não só os arquivos desta demanda) e ajuste nomes de campos, tipos e formatos.
- Não invente campo que não está no contrato. Se o contrato tiver algo que não dá para fazer ou parecer errado, não force: diga no fim.
- Rode o typecheck/lint/testes do projeto se existirem.
- No fim, liste o que mudou (arquivo e por quê) e o que ficou pendente ou depende do outro lado.`
}
