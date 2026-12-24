import { test } from 'node:test'
import assert from 'node:assert/strict'

test('ditado: limpa a saída do transcritor e roda o comando local com o áudio', async () => {
  const { cleanTranscript, transcribe } = await import('../src/main/dictation')
  assert.equal(cleanTranscript('whisper_init: ok\n[00:00:00.000 --> 00:00:02.000]  sobe o card\n[00:00:02.000 --> 00:00:04.000] em beta\n'), 'sobe o card em beta')
  assert.equal(cleanTranscript('[BLANK_AUDIO]\n'), '')
  if (process.platform === 'win32') return
  // "transcritor" de mentira: imprime o tamanho do arquivo recebido
  const r = await transcribe(Buffer.from('RIFFxxxx'), { enabled: true, engine: 'local', command: 'echo ok-$(wc -c < {arquivo})-{idioma}', language: 'pt' }, null)
  assert.equal(r.ok, true, r.message)
  assert.match(r.text ?? '', /^ok-\s*8-pt$/)
  const bad = await transcribe(Buffer.from('x'), { enabled: true, engine: 'local', command: 'comando-que-nao-existe-xyz {arquivo}', language: 'pt' }, null)
  assert.equal(bad.ok, false)
  const nokey = await transcribe(Buffer.from('x'), { enabled: true, engine: 'openai', command: '', language: 'pt' }, null)
  assert.match(nokey.message, /chave da OpenAI/)
})
