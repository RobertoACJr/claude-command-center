// Como o app foi instalado e o script de atualização pelo terminal (Ubuntu/.deb)
import type { UpdateState } from '../shared/types'

export const REPO = 'RobertoACJr/claude-command-center'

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
    // O apt lê o .deb como o usuário _apt: sem permissão de leitura ele avisa "Download is performed unsandboxed…"
    'chmod 644 "$f"',
    // O Ubuntu pode estar instalando as atualizações automáticas dele (unattended-upgrades): o apt espera e repete
    // "Waiting for cache lock…". Não é erro: avisa em português o que está acontecendo.
    'if pgrep -x unattended-upgr >/dev/null 2>&1 || pgrep -f unattended-upgrade >/dev/null 2>&1; then echo "O Ubuntu está instalando as atualizações automáticas dele agora. O apt vai esperar terminar (pode levar alguns minutos) e depois instala o Hélice sozinho: é só deixar esta janela aberta."; fi',
    'echo "Instalando (o apt pede a sua senha)…"',
    'sudo apt install -y "$f"',
    'rm -f "$f"',
    'echo',
    'echo "Pronto! Feche o Hélice (menu da bandeja → Sair) e abra de novo."'
  ]
  return `{ ${steps.join(' &&\n  ')}\n} || echo "Não deu certo (veja a mensagem acima)."`
}

/** "https://github.com/x/y/releases/tag/v0.25.0" → "0.25.0" */
export function latestFromLocation(loc: string | null): string | null {
  const m = loc?.match(/\/releases\/tag\/v?(\d+\.\d+\.\d+)\/?$/)
  return m ? m[1] : null
}

/** a > b (versões x.y.z) */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
  }
  return false
}

/**
 * Script do terminal no Mac: baixa o .dmg certo (Apple Silicon ou Intel), copia o app para Aplicativos e solta
 * a "quarentena". Baixado pelo curl, o macOS não mostra o aviso de "desenvolvedor não identificado".
 */
export function macUpdateScript(version?: string): string {
  const v = version && /^\d+\.\d+\.\d+$/.test(version) ? version : ''
  const app = '/Applications/Claude Command Center.app'
  const steps = [
    v
      ? `v=${v}`
      : `v=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/${REPO}/releases/latest) && v=\${v##*/v}`,
    'a=$(uname -m) && if [ "$a" = "arm64" ]; then a=arm64; else a=x64; fi',
    'f=$(mktemp -d)/helice.dmg',
    'echo "Baixando o Hélice $v ($a)…"',
    `curl -fL --progress-bar -o "$f" "https://github.com/${REPO}/releases/download/v$v/claude-command-center-\${v}-\${a}.dmg"`,
    'echo "Instalando em Aplicativos…"',
    'm=$(hdiutil attach -nobrowse -noautoopen "$f" | grep -o "/Volumes/.*" | head -n1)',
    `rm -rf "${app}"`,
    `cp -R "$m/Claude Command Center.app" /Applications/`,
    'hdiutil detach "$m" -quiet',
    `xattr -dr com.apple.quarantine "${app}" 2>/dev/null; true`,
    'rm -f "$f"',
    'echo',
    'echo "Pronto! Feche o Hélice (Cmd+Q ou menu da barra → Sair) e abra de novo."'
  ]
  return `{ ${steps.join(' &&\n  ')}\n} || echo "Não deu certo (veja a mensagem acima)."`
}
