/** Leitura de artefatos e docs do claude.ai pelos conectores da conta */

const CLAUDE_AI_READ_NAMES = new Set([
  'read',
  'query',
  'guide',
  'read_artifact',
  'get_artifact',
  'list_files',
  'read_file',
  'list_artifacts',
  'read_comments',
  'read_all_comments',
  'read_shared_artifact'
])

/**
 * Ferramenta de leitura de artefato/doc do claude.ai? Os conectores do claude.ai ignoram o
 * --allowedTools (bug conhecido do Claude Code: sempre pedem permissão), então o Hélice
 * responde "pode" por eles na ferramenta de aprovação. Aceita o nome com o servidor
 * claude_ai_*, claude-artifacts/Claude_Docs ou montado por UUID (como no app desktop).
 */
export function isClaudeAiRead(toolName: string): boolean {
  const m = toolName.match(/^mcp__(.+)__([a-z_]+)$/)
  if (!m) return false
  const [, srv, tool] = m
  if (!CLAUDE_AI_READ_NAMES.has(tool)) return false
  return /claude_ai|claude-artifacts|claude_docs/i.test(srv) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(srv)
}
