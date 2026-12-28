import { app, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import type { AppConfig, DemandPlan, OpResult } from '../../shared/types'
import { accountEnv, accountOf, allAccounts, expandHome, projectAccounts } from '../accounts'
import { openSystemTerminal } from '../systerm'
import { mergeIntoTestBranch } from '../testbranch'
import { planningMarkdown, parsePlanningMarkdown } from '../../shared/planning'
import { configDirs, listSessions, readSession, sessionInfo } from '../claudesessions'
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
  /** Pôr uma tarefa na fila (para "resolver pela fila") */
  queueAdd?: (t: { projectId: string; demandId?: string; prompt: string }) => OpResult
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
  ipcMain.handle('plan:generate', async (_e, id: string, extra?: string, append?: boolean) => {
    await demands.readyRefs(String(id), true)
    return demands.planPhases(String(id), typeof extra === 'string' ? extra.slice(0, 8000) : '', append === true)
  })
  ipcMain.handle('plan:edit', (_e, id: string, plan: DemandPlan | null) => plans.edit(String(id), plan))
  ipcMain.handle('plan:start', (_e, id: string) => plans.start(String(id)))
  ipcMain.handle('plan:pause', (_e, id: string) => plans.pause(String(id)))
  ipcMain.handle('plan:release', (_e, id: string) => plans.release(String(id)))
  ipcMain.handle('demand:compact', (_e, id: string, which: string) => demands.compact(String(id), which === 'chat' ? 'chat' : 'dev'))
  ipcMain.handle('plan:undoReplan', (_e, id: string) => plans.undoReplan(String(id)))
  ipcMain.handle('plan:check', async (_e, id: string) => {
    await demands.readyRefs(String(id))
    return demands.checkPlan(String(id))
  })
  ipcMain.handle('plan:mark', (_e, id: string, phaseId: string, done: boolean) => plans.mark(String(id), String(phaseId), done === true))
  ipcMain.handle('plan:preview', (_e, id: string) => plans.preview(String(id)))
  ipcMain.handle('demand:ask', (_e, id: string, q: string) => demands.ask(String(id), String(q ?? '').slice(0, 8000)))
  // Claude interativo no terminal do sistema: continua a conversa da demanda; sem conversa ainda, começa com o contexto dela
  const sessionDirs = () => configDirs(d.config().accounts.map((a) => expandHome(a.claudeDir)).filter(Boolean))
  ipcMain.handle('claude:sessions', (_e, projectId: string, demandId?: string) => {
    const p = d.config().projects.find((x) => x.id === String(projectId))
    if (!p?.path) return []
    const dm = demandId ? demands.get(String(demandId)) : undefined
    const cwds = [p.path, ...(dm ? [demands.queueCopyDir(dm)] : [])]
    const all = listSessions(cwds, sessionDirs())
    if (!dm) return all
    const known = new Map<string, 'implementação' | 'fila' | 'conversa'>()
    if (dm.sessionId) known.set(dm.sessionId, 'implementação')
    if (dm.queueSessionId) known.set(dm.queueSessionId, 'fila')
    if (dm.chatSessions?.claude) known.set(dm.chatSessions.claude, 'conversa')
    return all
      .filter((s) => known.has(s.id) || s.branch === dm.key || s.cwd === demands.queueCopyDir(dm))
      .map((s) => ({ ...s, role: known.get(s.id) ?? 'branch' }))
  })
  ipcMain.handle('claude:sessionRead', (_e, file: string) => {
    const f = String(file)
    // Só arquivos de sessão dentro das pastas do Claude (nada de ler arquivo qualquer)
    const ok = /\.jsonl$/.test(f) && sessionDirs().some((dir) => f.startsWith(join(dir, 'projects')) && !f.includes('..'))
    return ok ? readSession(f) : []
  })
  ipcMain.handle('demand:exportMd', async (_e, id: string): Promise<OpResult> => {
    const dm = demands.get(String(id))
    if (!dm) return { ok: false, message: 'Demanda não encontrada.' }
    const r = await dialog.showSaveDialog({
      title: 'Salvar o planejamento',
      defaultPath: join(app.getPath('downloads'), `${dm.key}-planejamento.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (r.canceled || !r.filePath) return { ok: false, message: 'Cancelado.' }
    writeFileSync(r.filePath, planningMarkdown(dm), 'utf-8')
    demands.noteFor(dm.id, `Planejamento exportado para ${r.filePath}`)
    return { ok: true, message: `Salvo em ${r.filePath}` }
  })
  ipcMain.handle('demand:share', (_e, id: string, opts: { auto?: boolean; remove?: boolean }) => demands.share(String(id), opts ?? {}))
  ipcMain.handle('demand:importMd', async (_e, id: string): Promise<OpResult> => {
    const dm = demands.get(String(id))
    if (!dm) return { ok: false, message: 'Demanda não encontrada.' }
    const r = await dialog.showOpenDialog({ title: 'Importar o planejamento editado', properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }] })
    if (r.canceled || !r.filePaths[0]) return { ok: false, message: 'Cancelado.' }
    const parsed = parsePlanningMarkdown(readFileSync(r.filePaths[0], 'utf-8'))
    if (!Object.keys(parsed).length) return { ok: false, message: 'Não achei as seções "# Contexto", "# Análise", "# Respostas do refinamento" ou "# Desenho" no arquivo.' }
    return demands.applyPlanning(dm.id, parsed)
  })
  ipcMain.handle('claude:sessionImport', (_e, projectId: string, demandId: string | null, file: string) => {
    const f = String(file)
    const dirs = sessionDirs()
    const dir = dirs.find((x) => f.startsWith(join(x, 'projects')) && !f.includes('..'))
    if (!/\.jsonl$/.test(f) || !dir) return { ok: false, message: 'Conversa não encontrada.' }
    const p = d.config().projects.find((x) => x.id === String(projectId))
    if (!p) return { ok: false, message: 'Projeto não encontrado.' }
    const info = sessionInfo(f, dir)
    if (!info) return { ok: false, message: 'Conversa não encontrada.' }
    // Conta do projeto: a padrão (~/.claude) ou a pasta da conta ligada a ele
    const env = accountEnv(accountOf(d.config(), p.id)) as Record<string, string | undefined>
    const projDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
    return demands.importSession(
      { projectId: p.id, demandId: demandId ? String(demandId) : undefined },
      { id: info.id, cwd: info.cwd, title: info.summary || info.firstPrompt, sameAccount: projDir === dir },
      readSession(f)
    )
  })
  ipcMain.handle('claude:sessionResume', (_e, projectId: string, id: string, configDir: string, cwd?: string): OpResult => {
    const p = d.config().projects.find((x) => x.id === String(projectId))
    if (!p?.path) return { ok: false, message: 'Projeto não encontrado.' }
    if (!/^[0-9a-f-]{36}$/i.test(String(id))) return { ok: false, message: 'Sessão inválida.' }
    const dir = String(configDir)
    if (!sessionDirs().includes(dir)) return { ok: false, message: 'Pasta do Claude desconhecida.' }
    const env = { ...accountEnv(accountOf(d.config(), p.id)), ...(dir !== join(homedir(), '.claude') ? { CLAUDE_CONFIG_DIR: dir } : {}) }
    // O Claude procura a sessão pela pasta: a da cópia da fila precisa abrir lá
    const c = String(cwd ?? '')
    const where = c && c !== p.path && c.startsWith(join(app.getPath('userData'), 'worktrees')) && existsSync(c) ? c : p.path
    return openSystemTerminal(where, undefined, `claude --resume ${id}`, env)
  })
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
  ipcMain.handle('demand:chat', async (_e, id: string, text: string, ai: string) => {
    await demands.readyRefs(String(id), true)
    // Card citado na mensagem: o app busca e manda junto (a conversa é só leitura e pode não ter o Jira liberado)
    const cards = await demands.citedCards(String(id), String(text ?? '')).catch(() => '')
    // Pode alterar: confere a branch antes (mudança fica na branch da demanda)
    if (demands.get(String(id))?.chatCanEdit && (ai ?? 'claude') === 'claude') {
      const br = await demands.onDemandBranch(String(id))
      if (!br.ok) return br
    }
    return demands.chat(String(id), String(text ?? ''), ai === 'codex' || ai === 'gemini' ? ai : 'claude', cards)
  })
  ipcMain.handle('demand:chatStop', (_e, id: string) => demands.chatStop(String(id)))
  ipcMain.handle('demand:chatClear', (_e, id: string) => demands.chatClear(String(id)))
  ipcMain.handle('demand:fixRelated', async (_e, id: string, key: string, via: string) => {
    const v = via === 'fila' ? 'fila' : 'agora'
    const r = await demands.relatedFixPrompt(String(id), String(key), v)
    if (!r.ok || !r.prompt) return r
    if (v === 'agora') {
      await demands.readyRefs(String(id), true)
      const res = demands.implement(String(id), r.prompt)
      return res.ok ? { ok: true, message: `Mandei o ${key} para o Claude (aba Implementação).` } : res
    }
    const dm = demands.get(String(id))!
    return d.queueAdd ? d.queueAdd({ projectId: dm.projectId, demandId: dm.id, prompt: r.prompt }) : { ok: false, message: 'Fila indisponível.' }
  })
  ipcMain.handle('finding:add', (_e, id: string, f: { kind?: unknown; text?: unknown; shot?: unknown; source?: unknown }) =>
    demands.addFinding(String(id), {
      kind: String(f?.kind ?? 'erro') as 'erro',
      text: String(f?.text ?? ''),
      shot: typeof f?.shot === 'string' ? f.shot : undefined,
      source: typeof f?.source === 'string' ? f.source : undefined
    })
  )
  ipcMain.handle('finding:update', (_e, id: string, fid: string, patch: Record<string, unknown>) =>
    demands.updateFinding(String(id), String(fid), {
      ...(typeof patch?.text === 'string' ? { text: patch.text } : {}),
      ...(typeof patch?.kind === 'string' ? { kind: patch.kind as 'erro' } : {}),
      ...(typeof patch?.status === 'string' ? { status: patch.status as 'aberto' } : {})
    })
  )
  ipcMain.handle('finding:remove', (_e, id: string, fid: string) => demands.removeFinding(String(id), String(fid)))
  ipcMain.handle('findings:fix', async (_e, id: string, ids: unknown, via: string) => {
    const list = Array.isArray(ids) ? ids.map(String) : []
    const v = via === 'fila' ? 'fila' : 'agora'
    const r = demands.findingsPrompt(String(id), list)
    if (!r.ok || !r.prompt) return r
    const picked = r.picked!.map((f) => f.id)
    if (v === 'agora') {
      const br = await demands.onDemandBranch(String(id))
      if (!br.ok) return br
      await demands.readyRefs(String(id), true)
      const res = demands.implement(String(id), r.prompt)
      if (!res.ok) return res
      demands.markFixing(String(id), picked, res.runId, 'agora')
      return { ok: true, message: `Mandei ${picked.length} ajuste(s) para o Claude (aba Implementação).` }
    }
    const dm = demands.get(String(id))!
    if (!d.queueAdd) return { ok: false, message: 'Fila indisponível.' }
    const q = d.queueAdd({ projectId: dm.projectId, demandId: dm.id, prompt: r.prompt })
    if (q.ok) demands.markFixing(String(id), picked, undefined, 'fila')
    return q
  })
  ipcMain.handle('demand:reviewPr', (_e, projectId: string, ref: string) => demands.createPrReview(String(projectId), String(ref ?? '')))
  ipcMain.handle('demand:linkCard', (_e, id: string, key: string) => demands.linkCard(String(id), String(key ?? '')))
}
