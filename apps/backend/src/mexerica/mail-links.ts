import { normalizeMailText } from './mail-auth'
import { LINK_PROTECTED } from './mail-budget'
import { decodeMailEntities } from './mail-html'
import {
  internalMailHost,
  isPrivateKey,
  mailAuthPath,
  mailTokenShape,
  opaqueMailDestination,
  opaqueMailSegment,
  privateMailLabel,
  privateMailPath,
  redirectMailKey,
  shortMailAccessLabel,
} from './mail-link-auth'

import type { MailBudget } from './mail-budget'

type MailLink = { url: string; requiresAccessContext?: boolean }
export type MailSegment = string | MailLink
const MAX_URL = 4096
const MAX_URLS = 256
const BLOCKED = { url: LINK_PROTECTED }
const TRACKING = /^(?:utm_[\s\S]*|gclid|fbclid|msclkid|mc_cid|mc_eid)$/iu
const REDIRECT_PATH = /(?:^|\/)(?:redirect(?:or)?|out|click|url|go|r)(?:\/|$)/iu
const FILE_SHARE =
  /(?:^|\/)(?:private|share|sharing|download|invite|invitation|grant-access)(?:\/|$)/iu
const UNSAFE_URL = /[\p{White_Space}\p{Cf}\p{Cc}\\<>"`]|&(?:#|[a-z][a-z\d]*;)/iu

function decode(component: string): string | undefined {
  let value = component

  for (let i = 0; i < 2 && /%[\da-f]{2}/iu.test(value); i++) {
    try {
      value = decodeURIComponent(value)
    } catch {
      return undefined
    }
  }

  return /%[\da-f]{2}/iu.test(value) ? undefined : value
}

function privateDestination(path: string, authRoute: boolean): boolean {
  return (
    privateMailPath(path) ||
    path.split('/').some((part) => {
      const decoded = decode(part)

      return (
        decoded === undefined ||
        mailTokenShape(decoded) ||
        (authRoute && opaqueMailSegment(decoded))
      )
    })
  )
}

function resolveRedirect(value: string, origin: string, depth: number): boolean {
  if (depth >= 2) return false
  let absolute = value

  if (value.startsWith('//')) absolute = `https:${value}`
  else if (value.startsWith('/')) absolute = origin + value
  const resolved = classify(absolute, depth + 1)

  return (
    resolved !== undefined && (resolved.origin === origin || !internalMailHost(resolved.hostname))
  )
}

function privateParameter(key: string, value: string, path: string): boolean {
  return (
    isPrivateKey(key) ||
    mailTokenShape(key) ||
    mailTokenShape(value) ||
    privateMailPath(value) ||
    (mailAuthPath(path) && opaqueMailSegment(value)) ||
    (/^(?:code|state)$/iu.test(key) && (mailAuthPath(path) || FILE_SHARE.test(path)))
  )
}

function privateParams(
  query: string,
  path: string,
  origin: string,
  depth: number,
  redirect = false,
): boolean {
  let destination = false

  for (const pair of query.split(/[&;]/u)) {
    const i = pair.indexOf('=')

    const key = decode(i < 0 ? pair : pair.slice(0, i))?.normalize('NFKC')
    const value = i < 0 ? '' : decode(pair.slice(i + 1))

    if (key === undefined || value === undefined || /[\p{Cc}\p{Cf}]/u.test(key + value)) return true
    if (privateParameter(key, value, path)) return true
    if (!redirectMailKey(key) && !/^https?:\/\//iu.test(value)) continue
    if (!resolveRedirect(value, origin, depth)) return true
    destination = true
  }

  return redirect && REDIRECT_PATH.test(path) && !destination
}

function privateFragment(fragment: string, path: string, origin: string, depth: number): boolean {
  const authRoute = mailAuthPath(path)
  const question = fragment.indexOf('?')
  const route = question < 0 ? fragment : fragment.slice(0, question)
  const params = question < 0 ? fragment : fragment.slice(question + 1)
  const fragmentAuth = authRoute || mailAuthPath(route)
  const parameterPath = question < 0 || authRoute ? path : route || path

  return (
    privateDestination(route, fragmentAuth) ||
    mailTokenShape(fragment) ||
    privateParams(params, parameterPath, origin, depth)
  )
}

function classify(value: string, depth: number): URL | undefined {
  if (value.length > MAX_URL || UNSAFE_URL.test(value) || !/^https?:\/\/[^/?#]/iu.test(value))
    return undefined
  const url = URL.parse(value)

  if (!url?.hostname || url.username || url.password || /^https?:\/\/[^/?#]*@/iu.test(value))
    return undefined
  const path = decode(url.pathname)
  const fragment = decode(url.hash.slice(1))

  if (path === undefined || fragment === undefined) return undefined
  const authRoute = mailAuthPath(path)

  if (privateDestination(url.pathname, authRoute) || privateMailPath(path)) return undefined
  if (privateParams(url.search.slice(1), path, url.origin, depth, true)) return undefined

  if (privateFragment(fragment, path, url.origin, depth)) return undefined

  return url
}

/** Filters the original query pairs to preserve escaping, order and functional duplicates. */
function withoutTracking(value: string): string {
  const hash = value.indexOf('#')
  const fragment = hash < 0 ? '' : value.slice(hash)
  const base = hash < 0 ? value : value.slice(0, hash)
  const query = base.indexOf('?')

  if (query < 0) return value
  const pairs = base.slice(query + 1).split('&')
  const kept = pairs.filter((pair) => {
    const key = pair.split('=', 1)[0] ?? ''

    return !TRACKING.test(decode(key) ?? key)
  })

  if (kept.length === pairs.length) return value
  const queryString = kept.some(Boolean) ? `?${kept.join('&')}` : ''

  return base.slice(0, query) + queryString + fragment
}

function punctuation(value: string): [url: string, suffix: string] {
  let opens = 0
  let closes = 0

  for (const character of value) {
    if (character === '(') opens++
    if (character === ')') closes++
  }

  let end = value.length

  while (end > 0) {
    const last = value[end - 1] ?? ''

    if (last === ')' && closes > opens) closes--
    else if (!/[.,;!\]}]/u.test(last)) break
    end--
  }

  return [value.slice(0, end), value.slice(end)]
}

function linkEnd(text: string, start: number, markdown: boolean): number {
  let end = start
  let parens = 0

  while (end < text.length) {
    const character = text[end] ?? ''

    if (/[\s<>"`]/u.test(character) || (markdown && character === ')' && parens === 0)) break
    if (character === '(') parens++
    if (character === ')') parens--
    end++
  }

  return end
}

/** A single counter covers plain URLs, Markdown destinations, hrefs and URL fields. */
export function mailLinks(budget: MailBudget) {
  let count = 0

  const link = (value: string, label = '', forced = false): MailLink => {
    if (++count > MAX_URLS || forced || privateMailLabel(label)) return BLOCKED

    const parsed = classify(value, 0)

    return parsed
      ? {
          url: withoutTracking(value),
          requiresAccessContext:
            shortMailAccessLabel(label) &&
            opaqueMailDestination(decode(parsed.pathname + parsed.hash) ?? '', parsed.searchParams),
        }
      : BLOCKED
  }

  function split(value: string, forced = false, htmlDecoded = false): MailSegment[] {
    const text = normalizeMailText(value)
    const out: MailSegment[] = []
    let copied = 0
    const starts =
      /\[([^[\]\n]{0,256})\]\(|(?<![\p{L}\p{N}_])(?:[a-z][a-z\d+.-]{1,16}:\/\/|www\.|(?:mailto|javascript|data):)/giu

    for (const match of text.matchAll(starts)) {
      const start = match.index

      if (start < copied) continue
      if (text.startsWith(LINK_PROTECTED, start + match[0].length)) continue
      const markdownLabel = match[1]
      const urlStart = markdownLabel === undefined ? start : start + match[0].length
      const end = linkEnd(text, urlStart, markdownLabel !== undefined)
      const [url, suffix] =
        markdownLabel === undefined
          ? punctuation(text.slice(urlStart, end))
          : [text.slice(urlStart, end), '']
      const cleaned = link(htmlDecoded ? url : decodeMailEntities(url), markdownLabel, forced)

      out.push(text.slice(copied, start))
      if (markdownLabel !== undefined) {
        out.push(
          '[',
          ...split(markdownLabel, forced || cleaned.url === LINK_PROTECTED, htmlDecoded),
          '](',
        )
      }
      out.push(cleaned, suffix)
      copied = end
    }

    out.push(text.slice(copied))

    return out
  }

  return {
    url: (value: string, label?: string) => [link(decodeMailEntities(value.trim()), label)],
    text: split,
    html(
      text: string,
      anchors: readonly { start: number; end: number; href: string }[],
    ): MailSegment[] {
      const segments: MailSegment[] = []
      let copied = 0

      for (const { start, end, href } of anchors) {
        if (start < copied) continue
        const label = decodeMailEntities(text.slice(start, end))
        const destination = link(href, label)
        const visible = split(label, destination.url === LINK_PROTECTED, true)
        const repeatsDestination = visible.some(
          (part) => typeof part !== 'string' && part.url === destination.url,
        )

        budget.visit(0)
        segments.push(
          ...split(decodeMailEntities(text.slice(copied, start)), false, true),
          ...visible,
        )
        if (!repeatsDestination) segments.push(label.trim() ? ' ' : '', destination)
        copied = end
      }
      segments.push(...split(decodeMailEntities(text.slice(copied)), false, true))

      return segments
    },
  }
}

export function mailUrlMatchesCode(url: string, containsCode: (value: string) => boolean): boolean {
  if (url === LINK_PROTECTED) return false
  const decoded = decode(url)

  return containsCode(url) || (decoded !== undefined && decoded !== url && containsCode(decoded))
}
