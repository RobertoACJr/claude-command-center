export interface DiffLine {
  t: 'same' | 'add' | 'del'
  text: string
}

/** Diferença linha a linha (LCS). Textos muito grandes caem num modo simples para não travar a tela */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.split('\n')
  const B = b.split('\n')
  if (A.length * B.length > 4_000_000) {
    const setB = new Set(B)
    const setA = new Set(A)
    return [...A.filter((l) => !setB.has(l)).map((text) => ({ t: 'del' as const, text })), ...B.map((text) => ({ t: setA.has(text) ? ('same' as const) : ('add' as const), text }))]
  }
  const n = A.length
  const m = B.length
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push({ t: 'same', text: A[i] })
      i++
      j++
    } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: 'del', text: A[i++] })
    else out.push({ t: 'add', text: B[j++] })
  }
  while (i < n) out.push({ t: 'del', text: A[i++] })
  while (j < m) out.push({ t: 'add', text: B[j++] })
  return out
}
