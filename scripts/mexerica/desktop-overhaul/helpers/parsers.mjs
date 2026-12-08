// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import fs from 'node:fs'
import path from 'node:path'

import {
  canStartRegex,
  skipBlockComment,
  skipQuoted,
  skipRegexLiteral,
  skipTemplateExpr,
} from './lex.mjs'

export { extractCssBlocks, stripCssComments } from './css.mjs'
export { canStartRegex, skipQuoted, skipRegexLiteral } from './lex.mjs'

export function walkFiles(dir, predicate) {
  const results = []

  if (!fs.existsSync(dir)) return results
  const stack = [dir]

  while (stack.length > 0) {
    const current = stack.pop()

    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)

      if (entry.isDirectory()) {
        stack.push(full)
      } else if (!predicate || predicate(full, entry.name)) {
        results.push(full)
      }
    }
  }

  return results.sort()
}

function stripTemplateLiteral(src, start) {
  let out = '`'
  let i = start + 1

  while (i < src.length) {
    const ch = src[i]

    if (ch === '\\') {
      out += src.slice(i, i + 2)
      i += 2
      continue
    }
    if (ch === '$' && src[i + 1] === '{') {
      const exprStart = i + 2
      const exprEnd = skipTemplateExpr(src, exprStart)
      const hasClose = exprEnd > exprStart && src[exprEnd - 1] === '}'
      const innerEnd = hasClose ? exprEnd - 1 : exprEnd

      out += `\${${stripJsComments(src.slice(exprStart, innerEnd))}${hasClose ? '}' : ''}`
      i = exprEnd
      continue
    }
    out += ch
    i += 1
    if (ch === '`') break
  }

  return { text: out, next: i }
}

export function stripJsComments(src) {
  let out = ''
  let i = 0

  while (i < src.length) {
    const ch = src[i]
    const next = src[i + 1]

    if (ch === "'" || ch === '"') {
      const end = skipQuoted(src, i)

      out += src.slice(i, end)
      i = end
      continue
    }
    if (ch === '`') {
      const strippedTpl = stripTemplateLiteral(src, i)

      out += strippedTpl.text
      i = strippedTpl.next
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      const skipped = skipBlockComment(src, i)

      out += skipped.newlines
      i = skipped.next
      continue
    }
    if (ch === '/' && canStartRegex(src, i)) {
      const end = skipRegexLiteral(src, i)

      out += src.slice(i, end)
      i = end
      continue
    }
    out += ch
    i += 1
  }

  return out
}

function scanLiterals(src, startLine, literals, comboOut) {
  let line = startLine
  let i = 0

  while (i < src.length) {
    const ch = src[i]

    if (ch === '\n') {
      line += 1
      i += 1
      continue
    }
    if (ch === '/' && canStartRegex(src, i)) {
      i = skipRegexLiteral(src, i)
      continue
    }
    if (ch === "'" || ch === '"') {
      const litLine = line
      const end = skipQuoted(src, i)
      const raw = src.slice(i, end)

      for (const c of raw) {
        if (c === '\n') line += 1
      }
      literals.push({ value: raw.slice(1, -1), quote: ch, line: litLine })
      i = end
      continue
    }
    if (ch === '`') {
      const res = scanTemplate(src, i, line, literals, comboOut)

      i = res.next
      line = res.line
      continue
    }
    i += 1
  }
}

function countNewlines(text) {
  let count = 0

  for (const ch of text) {
    if (ch === '\n') count += 1
  }

  return count
}

function emitTemplateResults(tpl, literals, comboOut) {
  if (!tpl.hasExpr) {
    literals.push({ value: tpl.quasis[0] ?? '', quote: '`', line: tpl.startLine })

    return
  }
  const staticText = tpl.quasis.join(' ')
  const hasStatic = Boolean(staticText.trim())

  if (hasStatic) literals.push({ value: staticText, quote: '`', line: tpl.startLine })
  for (const inner of tpl.innerLits) {
    literals.push(inner)
    if (comboOut && hasStatic) {
      comboOut.push({ value: `${staticText} ${inner.value}`, quote: '`', line: inner.line })
    }
  }
}

function scanTemplate(src, start, startLine, literals, comboOut) {
  let i = start + 1
  let line = startLine
  const quasis = []
  const innerLits = []
  let quasiBuf = ''
  let hasExpr = false

  while (i < src.length) {
    const ch = src[i]

    if (ch === '\\') {
      quasiBuf += src.slice(i, i + 2)
      if (src[i + 1] === '\n') line += 1
      i += 2
      continue
    }
    if (ch === '$' && src[i + 1] === '{') {
      hasExpr = true
      quasis.push(quasiBuf)
      quasiBuf = ''
      const exprStart = i + 2
      const exprEnd = skipTemplateExpr(src, exprStart)

      scanLiterals(
        src.slice(exprStart, Math.max(exprStart, exprEnd - 1)),
        line,
        innerLits,
        comboOut,
      )
      line += countNewlines(src.slice(i, exprEnd))
      i = exprEnd
      continue
    }
    if (ch === '`') {
      quasis.push(quasiBuf)
      i += 1
      break
    }
    if (ch === '\n') line += 1
    quasiBuf += ch
    i += 1
  }

  emitTemplateResults({ quasis, innerLits, hasExpr, startLine }, literals, comboOut)

  return { next: i, line }
}

export function extractStringLiterals(tsSrc) {
  const stripped = stripJsComments(tsSrc)
  const literals = []

  scanLiterals(stripped, 1, literals, null)

  return literals
}

export function extractTemplateClassGroups(tsSrc) {
  const stripped = stripJsComments(tsSrc)
  const combos = []

  scanLiterals(stripped, 1, [], combos)

  return combos
}
