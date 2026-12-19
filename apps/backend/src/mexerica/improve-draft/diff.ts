// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const IMPROVE_MAX_DIFF_LINES = 120

export type ImproveDiffLine = {
  kind: 'context' | 'add' | 'remove'
  text: string
}

export type ImproveDiff = {
  lines: ImproveDiffLine[]
  truncated: boolean
}

export function splitLines(text: string): string[] {
  if (!text) return []

  return text.replaceAll('\r\n', '\n').split('\n')
}

export function lcsDiff(before: string[], after: string[]): ImproveDiffLine[] {
  const m = before.length
  const n = after.length

  if (m * n > 120_000) {
    return [
      ...before.map((text) => ({ kind: 'remove' as const, text })),
      ...after.map((text) => ({ kind: 'add' as const, text })),
    ]
  }
  const width = n + 1
  const dp = new Uint16Array((m + 1) * width)

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      const idx = i * width + j

      dp[idx] =
        before[i] === after[j]
          ? (dp[(i + 1) * width + (j + 1)] ?? 0) + 1
          : Math.max(dp[(i + 1) * width + j] ?? 0, dp[i * width + (j + 1)] ?? 0)
    }
  }
  const out: ImproveDiffLine[] = []
  let i = 0
  let j = 0

  while (i < m && j < n) {
    const left = before[i] ?? ''
    const right = after[j] ?? ''

    if (left === right) {
      out.push({ kind: 'context', text: left })
      i += 1
      j += 1
    } else if ((dp[(i + 1) * width + j] ?? 0) >= (dp[i * width + (j + 1)] ?? 0)) {
      out.push({ kind: 'remove', text: left })
      i += 1
    } else {
      out.push({ kind: 'add', text: right })
      j += 1
    }
  }
  while (i < m) {
    out.push({ kind: 'remove', text: before[i] ?? '' })
    i += 1
  }
  while (j < n) {
    out.push({ kind: 'add', text: after[j] ?? '' })
    j += 1
  }

  return out
}

export function computeDiff(
  currentText: string,
  proposedText: string,
  maxLines = IMPROVE_MAX_DIFF_LINES,
): ImproveDiff {
  if (currentText === proposedText) return { lines: [], truncated: false }
  const full = lcsDiff(splitLines(currentText), splitLines(proposedText))

  return {
    lines: full.slice(0, maxLines),
    truncated: full.length > maxLines,
  }
}
