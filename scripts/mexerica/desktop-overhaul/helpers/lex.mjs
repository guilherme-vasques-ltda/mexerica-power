// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const REGEX_PREFIX_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'new',
  'yield',
  'await',
  'else',
  'do',
])

const REGEX_PREFIX_CHARS = new Set('([{,;=!?&|^~+-*%>/'.split(''))

export function canStartRegex(src, slashIdx) {
  let k = slashIdx - 1

  while (k >= 0 && /\s/.test(src[k])) k -= 1
  if (k < 0) return true
  const ch = src[k]

  if (ch === '<') return false
  if ((ch === '+' && src[k - 1] === '+') || (ch === '-' && src[k - 1] === '-')) return false
  if (REGEX_PREFIX_CHARS.has(ch) || ch === ':') return true
  if (/[A-Za-z0-9_$]/.test(ch)) {
    let start = k

    while (start > 0 && /[A-Za-z0-9_$]/.test(src[start - 1])) start -= 1

    return REGEX_PREFIX_KEYWORDS.has(src.slice(start, k + 1))
  }

  return false
}

export function skipRegexLiteral(src, start) {
  let i = start + 1
  let inClass = false

  while (i < src.length) {
    const ch = src[i]

    if (ch === '\n' || ch === '\r') return start + 1
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '[') inClass = true
    else if (ch === ']') inClass = false
    else if (ch === '/' && !inClass) {
      let end = i + 1

      while (end < src.length && /[a-z]/i.test(src[end])) end += 1

      return end
    }
    i += 1
  }

  return start + 1
}

function skipExprSlash(src, i) {
  const next = src[i + 1]

  if (next === '/') {
    let k = i + 2

    while (k < src.length && src[k] !== '\n') k += 1

    return k
  }
  if (next === '*') return skipBlockComment(src, i).next
  if (canStartRegex(src, i)) return skipRegexLiteral(src, i)

  return -1
}

export function skipTemplateExpr(src, start) {
  let depth = 1
  let i = start

  while (i < src.length && depth > 0) {
    const ch = src[i]

    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      continue
    }
    if (ch === '/') {
      const after = skipExprSlash(src, i)

      if (after !== -1) {
        i = after
        continue
      }
    }
    if (ch === '{') depth += 1
    else if (ch === '}') depth -= 1
    i += 1
  }

  return i
}

export function skipQuoted(src, start) {
  const quote = src[start]
  let i = start + 1

  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2
      continue
    }
    if (quote === '`' && src[i] === '$' && src[i + 1] === '{') {
      i = skipTemplateExpr(src, i + 2)
      continue
    }
    if (src[i] === quote) return i + 1
    i += 1
  }

  return src.length
}

export function skipBlockComment(src, start) {
  let i = start + 2
  let newlines = ''

  while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
    if (src[i] === '\n') newlines += '\n'
    i += 1
  }

  return { next: Math.min(src.length, i + 2), newlines }
}
