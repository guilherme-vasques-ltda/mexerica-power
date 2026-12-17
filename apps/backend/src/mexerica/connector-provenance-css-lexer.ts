// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Linear CSS lexer and structural token helpers (MEP-900).

export type CssToken = {
  kind: 'text' | 'string' | 'punct'
  value: string
}

export type CssItem =
  { kind: 'stmt'; tokens: CssToken[] } | { kind: 'block'; prelude: CssToken[]; body: CssToken[] }

const CSS_PUNCT = new Set(['{', '}', ';', ':', '(', ')'])

function scanCssString(input: string, start: number): number {
  const quote = input[start]
  let i = start + 1

  while (i < input.length) {
    const ch = input[i]

    if (ch === quote) return i + 1
    if (ch === '\n' || ch === '\r' || ch === '\f') return -1
    if (ch === '\\') {
      if (i + 1 >= input.length) return -1
      i += input[i + 1] === '\r' && input[i + 2] === '\n' ? 3 : 2
      continue
    }
    i += 1
  }

  return -1
}

/** Linear CSS lexer: tracks quoted strings and block comments outside strings; fails closed on unclosed tokens or escapes. */
export function tokenizeCss(input: string): CssToken[] | null {
  const tokens: CssToken[] = []
  let i = 0
  let textStart = 0

  const flushText = (end: number): void => {
    if (end > textStart) tokens.push({ kind: 'text', value: input.slice(textStart, end) })
  }

  while (i < input.length) {
    const ch = input[i] ?? ''

    if (ch === '\\') return null
    if (ch === '"' || ch === "'") {
      flushText(i)
      const next = scanCssString(input, i)

      if (next < 0) return null
      tokens.push({ kind: 'string', value: input.slice(i, next) })
      i = next
      textStart = i
      continue
    }
    if (ch === '/' && input[i + 1] === '*') {
      flushText(i)
      const end = input.indexOf('*/', i + 2)

      if (end < 0) return null
      tokens.push({ kind: 'text', value: ' ' })
      i = end + 2
      textStart = i
      continue
    }
    if (CSS_PUNCT.has(ch)) {
      flushText(i)
      tokens.push({ kind: 'punct', value: ch })
      i += 1
      textStart = i
      continue
    }
    i += 1
  }
  flushText(i)

  return tokens
}

/** Joins non-string tokens while replacing string literals with `""` so CSS strings never spoof syntax. */
export function renderNoStrings(tokens: readonly CssToken[]): string {
  return tokens.map((tok) => (tok.kind === 'string' ? '""' : tok.value)).join('')
}

/** Finds the matching `}` for a `{` token at `openIdx`, or returns `-1` if unbalanced. */
export function findMatchingBrace(tokens: readonly CssToken[], openIdx: number): number {
  let depth = 0

  for (let i = openIdx; i < tokens.length; i += 1) {
    const tok = tokens[i]

    if (tok?.kind === 'punct' && (tok.value === '{' || tok.value === '}')) {
      depth += tok.value === '{' ? 1 : -1
      if (depth === 0) return i
    }
  }

  return -1
}

type NextItemResult = { item: CssItem; nextIndex: number }

function buildBlockItem(
  tokens: readonly CssToken[],
  start: number,
  openIdx: number,
): NextItemResult | null {
  const closeIdx = findMatchingBrace(tokens, openIdx)

  if (closeIdx < 0) return null

  return {
    item: {
      kind: 'block',
      prelude: tokens.slice(start, openIdx),
      body: tokens.slice(openIdx + 1, closeIdx),
    },
    nextIndex: closeIdx + 1,
  }
}

function scanNextCssItem(tokens: readonly CssToken[], start: number): NextItemResult | null {
  let parenDepth = 0

  for (let i = start; i < tokens.length; i += 1) {
    const tok = tokens[i]

    if (tok?.kind !== 'punct') continue
    if (tok.value === '(' || tok.value === ')') {
      parenDepth += tok.value === '(' ? 1 : -1
      if (parenDepth < 0) return null
      continue
    }
    if (tok.value === '}') return null
    if (parenDepth !== 0) continue
    if (tok.value === ';') {
      return { item: { kind: 'stmt', tokens: tokens.slice(start, i) }, nextIndex: i + 1 }
    }
    if (tok.value === '{') return buildBlockItem(tokens, start, i)
  }

  return parenDepth === 0
    ? { item: { kind: 'stmt', tokens: tokens.slice(start) }, nextIndex: tokens.length }
    : null
}

/** Splits a token list into top-level statements and `{ ... }` blocks; returns `null` if unbalanced. */
export function splitTopLevelCss(tokens: readonly CssToken[]): CssItem[] | null {
  const items: CssItem[] = []
  let i = 0

  while (i < tokens.length) {
    const next = scanNextCssItem(tokens, i)

    if (next === null) return null
    items.push(next.item)
    i = next.nextIndex
  }

  return items
}
