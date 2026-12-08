// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { compositeOver, hexToRgb, parseRgb, wcagContrast } from './helpers/color.mjs'
import { validateDarkModeSelectors } from './helpers/css.mjs'
import {
  extractCssBlocks,
  extractStringLiterals,
  extractTemplateClassGroups,
  skipQuoted,
  stripCssComments,
  stripJsComments,
  walkFiles,
} from './helpers/parsers.mjs'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..')
const DESKTOP_DIR = path.join(REPO_ROOT, 'apps', 'desktop')
const DESKTOP_SRC = path.join(DESKTOP_DIR, 'src')
const TOKENS_DIR = path.join(REPO_ROOT, 'packages', 'design-tokens', 'src')
const BASELINE_COMMIT = 'f83031f34ae3f8790058d4a2391b45a9efeb7932'
const NOTICE_MARKER = 'Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.'

function readText(relFromRepo) {
  return fs.readFileSync(path.join(REPO_ROOT, relFromRepo), 'utf8')
}

function getNonTestSrcFiles() {
  return walkFiles(
    DESKTOP_SRC,
    (full, name) =>
      /\.(?:ts|tsx)$/.test(name) && !name.includes('.test.') && !full.includes('/__tests__/'),
  )
}

function parseCssVarsFromBody(body) {
  const vars = new Map()

  for (const decl of body.split(';')) {
    const colon = decl.indexOf(':')

    if (colon === -1) continue
    const name = decl.slice(0, colon).trim()

    if (name.startsWith('--')) {
      vars.set(name, decl.slice(colon + 1).trim())
    }
  }

  return vars
}

function selectorList(block) {
  return block.selector.split(',').map((s) => s.replace(/\s+/g, ' ').trim())
}

function layerRank(layer) {
  if (layer === null) return 4
  if (layer === 'utilities') return 3
  if (layer === 'components') return 2

  return 1
}

function hasBaseSelector(blocks, selector) {
  return blocks.some((b) => !b.media && !b.startingStyle && selectorList(b).includes(selector))
}

function getCssProp(body, prop) {
  const target = prop.toLowerCase()
  let found = null

  for (const decl of body.split(';')) {
    const colon = decl.indexOf(':')

    if (colon === -1) continue
    if (decl.slice(0, colon).trim().toLowerCase() === target) {
      found = decl.slice(colon + 1).trim()
    }
  }

  return found
}

function getMergedCssProp(blocks, prop) {
  let found = null

  for (const block of blocks) {
    const val = getCssProp(block.body, prop)

    if (val !== null) found = val
  }

  return found
}

function normalizeCssValue(val) {
  return val.replace(/\s+/g, ' ').trim().toLowerCase()
}

function isBaseThemeSelector(sel) {
  return sel === ':root' || sel === 'html'
}

function isLightThemeSelector(sel) {
  return sel === 'html.light' || sel === ':root.light'
}

function isMineTargetSelector(sel) {
  return /\.chat-bubble-mine$/.test(sel)
}

function isLightPrefixedSelector(sel) {
  return /^(?:html|:root)\.light\b/.test(sel)
}

function stripImportant(expr) {
  return expr
    .trim()
    .replace(/!important$/i, '')
    .trim()
}

function collectThemeCssVars(blocks, mode) {
  const vars = new Map()

  for (const block of blocks) {
    if (block.media) continue
    if (selectorList(block).some(isBaseThemeSelector)) {
      for (const [k, v] of parseCssVarsFromBody(block.body)) vars.set(k, v)
    }
  }
  if (mode === 'light') {
    for (const block of blocks) {
      if (block.media) continue
      if (selectorList(block).some(isLightThemeSelector)) {
        for (const [k, v] of parseCssVarsFromBody(block.body)) vars.set(k, v)
      }
    }
  }

  return vars
}

function resolveCssVarColor(varName, themeTokens, cssVars, depth) {
  if (cssVars.has(varName)) {
    const raw = stripImportant(cssVars.get(varName))
    const triplet = parseRgb(`rgb(${raw})`)

    if (triplet) return triplet
    const resolved = resolveColorExpr(raw, themeTokens, cssVars, depth + 1)

    if (resolved) return resolved
  }
  if (varName.startsWith('--color-')) {
    const tokenKey = varName.slice('--color-'.length).replace('-', '.')
    const tokenVal = themeTokens[tokenKey]

    if (typeof tokenVal === 'string') return hexToRgb(tokenVal)
    if (tokenVal && typeof tokenVal.color === 'string') {
      return { ...hexToRgb(tokenVal.color), a: tokenVal.alpha ?? 1 }
    }
  }

  return null
}

function parseBareVarCall(trimmed) {
  if (!trimmed.toLowerCase().startsWith('var(') || !trimmed.endsWith(')')) return null
  const inner = trimmed.slice(4, -1).trim()
  const commaIdx = inner.indexOf(',')
  const name = (commaIdx === -1 ? inner : inner.slice(0, commaIdx)).trim()

  if (!/^--[\w-]+$/.test(name)) return null

  return { name, fallback: commaIdx === -1 ? null : inner.slice(commaIdx + 1).trim() }
}

function resolveColorExpr(expr, themeTokens, cssVars = new Map(), depth = 0) {
  if (!expr || depth > 5) return null
  const trimmed = stripImportant(expr)
  const hexMatch = trimmed.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)

  if (hexMatch) {
    const raw = hexMatch[1]
    const full =
      raw.length === 3
        ? `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`
        : `#${raw.toUpperCase()}`

    return hexToRgb(full)
  }
  const directRgb = parseRgb(trimmed)

  if (directRgb) return directRgb
  const rgbVarMatch = trimmed.match(
    /^rgba?\(\s*var\(\s*(--[\w-]+)\s*\)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i,
  )

  if (rgbVarMatch) {
    const base = resolveCssVarColor(rgbVarMatch[1], themeTokens, cssVars, depth)

    if (!base) return null
    if (rgbVarMatch[2]) {
      const rawA = rgbVarMatch[2]
      const a = rawA.endsWith('%') ? Number(rawA.slice(0, -1)) / 100 : Number(rawA)

      return Number.isFinite(a) ? { ...base, a } : null
    }

    return base
  }
  const bareVar = parseBareVarCall(trimmed)

  if (bareVar) {
    return (
      resolveCssVarColor(bareVar.name, themeTokens, cssVars, depth) ??
      (bareVar.fallback
        ? resolveColorExpr(bareVar.fallback, themeTokens, cssVars, depth + 1)
        : null)
    )
  }

  return null
}

function sameRgb(a, b) {
  return Boolean(a && b && a.r === b.r && a.g === b.g && a.b === b.b)
}

function isCoolSlate(rgb) {
  return rgb.b >= rgb.r && rgb.b >= rgb.g
}

function extractBalancedSlice(src, openIdx, openChar, closeChar) {
  let depth = 0
  let i = openIdx

  while (i < src.length) {
    const ch = src[i]

    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      continue
    }
    if (ch === openChar) {
      depth += 1
    } else if (ch === closeChar) {
      depth -= 1
      if (depth === 0) return src.slice(openIdx, i + 1)
    }
    i += 1
  }

  return src.slice(openIdx)
}

function skipReturnTypeAndFindBody(src, openParenIdx, isArrow) {
  const params = extractBalancedSlice(src, openParenIdx, '(', ')')
  let i = openParenIdx + params.length

  while (i < src.length && /\s/.test(src[i])) i += 1
  if (!isArrow && src[i] === '{') return i
  if (isArrow && src[i] === '=' && src[i + 1] === '>') {
    i += 2
    while (i < src.length && /\s/.test(src[i])) i += 1

    return i
  }
  if (src[i] !== ':') return -1
  i += 1
  let angleDepth = 0
  let parenDepth = 0
  let bracketDepth = 0
  let expectType = true

  while (i < src.length) {
    const ch = src[i]

    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      expectType = false
      continue
    }
    if (ch === '(') {
      parenDepth += 1
      expectType = true
      i += 1
      continue
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1)
      expectType = false
      i += 1
      continue
    }
    if (ch === '[') {
      bracketDepth += 1
      expectType = true
      i += 1
      continue
    }
    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1)
      expectType = false
      i += 1
      continue
    }
    if (ch === '<') {
      angleDepth += 1
      expectType = true
      i += 1
      continue
    }
    if (ch === '>' && angleDepth > 0) {
      angleDepth -= 1
      expectType = false
      i += 1
      continue
    }
    if (ch === '{' && (angleDepth > 0 || parenDepth > 0 || bracketDepth > 0)) {
      i += extractBalancedSlice(src, i, '{', '}').length
      continue
    }
    if (angleDepth > 0 || parenDepth > 0 || bracketDepth > 0) {
      expectType = false
      i += 1
      continue
    }
    if (ch === '=' && src[i + 1] === '>') {
      i += 2
      if (isArrow) {
        while (i < src.length && /\s/.test(src[i])) i += 1

        return i
      }
      expectType = true
      continue
    }
    if (ch === '{') {
      if (!expectType) return i
      i += extractBalancedSlice(src, i, '{', '}').length
      expectType = false
      continue
    }
    if (ch === '|' || ch === '&') {
      expectType = true
      i += 1
      continue
    }
    expectType = false
    i += 1
  }

  return -1
}

function findArrowOpenParen(src, declEndIdx) {
  let i = declEndIdx
  let depth = 0

  while (i < src.length) {
    const ch = src[i]

    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      continue
    }
    if (ch === '(' || ch === '{' || ch === '[' || ch === '<') depth += 1
    else if (ch === ')' || ch === '}' || ch === ']' || ch === '>') depth = Math.max(0, depth - 1)
    else if (depth === 0 && ch === '=' && src[i + 1] !== '>') {
      i += 1
      break
    } else if (depth === 0 && (ch === ';' || ch === '\n')) {
      return -1
    }
    i += 1
  }
  while (i < src.length && /\s/.test(src[i])) i += 1
  if (src.startsWith('async', i) && /\s/.test(src[i + 5] ?? '')) {
    i += 5
    while (i < src.length && /\s/.test(src[i])) i += 1
  }

  return src[i] === '(' ? i : -1
}

function readJsxOpenTag(src, tagStart) {
  let i = tagStart + 1

  while (i < src.length) {
    const ch = src[i]

    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      continue
    }
    if (ch === '{') {
      i += extractBalancedSlice(src, i, '{', '}').length
      continue
    }
    if (ch === '>') {
      const text = src.slice(tagStart, i + 1)

      return { text, end: i + 1, selfClosing: src[i - 1] === '/' }
    }
    i += 1
  }

  return null
}

function findClosingTagIndex(src, tag, startIdx) {
  const closeRe = new RegExp(`<\\/?${tag}\\b`, 'g')

  closeRe.lastIndex = startIdx
  let depth = 1
  let tagMatch = closeRe.exec(src)

  while (tagMatch && depth > 0) {
    if (tagMatch[0].startsWith('</')) {
      depth -= 1
      if (depth === 0) return tagMatch.index
    } else {
      const open = readJsxOpenTag(src, tagMatch.index)

      if (open && !open.selfClosing) depth += 1
    }
    tagMatch = closeRe.exec(src)
  }

  return src.length
}

function extractArrowSkeletonBody(stripped, bodyIdx) {
  const lead = stripped[bodyIdx]

  if (lead === '{') return extractBalancedSlice(stripped, bodyIdx, '{', '}')
  if (lead === '(') return extractBalancedSlice(stripped, bodyIdx, '(', ')')
  if (lead !== '<') return null
  const openTag = readJsxOpenTag(stripped, bodyIdx)

  if (!openTag) return null
  const nameMatch = openTag.text.match(/^<(\w+)/)
  const endIdx =
    openTag.selfClosing || !nameMatch
      ? openTag.end
      : findClosingTagIndex(stripped, nameMatch[1], openTag.end)

  return stripped.slice(bodyIdx, endIdx)
}

function extractSkeletonContexts(tsSrc) {
  const stripped = stripJsComments(tsSrc)
  const chunks = []
  const fnRe = /\bfunction\s+\w*Skeleton\w*\s*(?:<[^>{}]*>\s*)?\(/g
  let m = fnRe.exec(stripped)

  while (m) {
    const openParenIdx = m.index + m[0].length - 1
    const braceIdx = skipReturnTypeAndFindBody(stripped, openParenIdx, false)

    if (braceIdx !== -1 && stripped[braceIdx] === '{') {
      const line = stripped.slice(0, m.index).split('\n').length

      chunks.push({ text: extractBalancedSlice(stripped, braceIdx, '{', '}'), line })
    }
    m = fnRe.exec(stripped)
  }

  const arrowRe = /\b(?:const|let)\s+\w*Skeleton\w*\b/g

  m = arrowRe.exec(stripped)
  while (m) {
    const openParenIdx = findArrowOpenParen(stripped, m.index + m[0].length)
    const bodyIdx =
      openParenIdx === -1 ? -1 : skipReturnTypeAndFindBody(stripped, openParenIdx, true)
    const bodyText = bodyIdx === -1 ? null : extractArrowSkeletonBody(stripped, bodyIdx)

    if (bodyText) {
      const line = stripped.slice(0, m.index).split('\n').length

      chunks.push({ text: bodyText, line })
    }
    m = arrowRe.exec(stripped)
  }

  const propRe = /\bskeleton\s*=\s*\{/g

  m = propRe.exec(stripped)
  while (m) {
    const braceIdx = stripped.indexOf('{', m.index)
    const line = stripped.slice(0, m.index).split('\n').length

    chunks.push({ text: extractBalancedSlice(stripped, braceIdx, '{', '}'), line })
    m = propRe.exec(stripped)
  }

  const pulseTagRe = /<(div|section|span|ul)\b/g

  m = pulseTagRe.exec(stripped)
  while (m) {
    const openTag = readJsxOpenTag(stripped, m.index)

    if (openTag && /\banimate-pulse\b/.test(openTag.text) && !openTag.selfClosing) {
      const endIdx = findClosingTagIndex(stripped, m[1], openTag.end)
      const line = stripped.slice(0, m.index).split('\n').length

      chunks.push({ text: stripped.slice(m.index, endIdx), line })
    }
    m = pulseTagRe.exec(stripped)
  }

  return chunks
}

function isEscaped(src, idx) {
  let slashes = 0
  let k = idx - 1

  while (k >= 0 && src[k] === '\\') {
    slashes += 1
    k -= 1
  }

  return slashes % 2 === 1
}

function skipQuotedBackward(src, closeIdx) {
  const quote = src[closeIdx]
  let k = closeIdx - 1

  while (k >= 0) {
    if (src[k] === quote && !isEscaped(src, k)) return k - 1
    k -= 1
  }

  return -1
}

function findEnclosingBraceBackward(src, targetIdx) {
  let depth = 0
  let i = targetIdx - 1

  while (i >= 0) {
    const ch = src[i]
    const isContraction =
      ch === "'" &&
      depth === 0 &&
      /[A-Za-z]/.test(src[i - 1] ?? '') &&
      /[A-Za-z]/.test(src[i + 1] ?? '')

    if ((ch === '"' || ch === '`' || (ch === "'" && !isContraction)) && !isEscaped(src, i)) {
      i = skipQuotedBackward(src, i)
      continue
    }
    if (ch === '}') {
      depth += 1
    } else if (ch === '{') {
      if (depth === 0) return i
      depth -= 1
    }
    i -= 1
  }

  return -1
}

function hasEarlyNullReturn(scope) {
  const ifRe = /\bif\s*\(/g
  let m = ifRe.exec(scope)

  while (m) {
    const openParen = m.index + m[0].length - 1
    const cond = extractBalancedSlice(scope, openParen, '(', ')')
    const afterCond = scope.slice(openParen + cond.length)

    if (/^\s*(?:\{\s*)?return\s+null\b/.test(afterCond)) return true
    m = ifRe.exec(scope)
  }

  return false
}

function hasConditionalJsxGate(src, targetIdx) {
  const openBrace = findEnclosingBraceBackward(src, targetIdx)

  if (openBrace !== -1) {
    const between = src.slice(openBrace + 1, targetIdx)
    const firstJsxIdx = between.search(/<(?:>|[A-Za-z_])/)
    const header = firstJsxIdx === -1 ? between : between.slice(0, firstJsxIdx)

    if (!/\breturn\b/.test(header)) {
      return /(?:&&|\?)/.test(header)
    }

    return hasEarlyNullReturn(header)
  }
  const beforeTarget = src.slice(0, targetIdx)

  return /\breturn\b/.test(beforeTarget) && hasEarlyNullReturn(beforeTarget)
}

function extractClsxGroups(tsSrc) {
  const stripped = stripJsComments(tsSrc)
  const groups = []
  const callRegex = /\bclsx\s*\(/g
  let match = callRegex.exec(stripped)

  while (match) {
    let depth = 1
    let i = match.index + match[0].length
    const start = i

    while (i < stripped.length && depth > 0) {
      const ch = stripped[i]

      if (ch === "'" || ch === '"' || ch === '`') {
        i = skipQuoted(stripped, i)
        continue
      }
      if (ch === '(') depth += 1
      else if (ch === ')') depth -= 1
      i += 1
    }
    const body = stripped.slice(start, i - 1)
    const unconditional = []
    const conditionalArgs = []
    let argStart = 0
    let argDepth = 0

    let k = 0

    while (k <= body.length) {
      const ch = body[k]

      if (ch === "'" || ch === '"' || ch === '`') {
        k = skipQuoted(body, k)
        continue
      }
      if (k === body.length || (ch === ',' && argDepth === 0)) {
        const arg = body.slice(argStart, k).trim()
        const strMatch = arg.match(/^(['"`])([\s\S]*)\1$/)

        if (strMatch && !strMatch[2].includes('${')) {
          unconditional.push(strMatch[2])
        } else if (arg.length > 0) {
          conditionalArgs.push(arg)
        }
        argStart = k + 1
      } else if (ch === '(' || ch === '[' || ch === '{') {
        argDepth += 1
      } else if (ch === ')' || ch === ']' || ch === '}') {
        argDepth = Math.max(0, argDepth - 1)
      }
      k += 1
    }
    const line = stripped.slice(0, match.index).split('\n').length

    if (unconditional.length > 1) {
      groups.push({ value: unconditional.join(' '), line })
    }
    if (unconditional.length >= 1 && conditionalArgs.length > 0) {
      const baseClasses = unconditional.join(' ')

      for (const condArg of conditionalArgs) {
        for (const inner of extractStringLiterals(condArg)) {
          groups.push({ value: `${baseClasses} ${inner.value}`, line })
        }
      }
    }
    match = callRegex.exec(stripped)
  }

  return groups
}

function extractHeadingPx(tsSrc, tag) {
  const tagRe = new RegExp(`<${tag}\\b`, 'g')
  const tailwindMap = { xl: 20, lg: 18, base: 16, sm: 14 }
  let m = tagRe.exec(tsSrc)

  while (m) {
    const open = readJsxOpenTag(tsSrc, m.index)

    if (open) {
      const pxMatch = open.text.match(/text-\[([\d.]+)px\]/)

      if (pxMatch) return Number(pxMatch[1])
      const twMatch = open.text.match(/\btext-(xl|lg|base|sm)\b/)

      if (twMatch) return tailwindMap[twMatch[1]]
    }
    m = tagRe.exec(tsSrc)
  }

  return null
}

describe('Tier 1 — Desktop Overhaul Static Contracts & WCAG Audits', () => {
  test('T1-01: CSS import order, @layer cascade precedence, and .t-skel/.t-toast deduplication (F14)', () => {
    const mainTsx = stripJsComments(readText('apps/desktop/src/main.tsx'))
    const indexImportIdx = mainTsx.search(/import\s+['"]\.\/index\.css['"]/)
    const transRootIdx = mainTsx.search(/import\s+['"]\.\/styles\/transitions-root\.css['"]/)
    const transIdx = mainTsx.search(/import\s+['"]\.\/styles\/transitions\.css['"]/)

    assert.notEqual(indexImportIdx, -1, 'main.tsx must import ./index.css')
    if (transRootIdx !== -1) {
      assert.ok(
        transRootIdx < indexImportIdx,
        'main.tsx must import ./styles/transitions-root.css BEFORE ./index.css',
      )
    }
    if (transIdx !== -1) {
      assert.ok(
        transIdx < indexImportIdx,
        'main.tsx must import ./styles/transitions.css BEFORE ./index.css',
      )
    }

    const indexCss = readText('apps/desktop/src/index.css')
    const transRootPath = path.join(DESKTOP_SRC, 'styles', 'transitions-root.css')
    const transCssPath = path.join(DESKTOP_SRC, 'styles', 'transitions.css')
    const transRootCss = fs.existsSync(transRootPath) ? fs.readFileSync(transRootPath, 'utf8') : ''
    const transCss = fs.existsSync(transCssPath) ? fs.readFileSync(transCssPath, 'utf8') : ''

    const indexBlocks = extractCssBlocks(indexCss)
    const transRootBlocks = extractCssBlocks(transRootCss)
    const transBlocks = extractCssBlocks(transCss)

    const indexRootVars = new Map()
    const indexRootRanks = new Map()

    for (const block of indexBlocks) {
      if (block.selector === ':root' && !block.media) {
        const rank = layerRank(block.layer)

        for (const [k, v] of parseCssVarsFromBody(block.body)) {
          const prevRank = indexRootRanks.get(k) ?? -1

          if (rank >= prevRank) {
            indexRootVars.set(k, v)
            indexRootRanks.set(k, rank)
          }
        }
      }
    }

    assert.equal(
      normalizeCssValue(indexRootVars.get('--tabs-dur') ?? ''),
      '120ms',
      'index.css must preserve calibrated --tabs-dur: 120ms',
    )
    assert.equal(
      normalizeCssValue(indexRootVars.get('--dropdown-open-dur') ?? ''),
      '180ms',
      'index.css must preserve calibrated --dropdown-open-dur: 180ms',
    )
    assert.equal(
      normalizeCssValue(indexRootVars.get('--dropdown-close-dur') ?? ''),
      '140ms',
      'index.css must preserve calibrated --dropdown-close-dur: 140ms',
    )

    const calibratedTokens = [
      '--dropdown-open-dur',
      '--dropdown-close-dur',
      '--dropdown-pre-scale',
      '--dropdown-closing-scale',
      '--dropdown-ease',
      '--tabs-dur',
      '--tabs-ease',
      '--tabs-text-muted',
      '--tabs-text-active',
      '--tabs-bar-bg',
      '--tabs-pill-bg',
      '--icon-swap-dur',
      '--page-slide-dur',
      '--page-fade-dur',
      '--stagger-dur',
    ]

    const cascadeOverrides = []
    const forbiddenDarkTabLeaks = new Set([
      '#ffffff',
      '#fff',
      '#0f0f0f',
      '#f1f1f1',
      'rgba(15, 15, 15, 0.8)',
    ])
    const transRootAfterIndex = transRootIdx !== -1 && transRootIdx > indexImportIdx

    for (const block of transRootBlocks) {
      if (block.selector !== ':root' || block.media) continue
      const vars = parseCssVarsFromBody(block.body)
      const transRank = layerRank(block.layer)

      for (const token of calibratedTokens) {
        if (!vars.has(token)) continue
        const got = normalizeCssValue(vars.get(token))
        const expected = normalizeCssValue(indexRootVars.get(token) ?? '')
        const idxRank = indexRootRanks.get(token) ?? 0
        const winsCascade =
          !indexRootVars.has(token) ||
          transRank > idxRank ||
          (transRank === idxRank && transRootAfterIndex)

        if (!winsCascade) continue
        if (token.startsWith('--tabs-') && forbiddenDarkTabLeaks.has(got)) {
          cascadeOverrides.push(
            `${token}: ${got} (layer=${String(block.layer)} leaks light hex into dark mode)`,
          )
        } else if (got !== expected) {
          cascadeOverrides.push(
            `${token}: "${got}" (layer=${String(block.layer)}) overrides index.css "${expected}"`,
          )
        }
      }
    }

    assert.deepEqual(
      cascadeOverrides,
      [],
      `transitions-root.css must not override calibrated index.css tokens:\n${cascadeOverrides.join('\n')}`,
    )

    const skelFiles = [
      hasBaseSelector(indexBlocks, '.t-skel') && 'index.css',
      hasBaseSelector(transBlocks, '.t-skel') && 'transitions.css',
    ].filter(Boolean)

    assert.equal(
      skelFiles.length,
      1,
      `Base .t-skel rule must exist in exactly 1 file (found in: ${skelFiles.join(', ')})`,
    )

    const toastFiles = [
      hasBaseSelector(indexBlocks, '.t-toast') && 'index.css',
      hasBaseSelector(transBlocks, '.t-toast') && 'transitions.css',
    ].filter(Boolean)

    assert.equal(
      toastFiles.length,
      1,
      `Base .t-toast rule must exist in exactly 1 file (found in: ${toastFiles.join(', ')})`,
    )

    const allBlocks = [...indexBlocks, ...transBlocks]
    const skelSkeletonBlocks = allBlocks.filter(
      (b) => !b.media && b.selector.includes('.t-skel-skeleton'),
    )

    assert.ok(
      skelSkeletonBlocks.some((b) => /pointer-events\s*:\s*none/.test(b.body)),
      '.t-skel-skeleton must retain pointer-events: none',
    )
    assert.ok(
      !skelSkeletonBlocks.some((b) => /filter\s*:\s*blur/.test(b.body)),
      '.t-skel-skeleton must have zero filter: blur',
    )

    const combinedCss = stripCssComments(`${indexCss}\n${transCss}`)

    assert.ok(
      allBlocks.some((b) => b.startingStyle && b.selector.includes('.t-toast')),
      '.t-toast must retain @starting-style animation support',
    )
    assert.ok(
      combinedCss.includes('.t-toast[data-starting-style]') &&
        combinedCss.includes('.t-toast[data-ending-style]'),
      '.t-toast must retain [data-starting-style] and [data-ending-style] hooks',
    )
  })

  test('T1-02: Zero @fortawesome imports or CSS auto-add in renderer source (F6)', () => {
    const mainTsx = stripJsComments(readText('apps/desktop/src/main.tsx'))

    assert.ok(!mainTsx.includes('@fortawesome'), 'main.tsx must not import @fortawesome')
    assert.ok(
      !mainTsx.includes('config.autoAddCss'),
      'main.tsx must not configure FontAwesome config.autoAddCss',
    )

    const hits = []

    for (const file of getNonTestSrcFiles()) {
      const rel = path.relative(REPO_ROOT, file)

      if (rel.endsWith('src/lib/solidIconMigration.ts')) continue
      const stripped = stripJsComments(fs.readFileSync(file, 'utf8'))

      if (extractStringLiterals(stripped).some((lit) => lit.value.startsWith('@fortawesome/'))) {
        hits.push(rel)
      }
    }
    assert.deepEqual(
      hits,
      [],
      `Found forbidden @fortawesome imports in renderer source: ${hits.join(', ')}`,
    )

    const contextMenu = stripJsComments(readText('apps/desktop/src/components/ContextMenu.tsx'))

    assert.ok(
      !/\b(?:FontAwesomeIcon|IconDefinition)\b/.test(contextMenu),
      'ContextMenu.tsx must not reference FontAwesomeIcon or IconDefinition',
    )
  })

  test('T1-03: Tailwind darkMode uses root-anchored :not(.light) variant (F17)', () => {
    const twConfig = stripJsComments(readText('apps/desktop/tailwind.config.js'))
    const compact = twConfig.replace(/\s+/g, ' ').replace(/"/g, "'")

    assert.ok(
      !compact.includes("darkMode: 'selector'") && !compact.includes("darkMode: 'class'"),
      'tailwind.config.js must not use darkMode: "selector" or "class"',
    )
    assert.ok(
      !/&:where\(\s*:not\(\.light\)/.test(compact) && !/,\s*:not\(\.light\)\s*\*/.test(compact),
      'tailwind.config.js darkMode must not use unanchored :not(.light) or :not(.light) * (matches unconditionally in <html class="light">)',
    )

    const darkModeStart = compact.indexOf("darkMode: ['variant',")

    assert.ok(
      darkModeStart >= 0,
      "tailwind.config.js must configure darkMode as a Tailwind variant tuple: ['variant', ...]",
    )

    const openIdx = compact.indexOf('[', darkModeStart)
    let depth = 0
    let closeIdx = -1
    let i = openIdx

    while (i < compact.length) {
      const ch = compact[i]

      if (ch === "'" || ch === '"' || ch === '`') {
        i = skipQuoted(compact, i)
        continue
      }
      if (ch === '[') depth += 1
      else if (ch === ']') {
        depth -= 1
        if (depth === 0) {
          closeIdx = i
          break
        }
      }
      i += 1
    }

    assert.ok(closeIdx > openIdx, 'darkMode variant tuple must have balanced brackets')

    const darkModeExpr = compact.slice(openIdx, closeIdx + 1)
    const selectors = extractStringLiterals(darkModeExpr)
      .map((lit) => lit.value)
      .slice(1)

    const validation = validateDarkModeSelectors(selectors)

    assert.equal(
      validation.valid,
      true,
      `Invalid Tailwind darkMode selectors:\n${validation.errors.join('\n')}`,
    )
  })

  test('T1-04: Design tokens contract, surface.muted/surface.hover, WCAG AA, and Ardósia cool-slate (F15, F16)', async () => {
    const tokensMod = await import(pathToFileURL(path.join(TOKENS_DIR, 'tokens.mjs')).href)
    const tailwindMod = await import(pathToFileURL(path.join(TOKENS_DIR, 'tailwind.mjs')).href)
    const { themes } = tokensMod
    const lightKeys = Object.keys(themes.light).sort()
    const darkKeys = Object.keys(themes.dark).sort()

    assert.deepEqual(lightKeys, darkKeys, 'themes.light and themes.dark must have identical keys')

    for (const key of lightKeys) {
      assert.match(key, /^[a-z]+\.[a-z0-9]+$/, `Invalid token name format: ${key}`)
      for (const themeName of ['light', 'dark']) {
        const val = themes[themeName][key]

        if (typeof val === 'string') {
          assert.match(
            val,
            /^#[0-9A-F]{6}$/,
            `Invalid uppercase hex for ${themeName}.${key}: ${val}`,
          )
        } else {
          assert.match(
            val.color,
            /^#[0-9A-F]{6}$/,
            `Invalid uppercase hex color for ${themeName}.${key}`,
          )
          assert.ok(
            typeof val.alpha === 'number' && val.alpha > 0 && val.alpha < 1,
            `Invalid alpha for ${themeName}.${key}: ${String(val.alpha)}`,
          )
        }
      }
    }

    const coreSurfaces = ['surface.canvas', 'surface.sheet', 'surface.raised', 'surface.panel']
    const textTokens = ['text.primary', 'text.secondary', 'text.tertiary', 'text.link']

    for (const themeName of ['light', 'dark']) {
      const theme = themes[themeName]
      const muted = theme['surface.muted']

      assert.ok(
        muted && typeof muted === 'object',
        `${themeName} must define surface.muted as a translucent { color, alpha } token`,
      )
      assert.ok(
        muted.alpha > 0 && muted.alpha < 0.2,
        `${themeName} surface.muted alpha must be subtle (0 < alpha < 0.2), got ${String(muted.alpha)}`,
      )
      assert.notEqual(
        muted.color,
        '#F58A1F',
        `${themeName} surface.muted must be neutral, not brand orange #F58A1F`,
      )

      const mutedRgb = { ...hexToRgb(muted.color), a: muted.alpha }

      for (const surfKey of coreSurfaces) {
        const bg = compositeOver(mutedRgb, hexToRgb(theme[surfKey]))

        for (const textKey of textTokens) {
          const ratio = wcagContrast(hexToRgb(theme[textKey]), bg)

          assert.ok(
            ratio >= 4.5,
            `${themeName} ${textKey} on surface.muted over ${surfKey} contrast ${ratio.toFixed(2)} < 4.5`,
          )
        }
      }

      const hover = theme['surface.hover']

      assert.equal(
        typeof hover,
        'string',
        `${themeName} must define surface.hover as an opaque #RRGGBB hex string`,
      )
      assert.notEqual(
        hover,
        theme['surface.sunken'],
        `${themeName} surface.hover must be distinct from surface.sunken`,
      )
      for (const textKey of textTokens) {
        const ratio = wcagContrast(hexToRgb(theme[textKey]), hexToRgb(hover))

        assert.ok(
          ratio >= 4.5,
          `${themeName} ${textKey} on surface.hover (${hover}) contrast ${ratio.toFixed(2)} < 4.5`,
        )
      }
    }

    const twColors = tailwindMod.tokenColors()

    assert.equal(
      typeof twColors.surface?.hover,
      'function',
      'tokenColors().surface.hover must be a function supporting Tailwind opacity modifiers',
    )

    const darkNeutrals = [
      'surface.canvas',
      'surface.panel',
      'surface.sheet',
      'surface.raised',
      'surface.sunken',
      'surface.muted',
      'surface.hover',
      'text.primary',
      'text.secondary',
      'text.tertiary',
      'line.control',
      'state.hover',
    ]

    for (const key of darkNeutrals) {
      const val = themes.dark[key]
      const rgb = hexToRgb(typeof val === 'string' ? val : val.color)

      assert.ok(
        isCoolSlate(rgb),
        `Dark Ardósia neutral ${key} (${JSON.stringify(rgb)}) must satisfy cool-slate b >= r && b >= g`,
      )
    }
  })

  test('T1-05: Confirmed unified Cream Espresso & Ardósia user bubbles + warm light shadows (F22)', async () => {
    const { themes } = await import(pathToFileURL(path.join(TOKENS_DIR, 'tokens.mjs')).href)
    const indexCss = readText('apps/desktop/src/index.css')
    const blocks = extractCssBlocks(indexCss)

    const bubbleBlocks = blocks.filter(
      (b) =>
        !b.media &&
        (b.selector.includes('.user-message-bubble') || b.selector.includes('.chat-bubble-mine')),
    )

    assert.ok(bubbleBlocks.length > 0, 'index.css must define .user-message-bubble rules')

    for (const block of bubbleBlocks) {
      assert.ok(
        !/(?:^|[^0-9a-fA-F])#000(?:000)?(?![0-9a-fA-F])/.test(block.body),
        `Pure black #000/#000000 is forbidden in ${block.selector}`,
      )
      assert.ok(!/#2e2e2e/i.test(block.body), `Legacy #2e2e2e is forbidden in ${block.selector}`)
      assert.ok(
        !/rgba\(\s*var\(--color-text-primary\)\s*,\s*0\.21\s*\)/.test(block.body),
        `Legacy translucent .chat-bubble-mine override is forbidden in ${block.selector}`,
      )
    }

    const darkCssVars = collectThemeCssVars(blocks, 'dark')
    const lightCssVars = collectThemeCssVars(blocks, 'light')
    const darkBubbleBlocks = blocks.filter(
      (b) => !b.media && selectorList(b).includes('.user-message-bubble'),
    )
    const lightBubbleBlocks = blocks.filter(
      (b) =>
        !b.media &&
        selectorList(b).some(
          (s) =>
            s === 'html.light .user-message-bubble' || s === ':root.light .user-message-bubble',
        ),
    )

    assert.ok(darkBubbleBlocks.length > 0, 'index.css must define base .user-message-bubble rule')

    const darkBgExpr =
      getMergedCssProp(darkBubbleBlocks, 'background-color') ??
      getMergedCssProp(darkBubbleBlocks, 'background')
    const darkFgExpr = getMergedCssProp(darkBubbleBlocks, 'color')
    const lightBgExpr =
      getMergedCssProp(lightBubbleBlocks, 'background-color') ??
      getMergedCssProp(lightBubbleBlocks, 'background') ??
      darkBgExpr
    const lightFgExpr = getMergedCssProp(lightBubbleBlocks, 'color') ?? darkFgExpr

    const lightBg = resolveColorExpr(lightBgExpr, themes.light, lightCssVars)
    const lightFg = resolveColorExpr(lightFgExpr, themes.light, lightCssVars)

    assert.ok(lightBg, 'Could not resolve light .user-message-bubble background color')
    assert.ok(lightFg, 'Could not resolve light .user-message-bubble text color')
    assert.ok(
      lightBg.r > lightBg.g && lightBg.g > lightBg.b,
      `Cream .user-message-bubble must be warm Espresso (r > g > b), got ${JSON.stringify(lightBg)}`,
    )

    const lightTextContrast = wcagContrast(lightFg, lightBg)
    const lightSheetContrast = wcagContrast(lightBg, hexToRgb(themes.light['surface.sheet']))

    assert.ok(
      lightTextContrast >= 11.0,
      `Cream user bubble text contrast ${lightTextContrast.toFixed(2)} must be >= 11.0 (AAA)`,
    )
    assert.ok(
      lightSheetContrast >= 7.0,
      `Cream user bubble vs sheet contrast ${lightSheetContrast.toFixed(2)} must be >= 7.0 (AAA)`,
    )

    const darkBg = resolveColorExpr(darkBgExpr, themes.dark, darkCssVars)
    const darkFg = resolveColorExpr(darkFgExpr, themes.dark, darkCssVars)

    assert.ok(darkBg, 'Could not resolve dark .user-message-bubble background color')
    assert.ok(darkFg, 'Could not resolve dark .user-message-bubble text color')
    assert.ok(
      isCoolSlate(darkBg),
      `Ardósia dark .user-message-bubble must be cool-slate (b >= r && b >= g), got ${JSON.stringify(darkBg)}`,
    )
    const darkTextContrast = wcagContrast(darkFg, darkBg)

    assert.ok(
      darkTextContrast >= 10.0,
      `Ardósia user bubble text contrast ${darkTextContrast.toFixed(2)} must be >= 10.0 (AAA)`,
    )

    const mineDarkBlocks = blocks.filter(
      (b) =>
        !b.media &&
        selectorList(b).some((s) => isMineTargetSelector(s) && !isLightPrefixedSelector(s)),
    )
    const mineLightBlocks = blocks.filter(
      (b) =>
        !b.media &&
        selectorList(b).some((s) => isMineTargetSelector(s) && isLightPrefixedSelector(s)),
    )
    const mineDarkBgExpr =
      getMergedCssProp(mineDarkBlocks, 'background-color') ??
      getMergedCssProp(mineDarkBlocks, 'background')
    const mineLightBgExpr =
      getMergedCssProp(mineLightBlocks, 'background-color') ??
      getMergedCssProp(mineLightBlocks, 'background')

    if (mineDarkBgExpr !== null || mineLightBgExpr !== null) {
      const effectiveMineDarkExpr = mineDarkBgExpr ?? darkBgExpr
      const effectiveMineLightExpr = mineLightBgExpr ?? mineDarkBgExpr ?? lightBgExpr
      const mineDarkBg = resolveColorExpr(effectiveMineDarkExpr, themes.dark, darkCssVars)
      const mineLightBg = resolveColorExpr(effectiveMineLightExpr, themes.light, lightCssVars)

      assert.ok(
        sameRgb(mineDarkBg, darkBg),
        `Dark .chat-bubble-mine (${effectiveMineDarkExpr}) must unify with .user-message-bubble (${JSON.stringify(darkBg)})`,
      )
      assert.ok(
        sameRgb(mineLightBg, lightBg),
        `Light .chat-bubble-mine (${effectiveMineLightExpr}) must unify with .user-message-bubble (${JSON.stringify(lightBg)})`,
      )
    }

    const lightBlocks = blocks.filter((b) => b.selector.includes('html.light'))
    const lightCssText = lightBlocks.map((b) => `${b.selector} { ${b.body} }`).join('\n')

    assert.ok(
      !/rgba\(\s*16\s*,\s*24\s*,\s*40\s*,/.test(lightCssText),
      'html.light rules in index.css must not use cool slate-blue rgba(16, 24, 40, ...) shadows',
    )
    assert.ok(
      !/rgba\(\s*36\s*,\s*35\s*,\s*38\s*,/.test(lightCssText),
      'html.light rules in index.css must not use cool purple-gray rgba(36, 35, 38, ...) scrollbars',
    )
    assert.ok(
      !/rgb\(\s*244\s*,\s*244\s*,\s*246\s*\)/.test(lightCssText),
      'html.light .composer-attached-strip must not use cool gray rgb(244, 244, 246)',
    )
    assert.ok(
      /rgba\(\s*42\s*,\s*28\s*,\s*20\s*,/.test(lightCssText),
      'html.light shadows in index.css must use warm Espresso rgba(42, 28, 20, ...)',
    )

    const lightDropdownBlocks = blocks.filter((b) =>
      selectorList(b).some((s) => s === 'html.light .t-dropdown'),
    )

    if (lightDropdownBlocks.length > 0) {
      const dropBody = lightDropdownBlocks.map((b) => b.body).join('\n')

      assert.ok(
        !/rgba\(\s*(?:0\s*,\s*0\s*,\s*0|16\s*,\s*24\s*,\s*40)\s*,/.test(dropBody),
        'html.light .t-dropdown must not use cool/black rgba shadows',
      )
      assert.ok(
        /rgba\(\s*42\s*,\s*28\s*,\s*20\s*,|var\(\s*--surface-shadow/.test(dropBody),
        'html.light .t-dropdown must use warm Espresso rgba(42, 28, 20, ...) or var(--surface-shadow...)',
      )
    } else {
      const baseDropdown = blocks.filter((b) => selectorList(b).includes('.t-dropdown'))

      assert.ok(
        baseDropdown.some((b) => /var\(\s*--surface-shadow/.test(b.body)),
        'Without html.light .t-dropdown override, .t-dropdown must inherit warm var(--surface-shadow...)',
      )
    }
  })

  test('T1-06: Zero resting filter: blur(0) and persistent will-change (F13)', () => {
    const cssFiles = [
      'apps/desktop/src/index.css',
      'apps/desktop/src/styles/transitions.css',
      'apps/desktop/src/components/sidebar/sidebar-pages.css',
    ]

    const blurHits = []
    const willChangeHits = []
    const restingWillChangeSelectors = new Set([
      '.t-text-swap',
      '.t-dropdown',
      '.t-toast',
      '.t-modal',
      '.t-stagger-line',
      '.t-icon-swap .t-icon',
      '.t-panel-slide',
      '.t-page-slide .t-page',
      '.t-tab',
      '.t-input',
      '.sidebar-swipe-track',
      '.sidebar-pin-shelf',
    ])

    for (const rel of cssFiles) {
      const full = path.join(REPO_ROOT, rel)

      if (!fs.existsSync(full)) continue
      const blocks = extractCssBlocks(fs.readFileSync(full, 'utf8')).filter((b) => !b.isKeyframe)

      for (const block of blocks) {
        if (/filter\s*:\s*blur\(\s*0(?:px)?\s*\)/.test(block.body)) {
          blurHits.push(`${rel} :: ${block.selector}`)
        }
        if (!/will-change\s*:/.test(block.body)) continue
        for (const sel of block.selector.split(',').map((s) => s.trim())) {
          if (restingWillChangeSelectors.has(sel)) {
            willChangeHits.push(`${rel} :: ${sel}`)
          }
        }
      }
    }

    assert.deepEqual(
      blurHits,
      [],
      `Found resting filter: blur(0) in non-keyframe selectors:\n${blurHits.join('\n')}`,
    )
    assert.deepEqual(
      willChangeHits,
      [],
      `Found persistent will-change on resting base selectors:\n${willChangeHits.join('\n')}`,
    )

    const splitsTsx = stripJsComments(
      readText('apps/desktop/src/app/workspace/WorkspaceSplits.tsx'),
    )

    assert.ok(
      !splitsTsx.includes('will-change-[left,top,width,height]'),
      'WorkspaceSplits.tsx must not use will-change-[left,top,width,height]',
    )

    const boxLoadingPath = path.join(DESKTOP_SRC, 'views', 'settings', 'BoxLoading.css')

    if (fs.existsSync(boxLoadingPath)) {
      const boxCss = stripCssComments(fs.readFileSync(boxLoadingPath, 'utf8'))

      assert.ok(
        !boxCss.includes('.t-skel') && !/filter\s*:\s*blur/.test(boxCss),
        'Dead BoxLoading.css must be removed or free of .t-skel and filter: blur',
      )
    }
  })

  test('T1-07: prefers-reduced-motion full CSS and TSX coverage (F23)', () => {
    const indexCss = readText('apps/desktop/src/index.css')
    const transCssPath = path.join(DESKTOP_SRC, 'styles', 'transitions.css')
    const transCss = fs.existsSync(transCssPath) ? fs.readFileSync(transCssPath, 'utf8') : ''
    const reducedBlocks = [...extractCssBlocks(indexCss), ...extractCssBlocks(transCss)].filter(
      (b) => b.media && /prefers-reduced-motion\s*:\s*reduce/.test(b.media),
    )

    for (const [sel, kind] of [
      ['.cell-flash', 'animation'],
      ['.t-detail-sidebar-frame', 'transition'],
      ['.t-tab-closing', 'animation'],
      ['.t-input', 'transition'],
    ]) {
      const matching = reducedBlocks.filter((b) => b.selector.includes(sel))

      assert.ok(
        matching.length > 0,
        `Missing @media (prefers-reduced-motion: reduce) rule covering ${sel}`,
      )
      const disablesRe =
        kind === 'animation'
          ? /animation(?:-duration)?\s*:\s*(?:none|0m?s)/
          : /transition(?:-duration)?\s*:\s*(?:none|0m?s)/

      assert.ok(
        matching.some((b) => disablesRe.test(b.body)),
        `${sel} reduced-motion rule must disable ${kind} (${kind}: none or 0s)`,
      )
    }

    const animatedTsxFiles = [
      'apps/desktop/src/app/workspace/WorkspaceSplits.tsx',
      'apps/desktop/src/app/workspace/WorkspaceDockPanels.tsx',
      'apps/desktop/src/components/agent/panel/JumpToLatestButton.tsx',
      'apps/desktop/src/components/ui/alert-dialog.tsx',
      'apps/desktop/src/components/agent/panel/MemoryIngestPartView.tsx',
      'apps/desktop/src/components/agent/panel/MemoryProvenancePartView.tsx',
      'apps/desktop/src/components/agent/panel/ToolRunView.tsx',
    ]

    const missingMotionReduce = []

    for (const rel of animatedTsxFiles) {
      const src = stripJsComments(readText(rel))

      if (!/motion-reduce:(?:transition-none|animate-none|duration-0)/.test(src)) {
        missingMotionReduce.push(rel)
      }
    }

    assert.deepEqual(
      missingMotionReduce,
      [],
      `Animated TSX components missing motion-reduce:transition-none/animate-none/duration-0:\n${missingMotionReduce.join('\n')}`,
    )
  })

  test('T1-08: Modal cleanliness, titlebar drag suspension, and all 16 floating surfaces bg-surface-raised (F21)', () => {
    const modalTsx = stripJsComments(readText('apps/desktop/src/components/Modal.tsx'))

    assert.ok(
      modalTsx.includes('useSuspendTitlebarDrag('),
      'Modal.tsx must call useSuspendTitlebarDrag(open)',
    )
    const legacyRgbChecks = [
      [/rgb\(\s*208(?:\s*,\s*|\s+)206(?:\s*,\s*|\s+)212\s*\)/i, 'rgb(208,206,212)'],
      [/rgb\(\s*15(?:\s*,\s*|\s+)14(?:\s*,\s*|\s+)17\s*\)/i, 'rgb(15,14,17)'],
      [/rgb\(\s*101(?:\s*,\s*|\s+)97(?:\s*,\s*|\s+)107\s*\)/i, 'rgb(101,97,107)'],
      [/rgb\(\s*126(?:\s*,\s*|\s+)122(?:\s*,\s*|\s+)133\s*\)/i, 'rgb(126,122,133)'],
      [/rgb\(\s*245(?:\s*,\s*|\s+)244(?:\s*,\s*|\s+)245\s*\)/i, 'rgb(245,244,245)'],
    ]

    for (const [regex, label] of legacyRgbChecks) {
      assert.ok(!regex.test(modalTsx), `Modal.tsx must purge legacy RGB literal ${label}`)
    }
    assert.ok(modalTsx.includes('bg-surface-raised'), 'Modal.tsx must use bg-surface-raised')
    assert.ok(
      !/\bbg-(?:surface-sheet|white)\b/.test(modalTsx),
      'Modal.tsx must not use bg-surface-sheet or bg-white on dialog surface',
    )

    const modalScroll = stripJsComments(readText('apps/desktop/src/components/modalScroll.tsx'))

    assert.ok(
      modalScroll.includes('from-surface-raised'),
      'modalScroll.tsx must use from-surface-raised',
    )
    assert.ok(
      !/\bfrom-(?:surface-sheet|white)\b/.test(modalScroll),
      'modalScroll.tsx must not use from-surface-sheet or from-white',
    )

    const menuTsx = stripJsComments(readText('apps/desktop/src/components/ui/menu.tsx'))

    assert.ok(
      /\bbg-surface-raised\b/.test(menuTsx),
      'menu.tsx must use bg-surface-raised on popup surfaces',
    )
    assert.ok(
      !/\bbg-(?:main|surface-sheet)\b/.test(menuTsx),
      'menu.tsx popup surfaces must not retain bg-main or bg-surface-sheet',
    )

    const floatingFiles = [
      'apps/desktop/src/components/ui/tooltip.tsx',
      'apps/desktop/src/components/ui/select.tsx',
      'apps/desktop/src/components/ui/combobox.tsx',
      'apps/desktop/src/components/ui/resource-preview.tsx',
      'apps/desktop/src/components/ui/alert-dialog.tsx',
      'apps/desktop/src/components/agent/panel/FallbackSetupDialog.tsx',
      'apps/desktop/src/components/agent/summary/summaryPlacement.ts',
      'apps/desktop/src/components/agent/SessionParticipants.tsx',
      'apps/desktop/src/mexerica/chat/ChatModelPicker.tsx',
      'apps/desktop/src/components/agent/panel/composerPicker.tsx',
      'apps/desktop/src/components/agent/panel/messageMentions.tsx',
      'apps/desktop/src/components/agent/panel/homeTeamCard.tsx',
    ]

    const missingRaised = []

    for (const rel of floatingFiles) {
      const src = stripJsComments(readText(rel))

      if (!/\bbg-surface-raised\b/.test(src)) {
        missingRaised.push(rel)
      }
    }

    assert.deepEqual(
      missingRaised,
      [],
      `Floating surface files missing bg-surface-raised:\n${missingRaised.join('\n')}`,
    )
  })

  test('T1-09: Zero dead Tailwind utility classes across renderer source (F17)', () => {
    const deadClassRegexes = [
      /\bbg-border(?:\/\d+)?\b/,
      /\bborder-border(?:\/\d+)?\b/,
      /\bborder-current\/\d+\b/,
      /\bbg-success\/12\b/,
      /\bbg-line(?![\w-])/,
      /\bborder-agentCanvas\b/,
      /\btext-attention\b/,
      /\btext-heatmap-\d\b/,
      /\b(?:placeholder:)?text-quaternary\b/,
      /\btext-zAmber-\d+\b/,
    ]
    const hits = []
    const untypedShadowVarHits = []

    for (const file of getNonTestSrcFiles()) {
      const rel = path.relative(REPO_ROOT, file)
      const src = fs.readFileSync(file, 'utf8')
      const literals = [...extractStringLiterals(src), ...extractTemplateClassGroups(src)]

      for (const lit of literals) {
        for (const regex of deadClassRegexes) {
          const match = lit.value.match(regex)

          if (match) hits.push(`${rel}:${lit.line} -> ${match[0]}`)
        }
        if (/(?:^|[\s'"`])shadow-\[var\(/.test(lit.value)) {
          untypedShadowVarHits.push(`${rel}:${lit.line}`)
        }
      }
    }

    assert.deepEqual(hits, [], `Found dead Tailwind utility classes:\n${hits.join('\n')}`)
    assert.deepEqual(
      untypedShadowVarHits,
      [],
      `Found untyped Tailwind v3 shadow-[var(...)] (missing shadow: type hint):\n${untypedShadowVarHits.join('\n')}`,
    )

    const distAssetsDir = path.join(DESKTOP_DIR, 'dist', 'assets')

    if (fs.existsSync(distAssetsDir)) {
      const cssFile = fs
        .readdirSync(distAssetsDir)
        .filter((name) => name.startsWith('index-') && name.endsWith('.css'))
        .map((name) => ({
          name,
          full: path.join(distAssetsDir, name),
          mtimeMs: fs.statSync(path.join(distAssetsDir, name)).mtimeMs,
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]

      if (cssFile) {
        const compiledCss = fs.readFileSync(cssFile.full, 'utf8')
        const brokenShadows = extractCssBlocks(compiledCss)
          .filter((b) => !b.isKeyframe && /\.shadow-\\\[/.test(b.selector))
          .filter((b) => !b.body.includes('box-shadow:'))
          .map((b) => b.selector)

        assert.deepEqual(
          brokenShadows,
          [],
          `Compiled ${cssFile.name} contains .shadow-[...] rules without box-shadow:\n${brokenShadows.join('\n')}`,
        )
      }
    }

    const userMsgSrc = readText('apps/desktop/src/components/agent/panel/UserMessage.tsx')
    const restingHoverHits = extractStringLiterals(userMsgSrc)
      .filter((lit) => /(?<![:\w-])bg-surface-hover\b/.test(lit.value))
      .map((lit) => `UserMessage.tsx:${lit.line}`)

    assert.deepEqual(
      restingHoverHits,
      [],
      `UserMessage.tsx must not use resting bg-surface-hover (use bg-surface-muted/sunken): ${restingHoverHits.join(', ')}`,
    )
  })

  test('T1-10: Zero orange bg-state-selected leak in skeletons, inline code, separator, and alert-dialog footer (F15)', async () => {
    const msgResp = stripJsComments(
      readText('apps/desktop/src/components/agent/MessageResponse.tsx'),
    )
    const inlineCodeMatch = msgResp.match(/\[&_:not\(pre\)>code\]:[^\s'"`]+/g) ?? []

    assert.ok(
      !inlineCodeMatch.some((cls) => cls.includes('bg-state-selected')),
      `MessageResponse.tsx inline code must not use bg-state-selected: ${inlineCodeMatch.join(', ')}`,
    )

    const skeletonFiles = [
      'apps/desktop/src/app/workspace/BotTaskMode.tsx',
      'apps/desktop/src/app/workspace/NewTabEmptyState.tsx',
      'apps/desktop/src/components/agent/panel/RuntimeSelector.tsx',
      'apps/desktop/src/components/agent/panel/homeCards.tsx',
      'apps/desktop/src/components/agent/panel/homeGalleryPanels.tsx',
      'apps/desktop/src/components/agent/panel/homeGallerySetup.tsx',
      'apps/desktop/src/components/agent/panel/homeMetricShell.tsx',
      'apps/desktop/src/components/agent/panel/homePanelCard.tsx',
      'apps/desktop/src/components/agent/panel/homeTeamCard.tsx',
      'apps/desktop/src/components/agent/summary/ChatSummaryPanel.tsx',
      'apps/desktop/src/components/sidebar/SidebarNamePreview.tsx',
      'apps/desktop/src/components/sidebar/header.tsx',
      'apps/desktop/src/components/sidebar/parts.tsx',
      'apps/desktop/src/dashboards/view/DashboardGrid.tsx',
      'apps/desktop/src/mexerica/computers/ComputerList.tsx',
      'apps/desktop/src/views/ConnectorInfoView.tsx',
      'apps/desktop/src/views/DatabaseCapabilityPreviews.tsx',
      'apps/desktop/src/views/detail/shared.tsx',
      'apps/desktop/src/views/settings/AgentUsageSkeleton.tsx',
      'apps/desktop/src/views/settings/InstructionsSection.tsx',
      'apps/desktop/src/views/settings/LocalExecSection.tsx',
      'apps/desktop/src/views/settings/LocalSetupSection.tsx',
      'apps/desktop/src/views/settings/McpServersSection.tsx',
      'apps/desktop/src/views/settings/RuntimeOverview.tsx',
      'apps/desktop/src/views/settings/SignedInDevicesSection.tsx',
      'apps/desktop/src/views/settings/TwoFactorSection.tsx',
      'apps/desktop/src/views/settings/WebhooksSection.tsx',
    ]
    const inlineCodeFiles = [
      'apps/desktop/src/components/agent/MessageResponse.tsx',
      'apps/desktop/src/components/AppErrorBoundary.tsx',
      'apps/desktop/src/components/agent/panel/CommandTerminalView.tsx',
      'apps/desktop/src/components/agent/plan-tool/planSections.tsx',
      'apps/desktop/src/views/TeamSkillsView.tsx',
      'apps/desktop/src/views/lark-settings/LarkPairCard.tsx',
      'apps/desktop/src/views/mongo/DocumentsHistoryPanel.tsx',
      'apps/desktop/src/views/settings/VaultItems.tsx',
      'apps/desktop/src/views/settings/VaultTokenPicker.tsx',
      'apps/desktop/src/views/GithubPullRequestView.tsx',
      'apps/desktop/src/views/mongo/SchemaCollectionDetail.tsx',
      'apps/desktop/src/views/github-repo/PullRequestConversation.tsx',
    ]

    const leakHits = []
    const seenLeaks = new Set()
    const recordLeak = (tag) => {
      if (!seenLeaks.has(tag)) {
        seenLeaks.add(tag)
        leakHits.push(tag)
      }
    }

    for (const file of getNonTestSrcFiles()) {
      const rel = path.relative(REPO_ROOT, file)
      const src = fs.readFileSync(file, 'utf8')
      const candidates = [...extractStringLiterals(src), ...extractTemplateClassGroups(src)]

      for (const lit of candidates) {
        if (
          /\banimate-pulse\b/.test(lit.value) &&
          /(?<![:\w-])bg-state-selected\b/.test(lit.value)
        ) {
          recordLeak(`skeleton ${rel}:${lit.line}`)
        }
        if (/\bfont-mono\b/.test(lit.value) && /(?<![:\w-])bg-state-selected\b/.test(lit.value)) {
          recordLeak(`font-mono ${rel}:${lit.line}`)
        }
      }
    }

    for (const rel of skeletonFiles) {
      const full = path.join(REPO_ROOT, rel)

      if (!fs.existsSync(full)) continue
      const src = fs.readFileSync(full, 'utf8')

      if (rel.endsWith('SidebarNamePreview.tsx')) {
        for (const lit of extractStringLiterals(src)) {
          if (/(?<![:\w-])bg-state-selected\b/.test(lit.value)) {
            recordLeak(`skeleton ${rel}:${lit.line}`)
          }
        }
        continue
      }
      for (const ctx of extractSkeletonContexts(src)) {
        if (/(?<![:\w-])bg-state-selected\b/.test(ctx.text)) {
          recordLeak(`skeleton ${rel}:${ctx.line}`)
        }
      }
    }

    for (const rel of inlineCodeFiles) {
      const full = path.join(REPO_ROOT, rel)

      if (!fs.existsSync(full)) continue
      const stripped = stripJsComments(fs.readFileSync(full, 'utf8'))
      const lines = stripped.split('\n')

      for (let idx = 0; idx < lines.length; idx += 1) {
        const line = lines[idx]

        if (
          /(?<![:\w-])bg-state-selected\b/.test(line) &&
          /(?:<code\b|<pre\b|font-mono|>code\])/.test(
            lines.slice(Math.max(0, idx - 2), idx + 3).join(' '),
          )
        ) {
          recordLeak(`code/pre ${rel}:${idx + 1}`)
        }
      }
    }

    const menuExtras = stripJsComments(readText('apps/desktop/src/components/ui/menu-extras.tsx'))

    if (/<MenuPrimitive\.Separator(?:(?!\/>)[\s\S])*\bbg-state-selected\b/.test(menuExtras)) {
      recordLeak('separator apps/desktop/src/components/ui/menu-extras.tsx')
    }

    const alertDialog = readText('apps/desktop/src/components/ui/alert-dialog.tsx')
    const alertFooterCandidates = [
      ...extractStringLiterals(alertDialog),
      ...extractClsxGroups(alertDialog),
    ]

    if (
      alertFooterCandidates.some(
        (item) =>
          /\bborder-t\b/.test(item.value) && /(?<![:\w-])bg-state-selected\b/.test(item.value),
      )
    ) {
      recordLeak('footer apps/desktop/src/components/ui/alert-dialog.tsx')
    }

    assert.deepEqual(leakHits, [], `Found orange bg-state-selected leaks:\n${leakHits.join('\n')}`)

    const { themes } = await import(pathToFileURL(path.join(TOKENS_DIR, 'tokens.mjs')).href)

    assert.equal(
      themes.light['state.selected']?.color,
      '#F58A1F',
      'Positive invariant: light state.selected must remain brand Tangerine #F58A1F',
    )
    assert.equal(
      themes.dark['state.selected']?.color,
      '#F58A1F',
      'Positive invariant: dark state.selected must remain brand Tangerine #F58A1F',
    )
  })

  test('T1-11: Zero disappearing hover:bg-state-hover on opaque surfaces (F16)', () => {
    const opaqueBgRegex =
      /(?<![:\w-])bg-(?:surface-(?:canvas|panel|sheet|raised|sunken)|surface(?!-)|elevated|main|line-control)(?:\/\d+)?\b/
    const hoverStateRegex = /\b(?:enabled:)?hover:bg-state-hover\b/
    const conflicts = []
    const seen = new Set()

    for (const file of getNonTestSrcFiles()) {
      const rel = path.relative(REPO_ROOT, file)
      const src = fs.readFileSync(file, 'utf8')
      const candidates = [
        ...extractStringLiterals(src),
        ...extractTemplateClassGroups(src),
        ...extractClsxGroups(src),
      ]

      for (const item of candidates) {
        if (opaqueBgRegex.test(item.value) && hoverStateRegex.test(item.value)) {
          const tag = `${rel}:${item.line}`

          if (!seen.has(tag)) {
            seen.add(tag)
            conflicts.push(tag)
          }
        }
      }
    }

    assert.deepEqual(
      conflicts,
      [],
      `Found opaque-surface controls with disappearing hover:bg-state-hover:\n${conflicts.join('\n')}`,
    )

    for (const rel of [
      'apps/desktop/src/components/agent/panel/composerControls.tsx',
      'apps/desktop/src/components/agent/panel/JumpToLatestButton.tsx',
      'apps/desktop/src/components/agent/panel/DictationBar.tsx',
      'apps/desktop/src/app/workspace/NewTabEmptyState.tsx',
      'apps/desktop/src/app/workspace/Workspace.tsx',
    ]) {
      const src = readText(rel)
      const candidates = [
        ...extractStringLiterals(src),
        ...extractTemplateClassGroups(src),
        ...extractClsxGroups(src),
      ]
      const bad = candidates.filter(
        (l) => opaqueBgRegex.test(l.value) && hoverStateRegex.test(l.value),
      )

      assert.equal(
        bad.length,
        0,
        `${rel} still combines opaque background with hover:bg-state-hover`,
      )
    }
  })

  test('T1-12: Sidebar timestamp AA, Markdown heading scale & thead, shortcuts mod+d/mod+shift+d, ToolRunView fold (F18, F23)', async () => {
    const { themes } = await import(pathToFileURL(path.join(TOKENS_DIR, 'tokens.mjs')).href)
    const sidebarItem = stripJsComments(readText('apps/desktop/src/components/SidebarNavItem.tsx'))

    assert.ok(
      !sidebarItem.includes('text-primary/[.28]'),
      'SidebarNavItem.tsx must not use low-contrast text-primary/[.28] on timestamps',
    )
    const sidebarCandidates = [
      ...extractStringLiterals(sidebarItem),
      ...extractTemplateClassGroups(sidebarItem),
      ...extractClsxGroups(sidebarItem),
    ]

    assert.ok(
      sidebarCandidates.some(
        (item) => /\btabular-nums\b/.test(item.value) && /\btext-tertiary\b/.test(item.value),
      ),
      'SidebarNavItem.tsx timestamp must use WCAG AA text-tertiary alongside tabular-nums',
    )
    for (const themeName of ['light', 'dark']) {
      const ratio = wcagContrast(
        hexToRgb(themes[themeName]['text.tertiary']),
        hexToRgb(themes[themeName]['surface.panel']),
      )

      assert.ok(
        ratio >= 4.5,
        `${themeName} text.tertiary on surface.panel contrast ${ratio.toFixed(2)} < 4.5`,
      )
    }

    const msgResp = stripJsComments(
      readText('apps/desktop/src/components/agent/MessageResponse.tsx'),
    )
    const s1 = extractHeadingPx(msgResp, 'h1')
    const s2 = extractHeadingPx(msgResp, 'h2')
    const s3 = extractHeadingPx(msgResp, 'h3')

    assert.ok(
      s1 !== null && s2 !== null && s3 !== null,
      `MessageResponse.tsx must define explicit h1, h2, h3 sizes (got ${String(s1)}/${String(s2)}/${String(s3)})`,
    )
    assert.ok(
      s1 >= 18 && s2 >= 16 && s3 >= 15 && s1 > s2 && s2 > s3,
      `Markdown heading scale must be expanded (h1>=18, h2>=16, h3>=15, h1>h2>h3); got ${s1}/${s2}/${s3}px`,
    )
    assert.ok(
      !/<thead[^>]*bg-surface-sheet/.test(msgResp),
      'MessageResponse.tsx thead must not use bg-surface-sheet (use bg-surface-sunken/60 or bg-surface-muted)',
    )

    const shortcuts = stripJsComments(readText('apps/desktop/src/lib/shortcutsCatalog.ts'))

    assert.ok(
      /['"]mod\+d['"]/.test(shortcuts),
      'shortcutsCatalog.ts must include mod+d (split right)',
    )
    assert.ok(
      /['"]mod\+shift\+d['"]/.test(shortcuts),
      'shortcutsCatalog.ts must include mod+shift+d (split down)',
    )

    const toolRun = stripJsComments(
      readText('apps/desktop/src/components/agent/panel/ToolRunView.tsx'),
    )

    assert.ok(
      toolRun.includes('t-turn-fold') && toolRun.includes('is-open'),
      'ToolRunView.tsx must animate disclosure with t-turn-fold and is-open',
    )
    assert.ok(
      !/!open\s*&&\s*['"]hidden['"]/.test(toolRun),
      'ToolRunView.tsx must not abruptly toggle hidden via !open && "hidden"',
    )
    assert.ok(
      /\binert=\{/.test(toolRun) && /\baria-hidden=\{/.test(toolRun),
      'ToolRunView.tsx must retain inert={...} and aria-hidden={...}',
    )
  })

  test('T1-13: Apache-2.0 §4(b) notice headers on all overhaul-modified, untracked, and E2E suite files', () => {
    const filesToCheck = new Set()

    for (const file of walkFiles(THIS_DIR, (_, name) => /\.(?:ts|tsx|js|mjs|css)$/.test(name))) {
      filesToCheck.add(path.relative(REPO_ROOT, file))
    }

    try {
      let diffBase = BASELINE_COMMIT

      try {
        execFileSync('git', ['merge-base', '--is-ancestor', BASELINE_COMMIT, 'origin/main'], {
          cwd: REPO_ROOT,
          stdio: 'ignore',
        })
        diffBase = 'origin/main'
      } catch {
        // Keep BASELINE_COMMIT when origin/main is unavailable or not ahead of it.
      }
      const diffOut = execFileSync(
        'git',
        [
          'diff',
          '--diff-filter=AM',
          '--name-only',
          diffBase,
          '--',
          'apps/desktop',
          'packages/design-tokens',
        ],
        { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )

      for (const rel of diffOut.split('\n').filter(Boolean)) {
        if (/\.(?:ts|tsx|js|mjs|css)$/.test(rel)) filesToCheck.add(rel)
      }
      const untrackedOut = execFileSync(
        'git',
        [
          'ls-files',
          '--others',
          '--exclude-standard',
          '--',
          'apps/desktop',
          'packages/design-tokens',
        ],
        { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )

      for (const rel of untrackedOut.split('\n').filter(Boolean)) {
        if (/\.(?:ts|tsx|js|mjs|css)$/.test(rel)) filesToCheck.add(rel)
      }
    } catch {
      // Git baseline commit unavailable in shallow clone; E2E suite files still checked.
    }

    const missingNotice = []

    for (const rel of [...filesToCheck].sort()) {
      const full = path.join(REPO_ROOT, rel)

      if (!fs.existsSync(full)) continue
      const first15 = fs.readFileSync(full, 'utf8').split('\n').slice(0, 15).join('\n')

      if (!first15.includes(NOTICE_MARKER)) {
        missingNotice.push(rel)
      }
    }

    assert.deepEqual(
      missingNotice,
      [],
      `Files missing Apache-2.0 §4(b) header in first 15 lines:\n${missingNotice.join('\n')}`,
    )
  })

  test('T1-14: Visible resize handles, narrow composer inset, ChannelMessages fluidity, and Dock unmount gate (F2, F12, F19, F20)', () => {
    const listResize = stripJsComments(
      readText('apps/desktop/src/mexerica/shell/ListResizeHandle.tsx'),
    )
    const dockPanels = stripJsComments(
      readText('apps/desktop/src/app/workspace/WorkspaceDockPanels.tsx'),
    )

    for (const [name, src] of [
      ['ListResizeHandle.tsx', listResize],
      ['WorkspaceDockPanels.tsx', dockPanels],
    ]) {
      assert.ok(
        !/group-hover:bg-state-hover/.test(src),
        `${name} must not use invisible group-hover:bg-state-hover on resize handle`,
      )
      assert.ok(
        !/bg-action-primary\/30/.test(src),
        `${name} must replace legacy bg-action-primary/30 drag highlight with line-brand`,
      )
      assert.ok(
        /\bbg-line-brand\b/.test(src),
        `${name} resize handle must use visible brand line-brand hover/drag styling`,
      )
    }

    const channelPane = readText('apps/desktop/src/components/channels/ChannelPane.tsx')
    const unguardedInset = extractStringLiterals(channelPane).filter((lit) =>
      /(?<![:\w-])px-\[2\.375rem\]/.test(lit.value),
    )

    assert.deepEqual(
      unguardedInset.map((l) => `ChannelPane.tsx:${l.line}`),
      [],
      'ChannelPane.tsx must replace fixed unguarded px-[2.375rem] with a responsive/container-query breakpoint (e.g. @[...]:px-[2.375rem])',
    )

    const channelMessages = stripJsComments(
      readText('apps/desktop/src/components/channels/ChannelMessages.tsx'),
    )

    assert.ok(
      !/\bflushSync\b/.test(channelMessages),
      'ChannelMessages.tsx must remove synchronous flushSync',
    )
    assert.ok(
      /contentVisibility|content-visibility|DEFERRED_MESSAGE_STYLE/.test(channelMessages),
      'ChannelMessages.tsx must apply contentVisibility / DEFERRED_MESSAGE_STYLE for offscreen rows',
    )

    assert.ok(
      dockPanels.includes('selectMountedBrowserTabs('),
      'WorkspaceDockPanels.tsx must check selectMountedBrowserTabs() when deciding whether to mount dock content',
    )
    const mainPaneIdx = dockPanels.indexOf('<WorkspaceMainPane')

    assert.notEqual(mainPaneIdx, -1, 'WorkspaceDockPanels.tsx must render <WorkspaceMainPane />')
    const hasConditionalGate = hasConditionalJsxGate(dockPanels, mainPaneIdx)

    assert.ok(
      hasConditionalGate,
      'WorkspaceDockPanels.tsx must conditionally gate <WorkspaceMainPane /> mount on dockOpen / mounted browser tabs',
    )
  })
})
