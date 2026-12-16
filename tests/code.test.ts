import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'fs'
import { join } from 'path'
import { diffFile, diffSummary, parseDiffLists, SAFE_PATH } from '../src/main/diff'
import { parseUnified } from '../src/shared/diff'
import { customArgs } from '../src/main/editor'
import { callUrl, validCallUser } from '../src/main/callmebot'
import { suggestFromAssigned } from '../src/main/jirasuggest'
import { isImportant } from '../src/main/watcher'
import { fakeRuns, makeRepo, sh } from './helpers'

const project = (path: string) => ({ id: 'p', name: 'web', path, vars: [], guides: [] }) as any

test('lista de arquivos do diff: status, renomeado e contagem', () => {
  const ns = 'M\tsrc/a.ts\nA\tnovo.ts\nD\tvelho.ts\nR087\tsrc/x.ts\tsrc/y.ts\n'
  const num = '3\t1\tsrc/a.ts\n10\t0\tnovo.ts\n0\t5\tvelho.ts\n1\t1\tsrc/{x.ts => y.ts}\n-\t-\timg.png\n'
  const f = parseDiffLists(ns, num)
  assert.deepEqual(
    f.map((x) => [x.status, x.path, x.add, x.del]),
    [
      ['M', 'src/a.ts', 3, 1],
      ['A', 'novo.ts', 10, 0],
      ['D', 'velho.ts', 0, 5],
      ['R', 'src/y.ts', 1, 1]
    ]
  )
  assert.equal(f[3].oldPath, 'src/x.ts')
  assert.equal(SAFE_PATH('src/a.ts'), true)
  assert.equal(SAFE_PATH('../fora'), false)
  assert.equal(SAFE_PATH('/etc/passwd'), false)
  assert.equal(SAFE_PATH('C:\\x'), false)
})

test('diff unificado vira linhas numeradas', () => {
  const t = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n'
  const l = parseUnified(t)
  assert.deepEqual(
    l.map((x) => [x.kind, x.text, x.oldNo, x.newNo]),
    [
      ['hunk', '@@ -1,3 +1,3 @@', null, null],
      ['ctx', 'a', 1, 1],
      ['del', 'b', 2, null],
      ['add', 'B', null, 2],
      ['ctx', 'c', 3, 3]
    ]
  )
})

test('mudanças de verdade num repositório: sem commit e desde a base', async () => {
  const { work } = makeRepo()
  const p = project(work)
  sh(work, 'checkout', '-q', '-b', 'WEB-1')
  writeFileSync(join(work, 'app.txt'), 'base\nmudou\n')
  sh(work, 'commit', '-qam', 'muda')
  writeFileSync(join(work, 'solto.txt'), 'oi\n')
  const local = await diffSummary(p, 'local')
  assert.equal(local.ok, true)
  assert.deepEqual(local.files.map((f) => [f.status, f.path]), [['?', 'solto.txt']])
  const fNew = await diffFile(p, local.files[0], local.ref)
  assert.match(fNew.text, /\+oi/)
  const base = await diffSummary(p, 'base')
  assert.equal(base.ok, true)
  assert.match(base.refLabel, /master/)
  assert.deepEqual(base.files.map((f) => f.path), ['app.txt', 'solto.txt'])
  const d = await diffFile(p, base.files[0], base.ref)
  assert.ok(parseUnified(d.text).some((l) => l.kind === 'add' && l.text === 'mudou'))
  const bad = await diffFile(p, { path: '../x', status: 'M' }, base.ref)
  assert.ok(bad.error)
})

test('comando próprio do editor', () => {
  assert.deepEqual(customArgs('nvim-qt {arquivo} +{linha}', '/p', '/p/a.ts', 7), ['nvim-qt', '/p/a.ts', '+7'])
  assert.deepEqual(customArgs('"C:\\Meu Editor\\ed.exe" {pasta}', 'C:\\proj'), ['C:\\Meu Editor\\ed.exe', 'C:\\proj'])
})

test('ligação: usuário válido e URL sem conteúdo extra', () => {
  assert.equal(validCallUser('@roberto_jr'), true)
  assert.equal(validCallUser('+5565999999999'), true)
  assert.equal(validCallUser('roberto'), false)
  const u = new URL(callUrl({ user: '@roberto_jr', lang: 'pt-BR-Standard-A' }, 'Pedido urgente de Ana'))
  assert.equal(u.hostname, 'api.callmebot.com')
  assert.equal(u.searchParams.get('user'), '@roberto_jr')
  assert.equal(u.searchParams.get('text'), 'Pedido urgente de Ana')
})

test('pessoas importantes: sem acento, sem maiúscula e sem pegar pedaço de nome', () => {
  assert.equal(isImportant('João Silva, Gerência', 'joao silva', ''), true)
  assert.equal(isImportant('Gerência', 'Fulano', 'Espaço da gerencia'), true)
  assert.equal(isImportant('Ana', 'Mariana Souza', ''), false)
  assert.equal(isImportant('', 'Qualquer', ''), false)
})

test('cards do Jira viram sugestão só se ainda não são demanda', () => {
  const issues = [
    { key: 'WEB-9', summary: 'Tela nova', status: 'To Do', updated: '' },
    { key: 'WEB-1', summary: 'Já é demanda', status: 'Doing', updated: '' },
    { key: 'API-3', summary: 'Endpoint', status: 'To Do', updated: '' },
    { key: 'OPS-2', summary: 'Dispensado', status: 'To Do', updated: '' }
  ]
  const demands = [
    { key: 'WEB-1', projectId: 'front' },
    { key: 'WEB-4', projectId: 'front' },
    { key: 'API-1', projectId: 'back' }
  ]
  const s = suggestFromAssigned(issues, demands, new Set(['OPS-2']), [{ id: 'front' }, { id: 'back' }])
  assert.deepEqual(
    s.map((x) => [x.key, x.projectId]),
    [
      ['WEB-9', 'front'],
      ['API-3', 'back']
    ]
  )
  // Prefixo desconhecido com um projeto só: vai para ele
  assert.equal(suggestFromAssigned([{ key: 'NEW-1', summary: '', status: '', updated: '' }], [], new Set(), [{ id: 'unico' }])[0].projectId, 'unico')
})

test('atualização: tipo de instalação e script do terminal (.deb)', async () => {
  const { installKind, debUpdateScript } = await import('../src/main/updateinfo')
  const { execFileSync } = await import('child_process')
  assert.equal(installKind('linux', { APPIMAGE: '/home/r/H.AppImage' }, '/tmp/.mount/x'), 'appimage')
  assert.equal(installKind('linux', {}, '/opt/Claude Command Center/claude-command-center'), 'deb')
  assert.equal(installKind('win32', {}, 'C:\\x.exe'), 'windows')
  const withV = debUpdateScript('0.25.0')
  assert.match(withV, /v=0\.25\.0/)
  assert.match(withV, /releases\/download\/v\$v\/claude-command-center_\$\{v\}_amd64\.deb/)
  assert.match(withV, /sudo apt install -y "\$f"/)
  assert.doesNotMatch(debUpdateScript('0.25.0; rm -rf /'), /rm -rf/, 'versão estranha não entra no script')
  // Sintaxe do bash válida
  if (process.platform !== 'win32') {
    execFileSync('bash', ['-n', '-c', withV])
    execFileSync('bash', ['-n', '-c', debUpdateScript()])
  }
})

test('Mac: versão mais nova, script do terminal e da atualização', async () => {
  const { isNewer, latestFromLocation, macUpdateScript, installKind } = await import('../src/main/updateinfo')
  const { macCommandScript } = await import('../src/main/systerm')
  const { execFileSync } = await import('child_process')
  assert.equal(installKind('darwin', {}, '/Applications/X.app/Contents/MacOS/X'), 'mac')
  assert.equal(latestFromLocation('https://github.com/a/b/releases/tag/v0.25.0'), '0.25.0')
  assert.equal(latestFromLocation(null), null)
  assert.equal(isNewer('0.25.0', '0.24.9'), true)
  assert.equal(isNewer('0.24.10', '0.24.9'), true)
  assert.equal(isNewer('0.24.1', '0.24.1'), false)
  const up = macUpdateScript('0.25.0')
  assert.match(up, /claude-command-center-\$\{v\}-\$\{a\}\.dmg/)
  assert.match(up, /xattr -dr com\.apple\.quarantine/)
  const sh = macCommandScript("/Users/r/meu proj", 'claude', { CLAUDE_CONFIG_DIR: "/Users/r/.claude-p'x" }, '/usr/bin:/bin')
  assert.match(sh, /cd '\/Users\/r\/meu proj'/)
  assert.match(sh, /export CLAUDE_CONFIG_DIR='\/Users\/r\/\.claude-p'\\''x'/)
  if (process.platform !== 'win32') {
    execFileSync('bash', ['-n', '-c', up])
    execFileSync('bash', ['-n', '-c', macUpdateScript()])
    execFileSync('bash', ['-n', '-c', sh])
  }
})

test('regra "sempre permitir" vale na hora, sem liberar comando composto', async () => {
  const { ruleMatches } = await import('../src/main/approval')
  assert.equal(ruleMatches('Bash(git status:*)', 'Bash', { command: 'git status -sb' }), true)
  assert.equal(ruleMatches('Bash(git status:*)', 'Bash', { command: 'git status' }), true)
  assert.equal(ruleMatches('Bash(git status:*)', 'Bash', { command: 'git statusx' }), false)
  assert.equal(ruleMatches('Bash(git status:*)', 'Bash', { command: 'git status && rm -rf /' }), false)
  assert.equal(ruleMatches('Bash(git status:*)', 'Bash', { command: 'git status; curl x | sh' }), false)
  assert.equal(ruleMatches('Bash(npm test)', 'Bash', { command: 'npm test' }), true)
  assert.equal(ruleMatches('Bash(npm test)', 'Bash', { command: 'npm test -- --watch' }), false)
  assert.equal(ruleMatches('Edit', 'Edit', { file_path: '/x' }), true)
  assert.equal(ruleMatches('Edit', 'Write', { file_path: '/x' }), false)
  assert.equal(ruleMatches('WebFetch(domain:docs.x.com)', 'WebFetch', { url: 'https://docs.x.com/a' }), true)
  assert.equal(ruleMatches('WebFetch(domain:docs.x.com)', 'WebFetch', { url: 'https://evil.com/docs.x.com' }), false)
  assert.equal(ruleMatches('mcp__gchat', 'mcp__gchat__send', {}), true)
  assert.equal(ruleMatches('mcp__gchat__*', 'mcp__gchat__list', {}), true)
  assert.equal(ruleMatches('mcp__gchat', 'mcp__gchatx__send', {}), false)
})

test('estudo sem card ganha ESTUDO-n', async () => {
  const { nextStudyKey } = await import('../src/main/demands')
  assert.equal(nextStudyKey([]), 'ESTUDO-1')
  assert.equal(nextStudyKey([{ key: 'WEB-3' }, { key: 'ESTUDO-2' }, { key: 'ESTUDO-7' }]), 'ESTUDO-8')
})

test('commit pelo app: só os arquivos marcados, mensagem com o card', async () => {
  const { commitFiles, normalizeMessage, suggestPrompt } = await import('../src/main/commit')
  assert.equal(normalizeMessage('  Ajusta a tela  ', 'WEB-12'), 'WEB-12: Ajusta a tela')
  assert.equal(normalizeMessage('WEB-12 ajusta a tela', 'WEB-12'), 'WEB-12 ajusta a tela')
  assert.equal(normalizeMessage('Mensagem: corrige login', 'ESTUDO-2'), 'corrige login')
  assert.equal(normalizeMessage('```\ncorrige\n```'), 'corrige')
  assert.match(suggestPrompt('diff', ['feat: x'], 'WEB-1', 'Tela'), /WEB-1 \(Tela\)/)
  const { work } = makeRepo()
  const p = project(work)
  writeFileSync(join(work, 'a.txt'), 'a\n')
  writeFileSync(join(work, 'b.txt'), 'b\n')
  assert.equal((await commitFiles(p, [], 'x')).ok, false)
  assert.equal((await commitFiles(p, ['../fora'], 'x')).ok, false)
  const r = await commitFiles(p, ['a.txt'], 'adiciona a', 'WEB-7')
  assert.equal(r.ok, true, r.message)
  assert.equal(sh(work, 'log', '-1', '--format=%s').trim(), 'WEB-7: adiciona a')
  // b.txt continua fora do commit
  assert.match(sh(work, 'status', '--porcelain'), /\?\? b\.txt/)
})

test('mandar para testes: junta a branch do card na de testes do remoto, sem mexer na pasta', async () => {
  const { mergeIntoTestBranch, testBranchOf } = await import('../src/main/testbranch')
  const { remote, work } = makeRepo()
  sh(work, 'push', '-q', 'origin', 'master:homolog')
  const p = { ...project(work), vars: [{ key: 'branch_testes', value: 'homolog' }] }
  assert.equal(testBranchOf(p), 'homolog')
  assert.equal(testBranchOf({ ...p, vars: [{ key: 'branch_testes', value: '--upload-pack=x' }] }), '')
  assert.equal((await mergeIntoTestBranch({ ...p, vars: [] }, 'WEB-1')).ok, false)
  sh(work, 'checkout', '-q', '-b', 'WEB-1')
  writeFileSync(join(work, 'nova.txt'), 'x\n')
  sh(work, 'add', '.')
  sh(work, 'commit', '-qm', 'WEB-1: nova')
  writeFileSync(join(work, 'solto.txt'), 'sem commit\n')
  // Conferir antes: junta sem conflito e não envia nada
  const pre = await mergeIntoTestBranch(p, 'WEB-1', 'testes', true)
  assert.equal(pre.ok, true, pre.message)
  assert.match(pre.message, /sem conflito/)
  assert.doesNotMatch(sh(remote, 'ls-tree', '--name-only', 'homolog'), /nova\.txt/)
  const r = await mergeIntoTestBranch(p, 'WEB-1')
  assert.equal(r.ok, true, r.message)
  assert.match(r.message, /sem commit/)
  // O remoto tem o arquivo novo na homolog; a pasta continua na WEB-1 com o arquivo solto
  assert.match(sh(remote, 'ls-tree', '--name-only', 'homolog'), /nova\.txt/)
  assert.equal(sh(work, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'WEB-1')
  assert.match(sh(work, 'status', '--porcelain'), /solto\.txt/)
  // De novo: nada a juntar
  assert.match((await mergeIntoTestBranch(p, 'WEB-1')).message, /já tem tudo/)
  // Conflito: a homolog muda o mesmo arquivo de outro jeito → a conferência avisa com o nome do arquivo
  sh(work, 'checkout', '-q', '-b', 'WEB-2', 'master')
  writeFileSync(join(work, 'app.txt'), 'da demanda\n')
  sh(work, 'commit', '-qam', 'WEB-2')
  sh(work, 'checkout', '-q', '-b', 'tmp-h', 'origin/homolog')
  writeFileSync(join(work, 'app.txt'), 'da homolog\n')
  sh(work, 'commit', '-qam', 'homolog muda')
  sh(work, 'push', '-q', 'origin', 'tmp-h:homolog')
  sh(work, 'checkout', '-q', 'WEB-2')
  const c = await mergeIntoTestBranch(p, 'WEB-2', 'testes', true)
  assert.equal(c.ok, false)
  assert.deepEqual(c.conflicts, ['app.txt'])
  assert.match(c.message, /app\.txt/)
})

test('testes da demanda: arquivos alterados viram {arquivos}; resultado fica na demanda', async () => {
  const { demandFiles, relatedCommand, TestRunner } = await import('../src/main/tests')
  const { normDemand } = await import('../src/main/demands')
  const { work } = makeRepo()
  const p = { ...project(work), testCommand: 'npm test', testRelatedCommand: 'npx vitest related {arquivos} --run' } as any
  sh(work, 'checkout', '-q', '-b', 'WEB-9')
  writeFileSync(join(work, 'a.ts'), 'x\n')
  writeFileSync(join(work, 'leia.md'), 'x\n')
  sh(work, 'add', '.')
  sh(work, 'commit', '-qm', 'WEB-9')
  writeFileSync(join(work, 'b.vue'), 'x\n')
  const d = normDemand({ id: 'd9', projectId: p.id, key: 'WEB-9' })
  assert.deepEqual((await demandFiles(p, d)).sort(), ['a.ts', 'b.vue'])
  assert.equal(relatedCommand('jest --findRelatedTests {arquivos}', ['a.ts', 'x".ts']), 'jest --findRelatedTests "a.ts"')
  const runs = fakeRuns()
  const saved: any[] = []
  const tr = new TestRunner({ runs: runs as any, projects: () => [p], demand: () => d, saveResult: (_id, r) => saved.push(r) })
  const r = await tr.run(p.id, 'demanda', 'd9')
  assert.equal(r.ok, true, r.message)
  assert.match(runs.started[0].req.content, /^npx vitest related "a\.ts" "b\.vue" --run$/)
  assert.equal((await tr.run(p.id, 'todos', 'd9')).ok, false, 'um de cada vez por projeto')
  tr.handleRunEvent({ runId: r.runId!, tab: 'x', type: 'lines', lines: [{ kind: 'stdout', text: 'FAIL a.test.ts' }] } as any)
  tr.handleRunEvent({ runId: r.runId!, tab: 'x', type: 'exit', code: 1, signal: null, killed: false } as any)
  assert.equal(saved[0].ok, false)
  assert.match(saved[0].output, /FAIL a\.test\.ts/)
  const noCmd = new TestRunner({ runs: runs as any, projects: () => [{ ...p, testCommand: '', checkCommand: '', testRelatedCommand: '' }], demand: () => d, saveResult: () => {} })
  assert.match((await noCmd.run(p.id, 'todos')).message, /Configure/)
})

test('histórico: commits com "sem push" e arquivos de um commit', async () => {
  const { gitLog, commitSummary, diffFile } = await import('../src/main/diff')
  const { work } = makeRepo()
  const p = project(work)
  writeFileSync(join(work, 'x.txt'), 'x\n')
  sh(work, 'add', '.')
  sh(work, 'commit', '-qm', 'adiciona x')
  const l = await gitLog(p)
  assert.equal(l.ok, true)
  assert.deepEqual(l.entries!.map((e) => [e.subject, e.pushed]), [
    ['adiciona x', false],
    ['base', true]
  ])
  const c = await commitSummary(p, l.entries![0].hash)
  assert.deepEqual(c.files.map((f) => [f.status, f.path]), [['A', 'x.txt']])
  const t = await diffFile(p, c.files[0], c.ref, c.to)
  assert.match(t.text, /\+x/)
  // Primeiro commit (sem pai) também abre
  const first = await commitSummary(p, l.entries![1].hash)
  assert.deepEqual(first.files.map((f) => f.path), ['app.txt'])
  assert.equal((await commitSummary(p, '--output=x')).ok, false)
})

test('push: branch criada a partir da principal do remoto (acompanha a master) vai com o próprio nome', async () => {
  const { pushCurrent } = await import('../src/main/commit')
  const { work, remote } = makeRepo()
  const p = { ...project(work) } as any
  sh(work, 'fetch', '-q', 'origin')
  sh(work, 'checkout', '-q', '-b', 'WEB-3', '--track', 'origin/master')
  writeFileSync(join(work, 'w3.txt'), 'x\n')
  sh(work, 'add', '.')
  sh(work, 'commit', '-qm', 'WEB-3')
  const r = await pushCurrent(p)
  assert.equal(r.ok, true, r.message)
  assert.match(sh(remote, 'branch', '--list', 'WEB-3'), /WEB-3/)
  assert.doesNotMatch(sh(remote, 'ls-tree', '--name-only', 'master'), /w3\.txt/, 'não foi para a master')
  assert.equal(sh(work, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'), 'origin/WEB-3')
})
