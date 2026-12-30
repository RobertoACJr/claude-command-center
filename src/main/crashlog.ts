import { app, crashReporter, powerMonitor } from 'electron'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { uptime } from 'os'
import { execFile } from 'child_process'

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

let lastLine = { key: '', at: 0 }
export function crashLog(kind: string, text: string): void {
  try {
    // O sistema às vezes manda o mesmo aviso duas vezes (ex: suspender)
    const key = `${kind}|${text}`
    if (key === lastLine.key && Date.now() - lastLine.at < 1000) return
    lastLine = { key, at: Date.now() }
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
  // Travou mesmo (tem dump do processo principal de quando ela estava aberta) ou só foi desligada?
  const openedAt = Date.parse(lastInfo.match(/aberto em (\S+)/)?.[1] ?? '')
  const crashedAt = lastEndedBadly && openedAt ? mainDumps().filter((t) => t >= openedAt).pop() : undefined
  if (lastEndedBadly)
    crashLog(
      'aviso',
      `a execução anterior não fechou direito (${lastInfo || 'sem detalhes'})${crashedAt ? ` · o processo principal travou em ${new Date(crashedAt).toISOString()}${uptime() < 900 ? ' (pode ter sido enquanto o PC desligava)' : ''}` : uptime() < 900 ? ' · o PC acabou de ligar: provavelmente foi desligado sem o app ser avisado (botão, falta de energia, desligamento forçado)' : ''}`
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
  const found = findDumps()
  return { log, file: logFile(), dumps: found.slice(-20).map((d) => `${d.path} · ${new Date(d.at).toISOString()} · ${d.type} · ${d.kb} KB`), dumpsDir: app.getPath('crashDumps') }
}

/** Só as linhas do sistema que ajudam a entender um travamento (o resto do journal não entra no relatório) */
const JOURNAL = /h[eé]lice|claude-command-center|electron|segfault|trap |oom|out of memory|power.?off|reboot|shutdown|shutting down|session .*(logged out|closed|removed)|gnome-session|x connection|xorg.*(terminat|server)|stopping session|system is/i
export function journalLines(raw: string): string[] {
  return raw
    .split('\n')
    .filter((l) => JOURNAL.test(l))
    .map((l) => l.slice(0, 220))
    .slice(-25)
}

/** Linux: junta o que o sistema registrou perto dos últimos travamentos do processo principal (a tela mostra e o Copiar leva) */
export async function withJournal<T extends { log: string }>(r: T): Promise<T> {
  if (process.platform !== 'linux') return r
  const parts: string[] = []
  for (const t of mainDumps().slice(-4)) {
    const at = (ms: number) => '@' + Math.floor(ms / 1000)
    const raw = await new Promise<string>((res) =>
      execFile('journalctl', ['--no-pager', '-o', 'short-iso', '--since', at(t - 45_000), '--until', at(t + 30_000)], { timeout: 8000, maxBuffer: 16 * 1024 * 1024 }, (_e, out) => res(String(out ?? '')))
    )
    const lines = journalLines(raw)
    parts.push(`Travamento em ${new Date(t).toISOString()}: ${lines.length ? 'o sistema registrou por volta dessa hora:\n' + lines.map((l) => '    ' + l).join('\n') : 'o sistema não guardou nada dessa hora'}`)
  }
  return parts.length ? { ...r, log: `${r.log}\n\n${parts.join('\n\n')}` } : r
}

/** Dumps de travamento, do mais antigo para o mais novo (o tipo de processo vem das anotações gravadas no dump) */
function findDumps(): Array<{ path: string; at: number; type: string; kb: number }> {
  const out: Array<{ path: string; at: number; type: string; kb: number }> = []
  const walk = (d: string, depth: number) => {
    try {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        const st = statSync(p)
        if (n.endsWith('.dmp')) {
          const m = readFileSync(p).subarray(0, 4 * 1024 * 1024).toString('latin1').match(/ptype[\x00-\x1f]{0,8}([a-z-]{3,30})/)
          out.push({ path: p, at: st.mtimeMs, type: m ? m[1] : 'tipo ?', kb: Math.round(st.size / 1024) })
        } else if (depth < 3 && st.isDirectory()) walk(p, depth + 1)
      }
    } catch {
      /* ignora */
    }
  }
  try {
    walk(app.getPath('crashDumps'), 0)
  } catch {
    /* sem pasta */
  }
  return out.sort((a, b) => a.at - b.at)
}

/** Quando o processo principal travou ("browser" é o nome dele nos dumps) */
const mainDumps = (): number[] => findDumps().filter((d) => d.type === 'browser').map((d) => d.at)
