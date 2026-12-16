// Planejamento da demanda num .md (para mandar a alguém revisar com o Claude dele) e a volta do arquivo editado.
import type { Demand } from './types'
import { contractMarkdown } from './contract'

/** Seções que voltam para a demanda quando o .md é importado (título H1 → campo) */
export const MD_FIELDS = {
  Contexto: 'context',
  Análise: 'analysis',
  'Respostas do refinamento': 'doubtsAnswers',
  Desenho: 'design'
} as const
export type MdField = (typeof MD_FIELDS)[keyof typeof MD_FIELDS]

const STATUS: Record<string, string> = { nova: 'Nova', estimada: 'Estimada', desenhada: 'Desenhada', dev: 'Em dev', teste: 'Em teste', beta: 'Beta', feita: 'Feita' }

/** Títulos "## " de dentro dos textos descem um nível? Não: as seções do arquivo usam "# " e os textos ficam como estão */
export function planningMarkdown(d: Demand): string {
  const title = d.title || d.jira?.summary || ''
  const out: string[] = [
    `<!-- Planejamento exportado do Hélice. Pode editar à vontade (você ou o Claude). As seções "# Contexto", "# Análise", "# Respostas do refinamento" e "# Desenho" voltam para a demanda ao importar; o resto é só para leitura. -->`,
    '',
    `# ${d.key}${title ? ` · ${title}` : ''}`,
    '',
    `- Etapa: ${STATUS[d.status] ?? d.status}`,
    ...(d.hours ? [`- Estimativa: ${d.hours}h`] : []),
    ...(d.jira?.url ? [`- Card: ${d.jira.url}`] : []),
    ''
  ]
  if (d.jira?.description?.trim()) out.push('# Card (Jira)', '', d.jira.description.trim(), '')
  out.push('# Contexto', '', d.context.trim() || '_(vazio)_', '')
  out.push('# Análise', '', d.analysis.trim() || '_(ainda não feita)_', '')
  out.push('# Respostas do refinamento', '', (d.doubtsAnswers ?? '').trim() || '_(nenhuma ainda)_', '')
  out.push('# Desenho', '', d.design.trim() || '_(ainda não feito)_', '')
  if (d.contract?.endpoints.length) out.push(contractMarkdown(d.key, d.contract).replace(/^## /, '# '), '')
  if (d.plan?.phases.length) {
    out.push('# Plano por fases (só leitura)', '')
    d.plan.phases.forEach((p, i) => out.push(`${i + 1}. **${p.title}** (${p.tier === 'light' ? 'leve' : 'pesada'}, ~${p.estPct}% da janela)`, `   ${p.prompt.replace(/\n/g, '\n   ')}`))
    out.push('')
  }
  if (d.testChecklist?.length) out.push('# Checklist de testes (só leitura)', '', ...d.testChecklist.map((x) => `- [${x.done ? 'x' : ' '}] ${x.text}`), '')
  return out.join('\n')
}

const EMPTY = /^_\((vazio|ainda não feit[ao]|nenhuma ainda)\)_$/

/**
 * Lê o .md de volta: só as seções editáveis (# Contexto, # Análise, # Respostas do refinamento, # Desenho).
 * Ignora "# " dentro de blocos de código. Seção ausente = não mexe; seção com o marcador de vazio = vazio.
 */
export function parsePlanningMarkdown(md: string): Partial<Record<MdField, string>> {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: Partial<Record<MdField, string>> = {}
  let cur: MdField | null = null
  let buf: string[] = []
  let fence = false
  const flush = () => {
    if (!cur) return
    const t = buf.join('\n').trim()
    out[cur] = EMPTY.test(t) ? '' : t
  }
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    const h = !fence && l.match(/^#\s+(.+?)\s*$/)
    if (h) {
      flush()
      const name = h[1].trim() as keyof typeof MD_FIELDS
      cur = MD_FIELDS[name] ?? null
      buf = []
      continue
    }
    if (cur) buf.push(l)
  }
  flush()
  return out
}

/** Página de acompanhamento (link para o chefe/time): andamento no topo, planejamento embaixo */
export function trackingMarkdown(d: Demand, now = Date.now()): string {
  const title = d.title || d.jira?.summary || ''
  const fmt = (t: number) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  const lines: string[] = [
    `# ${d.key}${title ? ` · ${title}` : ''}`,
    '',
    `> Acompanhamento gerado pelo Hélice · atualizado em ${fmt(now)}`,
    '',
    `| Etapa | Estimativa | Desenho | Testes | PR |`,
    `|---|---|---|---|---|`,
    `| ${STATUS[d.status] ?? d.status} | ${d.hours ? `${d.hours}h` : '—'} | ${d.design.trim() ? (d.designApproved ? 'aprovado' : 'em revisão') : '—'} | ${
      d.testChecklist?.length ? `${d.testChecklist.filter((x) => x.done).length}/${d.testChecklist.length}` : d.lastTest ? (d.lastTest.ok ? 'passaram' : 'falharam') : '—'
    } | ${d.prUrl ? `[abrir](${d.prUrl})` : '—'} |`,
    ''
  ]
  if (d.plan?.phases.length) {
    const mark: Record<string, string> = { feita: '✅', rodando: '⏳', falhou: '❌', pulada: '⏭' }
    lines.push('## Fases', '', ...d.plan.phases.map((p, i) => `${i + 1}. ${mark[p.status] ?? '⬜'} ${p.title}`), '')
  }
  if (d.testChecklist?.length) lines.push('## Checklist de testes', '', ...d.testChecklist.map((x) => `- [${x.done ? 'x' : ' '}] ${x.text}`), '')
  const tl = d.timeline.slice(-25).reverse()
  if (tl.length) lines.push('## Andamento (mais recente primeiro)', '', ...tl.map((t) => `- ${fmt(t.at)} · ${t.text.replace(/\n/g, ' ')}`), '')
  lines.push('---', '', planningMarkdown(d).replace(/^<!--[\s\S]*?-->\n\n/, '').replace(/^# /gm, '## ').replace(/^## (.+)\n/, ''))
  return lines.join('\n')
}
