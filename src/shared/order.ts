import type { Demand, DemandPriority, DemandType, DemandWaitReason } from './types'

export const PRIORITY_LABEL: Record<DemandPriority, string> = { alta: 'Alta', normal: 'Normal', baixa: 'Depois' }
const PRI: Record<DemandPriority, number> = { alta: 0, normal: 1, baixa: 2 }

export type DemandSort = 'prioridade' | 'recentes' | 'card'

/**
 * Ordem das demandas. "prioridade": pausadas no fim; depois alta → normal → depois; dentro de cada
 * uma, a ordem que você arrastou (rank) e por último as mexidas mais recentemente.
 */
export function sortDemands<T extends Pick<Demand, 'key' | 'updatedAt' | 'priority' | 'rank' | 'paused'>>(list: T[], by: DemandSort = 'prioridade'): T[] {
  const out = [...list]
  if (by === 'recentes') return out.sort((a, b) => b.updatedAt - a.updatedAt)
  if (by === 'card') return out.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
  return out.sort(
    (a, b) =>
      Number(!!a.paused) - Number(!!b.paused) ||
      PRI[a.priority ?? 'normal'] - PRI[b.priority ?? 'normal'] ||
      (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
      b.updatedAt - a.updatedAt
  )
}

/**
 * Arrastou `id` para antes de `beforeId` (null = fim): nova ordem manual da lista.
 * Devolve só as que mudaram de rank (para salvar só essas).
 */
export function reorder<T extends Pick<Demand, 'id' | 'rank'>>(list: T[], id: string, beforeId: string | null): Array<{ id: string; rank: number }> {
  const moving = list.find((x) => x.id === id)
  if (!moving) return []
  const rest = list.filter((x) => x.id !== id)
  const at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length
  rest.splice(at < 0 ? rest.length : at, 0, moving)
  return rest.map((x, i) => ({ id: x.id, rank: (i + 1) * 10, old: x.rank })).filter((x) => x.old !== x.rank).map(({ id, rank }) => ({ id, rank }))
}

/** Bug e hotfix usam os prompts de investigação de causa */
export const isBugLike = (t: string): boolean => t === 'bug' || t === 'hotfix'

export const TYPE_LABEL: Record<DemandType, string> = {
  feature: 'Funcionalidade',
  melhoria: 'Melhoria',
  bug: 'Bug',
  hotfix: 'Hotfix',
  refatoracao: 'Refatoração',
  tarefa: 'Tarefa técnica',
  investigacao: 'Investigação',
  suporte: 'Suporte',
  documentacao: 'Documentação',
  testes: 'Testes'
}

export const TYPE_TIP: Record<DemandType, string> = {
  feature: 'Algo novo',
  melhoria: 'Evolução de algo que já existe: a IA compara o comportamento atual com o desejado',
  bug: 'Correção: a IA procura a causa e como reproduzir',
  hotfix: 'Correção urgente em produção: a menor mudança segura, com como validar e voltar atrás',
  refatoracao: 'Muda o código sem mudar o comportamento: a IA mapeia o que pode quebrar e como provar',
  tarefa: 'Dependências, configuração, build, infra',
  investigacao: 'Spike: entender e recomendar, sem entregar código',
  suporte: 'Caso relatado por alguém: descobrir se é bug, dado ou uso e o que responder',
  documentacao: 'README, guias, ADR: confere no código que o texto é verdade',
  testes: 'Criar ou melhorar testes automatizados sem mudar o código de produção'
}

export const WAIT_LABEL: Record<DemandWaitReason, string> = {
  fila: 'Aguardando fila',
  resposta: 'Aguardando resposta',
  review: 'Aguardando code review',
  deploy: 'Aguardando deploy',
  dependencia: 'Depende de outro time',
  bloqueada: 'Bloqueada'
}

/** Demanda ativa: nem arquivada (some de tudo) */
export const isActive = (d: Pick<Demand, 'archived'>): boolean => !d.archived

/** A demanda "em foco" do projeto: a da branch atual (a branch tem o número do card) */
export function isOnBranch(d: Pick<Demand, 'key'>, branch: string | null | undefined): boolean {
  if (!branch || !d.key) return false
  const k = d.key.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[/_-])${k}($|[/_.-])`, 'i').test(branch)
}

/** Em foco primeiro, mantendo o resto na ordem que já estava */
export function focusFirst<T extends Pick<Demand, 'key'>>(list: T[], branch: string | null | undefined): T[] {
  const i = list.findIndex((d) => isOnBranch(d, branch))
  return i <= 0 ? list : [list[i], ...list.slice(0, i), ...list.slice(i + 1)]
}
