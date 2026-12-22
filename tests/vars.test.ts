import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  envMatches,
  extractUserVariables,
  extractVariables,
  fillVariables,
  findRule,
  isProdEnv,
  matchProject,
  missingProjectKeys,
  projectValues
} from '../src/shared/vars'

const proj = (name: string, vars: Array<[string, string]> = []) =>
  ({ id: name, name, path: `/p/${name}`, vars: vars.map(([key, value]) => ({ key, value })) }) as any

test('extrai variáveis únicas na ordem, separando as do projeto', () => {
  const t = 'git push {{projeto.remote}} {{card}} && echo {{ card }} {{ambiente}}'
  assert.deepEqual(extractVariables(t), ['projeto.remote', 'card', 'ambiente'])
  assert.deepEqual(extractUserVariables(t), ['card', 'ambiente'])
})

test('preenche variáveis; as que faltam viram vazio', () => {
  assert.equal(fillVariables('a {{x}} b {{y}}', { x: '1' }), 'a 1 b ')
})

test('valores do projeto incluem nome e pasta, e acusa chaves que faltam', () => {
  const p = proj('web', [['remote', 'origin']])
  assert.equal(projectValues(p)['projeto.nome'], 'web')
  assert.equal(projectValues(p)['projeto.pasta'], '/p/web')
  assert.deepEqual(missingProjectKeys('{{projeto.remote}} {{projeto.beta}}', p), ['beta'])
})

test('trava de produção reconhece os nomes comuns e não pega beta/homolog', () => {
  for (const e of ['prod', 'Produção', 'production', 'PRD', 'live', 'main', 'master']) assert.ok(isProdEnv(e), e)
  for (const e of ['beta', 'homolog', 'staging', 'dev', 'qa']) assert.ok(!isProdEnv(e), e)
})

test('associa o projeto pelo nome ou apelido, sem acento e sem diferenciar maiúsculas', () => {
  const ps = [proj('Loja Web', [['apelidos', 'front, site']]), proj('Loja API')]
  assert.equal(matchProject('loja-web', ps)?.name, 'Loja Web')
  assert.equal(matchProject('Front', ps)?.name, 'Loja Web')
  assert.equal(matchProject('api da loja', ps), undefined)
  assert.equal(matchProject('', ps), undefined)
})

test('regras: ambiente, curinga e projeto', () => {
  const r = { id: 'r', enabled: true, environments: 'beta, hml', projectId: '' } as any
  assert.ok(envMatches(r, 'beta'))
  assert.ok(envMatches(r, 'beta-2'))
  assert.ok(!envMatches(r, 'prod'))
  assert.ok(envMatches({ ...r, environments: '*' }, 'qualquer'))
  const alert = { environment: 'beta', projectId: 'p1' } as any
  assert.equal(findRule(alert, [{ ...r, enabled: false }, { ...r, id: 'ok', projectId: 'p1' }])?.id, 'ok')
  assert.equal(findRule(alert, [{ ...r, projectId: 'p2' }]), undefined)
})

test('atalhos do Vigia: "beta hub" vira projeto + ambiente, e a branch sai do card', async () => {
  const { applyShortcuts } = await import('../src/shared/vars')
  const projects = [proj('hubvendas-web'), proj('hubvendas-api')]
  const sc = [
    { id: '1', phrase: 'beta', projectId: '', environment: 'beta' },
    { id: '2', phrase: 'beta hub', projectId: 'hubvendas-web', environment: 'beta' }
  ]
  const a = {
    environment: 'beta hub',
    projectHint: '',
    summary: 'Atualizar o ambiente beta do hub com o card MAS-7692',
    projectId: '',
    card: 'MAS-7692',
    branch: '',
    missing: ['não diz qual projeto/repo', 'não diz a branch']
  }
  const r = applyShortcuts(a, sc, projects, '{{card}}')
  assert.equal(r.projectId, 'hubvendas-web')
  assert.equal(r.environment, 'beta')
  assert.equal(r.branch, 'MAS-7692')
  assert.deepEqual(r.missing, [])
  // sem atalho que case e sem modelo de branch: nada muda
  const n = applyShortcuts({ ...a, environment: 'qa', summary: 'subir no qa' }, sc, projects, '')
  assert.equal(n.projectId, '')
  assert.equal(n.branch, '')
  assert.equal(n.missing.length, 2)
})

test('pedido sem regra: escolhe o script do projeto que cita o ambiente, só se não houver dúvida', async () => {
  const { guessScript } = await import('../src/shared/vars')
  const sc = (id: string, name: string, target: any) => ({ id, name, target }) as any
  const scripts = [
    sc('1', 'Atualizar beta', { kind: 'project', projectId: 'web' }),
    sc('2', 'Atualizar beta', { kind: 'project', projectId: 'api' }),
    sc('3', 'Atualizar QA', { kind: 'project', projectId: 'web' }),
    sc('4', 'Subir beta (qualquer projeto)', { kind: 'ask' })
  ]
  assert.equal(guessScript({ projectId: 'web', environment: 'beta' }, scripts)?.id, '1')
  assert.equal(guessScript({ projectId: 'web', environment: 'qa' }, scripts)?.id, '3')
  // sem projeto: dois "Atualizar beta" de projetos diferentes = dúvida
  assert.equal(guessScript({ projectId: '', environment: 'beta' }, scripts), undefined)
  assert.equal(guessScript({ projectId: '', environment: 'beta' }, [sc('9', 'att beta', { kind: 'project', projectId: 'hub' })])?.id, '9')
  assert.equal(guessScript({ projectId: 'web', environment: 'prod' }, scripts), undefined)
})

test('"front e back" no pedido: também os projetos vinculados', async () => {
  const { alsoProjects } = await import('../src/shared/vars')
  const projects = [
    { ...proj('web'), linkedProjectIds: ['api'] },
    { ...proj('api'), linkedProjectIds: ['web'] }
  ] as any
  const a = { environment: 'HMG', projectHint: 'hub front e back', summary: 'sobe o MAS-7667 em HMG', projectId: 'web' }
  assert.deepEqual(alsoProjects(a, projects), ['api'])
  assert.deepEqual(alsoProjects({ ...a, projectHint: 'hub', summary: 'sobe nos dois' }, projects), ['api'])
  assert.deepEqual(alsoProjects({ ...a, projectHint: 'hub front' }, projects), [])
  assert.deepEqual(alsoProjects({ ...a, projectId: '' }, projects), [])
})
