import { MAIL_HEADERS, readMailHeaders } from './mail-addresses'
import { MAIL_FIELD_BYTES, OMITTED, mailRecord } from './mail-budget'
import { opaqueId, projectMailMetadata } from './mail-metadata'

import type { MailHeader } from './mail-addresses'
import type { MailBudget } from './mail-budget'
import type { MailField } from './mail-text'

export type MailSlot = (
  value: string,
  write: (clean: string) => void,
  options?: {
    kind?: MailField['kind']
    subject?: boolean
    bounded?: boolean
    label?: string
    linkFor?: number
  },
) => void | number
type MimeContext = {
  budget: MailBudget
  add: MailSlot
  headers: MailHeader[]
  omitEmbedded: () => void
}

const TEXT = /^text\/(plain|html)$/iu
const BASE64URL = /^[a-z\d_-]*={0,2}$/iu
const BASE64 = /^[a-z\d+/]*={0,2}$/iu

export function encodedMail(value: unknown): boolean {
  return typeof value === 'string' && /=\?[^?\s]{1,80}\?[bq]\?/iu.test(value)
}

export function mailMimeType(row: Record<string, unknown>): string {
  const mime = row.mimeType ?? row.mime_type ?? row.contentType ?? row.content_type ?? row.mimetype

  return typeof mime === 'string' ? mime.trim().toLowerCase() : ''
}

export function embeddedMail(row: Record<string, unknown>, mime = mailMimeType(row)): boolean {
  const name = row.filename ?? row.fileName ?? row.file_name ?? row.name

  return (
    /^message\//iu.test(mime) ||
    (typeof name === 'string' && /\.eml\s*$/iu.test(name.normalize('NFKC').replace(/\p{Cf}/gu, '')))
  )
}

function decodeBody(value: string, budget: MailBudget): string | undefined {
  if (budget.text(value, Math.ceil(MAIL_FIELD_BYTES / 3) * 4) === undefined) return OMITTED
  if (!BASE64URL.test(value)) return undefined
  const bytes = Buffer.from(value, 'base64url')
  const canonical = bytes.toString('base64url')
  const padding = '='.repeat((4 - (canonical.length % 4)) % 4)

  if (value !== canonical && value !== canonical + padding) return undefined
  budget.charge(bytes.length)

  if (bytes.length > MAIL_FIELD_BYTES) return OMITTED
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

function declaredEncoding(row: Record<string, unknown>): boolean {
  const headers = Array.isArray(row.headers) ? (row.headers as unknown[]) : []
  const charset = /;\s*charset\s*=\s*["']?([^;"'\s]+)/iu

  return headers.every((header) => {
    if (!mailRecord(header) || typeof header.name !== 'string' || typeof header.value !== 'string')
      return true
    const name = header.name.toLowerCase()

    if (name === 'content-transfer-encoding')
      return /^(?:base64|7bit|8bit|binary)$/iu.test(header.value.trim())
    if (name !== 'content-type') return true
    const encoding = charset.exec(header.value)?.[1]

    return !encoding || /^(?:utf-8|us-ascii)$/iu.test(encoding)
  })
}

function projectBody(
  raw: unknown,
  context: MimeContext,
  isText: boolean,
  html: boolean,
  changeType: () => void,
) {
  if (!mailRecord(raw)) return
  const { budget, add } = context
  const value: Record<string, unknown> = {}
  const attachment = raw.attachmentId ?? raw.attachment_id

  if (opaqueId(attachment))
    value[raw.attachmentId === undefined ? 'attachment_id' : 'attachmentId'] = attachment
  if (typeof raw.size === 'number' && Number.isSafeInteger(raw.size) && raw.size >= 0)
    value.size = raw.size
  if (!isText || attachment || typeof raw.data !== 'string') return value
  const decoded = decodeBody(raw.data, budget)

  if (decoded !== undefined) {
    const padded = raw.data.endsWith('=')

    add(
      decoded,
      (clean) => {
        value.data = Buffer.from(clean)
          .toString(padded ? 'base64' : 'base64url')
          .replaceAll('+', '-')
          .replaceAll('/', '_')
        value.size = Buffer.byteLength(clean)
        if (html) changeType()
      },
      { kind: html ? 'html' : 'text', bounded: true },
    )
  }

  return value
}

export function projectMime(
  row: Record<string, unknown>,
  context: MimeContext,
  depth: number,
): Record<string, unknown> {
  const { budget, add, headers } = context
  const value: Record<string, unknown> = {}
  const mime = mailMimeType(row)
  const html = mime === 'text/html'
  const encapsulated = embeddedMail(row, mime)

  if (encapsulated) context.omitEmbedded()
  const changeType = () => {
    for (const key of ['mimeType', 'mime_type']) {
      if (Object.hasOwn(row, key)) value[key] = 'text/plain'
    }
  }

  for (const key in row) {
    if (!Object.hasOwn(row, key)) continue
    budget.visit(depth + 1)
    const raw = row[key]

    if (MAIL_HEADERS.has(key)) value[key] = readMailHeaders(raw, budget, depth + 1, add, headers)
    else if (
      ['filename', 'fileName', 'file_name', 'name'].includes(key) &&
      typeof raw === 'string'
    ) {
      add(raw, (clean) => {
        value[key] = clean
      })
    } else if (key === 'body' && !encapsulated) {
      value.body = projectBody(
        raw,
        context,
        TEXT.test(mime) && declaredEncoding(row),
        html,
        changeType,
      )
    } else if (key === 'parts' && Array.isArray(raw) && !encapsulated) {
      value.parts = raw.map((part: unknown) => {
        budget.visit(depth + 2)

        return mailRecord(part) ? projectMime(part, context, depth + 2) : null
      })
    } else {
      const good = projectMailMetadata(key, raw, 'gmail', budget, depth + 1)

      if (good !== undefined) value[key] = good
    }
  }

  return value
}

/** The dedicated download contract is limited to explicitly typed, non-message binary. */
export function binaryMailAttachment(
  row: Record<string, unknown>,
  budget: MailBudget,
): Record<string, unknown> {
  const mime = mailMimeType(row)

  if (
    embeddedMail(row, mime) ||
    !/^(?:application\/(?:pdf|zip|octet-stream)|image\/[a-z\d.+-]+|audio\/[a-z\d.+-]+|video\/[a-z\d.+-]+)$/iu.test(
      mime,
    )
  ) {
    return {}
  }
  const result: Record<string, unknown> = {}

  for (const key of ['contentBytes', 'content_bytes', 'data']) {
    const item = row[key]

    if (typeof item !== 'string') continue
    if (budget.text(item) === undefined) continue
    const url = key === 'data'

    if (!(url ? BASE64URL : BASE64).test(item)) continue
    const raw = Buffer.from(item, url ? 'base64url' : 'base64')
    const encoded = raw.toString(url ? 'base64url' : 'base64')

    if (item === encoded || item === encoded.replace(/={1,2}$/u, '')) result[key] = item
  }

  return result
}
