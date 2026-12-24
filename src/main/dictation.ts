import { execFile } from 'child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import type { DictationConfig, OpResult } from '../shared/types'

/**
 * Ditado: transcreve o áudio gravado no app.
 * local: roda um comando no PC (whisper.cpp, whisper do Python...). O áudio não sai do PC.
 * openai: manda para a API de transcrição da OpenAI (a chave fica no cofre do sistema).
 */
export async function transcribe(wav: Buffer, cfg: DictationConfig, openaiKey: string | null): Promise<OpResult & { text?: string }> {
  if (!wav.length) return { ok: false, message: 'Áudio vazio.' }
  if (wav.length > 25 * 1024 * 1024) return { ok: false, message: 'Áudio grande demais (máx. ~10 min).' }
  if (cfg.engine === 'openai') {
    if (!openaiKey) return { ok: false, message: 'Informe a chave da OpenAI em Configurações → IAs → Ditado.' }
    try {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'ditado.wav')
      form.append('model', 'gpt-4o-mini-transcribe')
      form.append('language', cfg.language)
      const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${openaiKey}` }, body: form })
      const j = (await r.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null
      if (!r.ok) return { ok: false, message: `OpenAI recusou (${r.status}): ${j?.error?.message ?? ''}`.slice(0, 300) }
      return { ok: true, message: '', text: (j?.text ?? '').trim() }
    } catch (e) {
      return { ok: false, message: `Falha ao falar com a OpenAI: ${(e as Error).message}` }
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'helice-ditado-'))
  try {
    const file = join(dir, 'ditado.wav')
    writeFileSync(file, wav)
    const cmd = cfg.command
      .replace(/\{arquivo\}/g, JSON.stringify(file))
      .replace(/\{pasta\}/g, JSON.stringify(dir))
      .replace(/\{idioma\}/g, cfg.language)
      .replace(/(^|\s)~\//g, `$1${homedir()}/`)
    const out = await new Promise<{ ok: boolean; stdout: string; stderr: string }>((res) =>
      execFile(process.platform === 'win32' ? 'cmd.exe' : '/bin/sh', process.platform === 'win32' ? ['/c', cmd] : ['-c', cmd], { cwd: dir, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) =>
        res({ ok: !err, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
      )
    )
    // Texto: o que o comando imprimiu; se ele gravou um .txt na pasta (whisper do Python), lê de lá
    let text = cleanTranscript(out.stdout)
    if (!text) {
      const txt = readdirSync(dir).find((n) => n.endsWith('.txt'))
      if (txt) text = cleanTranscript(readFileSync(join(dir, txt), 'utf8'))
    }
    if (!out.ok && !text) {
      const why = (out.stderr || out.stdout).split('\n').filter(Boolean).slice(-2).join(' ')
      return {
        ok: false,
        message: /not found|não encontrado|No such file/i.test(why)
          ? `O comando de transcrição não foi encontrado. Instale o whisper.cpp (ou ajuste o comando) em Configurações → IAs → Ditado. (${why.slice(0, 160)})`
          : `A transcrição falhou: ${why.slice(0, 240)}`
      }
    }
    return { ok: true, message: '', text }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Tira marcas de tempo e linhas de log que alguns transcritores imprimem */
export function cleanTranscript(s: string): string {
  return s
    .split('\n')
    .map((l) => l.replace(/^\s*\[\d{2}:\d{2}[:.\d]*\s*-->\s*\d{2}:\d{2}[:.\d]*\]\s*/, '').trim())
    .filter((l) => l && !/^(whisper_|main:|system_info|ggml_|load_backend|output_txt)/i.test(l) && !/^\[(BLANK_AUDIO|Música|Music)\]$/i.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}
