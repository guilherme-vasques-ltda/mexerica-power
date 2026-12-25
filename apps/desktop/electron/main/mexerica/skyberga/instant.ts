// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure closed-grammar matcher for local Skyberga Quick instant commands (pt-BR and en).
// Matches whole sentences only; questions, conditionals, negations and multi-verb phrases return null.
// Portions inspired by Freefall (MIT) instant grammar and Nafis OpenSkydive (MIT) commands;
// rewritten from scratch for Mexerica Skyberga Quick.
/* eslint max-lines: ['error', { max: 470 }] */
import { QUICK_LIMITS } from '../../../../../../packages/skyberga/src/quick.ts'

import {
  ARTICLES,
  BARE_FIND_PHRASES,
  BLOCKED_OUTSIDE_PHRASES,
  BLOCKED_OUTSIDE_WORDS,
  CLEAR_PHRASES,
  COUNTED_THINGS,
  HISTORY_PHRASES,
  LEADING_QUESTION_WORDS,
  FOR_ME,
  OPEN_VERBS,
  PAGE_DOWN_PHRASES,
  PAGE_UP_PHRASES,
  REPEAT_SCROLL_PHRASES,
  SCROLL_A_LITTLE,
  SCROLL_DIRECTION_MAP,
  SCROLL_FILLERS,
  TAB_PHRASES,
  VOLUME_PHRASES,
  ZOOM_PHRASES,
} from './instant-tables.ts'
import { parseLocalVoiceControl } from './voice/control.ts'

import type { VolumeAction } from './volume.ts'
import type { LocalVoiceControlAction } from './voice/control.ts'

export type ScrollDirection = 'up' | 'down' | 'left' | 'right'
export type LabelRoleHint = 'button' | 'tab' | 'menu' | 'link'

export type InstantIntent =
  | {
      kind: 'scroll'
      direction: ScrollDirection
      unit: 'notches' | 'page'
      amount: number
      repeat?: true
    }
  | { kind: 'tab'; action: 'next' | 'prev' | 'new' }
  | { kind: 'zoom'; action: 'in' | 'out' | 'reset' }
  | { kind: 'find'; query?: string }
  | { kind: 'history'; action: 'back' | 'forward' | 'reload' | 'undo' }
  | { kind: 'open_app'; app: string }
  | { kind: 'open_url'; url: string; raw: string }
  | { kind: 'invalid_url'; raw: string }
  | { kind: 'click_label'; query: string; quoted: boolean; roleHint?: LabelRoleHint }
  | { kind: 'volume'; action: VolumeAction }
  | { kind: 'clear' }
  | { kind: 'control'; action: Exclude<LocalVoiceControlAction, 'clear'> }

export type InstantScope = 'always' | 'navigation' | 'act'

/** Owner decision (Option B): light navigation is allowed in Show me when `instantInShow` is on. */
export const INSTANT_NAVIGATION_POLICY = 'allow_navigation_in_show' as const

export function instantScope(intent: InstantIntent): InstantScope {
  if (intent.kind === 'clear' || intent.kind === 'control') return 'always'
  if (
    intent.kind === 'scroll' ||
    intent.kind === 'tab' ||
    intent.kind === 'zoom' ||
    intent.kind === 'find' ||
    (intent.kind === 'history' && intent.action !== 'undo')
  )
    return 'navigation'

  return 'act'
}

const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const SAFE_URL_TOKEN = /^[a-z0-9._~:/?#[\]@&=+%$*-]+$/i
const SCHEME_PREFIX = /^([a-z][a-z0-9+.-]*):/i
const HOST_LABEL = /^[a-z0-9-]+$/i

function stripQuoted(text: string): { outside: string; unclosed: boolean } {
  let out = ''
  let quote: '"' | "'" | null = null

  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      out += ' "" '
    } else out += ch
  }

  return { outside: out, unclosed: quote !== null }
}

function unquote(raw: string): { text: string; quoted: boolean } | null {
  const trimmed = raw.trim()

  if (!trimmed) return null
  const first = trimmed[0]

  if (first === '"' || first === "'") {
    if (trimmed.length < 2 || trimmed.at(-1) !== first) return null
    const inner = trimmed.slice(1, -1).trim()

    if (!inner || inner.includes(first)) return null

    return { text: inner, quoted: true }
  }
  if (trimmed.includes('"') || trimmed.includes("'")) return null

  return { text: trimmed, quoted: false }
}

function isBareDomain(token: string): boolean {
  const slash = token.search(/[/?#]/)
  const hostPort = slash === -1 ? token : token.slice(0, slash)
  const parts = hostPort.split(':')

  if (parts.length > 2) return false
  const host = parts[0] ?? ''

  if (!host) return false
  if (parts.length === 2 && !/^\d{1,5}$/.test(parts[1]!)) return false
  if (host.toLowerCase() === 'localhost') return true
  const labels = host.split('.')

  if (labels.length < 2) return false
  const tld = labels.at(-1)!

  return (
    /^[a-z]{2,24}$/i.test(tld) && labels.every((part) => part.length > 0 && HOST_LABEL.test(part))
  )
}

export function validateInstantUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; error: 'quick_url_invalid' } {
  const token = raw.trim()

  if (!token || /\s/.test(token) || !SAFE_URL_TOKEN.test(token))
    return { ok: false, error: 'quick_url_invalid' }
  const scheme = SCHEME_PREFIX.exec(token)?.[1]?.toLowerCase()
  const isLocalhost = token.toLowerCase().startsWith('localhost:')

  if (scheme && !isLocalhost && scheme !== 'http' && scheme !== 'https')
    return { ok: false, error: 'quick_url_invalid' }
  const candidate = scheme === 'http' || scheme === 'https' ? token : `https://${token}`
  const afterScheme = candidate.slice(candidate.indexOf('://') + 3)
  const authorityEnd = afterScheme.search(/[/?#]/)
  const authority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd)

  if (!authority || authority.includes('@')) return { ok: false, error: 'quick_url_invalid' }
  try {
    const parsed = new URL(candidate)

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      return { ok: false, error: 'quick_url_invalid' }
    if (parsed.username !== '' || parsed.password !== '')
      return { ok: false, error: 'quick_url_invalid' }
    const host = parsed.hostname.toLowerCase()

    if (
      !host ||
      host.startsWith('.') ||
      host.endsWith('.') ||
      host.includes('..') ||
      !/^[a-z0-9.-]+$/.test(host) ||
      (host !== 'localhost' && !host.includes('.'))
    )
      return { ok: false, error: 'quick_url_invalid' }

    return { ok: true, url: parsed.href }
  } catch {
    return { ok: false, error: 'quick_url_invalid' }
  }
}

function looksLikeUrlCandidate(target: string): boolean {
  if (/\s/.test(target)) return false
  if (target.includes('://') || SCHEME_PREFIX.test(target) || target.includes('@')) return true

  return isBareDomain(target)
}

function stripPoliteEdges(trimmed: string): string {
  let out = trimmed

  for (const prefix of ['por favor', 'pfv', 'please']) {
    if (fold(out).startsWith(`${prefix} `) || fold(out).startsWith(`${prefix},`)) {
      out = out.slice(prefix.length).replace(/^[\s,]+/, '')
      break
    }
  }
  while (out.endsWith('.') || out.endsWith('!')) out = out.slice(0, -1).trimEnd()
  for (const suffix of ['por favor', 'pfv', 'please']) {
    const f = fold(out)

    if (f.endsWith(` ${suffix}`) || f.endsWith(`, ${suffix}`) || f.endsWith(`,${suffix}`)) {
      out = out.slice(0, out.length - suffix.length)
      while (out.endsWith(' ') || out.endsWith(',') || out.endsWith('\t')) out = out.slice(0, -1)
      break
    }
  }

  return out.trim()
}

function parseExact(folded: string): InstantIntent | null {
  if (CLEAR_PHRASES.has(folded)) return { kind: 'clear' }
  const control = parseLocalVoiceControl(folded)

  if (control && control !== 'clear') return { kind: 'control', action: control }
  if (Object.hasOwn(TAB_PHRASES, folded)) return { kind: 'tab', action: TAB_PHRASES[folded]! }
  if (Object.hasOwn(ZOOM_PHRASES, folded)) return { kind: 'zoom', action: ZOOM_PHRASES[folded]! }
  if (Object.hasOwn(VOLUME_PHRASES, folded))
    return { kind: 'volume', action: VOLUME_PHRASES[folded]! }
  if (Object.hasOwn(HISTORY_PHRASES, folded))
    return { kind: 'history', action: HISTORY_PHRASES[folded]! }

  return null
}

function parseScroll(folded: string): InstantIntent | null {
  if (REPEAT_SCROLL_PHRASES.has(folded)) {
    return {
      kind: 'scroll',
      direction: 'down',
      unit: 'notches',
      amount: QUICK_LIMITS.defaultScrollNotches,
      repeat: true,
    }
  }
  if (PAGE_DOWN_PHRASES.has(folded))
    return { kind: 'scroll', direction: 'down', unit: 'page', amount: 1 }
  if (PAGE_UP_PHRASES.has(folded))
    return { kind: 'scroll', direction: 'up', unit: 'page', amount: 1 }

  const little = SCROLL_A_LITTLE.find((phrase) => folded.includes(phrase))
  const tokens = (little ? folded.replace(little, '') : folded).split(' ')
  const first = tokens[0]

  if (
    first !== 'rola' &&
    first !== 'rolar' &&
    first !== 'desce' &&
    first !== 'descer' &&
    first !== 'sobe' &&
    first !== 'subir' &&
    first !== 'scroll'
  )
    return null
  let dir: ScrollDirection | undefined = SCROLL_DIRECTION_MAP[first]
  let amount: number = little ? 1 : QUICK_LIMITS.defaultScrollNotches
  let countSeen = false

  for (const tok of tokens.slice(1)) {
    if (SCROLL_FILLERS.has(tok)) continue
    if (Object.hasOwn(SCROLL_DIRECTION_MAP, tok) && !dir) {
      dir = SCROLL_DIRECTION_MAP[tok]
      continue
    }
    if (/^\d{1,3}$/.test(tok) && !countSeen) {
      amount = Number(tok)
      countSeen = true
      continue
    }

    return null
  }
  if (!dir || amount < 1 || amount > QUICK_LIMITS.maxScrollNotches) return null

  return { kind: 'scroll', direction: dir, unit: 'notches', amount }
}

function stripLeadingPrefix(raw: string, prefixes: readonly string[]): string | null {
  const f = fold(raw)

  for (const prefix of prefixes) {
    if (f.startsWith(`${prefix} `)) return raw.slice(prefix.length).trim()
  }

  return null
}

function parseFind(raw: string, folded: string): InstantIntent | null {
  if (BARE_FIND_PHRASES.has(folded)) return { kind: 'find' }
  const captured = stripLeadingPrefix(raw, [
    'busca na pagina por',
    'busca na pagina para',
    'buscar na pagina por',
    'buscar na pagina para',
    'procura na pagina por',
    'procurar na pagina por',
    'achar na pagina por',
    'achar na pagina',
    'busca por',
    'buscar por',
    'busca para',
    'buscar para',
    'procura por',
    'procurar por',
    'achar por',
    'achar',
    'find in page for',
    'search in page for',
    'find in page',
    'search for',
    'find for',
    'find',
  ])

  if (!captured) return null
  const literal = unquote(captured)

  if (!literal || literal.text.length > QUICK_LIMITS.maxFindQueryChars) return null

  return { kind: 'find', query: literal.text }
}

const ROLE_WORDS: Readonly<Record<string, LabelRoleHint>> = Object.freeze({
  botao: 'button',
  button: 'button',
  aba: 'tab',
  tab: 'tab',
  menu: 'menu',
  link: 'link',
})

function parseClickLabel(raw: string): InstantIntent | null {
  const target = stripLeadingPrefix(raw, [
    'clica em',
    'clicar em',
    'clica no',
    'clicar no',
    'clica na',
    'clicar na',
    'aperta em',
    'apertar em',
    'aperta no',
    'apertar no',
    'aperta na',
    'apertar na',
    'seleciona',
    'selecionar',
    'click on',
    'click',
    'press',
    'select',
  ])

  if (!target) return null
  const withoutArticle = stripLeadingPrefix(target, ['the', 'o', 'a']) ?? target
  const words = withoutArticle.split(/\s+/)
  const firstRole = ROLE_WORDS[fold(words[0] ?? '')]
  const lastRole = words.length > 1 ? ROLE_WORDS[fold(words.at(-1) ?? '')] : undefined
  let body: string
  let roleHint: LabelRoleHint | undefined

  if (firstRole && words.length > 1) {
    roleHint = firstRole
    body = withoutArticle.slice(words[0]!.length).trim()
  } else if (lastRole && !withoutArticle.startsWith('"') && !withoutArticle.startsWith("'")) {
    roleHint = lastRole
    body = withoutArticle.slice(0, withoutArticle.length - words.at(-1)!.length).trim()
  } else {
    body = withoutArticle
  }
  const parsed = unquote(body)

  if (!parsed || parsed.text.length > QUICK_LIMITS.ocrMaxTextChars) return null
  if (!parsed.quoted && parsed.text.split(/\s+/).length > 6) return null

  return {
    kind: 'click_label',
    query: parsed.text,
    quoted: parsed.quoted,
    ...(roleHint ? { roleHint } : {}),
  }
}

/** "abre aí o Chrome pra mim": what is said around the name and is not part of it. */
function withoutAround(target: string): string {
  const words = target.trim().split(/\s+/)
  const there = (word?: string) => word !== undefined && fold(word) === 'ai'

  if (there(words[0])) words.shift()
  if (FOR_ME.has(fold(words.slice(-2).join(' ')))) words.splice(-2)
  if (there(words.at(-1))) words.pop()

  return words.join(' ')
}

function parseOpen(raw: string): InstantIntent | null {
  const afterVerb = withoutAround(stripLeadingPrefix(raw, OPEN_VERBS) ?? '')

  if (!afterVerb) return null
  const target = stripLeadingPrefix(afterVerb, ARTICLES) ?? afterVerb
  const unquoted = unquote(target)

  if (!unquoted) return null
  if (looksLikeUrlCandidate(unquoted.text)) {
    const checked = validateInstantUrl(unquoted.text)

    return checked.ok
      ? { kind: 'open_url', url: checked.url, raw: unquoted.text }
      : { kind: 'invalid_url', raw: unquoted.text }
  }
  if (unquoted.text.length > 80 || (!unquoted.quoted && unquoted.text.split(/\s+/).length > 4))
    return null
  if (/[\\/]/.test(unquoted.text)) return null
  // "3 abas", "two windows": an amount of something, not a name.
  if (!unquoted.quoted && COUNTED_THINGS.test(fold(unquoted.text))) return null

  return { kind: 'open_app', app: unquoted.text }
}

/** Parses one closed-grammar instant command (pt-BR or en), or returns null to use normal flow. */
export function parseInstantCommand(input: unknown): InstantIntent | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()

  if (!trimmed || trimmed.length > QUICK_LIMITS.maxInputChars) return null
  if (/[\r\n\0]/.test(trimmed) || (trimmed.includes('<') && trimmed.includes('>'))) return null

  const { outside, unclosed } = stripQuoted(trimmed)

  if (unclosed || outside.includes(';')) return null
  const cleaned = stripPoliteEdges(trimmed)

  if (!cleaned || cleaned.endsWith('?')) return null
  const openAfter = stripLeadingPrefix(cleaned, OPEN_VERBS)

  if (openAfter) {
    const target = stripLeadingPrefix(openAfter, ARTICLES) ?? openAfter

    if (!/\s/.test(target) && looksLikeUrlCandidate(target)) return parseOpen(cleaned)
  }

  const cleanedOutside = stripQuoted(cleaned).outside
  const foldedOutside = fold(cleanedOutside)

  if (cleanedOutside.includes('?') || cleanedOutside.includes(',')) return null
  const outsideWords = foldedOutside.split(' ').filter(Boolean)

  if (LEADING_QUESTION_WORDS.has(outsideWords[0] ?? '')) return null
  if (outsideWords.some((word) => BLOCKED_OUTSIDE_WORDS.has(word))) return null
  if (BLOCKED_OUTSIDE_PHRASES.some((phrase) => foldedOutside.includes(phrase))) return null

  const folded = fold(cleaned)

  return (
    parseExact(folded) ??
    parseScroll(folded) ??
    parseFind(cleaned, folded) ??
    parseClickLabel(cleaned) ??
    parseOpen(cleaned)
  )
}
