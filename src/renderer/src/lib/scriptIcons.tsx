import type { ReactNode } from 'react'
import {
  Bot,
  Bug,
  Cloud,
  Database,
  Download,
  Eraser,
  FileCode2,
  Flame,
  Gem,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Hammer,
  Package,
  Play,
  RefreshCw,
  Rocket,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  TestTube2,
  Upload,
  Wrench,
  Zap
} from 'lucide-react'
import type { Script } from '@shared/types'

type IconC = (p: { size?: number; className?: string }) => ReactNode

/** Ícones que dá para escolher num script (o nome fica salvo no script) */
export const SCRIPT_ICONS: Record<string, IconC> = {
  rocket: Rocket,
  play: Play,
  refresh: RefreshCw,
  branch: GitBranch,
  merge: GitMerge,
  pr: GitPullRequest,
  upload: Upload,
  download: Download,
  test: TestTube2,
  bug: Bug,
  build: Hammer,
  wrench: Wrench,
  package: Package,
  database: Database,
  server: Server,
  cloud: Cloud,
  shield: ShieldCheck,
  search: Search,
  clean: Eraser,
  zap: Zap,
  flame: Flame,
  code: FileCode2,
  terminal: SquareTerminal,
  sparkles: Sparkles
}

/** Ícone do script: o escolhido, senão o do tipo (terminal / Claude / ChatGPT / Gemini) */
export function ScriptIcon({ s, size = 14, className }: { s: Pick<Script, 'icon' | 'type'>; size?: number; className?: string }) {
  const C = (s.icon && SCRIPT_ICONS[s.icon]) || (s.type === 'codex' ? Bot : s.type === 'gemini' ? Gem : s.type === 'claude' ? Sparkles : SquareTerminal)
  return <C size={size} className={className} />
}
