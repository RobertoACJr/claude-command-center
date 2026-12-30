import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeRuns, tempDir, useTempUserData } from './helpers'

useTempUserData()
const { store } = require('../src/main/store') as typeof import('../src/main/store')
const { DemandManager, normDemand, parsePrRef, buildPrDraft } = require('../src/main/demands') as typeof import('../src/main/demands')
const { buildDayEnd } = require('../src/main/daily') as typeof import('../src/main/daily')
const { WorkLog } = require('../src/main/worklog') as typeof import('../src/main/worklog')
const { searchDemands } = require('../src/shared/search') as typeof import('../src/shared/search')
const { staleDemands, lastActivity } = require('../src/shared/stale') as typeof import('../src/shared/stale')
const { testItems, mergeChecklist } = require('../src/shared/checklist') as typeof import('../src/shared/checklist')
const { lineDiff } = require('../src/shared/linediff') as typeof import('../src/shared/linediff')
const { accuracyByType } = require('../src/shared/estimates') as typeof import('../src/shared/estimates')

const DAY = 86_400_000

test('busca dentro das demandas: acha no desenho, sem acento, com trecho', () => {
  const ds = [
    normDemand({ id: 'a', key: 'WEB-1', title: 'Filtro', design: '## Desenho\nUsar o getVendaJsonFormatted na Revisão.' }),
    normDemand({ id: 'b', key: 'WEB-2', title: 'Outra', analysis: 'nada a ver' })
  ]
  const h = searchDemands(ds, 'revisao getvenda')
  assert.equal(h.length, 1)
  assert.equal(h[0].key, 'WEB-1')
  assert.equal(h[0].where, 'desenho')
  assert.match(h[0].snippet, /getVendaJsonFormatted/)
  assert.equal(searchDemands(ds, 'ab').length, 0, 'curto demais')
})

test('demanda parada: conta da última novidade; nova e feita não entram', () => {
  const now = Date.now()
  const d = normDemand({ key: 'A-1', status: 'dev' as any, createdAt: now - 10 * DAY, timeline: [{ at: now - 5 * DAY, text: 'x' }] })
  assert.equal(lastActivity(d), now - 5 * DAY)
  assert.equal(staleDemands([d], 3, now)[0].idle, 5)
  assert.equal(staleDemands([d], 6, now).length, 0)
  assert.equal(staleDemands([{ ...d, status: 'feita' }], 3, now).length, 0)
  assert.equal(staleDemands([d], 0, now).length, 0, '0 = desligado')
})

test('checklist de testes: sai do "Como testar", mantém o que já foi marcado e vai para o PR', () => {
  const design = '## Objetivo\nx\n## Como testar\n- abrir /pedidos\n1. filtrar por data\n- [x] exportar\n## Riscos\n- nenhum'
  assert.deepEqual(testItems(design), ['abrir /pedidos', 'filtrar por data', 'exportar'])
  const c = mergeChecklist(design, [{ text: 'filtrar por data', done: true }])
  assert.deepEqual(c.map((x) => x.done), [false, true, false])
  const pr = buildPrDraft(normDemand({ key: 'W-1', design, testChecklist: c }), 'main')
  assert.match(pr.body, /- \[x\] filtrar por data/)
  assert.match(pr.body, /- \[ \] abrir \/pedidos/)
})

test('desenho refeito pela IA guarda a versão anterior e atualiza o checklist', () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'px', name: 'px', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'x', projectId: 'px', key: 'A-2', context: 'algo', design: '## Como testar\n- velho' }))
  // Desenho editado à mão também refaz o checklist
  m.save({ ...m.get('x')!, design: '## Como testar\n- um\n- dois' })
  assert.deepEqual(m.get('x')!.testChecklist!.map((t) => t.text), ['um', 'dois'])
  const an = m.analyze('x', 'design')
  assert.equal(an.ok, true, an.message)
  const runId = runs.started.at(-1)!.id
  m.handleRunEvent({ runId, tab: 'demand:x', type: 'lines', lines: [{ kind: 'claude', text: '<<<RESULTADO\n## Como testar\n- um\n- três\nRESULTADO>>>' }] } as any)
  m.handleRunEvent({ runId, tab: 'demand:x', type: 'exit', code: 0, signal: null, killed: false } as any)
  const d = m.get('x')!
  assert.match(d.designPrev!.text, /dois/)
  assert.deepEqual(d.testChecklist!.map((t) => t.text), ['um', 'três'])
  const diff = lineDiff(d.designPrev!.text, d.design)
  assert.deepEqual(diff.filter((l) => l.t !== 'same').map((l) => l.t + l.text), ['del- dois', 'add- três'])
})

test('estimado x real por tipo; resumo do fim do dia', () => {
  const t = (type: any, est: number, real: number) => ({ demandId: 'x', key: 'k', title: '', estimateHours: est, realDays: real, done: true, type, startedAt: 1, doneAt: 2 })
  const a = accuracyByType([t('bug', 8, 2), t('bug', 8, 1), t('melhoria', 16, 2), { ...t('bug', 8, 9), done: false }])
  assert.equal(a.find((x) => x.type === 'bug')!.ratio, 1.5)
  assert.equal(a.find((x) => x.type === 'bug')!.count, 2)
  const now = new Date('2026-12-15T18:30:00').getTime()
  const txt = buildDayEnd({
    now,
    staleDays: 3,
    queue: [],
    demands: [
      normDemand({ key: 'W-1', title: 'Filtro', status: 'dev' as any, design: 'x', timeline: [{ at: now - 3600_000, text: 'Análise pronta' }] }),
      normDemand({ key: 'W-2', status: 'teste' as any, createdAt: now - 9 * DAY, timeline: [{ at: now - 6 * DAY, text: 'x' }] })
    ]
  })
  assert.match(txt, /W-1 \(Filtro\): análise e estimativa/)
  assert.match(txt, /W-1: desenho esperando sua aprovação/)
  assert.match(txt, /W-2: em teste, parada há 6 dia/)
})

test('PR de outra pessoa: número ou link; backup junta demandas e jornadas', () => {
  assert.equal(parsePrRef('https://github.com/x/y/pull/482/files'), 482)
  assert.equal(parsePrRef('#12'), 12)
  assert.equal(parsePrRef('abc'), null)
  const m = new DemandManager(tempDir(), fakeRuns() as any, () => {})
  m.save(normDemand({ id: 'a', key: 'A-1', title: 'velha' }))
  const mine = m.get('a')!
  const n = m.importBackup([
    { ...mine, title: 'mais nova', updatedAt: mine.updatedAt + 1000, analysis: 'do backup' },
    { id: 'b', key: 'B-2', title: 'nova', updatedAt: 1 },
    { id: 'c', key: 'B-3', title: 'mais velha', updatedAt: 1 },
    { lixo: true }
  ])
  assert.equal(n, 3)
  assert.equal(m.get('a')!.title, 'mais nova')
  assert.equal(m.get('a')!.analysis, 'do backup')
  assert.equal(m.importBackup([{ ...m.get('a')!, title: 'antiga', updatedAt: 1 }]), 0, 'a daqui é mais nova')
  const w = new WorkLog()
  w.init(tempDir())
  assert.equal(w.importSessions([{ id: 's1', demandId: 'a', key: 'A-1', title: '', projectId: '', start: Date.now() - 1000, end: Date.now() }, { nada: 1 }]), 1)
  assert.equal(w.importSessions([{ id: 's1', start: 1, end: 2 }]), 0)
})

test('conversa da demanda: sessão por agente, o outro agente recebe o que perdeu, não ocupa a demanda', () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'pc', name: 'pc', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'c', projectId: 'pc', key: 'C-1', context: 'tela de pedidos', qa: [{ q: 'antiga?', a: 'sim', at: 1000 }] }))
  // Perguntas antigas viram o começo da conversa
  assert.deepEqual(m.get('c')!.chat!.map((x) => x.role + ':' + x.text), ['user:antiga?', 'ai:sim'])
  const finish = (text: string, sid?: string) => {
    const id = runs.started.at(-1)!.id
    if (sid) m.handleRunEvent({ runId: id, tab: 't', type: 'session', sessionId: sid } as any)
    m.handleRunEvent({ runId: id, tab: 't', type: 'lines', lines: [{ kind: 'claude', text }] } as any)
    m.handleRunEvent({ runId: id, tab: 't', type: 'exit', code: 0, signal: null, killed: false } as any)
  }
  assert.equal(m.chat('c', 'onde fica o filtro?', 'claude').ok, true)
  const r1 = runs.started.at(-1)!.req
  assert.equal(r1.readOnly, true)
  assert.match(r1.content, /tela de pedidos/)
  assert.equal(r1.resumeSessionId, undefined)
  assert.equal(m.chat('c', 'outra', 'claude').ok, false, 'uma resposta por vez')
  assert.equal(m.busyList().length, 0, 'não ocupa a demanda')
  finish('Em `Filtro.vue:12`.', 'aaaaaaaa-1111-2222-3333-444444444444')
  assert.equal(m.get('c')!.chat!.at(-1)!.text, 'Em `Filtro.vue:12`.')
  assert.equal(m.get('c')!.chatPending, null)
  // Mesmo agente: continua a sessão, sem mandar o contexto de novo
  m.chat('c', 'e o export?', 'claude')
  const r2 = runs.started.at(-1)!.req
  assert.equal(r2.resumeSessionId, 'aaaaaaaa-1111-2222-3333-444444444444')
  assert.doesNotMatch(r2.content, /tela de pedidos/)
  finish('No ExportService.')
  // Outro agente: recebe o contexto e a conversa que não viu
  m.chat('c', 'concorda?', 'codex')
  const r3 = runs.started.at(-1)!.req
  assert.equal(r3.kind, 'codex')
  assert.match(r3.content, /Conversa até aqui/)
  assert.match(r3.content, /ExportService/)
  finish('', undefined)
  assert.equal(m.get('c')!.chat!.at(-1)!.failed, true)
  // A tela não apaga a conversa ao salvar
  m.save({ ...m.get('c')!, chat: [] })
  assert.ok(m.get('c')!.chat!.length >= 6)
  assert.equal(m.chatClear('c').ok, true)
  assert.equal(m.get('c')!.chat!.length, 0)
  assert.deepEqual(m.get('c')!.chatSessions, {})
})

test('sugestões do Jira: campo Projeto decide o projeto ("Hub de Vendas" casa com "hubvendas" ou com o nome configurado)', () => {
  const { suggestFromAssigned, normName } = require('../src/main/jirasuggest') as typeof import('../src/main/jirasuggest')
  const { fieldValues } = require('../src/main/jira') as typeof import('../src/main/jira')
  assert.equal(normName('Hub de Vendas'), normName('hubvendas'))
  assert.deepEqual(fieldValues({ value: 'Hub de Vendas' }), ['Hub de Vendas'])
  assert.deepEqual(fieldValues([{ value: 'A' }, { name: 'B' }]), ['A', 'B'])
  const projects = [
    { id: 'hub', name: 'hubvendas' },
    { id: 'bko', name: 'Backoffice', jiraNames: 'BKO, Retaguarda' }
  ]
  const issues = [
    { key: 'WEB-1', summary: 'a', status: 'x', updated: '', project: ['Hub de Vendas'] },
    { key: 'WEB-2', summary: 'b', status: 'x', updated: '', project: ['Retaguarda'] },
    { key: 'WEB-3', summary: 'c', status: 'x', updated: '', project: ['Outro Sistema'] },
    { key: 'WEB-4', summary: 'd', status: 'x', updated: '' }
  ]
  // As demandas WEB-* existentes são do hub: sem o campo, o prefixo mandaria tudo para lá
  const s = suggestFromAssigned(issues, [{ key: 'WEB-9', projectId: 'hub' }], new Set(), projects)
  assert.deepEqual(s.map((x) => [x.key, x.projectId, x.via ?? '']), [
    ['WEB-1', 'hub', 'campo'],
    ['WEB-2', 'bko', 'campo'],
    ['WEB-3', '', ''],
    ['WEB-4', 'hub', 'prefixo']
  ])
  assert.equal(s[2].jiraProject, 'Outro Sistema')
})

test('conversas do Claude Code: acha pela pasta, lê falas e ferramentas, ignora avisos do sistema', () => {
  const { encodeCwd, listSessions, readSession } = require('../src/main/claudesessions') as typeof import('../src/main/claudesessions')
  const { mkdirSync, writeFileSync } = require('fs') as typeof import('fs')
  const { join } = require('path') as typeof import('path')
  const conf = tempDir()
  const cwd = '/home/eu/proj.web'
  assert.equal(encodeCwd(cwd), '-home-eu-proj-web')
  const dir = join(conf, 'projects', encodeCwd(cwd))
  mkdirSync(dir, { recursive: true })
  const id = '11111111-2222-3333-4444-555555555555'
  const L = (o: object) => JSON.stringify(o)
  writeFileSync(
    join(dir, id + '.jsonl'),
    [
      L({ type: 'user', timestamp: '2026-12-15T10:00:00Z', gitBranch: 'WEB-1', cwd, message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
      L({ type: 'user', timestamp: '2026-12-15T10:00:01Z', gitBranch: 'WEB-1', cwd, message: { role: 'user', content: 'arruma o filtro' } }),
      L({ type: 'assistant', timestamp: '2026-12-15T10:00:02Z', message: { content: [{ type: 'text', text: 'Vou olhar.' }, { type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }] } }),
      L({ type: 'user', timestamp: '2026-12-15T10:00:03Z', message: { content: [{ type: 'tool_result', content: 'ok' }] } }),
      L({ type: 'assistant', timestamp: '2026-12-15T10:00:04Z', message: { content: [{ type: 'text', text: 'Pronto.' }] } })
    ].join('\n')
  )
  writeFileSync(join(dir, 'nao-e-sessao.jsonl'), '{}')
  const list = listSessions([cwd], [conf])
  assert.equal(list.length, 1)
  assert.equal(list[0].firstPrompt, 'arruma o filtro')
  assert.equal(list[0].branch, 'WEB-1')
  const msgs = readSession(list[0].file)
  assert.deepEqual(msgs.map((m) => m.role), ['user', 'assistant'])
  assert.match(msgs[1].text, /Vou olhar\.\n\nPronto\./)
  assert.deepEqual(msgs[1].tools, ['Bash: npm test'])
})

test('contrato de API: JSON da IA, markdown/OpenAPI/mock, vale para o front e o back do mesmo card', () => {
  const { parseContractJson, contractMarkdown, contractOpenApi, mockOf } = require('../src/shared/contract') as typeof import('../src/shared/contract')
  const c = parseContractJson('lixo antes ```json\n{"endpoints":[{"method":"get","path":"/api/pedidos/{id}","purpose":"detalhe","response":{"id":1,"total":10},"errors":"404: volta","status":"mudar","backNote":"back devolve valor_total"},{"path":""}],"notes":"JWT"}\n```')!
  assert.equal(c.endpoints.length, 1)
  const e = c.endpoints[0]
  assert.equal(e.method, 'GET')
  assert.equal(e.status, 'mudar')
  assert.deepEqual(mockOf(e), { id: 1, total: 10 })
  assert.match(contractMarkdown('WEB-1', c), /`GET \/api\/pedidos\/\{id\}`.*Precisa mudar/)
  assert.match(contractMarkdown('WEB-1', c), /valor_total/)
  const y = contractOpenApi('WEB-1', c)
  assert.match(y, /"\/api\/pedidos\/\{id\}":\n {4}get:/)
  assert.match(y, /name: id, in: path/)
  assert.match(y, /example: \{"id":1,"total":10\}/)
  assert.equal(parseContractJson('sem json'), null)

  const runs = fakeRuns()
  store.saveProject({ id: 'front', name: 'front', kind: 'front', path: tempDir(), vars: [], guides: [] } as any)
  store.saveProject({ id: 'back', name: 'back', kind: 'back', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'f', projectId: 'front', key: 'WEB-7', context: 'x', refProjectIds: ['back'] }))
  assert.equal(m.contract('f').ok, true)
  const req = runs.started.at(-1)!.req
  assert.equal(req.readOnly, true)
  assert.match(req.content, /CONFIRA cada endpoint no código do back/)
  const id = runs.started.at(-1)!.id
  m.handleRunEvent({ runId: id, tab: 't', type: 'lines', lines: [{ kind: 'claude', text: '<<<RESULTADO\n{"endpoints":[{"method":"POST","path":"/api/x","status":"criar"}]}\nRESULTADO>>>' }] } as any)
  m.handleRunEvent({ runId: id, tab: 't', type: 'exit', code: 0, signal: null, killed: false } as any)
  assert.equal(m.get('f')!.contract!.endpoints[0].status, 'criar')
  // Ajustar com contexto: manda o contrato atual como base; do zero, não
  assert.equal(m.contract('f', undefined, { note: 'agora é paginado', adjust: true }).ok, true)
  const adj = runs.started.at(-1)!
  assert.match(adj.req.content, /Contrato ATUAL[\s\S]*\/api\/x[\s\S]*agora é paginado/)
  m.handleRunEvent({ runId: adj.id, tab: 't', type: 'exit', code: 1, signal: null, killed: true } as any)
  assert.equal(m.contract('f', undefined, { note: 'outro', images: ['/etc/passwd'] }).ok, true)
  const zero = runs.started.at(-1)!
  assert.doesNotMatch(zero.req.content, /Contrato ATUAL|passwd/)
  assert.match(zero.req.content, /Contexto do dev para o contrato/)
  m.handleRunEvent({ runId: zero.id, tab: 't', type: 'exit', code: 1, signal: null, killed: true } as any)
  assert.equal(m.get('f')!.contract!.endpoints[0].path, '/api/x')
  // Demanda do mesmo card no back nasce com o contrato e entra no contexto dela
  m.save(normDemand({ id: 'b', projectId: 'back', key: 'WEB-7' }))
  assert.equal(m.get('b')!.contract!.endpoints[0].path, '/api/x')
  const { demandContext } = require('../src/main/demands') as typeof import('../src/main/demands')
  assert.match(demandContext(m.get('b')!), /## Contrato de API[\s\S]*POST \/api\/x/)
})

test('relacionados na branch do card: cópia só leitura sem mexer na pasta; botão põe a pasta na branch', async () => {
  const { relatedSnapshot, relatedStatus, checkoutRelated } = require('../src/main/refsnap') as typeof import('../src/main/refsnap')
  const { makeRepo, sh } = require('./helpers') as typeof import('./helpers')
  const { writeFileSync, existsSync, readFileSync } = require('fs') as typeof import('fs')
  const { join } = require('path') as typeof import('path')
  const { work, other } = makeRepo()
  const p = { id: 'back1', name: 'back', path: work, vars: [] } as any
  // O colega criou a WEB-5 no back e subiu
  const col = other()
  sh(col, 'checkout', '-q', '-b', 'WEB-5')
  writeFileSync(join(col, 'rota.php'), 'nova rota\n')
  sh(col, 'add', '.')
  sh(col, 'commit', '-qm', 'WEB-5 back')
  sh(col, 'push', '-q', 'origin', 'WEB-5')
  assert.deepEqual((await relatedStatus(p, 'WEB-5')).exists, false, 'sem buscar ainda não sabe')
  const base = tempDir()
  const s = await relatedSnapshot(p, 'WEB-5', base)
  assert.ok(s && !s.own)
  assert.equal(readFileSync(join(s!.dir, 'rota.php'), 'utf8').trim(), 'nova rota')
  assert.equal(sh(work, 'rev-parse', '--abbrev-ref', 'HEAD'), 'master', 'a pasta do back continua onde estava')
  assert.ok(!existsSync(join(work, 'rota.php')))
  const st = await relatedStatus(p, 'WEB-5')
  assert.equal(st.exists, true)
  assert.equal(st.where, 'remoto')
  assert.equal(await relatedSnapshot(p, 'WEB-99', base), null)
  const r = await checkoutRelated(p, 'WEB-5')
  assert.equal(r.ok, true, r.message)
  assert.equal(sh(work, 'rev-parse', '--abbrev-ref', 'HEAD'), 'WEB-5')
  // Agora a pasta está na branch: a IA lê a própria pasta
  assert.equal((await relatedSnapshot(p, 'WEB-5', base))!.own, true)
})

test('pedir ajuste: refaz a partir da versão atual com o pedido do dev', () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'pa', name: 'pa', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'a', projectId: 'pa', key: 'AJ-1', context: 'x' }))
  m.analyze('a', 'analysis')
  const id = runs.started.at(-1)!.id
  m.handleRunEvent({ runId: id, tab: 't', type: 'lines', lines: [{ kind: 'claude', text: '<<<RESULTADO\n## Entendimento\nprecisa de rota nova\nESTIMATIVA_HORAS: 16\nRESULTADO>>>' }] } as any)
  m.handleRunEvent({ runId: id, tab: 't', type: 'exit', code: 0, signal: null, killed: false } as any)
  assert.equal(m.analyze('a', 'analysis', 'a rota já existe no back').ok, true)
  const c = runs.started.at(-1)!.req.content
  assert.match(c, /## Análise atual[\s\S]*precisa de rota nova/)
  assert.match(c, /## Ajuste pedido pelo dev[\s\S]*a rota já existe no back/)
  assert.match(m.get('a')!.timeline.at(-1)!.text, /Ajuste pedido na análise/)
})

test('trazer conversa do VS Code: cria estudo, falas na Conversa, fim no contexto, implementação continua a sessão', () => {
  const runs = fakeRuns()
  const path = tempDir()
  store.saveProject({ id: 'pv', name: 'pv', path, vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  const msgs = [
    { role: 'user' as const, text: 'como funciona o checkout?', tools: [], at: 1000 },
    { role: 'assistant' as const, text: 'Passa pelo CheckoutService.', tools: ['Read: src/checkout.ts'], at: 2000 }
  ]
  const sid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const r = m.importSession({ projectId: 'pv' }, { id: sid, cwd: path, title: 'como funciona o checkout?', sameAccount: true }, msgs)
  assert.equal(r.ok, true, r.message)
  const d = m.get(r.id!)!
  assert.equal(d.noCard, true)
  assert.match(d.key, /^ESTUDO-\d+$/)
  assert.equal(d.title, 'como funciona o checkout?')
  assert.deepEqual(d.chat!.map((x) => x.role), ['user', 'ai'])
  assert.match(d.chat![1].text, /Ações: Read: src\/checkout\.ts/)
  assert.match(d.context, /Conversa trazida do Claude Code[\s\S]*Claude: Passa pelo CheckoutService/)
  assert.equal(d.sessionId, sid)
  // Outra pasta: só contexto, sem continuar a sessão
  m.save(normDemand({ id: 'z', projectId: 'pv', key: 'Z-1' }))
  m.importSession({ projectId: 'pv', demandId: 'z' }, { id: sid, cwd: '/outra', title: '', sameAccount: true }, msgs)
  assert.equal(m.get('z')!.sessionId, null)
  assert.match(m.get('z')!.timeline.at(-1)!.text, /entra como contexto/)
})

test('planejamento .md: exporta, alguém edita, volta só o que mudou (versão anterior guardada)', () => {
  const { planningMarkdown, parsePlanningMarkdown } = require('../src/shared/planning') as typeof import('../src/shared/planning')
  const m = new DemandManager(tempDir(), fakeRuns() as any, () => {})
  m.save(normDemand({ id: 'pm', key: 'PM-1', title: 'Filtro', context: 'ctx' }))
  const d = m.get('pm')!
  Object.assign(d, { analysis: '## Entendimento\nfiltrar por data', design: '## Objetivo\nx\n## Como testar\n- abrir' })
  const md = planningMarkdown(d)
  assert.match(md, /^# PM-1 · Filtro$/m)
  assert.match(md, /^# Respostas do refinamento\n\n_\(nenhuma ainda\)_/m)
  // O chefe edita o desenho (com um bloco de código que tem "# " dentro) e responde dúvidas
  const edited = md
    .replace('## Objetivo\nx', '## Objetivo\nx com paginação\n```bash\n# comentário, não é seção\n```')
    .replace('_(nenhuma ainda)_', 'só admin')
  const parsed = parsePlanningMarkdown(edited)
  assert.match(parsed.design!, /# comentário, não é seção/)
  assert.equal(parsed.doubtsAnswers, 'só admin')
  const r = m.applyPlanning('pm', parsed)
  assert.equal(r.ok, true)
  assert.match(r.message, /desenho, respostas do refinamento/)
  assert.doesNotMatch(r.message, /análise/)
  assert.match(m.get('pm')!.designPrev!.text, /^## Objetivo\nx\n/)
  assert.equal(m.get('pm')!.designApproved, false)
  assert.equal(m.applyPlanning('pm', parsePlanningMarkdown(edited)).message, 'O arquivo não muda nada na demanda.')
})

test('só leitura: libera git diff/log e leitura, sem pedir aprovação; conversa entra no contexto', () => {
  const { ApprovalServer, READONLY_TOOLS } = require('../src/main/approval') as typeof import('../src/main/approval')
  assert.ok(READONLY_TOOLS.includes('Bash(git diff:*)'))
  assert.ok(!READONLY_TOOLS.some((t) => /rm|push|commit|checkout/.test(t)))
  const a = Object.create(ApprovalServer.prototype)
  const args = a.claudeArgs('r1', { readOnly: true, projectId: 'x' }, { projects: [], claudeGlobal: { allowedTools: [], claudeMode: 'all' } })
  assert.equal(args[0], '--allowedTools')
  assert.ok(!args.includes('bypassPermissions'), 'só leitura não vira "liberado"')
  const { demandContext } = require('../src/main/demands') as typeof import('../src/main/demands')
  const ctx = demandContext(normDemand({ key: 'C-9', chat: [{ role: 'user', ai: 'claude', text: 'o filtro é por mês?', at: 1 }, { role: 'ai', ai: 'claude', text: 'Sim, por mês.', at: 2 }] }))
  assert.match(ctx, /## Conversa da demanda[\s\S]*por mês\?[\s\S]*Sim, por mês\./)
})

test('instruções para esta vez (sem versão ainda) e plano sem desenho; página de acompanhamento', () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'pi', name: 'pi', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'i', projectId: 'pi', key: 'IN-1', context: 'x', chat: [{ role: 'user', ai: 'claude', text: 'decidimos usar modal', at: 1 }] }))
  m.analyze('i', 'design', 'desenhe com modal, sem rota nova')
  assert.match(runs.started.at(-1)!.req.content, /## Instruções do dev para esta vez \(prioridade\)\ndesenhe com modal/)
  m.handleRunEvent({ runId: runs.started.at(-1)!.id, tab: 't', type: 'exit', code: 1, signal: null, killed: false } as any)
  assert.equal(m.planPhases('i', 'fase 1 só o back').ok, true)
  const plan = runs.started.at(-1)!.req.content
  assert.match(plan, /Ainda sem desenho: planeje pelo card/)
  assert.match(plan, /decidimos usar modal/)
  assert.match(plan, /## Instruções do dev para este plano\nfase 1 só o back/)
  const { trackingMarkdown } = require('../src/shared/planning') as typeof import('../src/shared/planning')
  const t = trackingMarkdown({ ...m.get('i')!, testChecklist: [{ text: 'abrir', done: true }] })
  assert.match(t, /^# IN-1/)
  assert.match(t, /\| Etapa \| Estimativa/)
  assert.match(t, /- \[x\] abrir/)
  assert.match(t, /## Andamento/)
  assert.doesNotMatch(t, /<!--/)
})

test('implementação: sua mensagem e a resposta do Claude (com as ações) ficam na demanda', () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'pd', name: 'pd', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'v', projectId: 'pd', key: 'DV-1', context: 'x' }))
  assert.equal(m.implement('v', 'use o modal').ok, true)
  const id = runs.started.at(-1)!.id
  assert.deepEqual(m.get('v')!.devLog!.map((x) => x.role + ':' + x.text), ['user:use o modal'])
  m.handleRunEvent({ runId: id, tab: 't', type: 'lines', lines: [{ kind: 'tool', text: '⚙ Edit: src/a.ts' }, { kind: 'claude', text: 'Pronto: troquei a página por um modal.' }] } as any)
  m.handleRunEvent({ runId: id, tab: 't', type: 'exit', code: 0, signal: null, killed: false } as any)
  const last = m.get('v')!.devLog!.at(-1)!
  assert.equal(last.role, 'ai')
  assert.equal(last.text, 'Pronto: troquei a página por um modal.')
  assert.deepEqual(last.tools, ['Edit: src/a.ts'])
  // A tela não apaga o histórico ao salvar
  m.save({ ...m.get('v')!, devLog: [] })
  assert.equal(m.get('v')!.devLog!.length, 2)
})

test('artefato colado vira documento da demanda e entra no contexto (com teto)', () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'pz', name: 'pz', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'a', projectId: 'pz', key: 'AR-1', context: 'x' }))
  assert.equal(m.addDoc('a', '', '   ').ok, false)
  const r = m.addDoc('a', '', '# Plano do checkout\n\n1. trocar o modal')
  assert.equal(r.ok, true, r.message)
  const doc = m.get('a')!.docs![0]
  assert.equal(doc.name, 'Plano do checkout.md')
  m.addDoc('a', 'grande.txt', 'y'.repeat(40_000))
  const { demandContext } = require('../src/main/demands') as typeof import('../src/main/demands')
  const ctx = demandContext(m.get('a')!)
  assert.match(ctx, /## Documentos anexados[\s\S]*### Plano do checkout\.md[\s\S]*trocar o modal/)
  assert.match(ctx, /…\(continua no arquivo\)/)
  // A IA consegue abrir os arquivos (pasta da demanda vai como pasta extra)
  m.analyze('a', 'analysis')
  assert.ok((runs.started.at(-1)!.req.addDirs ?? []).some((x: string) => x.includes('demand-images')))
  assert.equal(m.removeDoc('a', doc.id).ok, true)
  assert.equal(m.get('a')!.docs!.length, 1)
})

test('parar projeto: fica "parando" (ele e os ligados) até o processo fechar, depois "parado" (não "caiu")', async () => {
  const { ProjectProcesses } = require('../src/main/projects') as typeof import('../src/main/projects')
  const states: any[] = []
  let stopResolve: () => void = () => {}
  const runs = {
    isRunning: () => true,
    stop: () => new Promise<void>((r) => (stopResolve = r)),
    start: () => 'r1'
  }
  const pp = new ProjectProcesses(runs as any, (s: any) => states.push(JSON.parse(JSON.stringify(s))))
  ;(pp as any).projects = new Map(([
    { id: 'a', name: 'front', path: '/x', runCommand: 'npm start', linkedProjectIds: ['b'], vars: [] },
    { id: 'b', name: 'back', path: '/y', runCommand: 'npm start', vars: [] }
  ] as any[]).map((p) => [p.id, p]))
  ;(pp as any).states.set('a', { projectId: 'a', state: 'running', runId: 'ra', portOpen: null })
  ;(pp as any).states.set('b', { projectId: 'b', state: 'running', runId: 'rb', portOpen: null })
  const done = pp.stop('a', true)
  await new Promise((r) => setTimeout(r, 5))
  const now = states.at(-1)
  assert.deepEqual(now.filter((x: any) => x.state === 'stopping').map((x: any) => x.projectId).sort(), ['a', 'b'])
  pp.handleRunEvent({ runId: 'ra', tab: 'project:a', type: 'exit', code: 1, signal: 'SIGTERM', killed: false } as any)
  assert.equal(pp.list().find((x) => x.projectId === 'a')!.state, 'stopped', 'parou porque você pediu: não é "caiu"')
  stopResolve()
  await new Promise((r) => setTimeout(r, 5))
  stopResolve()
  await done
})

test('Jira: pai, subtarefas e vínculos do card viram cards relacionados no contexto', () => {
  const { relatedFromFields, demandContext } = require('../src/main/demands') as typeof import('../src/main/demands')
  const refs = relatedFromFields('W-1', {
    parent: { key: 'W-EPIC' },
    subtasks: [{ key: 'W-2' }, { key: 'W-2' }],
    issuelinks: [
      { type: { outward: 'bloqueia', inward: 'é bloqueado por' }, outwardIssue: { key: 'W-3' } },
      { type: { outward: 'bloqueia', inward: 'é bloqueado por' }, inwardIssue: { key: 'W-4' } },
      { type: { outward: 'relates to' }, outwardIssue: { key: 'W-1' } }
    ]
  })
  assert.deepEqual(refs, [
    { key: 'W-EPIC', rel: 'pai' },
    { key: 'W-2', rel: 'subtarefa' },
    { key: 'W-3', rel: 'bloqueia' },
    { key: 'W-4', rel: 'é bloqueado por' }
  ])
  const ctx = demandContext(
    normDemand({
      key: 'W-1',
      jira: { summary: 's', status: 'x', type: 'Story', priority: '', description: 'd', comments: [], attachments: [], url: 'u', fetchedAt: 1, related: [{ key: 'W-2', rel: 'subtarefa', summary: 'API do filtro', status: 'Em andamento', type: 'Subtarefa', description: 'endpoint GET', url: 'u2' }] } as any
    })
  )
  assert.match(ctx, /### Cards relacionados[\s\S]*\*\*W-2\*\* \(subtarefa; Subtarefa · Em andamento\): API do filtro\n  endpoint GET/)
})

test('Jira: filhos vêm do search/jql (o search antigo responde 410) e o épico antigo pelo "Epic Link"', async () => {
  const { fetchJiraIssue } = require('../src/main/demands') as typeof import('../src/main/demands')
  const { secrets } = require('../src/main/secrets') as typeof import('../src/main/secrets')
  store.update((c) => {
    c.integrations.jira.url = 'https://x.atlassian.net'
    c.integrations.jira.email = 'a@b.c'
  })
  secrets.set('jira.token', 't')
  const seen: string[] = []
  const orig = globalThis.fetch
  globalThis.fetch = (async (u: string) => {
    const url = decodeURIComponent(String(u))
    seen.push(url)
    const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as any
    if (url.includes('/issue/EP-1?')) return json(200, { fields: { summary: 'épico', subtasks: [], issuelinks: [] } })
    if (url.includes('/search?')) return json(410, {})
    if (url.includes('/search/jql?') && url.includes('parent = EP-1')) return json(200, { issues: [] })
    if (url.includes('/search/jql?') && url.includes('"Epic Link" = EP-1')) return json(200, { issues: [{ key: 'EP-2', fields: { summary: 'filho antigo', status: { name: 'A fazer' } } }] })
    return json(404, {})
  }) as any
  try {
    const r = await fetchJiraIssue('EP-1')
    assert.equal(r.ok, true)
    assert.deepEqual((r as any).jira.related.map((x: any) => [x.key, x.rel]), [['EP-2', 'filho']])
    assert.ok(seen.some((u) => u.includes('/search/jql?')))
  } finally {
    globalThis.fetch = orig
  }
})

test('resolver card filho: prompt com o card e marca na demanda', async () => {
  const runs = fakeRuns()
  store.saveProject({ id: 'pf', name: 'pf', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'f', projectId: 'pf', key: 'FX-1', context: 'x' }))
  Object.assign(m.get('f')!, {
    jira: { summary: 's', status: '', type: '', priority: '', description: '', comments: [], attachments: [], url: '', fetchedAt: 1, related: [{ key: 'FX-2', rel: 'filho', summary: 'Botão salvar não fecha o modal', status: 'Aberto', type: 'Bug', description: 'clico em salvar e nada', url: 'u' }] }
  })
  const orig = globalThis.fetch
  globalThis.fetch = (async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => '' })) as any
  try {
    assert.equal((await m.relatedFixPrompt('f', 'FX-9', 'agora')).ok, false)
    const r = await m.relatedFixPrompt('f', 'FX-2', 'agora')
    assert.equal(r.ok, true)
    assert.match(r.prompt!, /Resolva o card FX-2 \(filho de FX-1; Bug · Aberto\): Botão salvar não fecha o modal/)
    assert.match(r.prompt!, /clico em salvar e nada/)
    assert.match(r.prompt!, /branch FX-1/)
    assert.equal(m.get('f')!.jira!.fixes![0].key, 'FX-2')
  } finally {
    globalThis.fetch = orig
  }
})

test('conversa: card citado é buscado pelo app e vai junto; só leitura libera leitura do Jira e git --no-pager', async () => {
  const { READONLY_TOOLS, ApprovalServer } = require('../src/main/approval') as typeof import('../src/main/approval')
  assert.ok(READONLY_TOOLS.includes('Bash(git --no-pager log:*)'))
  assert.ok(READONLY_TOOLS.includes('mcp__ccc-jira__jira_get_issue'))
  assert.ok(READONLY_TOOLS.includes('mcp__claude_ai_Atlassian__getJiraIssue'))
  assert.ok(!READONLY_TOOLS.some((t) => /create|update|transition_issue|transitionJira|add_comment|addComment|delete|edit/i.test(t)), 'nada que escreve')
  const a = Object.create(ApprovalServer.prototype)
  const args = a.claudeArgs('r', { readOnly: true }, { projects: [], integrations: { github: { enabled: true, readOnly: true } } })
  assert.match(args[1], /mcp__ccc-github/)
  const args2 = a.claudeArgs('r', { readOnly: true }, { projects: [], integrations: { github: { enabled: true, readOnly: false } } })
  assert.doesNotMatch(args2[1], /mcp__ccc-github/)

  const runs = fakeRuns()
  store.saveProject({ id: 'pc2', name: 'pc2', path: tempDir(), vars: [], guides: [] } as any)
  const m = new DemandManager(tempDir(), runs as any, () => {})
  m.save(normDemand({ id: 'c2', projectId: 'pc2', key: 'MAS-1', context: 'x' }))
  const orig = globalThis.fetch
  globalThis.fetch = (async (u: string) => {
    const url = decodeURIComponent(String(u))
    if (url.includes('/issue/MAS-7576?')) return { ok: true, status: 200, json: async () => ({ fields: { summary: 'Erro ao salvar', description: 'dá 500 no salvar', comment: { comments: [{ author: { displayName: 'QA' }, created: '2026-12-16', body: 'passo 1: abrir' }] }, subtasks: [], issuelinks: [] } }) } as any
    return { ok: true, status: 200, json: async () => ({ issues: [] }) } as any
  }) as any
  try {
    const cards = await m.citedCards('c2', 'Abriram esse ticket filho mas-7576 como erro; e o MAS-1 é este')
    assert.match(cards, /### MAS-7576: Erro ao salvar[\s\S]*dá 500 no salvar[\s\S]*QA \(2026-12-16\): passo 1: abrir/)
    assert.doesNotMatch(cards, /### MAS-1:/)
    m.chat('c2', 'verifica o MAS-7576', 'claude', cards)
    assert.match(runs.started.at(-1)!.req.content, /## Cards do Jira citados na mensagem[\s\S]*Erro ao salvar/)
  } finally {
    globalThis.fetch = orig
  }
})

test('Vigia: lista o que leu (e por que ignorou) e "olhar de novo" não manda ignorar as já vistas', () => {
  const { normScanned, buildPrompt } = require('../src/main/watcher') as typeof import('../src/main/watcher')
  const s = normScanned([{ space: 'Time', from: 'Ana', time: '10:00', text: 'sobe a WEB-1 em qa?', verdict: 'pedido' }, { from: 'Bia', text: 'bom dia', reason: 'ignorada: conversa' }, 'lixo', {}])
  assert.equal(s.length, 2)
  assert.equal(s[1].verdict, 'ignorada: conversa')
  const cfg = { ...store.get(), watcher: { ...store.get().watcher, seen: ['m1', 'm2'], lastCheckAt: Date.now() } }
  const normal = buildPrompt(cfg as any, Date.now())
  assert.match(normal, /Ignore mensagens com estes IDs/)
  assert.match(normal, /"scanned":\[/)
  const again = buildPrompt(cfg as any, Date.now(), Date.now() - 24 * 3600_000, true)
  assert.doesNotMatch(again, /Ignore mensagens com estes IDs/)
  assert.doesNotMatch(again, /SÓ O PEDIDO MAIS RECENTE/)
  const last = buildPrompt(cfg as any, Date.now(), Date.now() - 24 * 3600_000, true, true)
  assert.match(last, /SÓ O PEDIDO MAIS RECENTE[\s\S]*no máximo 1 item/)
})

test('Vigia: só dá para liberar ferramenta do Chat que lê', () => {
  const { isReadToolName } = require('../src/main/store') as typeof import('../src/main/store')
  for (const t of ['mcp__ccc-gchat__list_direct_messages', 'get_message', 'search_spaces', 'mcp__ccc-gchat__read_thread']) assert.equal(isReadToolName(t), true, t)
  for (const t of ['send_message', 'mcp__ccc-gchat__mark_as_read', 'list_and_delete', 'create_space', 'Bash', 'update_x']) assert.equal(isReadToolName(t), false, t)
})
