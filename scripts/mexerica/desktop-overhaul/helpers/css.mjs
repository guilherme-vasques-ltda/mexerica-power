// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { skipBlockComment, skipQuoted } from './lex.mjs'

export function stripCssComments(css) {
  let out = ''
  let i = 0

  while (i < css.length) {
    if (css[i] === "'" || css[i] === '"') {
      const end = skipQuoted(css, i)

      out += css.slice(i, end)
      i = end
      continue
    }
    if (css[i] === '/' && css[i + 1] === '*') {
      const skipped = skipBlockComment(css, i)

      out += skipped.newlines
      i = skipped.next
      continue
    }
    out += css[i]
    i += 1
  }

  return out
}

function findMatchingBrace(text, openIdx) {
  let depth = 0
  let i = openIdx

  while (i < text.length) {
    const ch = text[i]

    if (ch === "'" || ch === '"') {
      i = skipQuoted(text, i)
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }

  return -1
}

function pushCssBlock(header, inner, ctx, out) {
  if (/^@layer(?:\s|$)/.test(header)) {
    const layerName = header.slice(6).trim() || '(anonymous)'

    collectCssBlocks(inner, { ...ctx, layer: layerName }, out)

    return
  }
  if (/^@media(?:\s|\()/.test(header)) {
    const cond = header.slice(6).trim()
    const nextMedia = ctx.media ? `${ctx.media} and ${cond}` : cond

    collectCssBlocks(inner, { ...ctx, media: nextMedia }, out)

    return
  }
  if (header.startsWith('@starting-style')) {
    collectCssBlocks(inner, { ...ctx, startingStyle: true }, out)

    return
  }
  if (/^@(?:supports|container)(?:\s|\()/.test(header)) {
    collectCssBlocks(inner, ctx, out)

    return
  }
  if (header.startsWith('@keyframes')) {
    out.push({ selector: header, body: inner, ...ctx, isKeyframe: true })

    return
  }
  out.push({ selector: header, body: inner, ...ctx, isKeyframe: false })
}

function collectCssBlocks(css, ctx, out) {
  let i = 0

  while (i < css.length) {
    while (i < css.length && /\s/.test(css[i])) i += 1
    if (i >= css.length) break
    let headerEnd = i

    while (headerEnd < css.length && css[headerEnd] !== '{' && css[headerEnd] !== ';') {
      if (css[headerEnd] === "'" || css[headerEnd] === '"') {
        headerEnd = skipQuoted(css, headerEnd)
        continue
      }
      headerEnd += 1
    }
    if (headerEnd >= css.length) break
    if (css[headerEnd] === ';') {
      i = headerEnd + 1
      continue
    }
    const header = css.slice(i, headerEnd).trim()
    const closeIdx = findMatchingBrace(css, headerEnd)

    if (closeIdx === -1) break
    pushCssBlock(header, css.slice(headerEnd + 1, closeIdx), ctx, out)
    i = closeIdx + 1
  }
}

export function extractCssBlocks(css) {
  const clean = stripCssComments(css)
  const out = []

  collectCssBlocks(clean, { layer: null, media: null, startingStyle: false }, out)

  return out
}

const ROOT_DARK_ANCHOR = /(?:^|[^\w-])(?:html|:root):not\(\.light\)/
const ROOT_DARK_DESCENDANT = /(?:^|[^\w-])(?:html|:root):not\(\.light\)\s+[&*]/

function splitTopLevelCommas(text) {
  const parts = []
  let depth = 0
  let start = 0
  let i = 0

  while (i < text.length) {
    const ch = text[i]

    if (ch === "'" || ch === '"') {
      i = skipQuoted(text, i)
      continue
    }
    if (ch === '(') depth += 1
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim())
      start = i + 1
    }
    i += 1
  }
  parts.push(text.slice(start).trim())

  return parts.filter(Boolean)
}

function findMatchingParen(text, openIdx) {
  let depth = 0
  let i = openIdx

  while (i < text.length) {
    const ch = text[i]

    if (ch === "'" || ch === '"') {
      i = skipQuoted(text, i)
      continue
    }
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }

  return -1
}

function checkDarkBranch(branch, errors) {
  if (!ROOT_DARK_ANCHOR.test(branch)) {
    errors.push(`Branch lacks root anchor html:not(.light) or :root:not(.light): "${branch}"`)

    return
  }

  const pseudoRe = /:(?:where|is)\(/g
  let match

  while ((match = pseudoRe.exec(branch)) !== null) {
    const openIdx = match.index + match[0].length - 1
    const closeIdx = findMatchingParen(branch, openIdx)

    if (closeIdx === -1) {
      errors.push(`Unbalanced parenthesis in selector branch: "${branch}"`)

      return
    }
    const prefix = branch.slice(0, match.index)

    if (!ROOT_DARK_ANCHOR.test(prefix)) {
      const inner = branch.slice(openIdx + 1, closeIdx)

      for (const sub of splitTopLevelCommas(inner)) {
        checkDarkBranch(sub, errors)
      }
    }
    pseudoRe.lastIndex = closeIdx + 1
  }
}

export function validateDarkModeSelectors(selectors) {
  const errors = []

  if (!Array.isArray(selectors) || selectors.length === 0) {
    return { valid: false, errors: ['darkMode variant must define at least one selector'] }
  }

  for (const sel of selectors) {
    if (/(?<!html)(?<!:root):not\(\.light\)/.test(sel)) {
      errors.push(`Selector contains unanchored :not(.light): "${sel}"`)
      continue
    }
    const notLightRe = /:not\(\.light\)/g
    let m

    while ((m = notLightRe.exec(sel)) !== null) {
      if (!/(?:^|[^\w-])(?:html|:root)$/.test(sel.slice(0, m.index))) {
        errors.push(`Selector :not(.light) is not cleanly anchored to html or :root: "${sel}"`)
      }
    }
    for (const branch of splitTopLevelCommas(sel)) {
      checkDarkBranch(branch, errors)
    }
  }

  if (!selectors.some((sel) => ROOT_DARK_DESCENDANT.test(sel))) {
    errors.push(
      `darkMode variant must cover descendants of root (e.g. "html:not(.light) &"): ${selectors.join(', ')}`,
    )
  }

  return { valid: errors.length === 0, errors }
}
