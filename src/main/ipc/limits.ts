import { ipcMain } from 'electron'
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import type { AppConfig, DemandPlan, OpResult } from '../../shared/types'
import { accountEnv, accountOf, allAccounts, projectAccounts } from '../accounts'
import { openSystemTerminal } from '../systerm'
import { mergeIntoTestBranch } from '../testbranch'
import type { DemandManager } from '../demands'
import type { LimitsTracker } from '../limits'
import type { PlanRunner } from '../plan'
import { disableStatusline, enableStatusline, statuslineInstalled } from '../statusline'

/** Limites do Claude, contas conectadas, linha de status e plano por fases das demandas */
export function registerLimitsIpc(d: {
  limits: LimitsTracker
  plans: PlanRunner
  demands: DemandManager
  config: () => AppConfig
}): void {
  const { limits, plans, demands } = d
  ipcMain.handle('limits:state', () => limits.state())
  ipcMain.handle('accounts:list', () => allAccounts(d.config()))
  ipcMain.handle('accounts:project', (_e, id: string) => {
    const cfg = d.config()
    const p = cfg.projects.find((x) => x.id === id)
    return p?.path ? projectAccounts(p, accountOf(cfg, p.id)) : null
  })
  // Login numa conta: abre o terminal com a pasta de login dela (o Claude pede o /login na primeira vez)
  ipcMain.handle('accounts:login', (_e, accountId: string, tool: 'claude' | 'codex'): OpResult => {
    const acc = d.config().accounts.find((a) => a.id === accountId) ?? null
    const env = accountEnv(acc)
    if (tool === 'claude' && !env.CLAUDE_CONFIG_DIR) return { ok: false, message: 'Essa conta usa a pasta padrão do Claude; faça login normalmente.' }
    if (tool === 'codex' && !env.CODEX_HOME) return { ok: false, message: 'Essa conta usa a pasta padrão do Codex.' }
    for (const dir of Object.values(env)) mkdirSync(dir, { recursive: true })
    return openSystemTerminal(homedir(), tool === 'codex' ? 'codex' : 'claude', undefined, env)
  })
  ipcMain.handle('statusline:set', (_e, on: boolean): OpResult => {
    // A interface grava ai.statusLine depois que der certo (e o app passa a ler o arquivo)
    return on ? enableStatusline() : disableStatusline()
  })
  ipcMain.handle('statusline:installed', () => statuslineInstalled())
  ipcMain.handle('plan:generate', (_e, id: string) => demands.planPhases(String(id)))
  ipcMain.handle('plan:edit', (_e, id: string, plan: DemandPlan | null) => plans.edit(String(id), plan))
  ipcMain.handle('plan:start', (_e, id: string) => plans.start(String(id)))
  ipcMain.handle('plan:pause', (_e, id: string) => plans.pause(String(id)))
  ipcMain.handle('plan:release', (_e, id: string) => plans.release(String(id)))
  ipcMain.handle('plan:preview', (_e, id: string) => plans.preview(String(id)))
  ipcMain.handle('demand:ask', (_e, id: string, q: string) => demands.ask(String(id), String(q ?? '').slice(0, 8000)))
  // Claude interativo no terminal do sistema: continua a conversa da demanda; sem conversa ainda, começa com o contexto dela
  ipcMain.handle('demand:claudeTerminal', (_e, id: string): OpResult => {
    const t = demands.terminalClaude(String(id))
    if (!t.ok) return t
    const env = accountEnv(accountOf(d.config(), t.projectId))
    if (t.session) return openSystemTerminal(t.cwd, undefined, `claude --resume ${t.session}`, env)
    const dir = mkdtempSync(join(tmpdir(), 'helice-demanda-'))
    const file = join(dir, 'contexto.md')
    writeFileSync(file, t.context, { mode: 0o600 })
    const cmd =
      process.platform === 'win32'
        ? `claude --append-system-prompt (Get-Content -Raw -LiteralPath '${file.replace(/'/g, "''")}')`
        : `claude --append-system-prompt "$(cat '${file.replace(/'/g, `'\\''`)}')"`
    return openSystemTerminal(t.cwd, undefined, cmd, env)
  })
  ipcMain.handle('demand:toTestBranch', async (_e, id: string, stage?: string, dryRun?: boolean) => {
    const dm = demands.get(String(id))
    const p = dm && d.config().projects.find((x) => x.id === dm.projectId)
    if (!dm || !p?.path) return { ok: false, message: 'Demanda não encontrada.' }
    const st = stage === 'beta' ? 'beta' : 'testes'
    if (dryRun === true) return mergeIntoTestBranch(p, dm.key, st, true)
    const r = await mergeIntoTestBranch(p, dm.key, st)
    demands.noteFor(dm.id, r.ok ? `Mandada para ${st}: ${r.message}` : `Mandar para ${st} falhou: ${r.message}`)
    return r
  })
  ipcMain.handle('demand:setText', (_e, id: string, field: string, text: string) =>
    field === 'analysis' ? demands.setText(String(id), field, String(text ?? '')) : { ok: false, message: 'Campo inválido.' }
  )
  ipcMain.handle('demand:chat', (_e, id: string, text: string, ai: string) =>
    demands.chat(String(id), String(text ?? ''), ai === 'codex' || ai === 'gemini' ? ai : 'claude')
  )
  ipcMain.handle('demand:chatStop', (_e, id: string) => demands.chatStop(String(id)))
  ipcMain.handle('demand:chatClear', (_e, id: string) => demands.chatClear(String(id)))
  ipcMain.handle('demand:reviewPr', (_e, projectId: string, ref: string) => demands.createPrReview(String(projectId), String(ref ?? '')))
  ipcMain.handle('demand:linkCard', (_e, id: string, key: string) => demands.linkCard(String(id), String(key ?? '')))
}
