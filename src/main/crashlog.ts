import { app, crashReporter, powerMonitor } from 'electron'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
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

/** Tira a marca "estou rodando", só se ela for deste processo */
function dropMark(): void {
  try {
    if (existsSync(markFile()) && readFileSync(markFile(), 'utf8').includes(`pid ${process.pid}`)) rmSync(markFile(), { force: true })
  } catch {
    /* ignora */
  }
}

/** Liga tudo; devolve como foi a última execução (para avisar se fechou de repente) */
export function installCrashLog(): { lastEndedBadly: boolean; lastInfo: string; otherAlive?: boolean } {
  try {
    crashReporter.start({ uploadToServer: false, compress: true })
  } catch (e) {
    crashLog('aviso', `crashReporter não ligou: ${(e as Error).message}`)
  }
  let lastEndedBadly = false
  let lastInfo = ''
  let otherAlive = false
  try {
    if (existsSync(markFile())) {
      lastInfo = readFileSync(markFile(), 'utf8')
      // Se o dono da marca ainda está vivo, é outro Hélice aberto (não um que fechou de repente)
      const pid = Number(lastInfo.match(/pid (\d+)/)?.[1] ?? 0)
      let alive = false
      try {
        alive = pid > 0 && pid !== process.pid && (process.kill(pid, 0), true)
        // Depois de religar o PC o número do processo pode ser de outro programa: no Linux confere se é o Hélice
        if (alive && process.platform === 'linux') alive = readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(basename(process.execPath))
      } catch {
        alive = false
      }
      lastEndedBadly = !alive
      otherAlive = alive
    }
    // A marca é de quem está rodando: um segundo Hélice (que vai fechar logo) não mexe nela
    if (!otherAlive) writeFileSync(markFile(), `aberto em ${new Date().toISOString()} · pid ${process.pid}`)
  } catch {
    /* ignora */
  }
  crashLog(
    'início',
    `versão ${app.getVersion()} · ${process.platform} ${process.arch} · Electron ${process.versions.electron} · args: ${process.argv.slice(1).join(' ') || '(nenhum)'} · sistema ligado há ${Math.round(uptime())}s · sessão: ${process.env.XDG_SESSION_TYPE ?? '?'} ${process.env.XDG_CURRENT_DESKTOP ?? ''}`
  )
  if (lastEndedBadly)
    crashLog(
      'aviso',
      `a execução anterior não fechou direito (${lastInfo || 'sem detalhes'})${uptime() < 900 ? ' · o PC acabou de ligar: provavelmente foi desligado sem o app ser avisado (botão, falta de energia, desligamento forçado)' : ''}`
    )

  process.on('uncaughtException', (err) => crashLog('erro fatal', err?.stack || String(err)))
  process.on('unhandledRejection', (r) => crashLog('promessa rejeitada', (r as Error)?.stack || String(r)))
  process.on('warning', (w) => crashLog('aviso do node', w.stack || w.message))
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    process.on(sig, () => {
      crashLog('sinal', `recebi ${sig} (o sistema ou alguém pediu para fechar)`)
      // Pedido de fechar (desligar/sair da sessão): não conta como "fechou de repente"
      dropMark()
    })
  app.on('render-process-gone', (_e, wc, d) => crashLog('janela morreu', `${d.reason} (código ${d.exitCode}) · ${wc.getURL().slice(0, 120)}`))
  app.on('child-process-gone', (_e, d) => crashLog('processo morreu', `${d.type}${d.name ? ` (${d.name})` : ''}: ${d.reason} (código ${d.exitCode})`))
  // Desligar / suspender o PC: registra (desligar avisado conta como fechar direito)
  app.whenReady().then(() => {
    try {
      powerMonitor.on('shutdown', () => {
        crashLog('sistema', 'o PC está desligando')
        dropMark()
      })
      powerMonitor.on('suspend', () => crashLog('sistema', 'o PC vai suspender'))
      powerMonitor.on('resume', () => crashLog('sistema', `o PC voltou da suspensão`))
    } catch {
      /* sem powerMonitor */
    }
  })
  app.on('before-quit', () => crashLog('fechando', 'pedido para fechar (sair do app, atualização ou desligar o PC)'))
  app.on('will-quit', () => {
    crashLog('fim', 'fechou direito')
    dropMark()
  })
  return { lastEndedBadly, lastInfo, otherAlive }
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
        if (n.endsWith('.dmp')) dumps.push(describeDump(p))
        else if (depth < 3 && statSync(p).isDirectory()) walk(p, depth + 1)
      }
    } catch {
      /* ignora */
    }
  }
  walk(dumpsDir, 0)
  return { log, file: logFile(), dumps: dumps.slice(-20), dumpsDir }
}

/** "caminho · data · tipo de processo" (o tipo vem das anotações gravadas no dump) */
function describeDump(p: string): string {
  try {
    const st = statSync(p)
    const raw = readFileSync(p).subarray(0, 4 * 1024 * 1024).toString('latin1')
    const m = raw.match(/ptype[\x00-\x1f]{0,8}([a-z-]{3,30})/)
    return `${p} · ${new Date(st.mtimeMs).toISOString()} · ${m ? m[1] : 'tipo ?'} · ${Math.round(st.size / 1024)} KB`
  } catch {
    return p
  }
}
