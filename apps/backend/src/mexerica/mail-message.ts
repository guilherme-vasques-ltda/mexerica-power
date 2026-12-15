import { MAIL_FIELD_BYTES, OMITTED, mailRecord } from './mail-budget'
import { looksLikeMailHtml } from './mail-html'
import { projectMailMetadata } from './mail-metadata'
import { embeddedMail, encodedMail } from './mail-mime'
import { projectMailText } from './mail-text'

import type { MailHeader } from './mail-addresses'
import type { MailBudget } from './mail-budget'
import type { MailSlot } from './mail-mime'
import type { MailField } from './mail-text'

const TEXT = new Set([
  'text',
  'summary',
  'textPlain',
  'text_plain',
  'plainText',
  'plain_text',
  'bodyText',
  'body_text',
  'messageText',
  'message_text',
  'body',
  'messageBody',
  'message_body',
  'subject',
  'displayName',
  'display_name',
  'senderName',
  'sender_name',
  'fromName',
  'from_name',
  'name',
  'filename',
  'fileName',
  'file_name',
  'textContent',
  'text_content',
  'bodyPlain',
  'body_plain',
  'plain',
  'textBody',
  'text_body',
])
const HTML = new Set([
  'html',
  'bodyHtml',
  'body_html',
  'htmlBody',
  'html_body',
  'htmlContent',
  'html_content',
  'textHtml',
  'text_html',
])
const PREVIEW = new Set(['bodyPreview', 'body_preview', 'snippet', 'preview'])

export const URL_FIELDS = new Set([
  'url',
  'href',
  'webLink',
  'web_link',
  'display_url',
  'displayUrl',
  'link',
  'links',
  'urls',
])
export const NESTED_BODY = new Set(['body', 'uniqueBody', 'unique_body'])
export const SUBJECTS = new Set([
  'subject',
  'emailSubject',
  'email_subject',
  'messageSubject',
  'message_subject',
])
export const ATTACHMENTS = new Set([
  'attachments',
  'attachment',
  'attachmentList',
  'attachment_list',
  'files',
])

export function textField(key: string, raw: string): MailField['kind'] | undefined {
  if (URL_FIELDS.has(key)) return 'url'
  if (HTML.has(key)) return 'html'
  if (PREVIEW.has(key)) return looksLikeMailHtml(raw) ? 'html' : 'preview'
  if (TEXT.has(key) || SUBJECTS.has(key) || NESTED_BODY.has(key))
    return looksLikeMailHtml(raw) ? 'html' : 'text'

  return undefined
}

export function messageText(budget: MailBudget, omitEmbedded: () => void) {
  const fields: MailField[] = []
  const literalFields: (() => void)[] = []
  let containsCode = (_value: string) => false
  const writes: ((clean: string) => void)[] = []
  const subjects = new Set<number>()
  const headers: MailHeader[] = []
  let lostContext = false

  const add: MailSlot = (value, write, options = {}) => {
    budget.visit(0)
    const kind = options.kind ?? 'text'
    const original = options.bounded ? value : budget.text(value)
    const missingSubject = options.subject && (encodedMail(value) || value === OMITTED)

    if (kind !== 'url' && (original === undefined || missingSubject || value === OMITTED))
      lostContext = true
    if (options.subject) subjects.add(fields.length)
    fields.push({
      kind,
      value: missingSubject ? OMITTED : (original ?? OMITTED),
      label: options.label,
      linkFor: options.linkFor,
    })
    writes.push(write)

    return fields.length - 1
  }

  return {
    add,
    budget,
    headers,
    omitEmbedded,
    metadata(out: Output, key: string, value: unknown) {
      if (value === undefined) return
      out[key] = value
      if (typeof value === 'string')
        literalFields.push(() => {
          if (containsCode(value)) delete out[key]
        })
      else if (Array.isArray(value))
        literalFields.push(() => {
          out[key] = value.filter(
            (item: unknown) => typeof item !== 'string' || !containsCode(item),
          )
        })
    },
    finish() {
      const from = headers
        .filter((item) => item.name === 'from')
        .map((item) => item.value)
        .join(' ')
      const projected = lostContext
        ? undefined
        : projectMailText(fields, subjects, from, headers, budget)
      const values = projected?.values ?? fields.map(() => OMITTED)

      if (projected) containsCode = projected.containsCode
      for (const finalize of literalFields) finalize()

      for (let i = 0; i < writes.length; i++) writes[i]!(values[i]!)
    },
  }
}

export type Message = ReturnType<typeof messageText>
type Output = Record<string, unknown>

export function nestedBody(
  value: Output,
  at: number,
  context: Message,
  budget: MailBudget,
): Output {
  const out: Output = {}
  const content = value.content

  if (typeof content !== 'string') return out
  budget.visit(at + 1)
  const type = value.contentType ?? value.content_type
  const html =
    (typeof type === 'string' && type.toLowerCase() === 'html') || looksLikeMailHtml(content)

  context.add(
    content,
    (clean) => {
      out.content = clean
      if (typeof type === 'string')
        out[value.contentType === undefined ? 'content_type' : 'contentType'] = 'text'
    },
    { kind: html ? 'html' : 'text' },
  )

  return out
}

export function projectLinks(
  raw: unknown,
  context: Message,
  budget: MailBudget,
  depth: number,
): unknown {
  if (!Array.isArray(raw)) return undefined
  const links: unknown[] = []

  for (const item of raw) {
    budget.visit(depth + 1)
    if (typeof item === 'string') {
      const index = links.push('') - 1

      context.add(
        item,
        (clean) => {
          links[index] = clean
        },
        { kind: 'url' },
      )
    } else if (mailRecord(item)) {
      const target = item.url ?? item.href
      const label = item.label ?? item.text

      if (typeof target !== 'string') continue
      const out: Output = {}

      const title = typeof label === 'string' && label.length <= 8192 ? label : undefined
      const ukey = item.url === undefined ? 'href' : 'url'
      const lkey = item.label === undefined ? 'text' : 'label'
      const index = context.add(
        target,
        (clean) => {
          out[ukey] = clean
        },
        { kind: 'url', label: title },
      )

      if (title !== undefined && typeof index === 'number') {
        context.add(
          title,
          (clean) => {
            out[lkey] = clean
          },
          { linkFor: index },
        )
      }
      links.push(out)
    }
  }

  return links
}

export function attachment(
  raw: unknown,
  context: Message,
  budget: MailBudget,
  depth: number,
): unknown {
  if (Array.isArray(raw))
    return raw.map((part: unknown) => {
      budget.visit(depth + 1)

      return attachment(part, context, budget, depth + 1)
    })
  if (!mailRecord(raw)) return null
  const out: Output = {}

  if (embeddedMail(raw)) context.omitEmbedded()

  for (const key in raw) {
    if (!Object.hasOwn(raw, key)) continue
    budget.visit(depth + 1)
    const value = raw[key]

    if (['name', 'filename', 'fileName', 'file_name'].includes(key) && typeof value === 'string') {
      context.add(value, (clean) => {
        out[key] = clean
      })
    } else {
      const safe = projectMailMetadata(key, value, '', budget, depth + 1)

      context.metadata(out, key, safe)
    }
  }

  return out
}
