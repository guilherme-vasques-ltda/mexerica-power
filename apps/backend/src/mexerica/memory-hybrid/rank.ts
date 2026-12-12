// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Shared with Electron. No database or application configuration in this module.
export const MODEL = 'multilingual-minilm-l12-v2:q8:2c4055b1:mean:1'
export const DIMENSIONS = 384
export type HybridVector = { model: string; hash: string; data: string }

export function semanticQuery(input: string): boolean {
  const q = input.trim()

  if (q.length < 2 || q.length > 1000 || q.startsWith('/') || /\p{Cc}/u.test(q)) return false
  // Quoted terms, negation, code, paths and unique IDs have literal semantics.
  if (/(?:["`@/\\]|(?:^|\s)-\S|\d|\w[_.:]\w)/u.test(q)) return false
  if (/^(?:ok|okay|obrigad[ao]|thanks|yes|no|sim|não|continua|hello|hi|oi|olá)[.!?\s]*$/iu.test(q))
    return false

  return /\p{L}{2}/u.test(q) && !/^[A-Z]{2,6}$/u.test(q)
}

export function validVector(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === DIMENSIONS &&
    v.every(Number.isFinite) &&
    Math.abs(v.reduce((sum: number, x: number) => sum + x * x, 0) - 1) < 0.01
  )
}

export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0
  let dot = 0,
    left = 0,
    right = 0

  for (let i = 0; i < a.length; i++) {
    const x = a[i]!,
      y = b[i]!

    dot += x * y
    left += x * x
    right += y * y
  }
  const score = dot / Math.sqrt(left * right)

  return Number.isFinite(score) ? Math.min(1, Math.max(-1, score)) : 0
}

// RRF on positions (the two score scales are unrelated). Stable ties go to text.
export function fuse(lexical: string[], semantic: string[], limit: number): string[] {
  const scores = new Map<string, number>()

  for (const list of [lexical, semantic]) {
    let pos = 0

    for (const id of new Set(list)) {
      if (pos >= limit) break
      scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + pos))
      pos++
    }
  }

  return [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id)
}
