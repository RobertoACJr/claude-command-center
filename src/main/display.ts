import { execFile } from 'child_process'
import type { OpResult } from '../shared/types'

/**
 * Desligar os monitores sem desligar o PC (projetos, fila, Vigia e Remote Control continuam).
 * Mexer no mouse ou no teclado acende de novo: isso é do sistema, não dá para impedir sem root.
 * Linux: GNOME no Wayland pelo Mutter (D-Bus), KDE pelo kscreen-doctor, X11 pelo xset;
 * Windows: mensagem de energia do monitor; macOS: pmset. lock = bloquear a tela antes.
 */
function run(cmd: string, args: string[], timeout = 8000): Promise<{ ok: boolean; out: string }> {
  return new Promise((res) =>
    execFile(cmd, args, { timeout }, (err, stdout, stderr) => res({ ok: !err, out: `${stdout ?? ''}${stderr ?? ''}`.trim() }))
  )
}

export async function lockScreen(): Promise<boolean> {
  if (process.platform === 'win32') return (await run('rundll32.exe', ['user32.dll,LockWorkStation'])).ok
  if (process.platform === 'darwin') return (await run('pmset', ['displaysleepnow'])).ok
  if ((await run('loginctl', ['lock-session'])).ok) return true
  return (await run('gdbus', ['call', '--session', '--dest', 'org.gnome.ScreenSaver', '--object-path', '/org/gnome/ScreenSaver', '--method', 'org.gnome.ScreenSaver.Lock'])).ok
}

export async function displaysOff(lock = false): Promise<OpResult> {
  if (lock) await lockScreen()
  // Dá um tempo para soltar o mouse/tecla do clique (senão o próprio clique acende de novo)
  await new Promise((r) => setTimeout(r, 1200))
  if (process.platform === 'win32') {
    const ps =
      'Add-Type -Namespace W -Name M -MemberDefinition \'[DllImport("user32.dll")] public static extern int SendMessage(int h,int m,int w,int l);\'; [W.M]::SendMessage(0xFFFF,0x0112,0xF170,2)'
    const r = await run('powershell.exe', ['-NoProfile', '-Command', ps])
    return r.ok ? { ok: true, message: 'Monitores desligados.' } : { ok: false, message: `Não consegui: ${r.out.slice(0, 200)}` }
  }
  if (process.platform === 'darwin') {
    const r = await run('pmset', ['displaysleepnow'])
    return r.ok ? { ok: true, message: 'Monitores desligados.' } : { ok: false, message: `Não consegui: ${r.out.slice(0, 200)}` }
  }
  const tries: Array<[string, string[]]> = []
  const wayland = process.env.XDG_SESSION_TYPE === 'wayland'
  const desktop = (process.env.XDG_CURRENT_DESKTOP ?? '').toLowerCase()
  if (desktop.includes('kde')) tries.push(['kscreen-doctor', ['--dpms', 'off']])
  if (wayland || desktop.includes('gnome'))
    tries.push([
      'busctl',
      ['--user', 'set-property', 'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', 'PowerSaveMode', 'i', '1']
    ])
  if (!wayland) tries.push(['xset', ['dpms', 'force', 'off']])
  // Último recurso: protetor de tela do GNOME (apaga e bloqueia)
  tries.push(['gdbus', ['call', '--session', '--dest', 'org.gnome.ScreenSaver', '--object-path', '/org/gnome/ScreenSaver', '--method', 'org.gnome.ScreenSaver.SetActive', 'true']])
  const errs: string[] = []
  for (const [c, a] of tries) {
    const r = await run(c, a)
    if (r.ok) return { ok: true, message: 'Monitores desligados. Mexer no mouse ou no teclado acende de novo.' }
    errs.push(`${c}: ${r.out.split('\n')[0] || 'falhou'}`)
  }
  return { ok: false, message: `Não consegui desligar os monitores (${errs.join(' · ').slice(0, 300)})` }
}
