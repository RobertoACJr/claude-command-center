/** Itens da seção "Como testar" do desenho (lista com -, * ou 1.) */
export function testItems(design: string): string[] {
  const m = design.match(/^#{1,4}\s*Como testar\s*$([\s\S]*?)(?=^#{1,4}\s|(?![\s\S]))/im)
  if (!m) return []
  return m[1]
    .split('\n')
    .map((l) => l.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)/)?.[1]?.trim())
    .filter((x): x is string => !!x)
    .slice(0, 60)
}

/** Checklist novo a partir do desenho, mantendo marcado o que já estava (mesmo texto) */
export function mergeChecklist(design: string, old: Array<{ text: string; done: boolean }> = []): Array<{ text: string; done: boolean }> {
  const done = new Set(old.filter((x) => x.done).map((x) => x.text))
  return testItems(design).map((text) => ({ text, done: done.has(text) }))
}
