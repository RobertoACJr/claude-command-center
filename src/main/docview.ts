import { BrowserWindow, session, shell } from 'electron'
import { existsSync } from 'fs'

/**
 * Abre um artefato HTML numa janela à parte, isolada do app: sem acesso ao Hélice (sem preload),
 * sessão própria (sem os logins do app), nada de abrir janelas nem navegar para fora
 * (links vão para o navegador do sistema). Scripts rodam, para artefatos interativos funcionarem.
 */
export function openDocWindow(file: string, title: string, icon?: string): boolean {
  if (!existsSync(file)) return false
  const ses = session.fromPartition('helice-artefatos')
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    title: `${title} · Hélice`,
    icon,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: ses, devTools: true }
  })
  const external = (url: string) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    external(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') && url.split('#')[0] === win.webContents.getURL().split('#')[0]) return
    e.preventDefault()
    external(url)
  })
  win.webContents.on('page-title-updated', (e) => e.preventDefault())
  void win.loadFile(file)
  return true
}
