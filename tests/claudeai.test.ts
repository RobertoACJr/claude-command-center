import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isClaudeAiRead } from '../src/shared/claudeai'

test('só leitura de artefato/doc do claude.ai passa sozinha', () => {
  assert.equal(isClaudeAiRead('mcp__claude_ai_Claude_Docs__read'), true)
  assert.equal(isClaudeAiRead('mcp__claude_ai_Claude_Artifacts__read_artifact'), true)
  assert.equal(isClaudeAiRead('mcp__67cd082d-c902-4339-b9ff-cfe96708ca78__read_artifact'), true)
  // escrever, publicar, apagar: não
  assert.equal(isClaudeAiRead('mcp__claude_ai_Claude_Docs__update'), false)
  assert.equal(isClaudeAiRead('mcp__claude_ai_Claude_Artifacts__publish_version'), false)
  assert.equal(isClaudeAiRead('mcp__claude_ai_Claude_Artifacts__delete_artifact'), false)
  // "query"/"read" de outro servidor qualquer: não
  assert.equal(isClaudeAiRead('mcp__postgres__query'), false)
  assert.equal(isClaudeAiRead('Bash'), false)
})
