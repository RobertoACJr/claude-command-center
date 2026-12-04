// Como o app foi instalado e o script de atualização pelo terminal (Ubuntu/.deb)
import type { UpdateState } from '../shared/types'

const REPO = 'RobertoACJr/claude-command-center'

/** Como o app foi instalado */
export function installKind(platform = process.platform, env = process.env, execPath = process.execPath): NonNullable<UpdateState['kind']> {
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'mac'
  if (platform === 'linux') return env.APPIMAGE ? 'appimage' : execPath.startsWith('/opt/') || execPath.startsWith('/usr/') ? 'deb' : 'other'
  return 'other'
}

/**
 * Script do terminal (Ubuntu/.deb): descobre a última versão, baixa o .deb com barra de progresso e instala com apt
 * (a senha é pedida ali, à vista). Mais rápido e mais confiável que o instalador embutido, que depende do pkexec.
 */
export function debUpdateScript(version?: string): string {
  const v = version && /^\d+\.\d+\.\d+$/.test(version) ? version : ''
  // Passos encadeados com &&: parou no primeiro erro, e o terminal continua aberto para você ler a mensagem
  const steps = [
    v
      ? `v=${v}`
      : `v=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/${REPO}/releases/latest) && v=\${v##*/v}`,
    'f=$(mktemp --suffix=.deb)',
    'echo "Baixando o Hélice $v…"',
    `curl -fL --progress-bar -o "$f" "https://github.com/${REPO}/releases/download/v$v/claude-command-center_\${v}_amd64.deb"`,
    'echo "Instalando (o apt pede a sua senha)…"',
    'sudo apt install -y "$f"',
    'rm -f "$f"',
    'echo',
    'echo "Pronto! Feche o Hélice (menu da bandeja → Sair) e abra de novo."'
  ]
  return `{ ${steps.join(' &&\n  ')}\n} || echo "Não deu certo (veja a mensagem acima)."`
}
