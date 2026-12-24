// Configurações → IAs → Ditado (falar em vez de digitar)
import { useState } from 'react'
import { Mic } from 'lucide-react'
import type { AppConfig, OpResult, SecretsStatus } from '@shared/types'
import { Button, Field, inputCls } from '../ui'
import { cn } from '../../lib/utils'
import { Section, SecretInput, Result, Switch, type SaveFn } from './shared'

export function DictationSection({ config, sec, save }: { config: AppConfig; sec: SecretsStatus; save: SaveFn }) {
  const d = config.ai.dictation
  const [command, setCommand] = useState(d.command)
  const [key, setKey] = useState('')
  const [result, setResult] = useState<OpResult | null>(null)
  const keySet = sec.set.includes('openai.key')
  const set = (patch: Partial<typeof d>) => save({ ai: { dictation: { ...d, ...patch } } })

  return (
    <Section
      icon={<Mic size={15} />}
      title="Ditado (falar em vez de digitar)"
      right={<Switch checked={d.enabled} onChange={(v) => set({ enabled: v })} title="Mostrar o microfone nos campos de texto" />}
      help="Em qualquer campo de texto aparece um microfone no canto (ou use Ctrl+Shift+Espaço). Clique, fale e clique de novo: o texto entra onde está o cursor."
    >
      <div className="flex gap-1.5">
        {(
          [
            ['local', 'No meu PC', 'O áudio não sai do computador (precisa instalar o whisper)'],
            ['openai', 'OpenAI', 'Mais simples, mas o áudio vai para a OpenAI (precisa de chave, é pago por minuto)']
          ] as const
        ).map(([id, label, tip]) => (
          <button
            key={id}
            title={tip}
            onClick={() => set({ engine: id })}
            className={cn(
              'cursor-pointer rounded-md border px-2.5 py-1 text-xs',
              d.engine === id ? 'border-purple/60 bg-purple/15 text-zinc-100' : 'border-line text-zinc-500 hover:text-zinc-300'
            )}
          >
            {label}
          </button>
        ))}
        <select className={inputCls + ' ml-auto w-auto py-1 text-xs'} value={d.language} onChange={(e) => set({ language: e.target.value })} title="Idioma da fala">
          <option value="pt">Português</option>
          <option value="en">Inglês</option>
          <option value="es">Espanhol</option>
        </select>
      </div>
      {d.engine === 'local' ? (
        <>
          <Field label="Comando" hint="{arquivo} = o áudio (.wav 16 kHz), {idioma} = pt/en/es, {pasta} = pasta temporária. O texto é lido do que o comando imprime (ou de um .txt na pasta).">
            <input className={inputCls + ' font-mono text-xs'} value={command} onChange={(e) => setCommand(e.target.value)} onBlur={() => command.trim() !== d.command && set({ command: command.trim() })} />
          </Field>
          <details className="text-xs text-zinc-500">
            <summary className="cursor-pointer text-zinc-400">Como instalar o whisper.cpp no Ubuntu</summary>
            <pre className="mt-1.5 overflow-x-auto rounded-md bg-black/30 p-2 font-mono text-[11px] text-zinc-300">{`sudo apt install -y build-essential cmake git
git clone https://github.com/ggml-org/whisper.cpp ~/whisper.cpp
cd ~/whisper.cpp && cmake -B build && cmake --build build -j --config Release
sudo cp build/bin/whisper-cli /usr/local/bin/
mkdir -p ~/whisper && sh ./models/download-ggml-model.sh base
cp models/ggml-base.bin ~/whisper/`}</pre>
            <p className="mt-1">
              O modelo <code>base</code> é rápido; <code>small</code> erra menos (troque o nome no comando e no download). Com o
              whisper do Python: <code>whisper {'{arquivo}'} --language {'{idioma}'} --output_format txt --output_dir {'{pasta}'}</code>
            </p>
          </details>
        </>
      ) : (
        <Field label="Chave da OpenAI" hint="Fica no cofre do sistema. O áudio de cada ditado é enviado para a OpenAI.">
          <div className="flex gap-2">
            <div className="flex-1">
              <SecretInput isSet={keySet} value={key} onChange={setKey} onClear={() => save({ secrets: { 'openai.key': null } })} placeholder="sk-…" />
            </div>
            <Button
              size="sm"
              className="mt-1 shrink-0"
              disabled={!key.trim()}
              onClick={async () => {
                await save({ secrets: { 'openai.key': key.trim() } })
                setKey('')
                setResult({ ok: true, message: 'Chave salva.' })
              }}
            >
              Salvar
            </Button>
          </div>
        </Field>
      )}
      <Result r={result} />
    </Section>
  )
}
