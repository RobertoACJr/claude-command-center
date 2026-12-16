import { Bot, Copy, FileCode2, FolderTree, Gem, Globe2, Loader2, PanelRightClose, PanelRightOpen, Pencil, Play, Plus, Sparkles, SquareTerminal, Star, Trash2, X } from 'lucide-react'
import type { Project, Script } from '@shared/types'
import { Button, EmptyState, IconButton } from './ui'
import { cn, extractProjectKeys, extractUserVariables, targetLabel } from '../lib/utils'

import { ScriptIcon } from '../lib/scriptIcons'

export interface ScriptActions {
  onRun: (s: Script) => void
  /** Liga/desliga favorito (botão só com o ícone quando a lista está recolhida) */
  onToggleFavorite?: (s: Script) => void
  onEdit: (s: Script) => void
  onDuplicate: (s: Script) => void
  onDelete: (s: Script) => void
}

/** Linha de script, usada nas ações globais e dentro do card do projeto */
export function ScriptRow({
  s,
  projects,
  running,
  compact,
  actions
}: {
  s: Script
  projects: Project[]
  running: boolean
  compact?: boolean
  actions: ScriptActions
}) {
  const isAi = s.type !== 'terminal'
  const vars = extractUserVariables(s.content)
  const pvars = extractProjectKeys(s.content)
  return (
    <div
      className={cn(
        'group flex items-center gap-3 rounded-xl border border-line transition-colors hover:border-violet/40',
        compact ? 'bg-bg/60 p-2' : 'bg-card-2 p-3'
      )}
    >
      <div
        className={cn(
          'flex shrink-0 items-center justify-center rounded-lg',
          compact ? 'h-7 w-7' : 'h-9 w-9',
          isAi ? 'bg-violet/15 text-purple' : 'bg-zinc-800 text-zinc-300'
        )}
      >
        <ScriptIcon s={s} size={compact ? 13 : 16} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn('truncate font-medium text-zinc-100', compact ? 'text-xs' : 'text-sm')}>{s.name}</span>
          {vars.length > 0 && (
            <span className="shrink-0 rounded bg-violet/10 px-1.5 font-mono text-[10px] text-purple" title={vars.join(', ')}>
              {`{{${vars.length}}}`}
            </span>
          )}
          {pvars.length > 0 && (
            <span
              className="shrink-0 rounded bg-white/5 px-1.5 font-mono text-[10px] text-zinc-400"
              title={'Usa do projeto: ' + pvars.join(', ')}
            >
              projeto.{pvars.length === 1 ? pvars[0] : `${pvars.length}`}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500">
          {!compact && (
            <span className="inline-flex shrink-0 items-center gap-1">
              {s.target.kind === 'ask' ? <Globe2 size={11} /> : <FolderTree size={11} />}
              {targetLabel(s.target, projects)}
            </span>
          )}
          <span className="truncate font-mono text-zinc-600">{s.content.split('\n')[0]}</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <div className="flex opacity-50 transition-opacity group-hover:opacity-100">
          {actions.onToggleFavorite && (
            <IconButton
              title={s.favorite ? 'Tirar dos favoritos' : 'Favorito: com a lista recolhida, vira um botão só com o ícone'}
              tone="accent"
              onClick={() => actions.onToggleFavorite!(s)}
              data-testid="script-favorite"
            >
              <Star size={13} className={s.favorite ? 'fill-current text-purple' : undefined} />
            </IconButton>
          )}
          <IconButton title="Editar" tone="accent" onClick={() => actions.onEdit(s)}>
            <Pencil size={13} />
          </IconButton>
          <IconButton title="Duplicar" tone="accent" onClick={() => actions.onDuplicate(s)}>
            <Copy size={13} />
          </IconButton>
          <IconButton title="Excluir" tone="danger" onClick={() => actions.onDelete(s)}>
            <Trash2 size={13} />
          </IconButton>
        </div>
        <Button size="sm" variant="outline" className="ml-1" onClick={() => actions.onRun(s)}>
          {running ? <Loader2 size={12} className="animate-spin text-purple" /> : <Play size={12} className="text-purple" />}
          {compact ? '' : 'Executar'}
        </Button>
      </div>
    </div>
  )
}

export function ScriptsPanel({
  scripts,
  projects,
  runningTabs,
  onAdd,
  actions,
  pinned,
  onTogglePin,
  onClose
}: {
  /** Só as ações globais (sem os scripts que pertencem a um projeto) */
  scripts: Script[]
  projects: Project[]
  runningTabs: Set<string>
  onAdd: () => void
  actions: ScriptActions
  /** Na gaveta lateral: fixar como coluna / fechar */
  pinned?: boolean
  onTogglePin?: () => void
  onClose?: () => void
}) {
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-card" data-testid="global-actions">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Globe2 size={16} className="text-purple" />
          <h2 className="text-sm font-semibold text-zinc-100">Ações globais</h2>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-zinc-500">{scripts.length}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="primary" size="sm" onClick={onAdd}>
            <Plus size={14} /> Ação
          </Button>
          {onTogglePin && (
            <IconButton title={pinned ? 'Contrair (vira a barrinha lateral)' : 'Expandir (fica como coluna ao lado dos projetos)'} onClick={onTogglePin} data-testid="actions-pin">
              {pinned ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
            </IconButton>
          )}
          {onClose && (
            <IconButton title="Fechar (Esc)" onClick={onClose}>
              <X size={16} />
            </IconButton>
          )}
        </div>
      </div>

      <div data-testid="panel-list" className="panel-scroll min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
        {scripts.length === 0 && (
          <EmptyState
            icon={<FileCode2 size={20} />}
            title="Nenhuma ação global ainda"
            text='Ações que servem para qualquer projeto, como "Atualizar branch com a master". Na hora de rodar você escolhe o projeto. Scripts de um projeto só ficam dentro do card dele.'
          />
        )}
        {scripts.map((s) => (
          <ScriptRow key={s.id} s={s} projects={projects} running={runningTabs.has(`script:${s.id}`)} actions={actions} />
        ))}
      </div>
    </section>
  )
}

/** Favoritos como botões só de ícone (lista recolhida): passar o mouse mostra o nome, clicar executa */
export function FavoriteScripts({ scripts, runningTabs, actions, vertical }: { scripts: Script[]; runningTabs: Set<string>; actions: ScriptActions; vertical?: boolean }) {
  const favs = scripts.filter((s) => s.favorite)
  if (!favs.length) return null
  return (
    <div className={cn('flex gap-1', vertical ? 'flex-col items-center' : 'flex-wrap items-center')} data-testid="favorite-scripts">
      {favs.map((s) => {
        const running = runningTabs.has(`script:${s.id}`)
        return (
          <button
            key={s.id}
            type="button"
            title={`${s.name} (clique para executar)`}
            onClick={(e) => {
              e.stopPropagation()
              actions.onRun(s)
            }}
            className={cn(
              'flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border transition-colors',
              running ? 'border-violet/60 bg-violet/15 text-purple' : 'border-line bg-bg/60 text-zinc-400 hover:border-violet/50 hover:text-zinc-100'
            )}
          >
            <ScriptIcon s={s} size={13} className={running ? 'animate-pulse' : undefined} />
          </button>
        )
      })}
    </div>
  )
}
