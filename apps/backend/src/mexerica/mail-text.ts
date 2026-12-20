import { automatedMail, mailAuthentication, normalizeMailText } from './mail-auth'
import { LINK_PROTECTED, MAIL_FIELD_BYTES, OMITTED } from './mail-budget'
import { mailHtml } from './mail-html'
import { privateMailLabel } from './mail-link-auth'
import { mailLinks, mailUrlMatchesCode } from './mail-links'
import { classifyMailUrl } from './mail-url-policy'

import type { MailBudget } from './mail-budget'
import type { MailSegment } from './mail-links'

export type MailInput = {
  readonly sender?: string
  readonly headers?: readonly { name: string; value: string }[]
  readonly subject?: string
  readonly fields: readonly MailInputField[]
}

type MailInputField = {
  kind: 'text' | 'html' | 'preview' | 'url'
  value: string
}

export type MailField = MailInputField & { label?: string; linkFor?: number }

export type MailProjection = {
  readonly automated: boolean
  readonly subject: string
  readonly values: readonly string[]
}

type Header = NonNullable<MailInput['headers']>[number]

function prepare(
  field: MailField,
  links: ReturnType<typeof mailLinks>,
  budget: MailBudget,
  forced: boolean,
): MailSegment[] {
  const { kind, value } = field

  if (kind === 'url') return links.url(value, field.label)
  if (kind !== 'html') return links.text(value, forced)

  let html: ReturnType<typeof mailHtml>

  try {
    html = mailHtml(value)
  } catch {
    return [OMITTED]
  }

  if (!html) return [OMITTED]
  budget.visit(0, html.nodes)
  const segments = links.html(html.text, html.anchors)
  const bytes = segments.reduce(
    (total, segment) =>
      total + Buffer.byteLength(typeof segment === 'string' ? segment : segment.url),
    0,
  )

  budget.charge(bytes)

  return bytes <= MAIL_FIELD_BYTES ? segments : [OMITTED]
}

function normalize(segments: MailSegment[], html: boolean): MailSegment[] {
  const normalized: MailSegment[] = []
  let pending: string[] = []

  const flush = () => {
    if (!pending.length) return
    const text = normalizeMailText(pending.join(''))

    normalized.push(
      html ? text.replace(/[ \n]+/gu, (gap) => (gap.includes('\n') ? '\n' : gap)) : text,
    )
    pending = []
  }

  for (const segment of segments) {
    if (typeof segment === 'string') pending.push(segment)
    else {
      flush()
      normalized.push(segment)
    }
  }
  flush()

  return normalized
}

export function projectMailText(
  fields: readonly MailField[],
  subjects: ReadonlySet<number>,
  sender: string,
  headers: readonly Header[],
  budget: MailBudget,
) {
  const links = mailLinks(budget)
  const groups: MailSegment[][] = []

  for (const field of fields) {
    const paired = field.linkFor === undefined ? undefined : groups[field.linkFor]?.[0]
    const force = typeof paired === 'object' && paired.url === LINK_PROTECTED

    groups.push(normalize(prepare(field, links, budget, force), field.kind === 'html'))
  }
  const contextLost = groups.some(
    (group, index) =>
      (fields[index]?.kind === 'html' || subjects.has(index)) &&
      group.length === 1 &&
      group[0] === OMITTED,
  )

  if (contextLost)
    return { automated: false, values: fields.map(() => OMITTED), containsCode: () => false }
  const text = groups.map((group) =>
    group.filter((part): part is string => typeof part === 'string'),
  )
  const parts = text.flat()
  const automated = automatedMail(sender, headers, parts)
  const auth = mailAuthentication(
    parts,
    [...subjects].flatMap((index) => text[index] ?? []),
    automated,
    new Set(text.flatMap((group, index) => (fields[index]?.kind === 'html' ? group : []))),
  )
  const privateLinks = new Set<string>()

  const destinations = groups.flat().filter((part) => typeof part !== 'string')

  if (destinations.length > 0 && (auth.messageAuth || parts.some(privateMailLabel))) {
    for (const part of destinations) {
      if (part.url === LINK_PROTECTED || privateLinks.has(part.url)) continue
      if (part.requiresAccessContext || !classifyMailUrl(part.original ?? part.url, true))
        privateLinks.add(part.url)
    }
  }
  const values = groups.map((group, index) => {
    const cleaned = group
      .map((part) => {
        if (typeof part === 'string') return auth.redact(part)

        if (privateLinks.has(part.url)) return LINK_PROTECTED

        return mailUrlMatchesCode(part.url, (value) => auth.contains(value))
          ? LINK_PROTECTED
          : part.url
      })
      .join('')
    const value = fields[index]?.kind === 'html' ? cleaned.trim() : cleaned

    return Buffer.byteLength(value) <= MAIL_FIELD_BYTES ? value : OMITTED
  })

  return { automated, values, containsCode: (value: string) => auth.contains(value) }
}
