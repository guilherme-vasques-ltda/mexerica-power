// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { canStartRegex, skipQuoted, skipRegexLiteral, stripJsComments } from './parsers.mjs'

function readIdentifier(src, start) {
  let end = start + 1

  while (end < src.length && /[\w$]/.test(src[end])) end += 1

  return end
}

function pushTopTok(state, type, value) {
  if (state.depth !== 0) return
  state.tokens.push({ type, value, nl: state.nl })
  state.nl = false
}

function stepTopLevelToken(clean, i, state) {
  const ch = clean[i]

  if (/\s/.test(ch)) {
    if (ch === '\n' && state.depth === 0) state.nl = true

    return i + 1
  }
  if (ch === "'" || ch === '"' || ch === '`') {
    const end = skipQuoted(clean, i)

    pushTopTok(state, 'str', clean.slice(i + 1, end - 1))

    return end
  }
  if (ch === '/' && canStartRegex(clean, i)) return skipRegexLiteral(clean, i)
  if (ch === '{') {
    pushTopTok(state, 'brace', '{}')
    state.depth += 1

    return i + 1
  }
  if (ch === '}') {
    state.depth = Math.max(0, state.depth - 1)

    return i + 1
  }
  if (/[A-Za-z_$]/.test(ch)) {
    const end = readIdentifier(clean, i)

    pushTopTok(state, 'id', clean.slice(i, end))

    return end
  }
  pushTopTok(state, 'punct', ch)

  return i + 1
}

export function readTopLevelTokens(src) {
  const clean = stripJsComments(src)
  const state = { tokens: [], depth: 0, nl: false }

  for (let i = 0; i < clean.length;) i = stepTopLevelToken(clean, i, state)

  return state.tokens
}

const isModuleKeyword = (tok) =>
  tok.type === 'id' && (tok.value === 'import' || tok.value === 'export')

function skipBalancedParens(tokens, openIdx) {
  for (let j = openIdx, depth = 0; j < tokens.length; j += 1) {
    if (tokens[j].value === '(') depth += 1
    else if (tokens[j].value === ')' && (depth -= 1) === 0) return j
  }

  return tokens.length
}

function tryFromSpecifier(tokens, idx, specifiers) {
  if (tokens[idx]?.value !== 'from' || tokens[idx + 1]?.type !== 'str') return -1
  specifiers.add(tokens[idx + 1].value)

  return idx + 2
}

function consumeReExport(tokens, start, specifiers) {
  let idx = start + 1

  if (tokens[idx]?.type === 'id' && tokens[idx].value === 'type') idx += 1
  const next = tokens[idx]

  if (next?.type === 'brace')
    return Math.max(idx + 1, tryFromSpecifier(tokens, idx + 1, specifiers))
  if (next?.value !== '*') return start + 1
  const direct = tryFromSpecifier(tokens, idx + 1, specifiers)

  if (direct !== -1) return direct

  return tokens[idx + 1]?.value === 'as'
    ? Math.max(start + 1, tryFromSpecifier(tokens, idx + 3, specifiers))
    : start + 1
}

function scanImportFrom(tokens, start, specifiers) {
  for (let j = start + 1; j < tokens.length; j += 1) {
    const tok = tokens[j]

    if (tok.value === ';') return j + 1
    const afterFrom = tryFromSpecifier(tokens, j, specifiers)

    if (afterFrom !== -1) return afterFrom
    if (isModuleKeyword(tok) || tok.value === '(' || tok.value === '=') return j
  }

  return start + 1
}

function consumeImportOrExport(tokens, start, specifiers, inArrow) {
  if (tokens[start].value !== 'import') return consumeReExport(tokens, start, specifiers)
  const next = tokens[start + 1]

  if (next?.type === 'str') {
    specifiers.add(next.value)

    return start + 2
  }
  if (next?.value === '(') {
    if (!inArrow && tokens[start + 2]?.type === 'str') specifiers.add(tokens[start + 2].value)

    return start + 1
  }

  return next?.value === '.' ? start + 1 : scanImportFrom(tokens, start, specifiers)
}

function matchCreateRequireAt(tokens, idx) {
  if (tokens[idx]?.type !== 'id') return -1
  if (tokens[idx].value === 'createRequire' && tokens[idx + 1]?.value === '(') return idx + 1
  if (tokens[idx + 1]?.value === '.' && tokens[idx + 2]?.value === 'createRequire') {
    return tokens[idx + 3]?.value === '(' ? idx + 3 : -1
  }

  return -1
}

function consumeCreateRequireCall(tokens, openIdx, specifiers) {
  const closeIdx = skipBalancedParens(tokens, openIdx)

  if (tokens[closeIdx + 1]?.value === '(' && tokens[closeIdx + 2]?.type === 'str') {
    specifiers.add(tokens[closeIdx + 2].value)

    return { next: closeIdx + 3, immediate: true }
  }

  return { next: closeIdx + 1, immediate: false }
}

function consumeRequireCall(tokens, start, requireAliases, specifiers) {
  if (
    requireAliases.has(tokens[start].value) &&
    tokens[start + 1]?.value === '(' &&
    tokens[start + 2]?.type === 'str'
  ) {
    specifiers.add(tokens[start + 2].value)

    return start + 3
  }
  const openIdx = matchCreateRequireAt(tokens, start)

  return openIdx === -1 ? start + 1 : consumeCreateRequireCall(tokens, openIdx, specifiers).next
}

function tryConsumeRequireBinding(tokens, i, requireAliases, specifiers) {
  if (tokens[i].type !== 'id' || tokens[i + 1]?.value !== '=') return -1
  const openIdx = matchCreateRequireAt(tokens, i + 2)

  if (openIdx === -1) return -1
  const res = consumeCreateRequireCall(tokens, openIdx, specifiers)

  if (!res.immediate) requireAliases.add(tokens[i].value)

  return res.next
}

const ARROW_CONT = new Set('?:.&|+-*/%=<>!^(['.split(''))
const NON_END_IDS = new Set('await typeof void delete new return throw in of instanceof'.split(' '))
const ARROW_CLOSE = { ')': 'p', ']': 'b', '>': 'a' }
const ARROW_OPEN = { '(': 'p', '[': 'b', '<': 'a' }
const ARROW_STOP = new Set([';', ',', '='])

function isExprEndToken(tok) {
  if (!tok) return false
  if (tok.type === 'str' || tok.type === 'brace') return true

  return tok.type === 'id'
    ? !NON_END_IDS.has(tok.value)
    : tok.value === ')' || tok.value === ']' || /\d/.test(tok.value)
}

function isAsyncArrow(tokens, eqIdx) {
  const d = { p: 0, b: 0, a: 0 }

  for (let k = eqIdx - 1; k >= 0; k -= 1) {
    const tok = tokens[k]
    const closeK = ARROW_CLOSE[tok.value]
    const openK = ARROW_OPEN[tok.value]

    if (closeK) d[closeK] += 1
    else if (openK) {
      if ((d[openK] -= 1) < 0) return false
    } else if (d.p + d.b + d.a === 0) {
      if (tok.type === 'id' && tok.value === 'async') return tokens[k - 1]?.value !== '.'
      if (tok.type === 'brace' || ARROW_STOP.has(tok.value)) return false
    }
  }

  return false
}

function shouldExitArrowExpr(tokens, i, nestDepth, arrowDepth) {
  if (arrowDepth === null || nestDepth !== arrowDepth) return false
  const tok = tokens[i]

  if (tok.value === ';' || tok.value === ',') return true

  return tok.nl && isExprEndToken(tokens[i - 1]) && !ARROW_CONT.has(tok.value)
}

function updateArrowNest(tokens, i, st, asyncOnly) {
  const val = tokens[i].value

  if (val === '(' || val === '[') st.nest += 1
  else if (val === ')' || val === ']') {
    st.nest = Math.max(0, st.nest - 1)
    if (st.arrow !== null && st.nest < st.arrow) st.arrow = null
  } else if (val === '=' && tokens[i + 1]?.value === '>') {
    const enter =
      st.arrow === null &&
      tokens[i + 2]?.type !== 'brace' &&
      (!asyncOnly || isAsyncArrow(tokens, i))

    if (enter) st.arrow = st.nest

    return i + 2
  }

  return i + 1
}

export function extractTopLevelModuleSpecifiers(jsSrc) {
  const tokens = readTopLevelTokens(jsSrc)
  const specifiers = new Set()
  const requireAliases = new Set(['require'])
  const st = { nest: 0, arrow: null }

  for (let i = 0; i < tokens.length;) {
    if (shouldExitArrowExpr(tokens, i, st.nest, st.arrow)) st.arrow = null
    const tok = tokens[i]

    if (isModuleKeyword(tok) && tokens[i - 1]?.value !== '.') {
      i = consumeImportOrExport(tokens, i, specifiers, st.arrow !== null)
      continue
    }
    const afterBinding = tryConsumeRequireBinding(tokens, i, requireAliases, specifiers)

    if (afterBinding !== -1) {
      i = afterBinding
      continue
    }
    if (
      st.arrow === null &&
      tok.type === 'id' &&
      (requireAliases.has(tok.value) || matchCreateRequireAt(tokens, i) !== -1)
    ) {
      i = consumeRequireCall(tokens, i, requireAliases, specifiers)
      continue
    }
    i = updateArrowNest(tokens, i, st, false)
  }

  return [...specifiers]
}

export function hasTopLevelAwait(jsSrc) {
  const tokens = readTopLevelTokens(jsSrc)
  const st = { nest: 0, arrow: null }

  for (let i = 0; i < tokens.length;) {
    if (shouldExitArrowExpr(tokens, i, st.nest, st.arrow)) st.arrow = null
    const tok = tokens[i]

    if (tok.type === 'id' && tok.value === 'await' && st.arrow === null) {
      if (tokens[i - 1]?.value !== '.') return true
    }
    i = updateArrowNest(tokens, i, st, true)
  }

  return false
}
