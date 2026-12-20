import {
  MAIL_ADDRESSES,
  MAIL_HEADERS,
  projectAddress,
  readMailHeaders,
  renderAddresses,
} from './mail-addresses'
import { MAIL_FIELD_BYTES, MAIL_NODES, OMITTED, mailRecord } from './mail-budget'
import { looksLikeMailHtml } from './mail-html'
import {
  attachment,
  messageText,
  nestedBody,
  projectLinks,
  textField,
  ATTACHMENTS,
  NESTED_BODY,
  SUBJECTS,
  URL_FIELDS,
} from './mail-message'
import { projectMailMetadata } from './mail-metadata'
import { binaryMailAttachment, embeddedMail, mailMimeType, projectMime } from './mail-mime'
import { MAIL_CONTAINERS, downloadsAttachment, readsMail } from './mail-source'
import { projectMailText } from './mail-text'

import type { MailBudget } from './mail-budget'
import type { Message } from './mail-message'
import type { MailSource } from './mail-source'
import type { MailField } from './mail-text'

type Output = Record<string, unknown>
const AUTOMATION_HEADERS = new Set(['auto-submitted', 'list-id', 'list-unsubscribe', 'precedence'])

const opaqueText = (value: string) => /^[\w/.+=-]{24,}$/u.test(value.trim())
const opaqueRfc822 = (value: string) =>
  /^(?:return-path|mime-version|content-transfer-encoding):[^\n]*\r?\n/iu.test(value)

function projectFile(row: Output, context: Message, depth: number): Output {
  const { budget } = context
  const out = attachment(row, context, budget, depth) as Output

  if (embeddedMail(row)) return out
  Object.assign(out, binaryMailAttachment(row, budget))
  if (typeof row.s3url === 'string')
    context.add(
      row.s3url,
      (clean) => {
        out.s3url = clean
      },
      { kind: 'url' },
    )

  return out
}

function projectAddressMember(
  out: Output,
  key: string,
  raw: unknown,
  context: Message,
  depth: number,
): void {
  const { budget } = context

  if (typeof raw === 'string') {
    if (budget.text(raw, 8192) === undefined) return
    if (key === 'from' || key === 'sender') context.headers.push({ name: 'from', value: raw })
    renderAddresses(raw, context.add, (clean) => {
      out[key] = clean
    })
  } else {
    const sender = key === 'from' || key === 'sender'

    out[key] = projectAddress(
      raw,
      context.add,
      budget,
      depth,
      sender
        ? (address) => {
            context.headers.push({ name: 'from', value: address })
          }
        : undefined,
    )
  }
}

function projectContent(
  out: Output,
  key: string,
  raw: unknown,
  state: {
    context: Message
    toolkit: string
    depth: number
    kind?: MailField['kind']
  },
): void {
  const { context, toolkit, depth, kind } = state
  const { budget } = context

  if (key === 'payload' && mailRecord(raw)) out[key] = projectMime(raw, context, depth)
  else if (NESTED_BODY.has(key) && mailRecord(raw))
    out[key] = nestedBody(raw, depth, context, budget)
  else if (MAIL_HEADERS.has(key))
    out[key] = readMailHeaders(raw, budget, depth, context.add, context.headers)
  else if (MAIL_ADDRESSES.has(key)) projectAddressMember(out, key, raw, context, depth)
  else if (ATTACHMENTS.has(key)) out[key] = attachment(raw, context, budget, depth)
  else if (URL_FIELDS.has(key) && Array.isArray(raw))
    out[key] = projectLinks(raw, context, budget, depth)
  else if (typeof raw === 'string' && kind && !opaqueRfc822(raw)) {
    context.add(
      raw,
      (clean) => {
        out[key] = clean
      },
      { kind, subject: SUBJECTS.has(key) },
    )
  } else if (AUTOMATION_HEADERS.has(key.toLowerCase()) && typeof raw === 'string') {
    const value = budget.text(raw, 8192)

    if (value !== undefined) context.headers.push({ name: key, value })
  } else context.metadata(out, key, projectMailMetadata(key, raw, toolkit, budget, depth))
}

export function projectMailData(source: MailSource, data: unknown, budget: MailBudget) {
  const read = readsMail(source.action)
  const download = downloadsAttachment(source.action)
  let embedded = false
  const omitEmbedded = () => {
    embedded = true
  }

  function walk(raw: unknown, depth: number, decoded: boolean): unknown {
    budget.visit(depth)
    if (Array.isArray(raw)) {
      if (raw.length > MAIL_NODES) throw new Error(OMITTED)

      return raw.map((item: unknown) => walk(item, depth + 1, decoded))
    }
    if (typeof raw === 'string') {
      const value = budget.text(raw)

      if (value === undefined) return OMITTED
      if (/^\s*[[{]/u.test(value)) {
        if (decoded) return null
        let parsed: unknown

        try {
          parsed = JSON.parse(value)
        } catch {
          return null
        }

        const clean = JSON.stringify(walk(parsed, depth + 1, true))

        return Buffer.byteLength(clean) <= MAIL_FIELD_BYTES ? clean : JSON.stringify(OMITTED)
      }

      if (!read || opaqueText(value) || opaqueRfc822(value)) return null

      return projectMailText(
        [{ value, kind: looksLikeMailHtml(value) ? 'html' : 'text' }],
        new Set(),
        '',
        [],
        budget,
      ).values[0]
    }

    return mailRecord(raw) ? object(raw, depth, decoded) : null
  }

  function object(row: Output, depth: number, decoded: boolean, shared?: Message): Output {
    const context = shared ?? messageText(budget, omitEmbedded)
    const mime = mailMimeType(row)
    const rootMime = mime && ('parts' in row || (mailRecord(row.body) && 'data' in row.body))
    const encapsulated = embeddedMail(row, mime)

    if (encapsulated) omitEmbedded()
    const out: Output = rootMime ? projectMime(row, context, depth) : {}

    if (!rootMime) {
      const binary =
        download && !('subject' in row || 'body' in row || 'payload' in row || 'snippet' in row)
          ? binaryMailAttachment(row, budget)
          : {}

      for (const key in row) {
        if (Object.hasOwn(row, key)) {
          projectMember(out, key, row[key], {
            depth: depth + 1,
            context,
            binary,
            decoded,
            encapsulated,
            hit: source.action === 'OUTLOOK_SEARCH_MESSAGES' && typeof row.hitId === 'string',
          })
        }
      }
    }
    if (!shared) context.finish()

    return out
  }

  function projectMember(
    out: Output,
    key: string,
    raw: unknown,
    state: {
      depth: number
      context: Message
      binary: Output
      decoded: boolean
      encapsulated: boolean
      hit: boolean
    },
  ): void {
    const { depth, context, binary, decoded, encapsulated } = state
    const kind = typeof raw === 'string' ? textField(key, raw) : undefined
    const plainMessage =
      (key === 'message' || key === 'data') &&
      typeof raw === 'string' &&
      read &&
      !/^\s*[[{]/u.test(raw) &&
      !opaqueText(raw)

    if (
      encapsulated &&
      (key === 'data' ||
        key === 'message' ||
        key === 'payload' ||
        NESTED_BODY.has(key) ||
        kind === 'url')
    )
      return
    if (MAIL_CONTAINERS.has(key) && !Object.hasOwn(binary, key) && !plainMessage) {
      out[key] = walk(raw, depth, decoded)

      return
    }
    budget.visit(depth)
    if (key === 'preview' && mailRecord(raw)) {
      out[key] = object(raw, depth, decoded, context)

      return
    }
    if (key === 'resource' && state.hit && mailRecord(raw)) {
      out[key] = object(raw, depth, decoded, context)

      return
    }
    if (key === 'file' && download && mailRecord(raw)) {
      out[key] = projectFile(raw, context, depth)

      return
    }
    if (Object.hasOwn(binary, key)) out[key] = binary[key]
    else
      projectContent(out, key, raw, {
        context,
        toolkit: source.toolkit,
        depth,
        kind: plainMessage ? (looksLikeMailHtml(raw) ? 'html' : 'text') : kind,
      })
  }

  const projected = walk(data, 0, false)

  return { data: projected, embedded }
}
