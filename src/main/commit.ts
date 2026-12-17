// Commit (e push) pelo app: escolhe os arquivos, escreve a mensagem (ou a IA sugere a partir do diff) e manda.
// Respeita os ganchos do projeto (sem --no-verify) e só envia para o remoto quando você pede.
import type { AppConfig, OpResult, Project } from '../shared/types'
import { accountEnv, accountOf } from './accounts'
import { SAFE_PATH } from './diff'
import { git, remotesOf } from './git'
import { claudeTierArgs } from './limits'
import { spawnClaude } from './proc'

/** Mensagem de commit: tira espaços sobrando; com demanda, garante o número do card no começo */
export function normalizeMessage(raw: string, demandKey?: string): string {
  let m = raw.replace(/\r/g, '').trim()
  // A IA às vezes devolve entre crases ou com "Mensagem:" na frente
  m = m.replace(/^```[a-z]*\n?|```$/g, '').replace(/^(mensagem( de commit)?|commit message)\s*:\s*/i, '').trim()
  if (demandKey && !/^ESTUDO-/i.test(demandKey) && !m.toUpperCase().includes(demandKey.toUpperCase())) m = `${demandKey}: ${m}`
  return m
}

export async function commitFiles(p: Project, files: string[], message: string, demandKey?: string): Promise<OpResult & { hash?: string }> {
  const msg = normalizeMessage(message, demandKey)
  if (!msg) return { ok: false, message: 'Escreva a mensagem do commit.' }
  if (!files.length) return { ok: false, message: 'Marque pelo menos um arquivo.' }
  if (files.some((f) => !SAFE_PATH(f))) return { ok: false, message: 'Caminho de arquivo inválido.' }
  const add = await git(p.path, ['add', '-A', '--', ...files], 60_000)
  if (!add.ok) return { ok: false, message: `O git add falhou: ${tail(add.out)}` }
  // Só os arquivos marcados, mesmo que haja outros já preparados (staged)
  const c = await git(p.path, ['commit', '-m', msg, '--', ...files], 180_000)
  if (!c.ok) return { ok: false, message: /nothing to commit|nada a submeter/i.test(c.out) ? 'Nada para commitar nesses arquivos.' : `O commit falhou: ${tail(c.out)}` }
  const hash = (await git(p.path, ['rev-parse', '--short', 'HEAD'], 5000)).out.trim()
  return { ok: true, message: `Commit ${hash} feito: ${msg.split('\n')[0]}`, hash }
}

/** Push da branch atual: para onde ela já aponta, ou para o seu remoto (fork) na primeira vez */
export async function pushCurrent(p: Project): Promise<OpResult> {
  const branch = (await git(p.path, ['rev-parse', '--abbrev-ref', 'HEAD'], 5000)).out.trim()
  if (!branch || branch === 'HEAD') return { ok: false, message: 'Não está numa branch (HEAD solto).' }
  const { fork, company, split } = remotesOf(p)
  // Sempre explícito para o SEU remoto e com o mesmo nome (branch:branch). O "git push" puro falha quando a
  // branch foi criada a partir da principal do remoto (ela "acompanha" a main, nome diferente) — era o erro do
  // branch.autoSetupMerge — e, no fluxo com fork, nunca manda para o remoto da empresa sem você pedir.
  const r = await git(p.path, ['push', '-u', fork, `${branch}:refs/heads/${branch}`], 180_000)
  if (!r.ok) {
    if (/rejected|non-fast-forward|fetch first/i.test(r.out)) {
      return { ok: false, message: `O ${fork} tem commits que você não tem na ${branch}. Puxe/atualize a branch antes (ou peça ao Claude para resolver).` }
    }
    return { ok: false, message: `O push falhou: ${tail(r.out)}` }
  }
  return { ok: true, message: `Branch ${branch} enviada para o ${fork}${split ? ` (o PR vai do ${fork} para o ${company})` : ''}.` }
}

/** Pedido para a IA escrever a mensagem (no estilo dos commits recentes do projeto) */
export function suggestPrompt(diff: string, recent: string[], demandKey?: string, title?: string): string {
  return [
    'Escreva UMA mensagem de commit para as mudanças abaixo.',
    'Responda só com a mensagem, sem explicação e sem crases. Primeira linha curta (até 72 caracteres), no imperativo;',
    'se precisar, uma linha em branco e um resumo de 1 a 3 linhas.',
    recent.length ? `Siga o estilo (idioma, prefixos) destes commits recentes do projeto:\n${recent.map((x) => `- ${x}`).join('\n')}` : '',
    demandKey && !/^ESTUDO-/i.test(demandKey) ? `Comece com o número do card: ${demandKey}${title ? ` (${title})` : ''}.` : '',
    '',
    'Mudanças:',
    diff
  ]
    .filter((x) => x !== '')
    .join('\n')
}

/** A IA sugere a mensagem a partir do diff dos arquivos marcados (modelo leve, só leitura) */
export async function suggestMessage(cfg: AppConfig, p: Project, files: string[], demandKey?: string, title?: string): Promise<OpResult & { text?: string }> {
  if (!files.length || files.some((f) => !SAFE_PATH(f))) return { ok: false, message: 'Marque os arquivos primeiro.' }
  const [stat, diff, untracked, log] = await Promise.all([
    git(p.path, ['diff', 'HEAD', '--stat', '--', ...files], 20_000),
    git(p.path, ['diff', 'HEAD', '--', ...files], 20_000),
    git(p.path, ['ls-files', '--others', '--exclude-standard', '--', ...files], 10_000),
    git(p.path, ['log', '-8', '--format=%s'], 5000)
  ])
  const novos = untracked.out.split('\n').filter(Boolean)
  const body = [stat.out, novos.length ? `Arquivos novos: ${novos.join(', ')}` : '', diff.out.slice(0, 24_000)].filter(Boolean).join('\n\n')
  if (!body.trim()) return { ok: false, message: 'Nada mudou nesses arquivos.' }
  const prompt = suggestPrompt(body, log.ok ? log.out.split('\n').filter(Boolean) : [], demandKey, title)
  const args = ['-p', '--output-format', 'json', '--disallowedTools', 'Edit,Write,MultiEdit,NotebookEdit,Bash', ...claudeTierArgs(cfg.ai, 'light', 'commit')]
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const child = spawnClaude(args, p.path, { stdin: true, env: accountEnv(accountOf(cfg, p.id)) })
    const timer = setTimeout(() => {
      child.kill()
      finish({ ok: false, message: 'A IA demorou demais; escreva a mensagem à mão.' })
    }, 90_000)
    const finish = (r: OpResult & { text?: string }) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(r)
    }
    child.stdout?.on('data', (b: Buffer) => (out += b.toString()))
    child.on('error', () => finish({ ok: false, message: 'Não consegui rodar o Claude (está instalado?).' }))
    child.on('close', () => {
      try {
        const j = JSON.parse(out.trim().split('\n').pop() ?? '{}')
        const text = normalizeMessage(String(j.result ?? ''), demandKey)
        finish(text && !j.is_error ? { ok: true, message: 'Mensagem sugerida.', text } : { ok: false, message: 'A IA não devolveu a mensagem.' })
      } catch {
        finish({ ok: false, message: 'A IA não devolveu a mensagem.' })
      }
    })
    child.stdin?.end(prompt)
  })
}

const tail = (s: string) => s.trim().split('\n').slice(-3).join(' ').slice(0, 300)
