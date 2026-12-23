import { app, crashReporter } from 'electron'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { uptime } from 'os'

/**
 * Relatório de falhas: um log em arquivo do que o app fez ao abrir/fechar e de todo erro fatal
 * (exceção sem tratamento, processo da janela/GPU que morreu, sinal do sistema). Também marca
 * "estou rodando" ao abrir e desmarca ao fechar direito: se abrir e a marca ainda estiver lá, a
 * última vez terminou de repente, e o app avisa. Os dumps de travamento nativos (crashReporter,
 * sem enviar para lugar nenhum) ficam na pasta de dumps.
 */
const MAX = 1024 * 1024

function dir(): string {
  const d = join(app.getPath('userData'), 'logs')
  mkdirSync(d, { recursive: true })
  return d
}
export const logFile = (): string => join(dir(), 'helice.log')
const markFile = (): string => join(app.getPath('userData'), '.rodando')

export function crashLog(kind: string, text: string): void {
  try {
    const f = logFile()
    if (existsSync(f) && statSync(f).size > MAX) renameSync(f, f + '.1')
    appendFileSync(f, `${new Date().toISOString()} [${kind}] ${text.replace(/\n/g, '\n    ')}\n`)
  } catch {
    /* log nunca derruba o app */
  }
}

/** Liga tudo; devolve como foi a última execução (para avisar se fechou de repente) */
export function installCrashLog(): { lastEndedBadly: boolean; lastInfo: string } {
  try {
    crashReporter.start({ uploadToServer: false, compress: true })
  } catch (e) {
    crashLog('aviso', `crashReporter não ligou: ${(e as Error).message}`)
  }
  let lastEndedBadly = false
  let lastInfo = ''
  try {
    if (existsSync(markFile())) {
      lastEndedBadly = true
      lastInfo = readFileSync(markFile(), 'utf8')
    }
    writeFileSync(markFile(), `aberto em ${new Date().toISOString()} · pid ${process.pid}`)
  } catch {
    /* ignora */
  }
  crashLog(
    'início',
    `versão ${app.getVersion()} · ${process.platform} ${process.arch} · Electron ${process.versions.electron} · args: ${process.argv.slice(1).join(' ') || '(nenhum)'} · sistema ligado há ${Math.round(uptime())}s · sessão: ${process.env.XDG_SESSION_TYPE ?? '?'} ${process.env.XDG_CURRENT_DESKTOP ?? ''}`
  )
  if (lastEndedBadly) crashLog('aviso', `a execução anterior não fechou direito (${lastInfo || 'sem detalhes'})`)

  process.on('uncaughtException', (err) => crashLog('erro fatal', err?.stack || String(err)))
  process.on('unhandledRejection', (r) => crashLog('promessa rejeitada', (r as Error)?.stack || String(r)))
  process.on('warning', (w) => crashLog('aviso do node', w.stack || w.message))
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    process.on(sig, () => {
      crashLog('sinal', `recebi ${sig} (o sistema ou alguém pediu para fechar)`)
      // Pedido de fechar (desligar/sair da sessão): não conta como "fechou de repente"
      try {
        rmSync(markFile(), { force: true })
      } catch {
        /* ignora */
      }
    })
  app.on('render-process-gone', (_e, wc, d) => crashLog('janela morreu', `${d.reason} (código ${d.exitCode}) · ${wc.getURL().slice(0, 120)}`))
  app.on('child-process-gone', (_e, d) => crashLog('processo morreu', `${d.type}${d.name ? ` (${d.name})` : ''}: ${d.reason} (código ${d.exitCode})`))
  app.on('before-quit', () => crashLog('fechando', 'pedido para fechar (sair do app, atualização ou desligar o PC)'))
  app.on('will-quit', () => {
    crashLog('fim', 'fechou direito')
    try {
      rmSync(markFile(), { force: true })
    } catch {
      /* ignora */
    }
  })
  return { lastEndedBadly, lastInfo }
}

/** Para a tela de relatório: as últimas linhas do log e os dumps de travamento */
export function crashReport(lines = 300): { log: string; file: string; dumps: string[]; dumpsDir: string } {
  let log = ''
  try {
    const f = logFile()
    const old = existsSync(f + '.1') ? readFileSync(f + '.1', 'utf8') : ''
    log = (old + (existsSync(f) ? readFileSync(f, 'utf8') : '')).split('\n').slice(-lines).join('\n')
  } catch {
    /* sem log */
  }
  const dumpsDir = app.getPath('crashDumps')
  const dumps: string[] = []
  const walk = (d: string, depth: number) => {
    try {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        if (n.endsWith('.dmp')) dumps.push(p)
        else if (depth < 3 && statSync(p).isDirectory()) walk(p, depth + 1)
      }
    } catch {
      /* ignora */
    }
  }
  walk(dumpsDir, 0)
  return { log, file: logFile(), dumps: dumps.slice(-20), dumpsDir }
}
