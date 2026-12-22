// What the app sees of a message: its opaque id, its people, its parts. Everything in a message is untrusted.
import { LIMITS } from './contract'
import { mailErrors } from './errors'

import type { AccountRow } from './accounts'
import type { MailAttachment, MailPerson, MessageSummary } from './contract'
import type {
  FetchMessageObject,
  MessageAddressObject,
  MessageStructureObject,
  SearchObject,
} from 'imapflow'

export type NewFile = { name: string; type: string; bytes: Buffer }
export type ForwardedFiles = { files: NewFile[]; leftOut: string[] }
export type Place = { folder: string; validity: string; uid: number }

/** Names one message for good: a mailbox rebuilt by its server gets another `validity`. */
export const messageId = ({ folder, validity, uid }: Place) =>
  Buffer.from(JSON.stringify([folder, validity, uid])).toString('base64url')

export function placeOf(id: string): Place {
  let value: unknown

  try {
    value = JSON.parse(Buffer.from(id, 'base64url').toString('utf8'))
  } catch {
    throw mailErrors.notFound()
  }
  const [folder, validity, uid] = Array.isArray(value) ? (value as unknown[]) : []

  if (typeof folder !== 'string' || !folder || typeof validity !== 'string') {
    throw mailErrors.notFound()
  }
  if (!Number.isSafeInteger(uid) || (uid as number) < 1) throw mailErrors.notFound()

  return { folder, validity, uid: uid as number }
}

export const clean = (value: string | undefined, max: number) =>
  // eslint-disable-next-line no-control-regex -- header text is not trusted
  (value ?? '').replace(/[\u0000-\u001f\u007f]+/gu, ' ').slice(0, max)
/** One more than a message may be sent to, so answering everyone never leaves somebody out unsaid. */
export const people = (list: MessageAddressObject[] | undefined): MailPerson[] =>
  (list ?? [])
    .slice(0, LIMITS.recipients + 1)
    .map(({ name, address }) => ({ name: clean(name, 200), address: clean(address, 254) }))

/** The type is written into the message that is sent, so only a plain one is kept. */
export const safeType = (type: string) =>
  /^[a-z0-9]+\/[a-z0-9.+-]{1,100}$/u.test(type) ? type : 'application/octet-stream'

export const partsOf = (node: MessageStructureObject | undefined): MessageStructureObject[] =>
  !node
    ? []
    : // An attached message is one file, not more parts of this one.
      node.childNodes && node.type !== 'message/rfc822'
      ? node.childNodes.flatMap(partsOf)
      : [node]
const nameOf = (part: MessageStructureObject) =>
  part.dispositionParameters?.filename ?? part.parameters?.name

export const isText = (part: MessageStructureObject, type: string) =>
  part.type === type && part.disposition !== 'attachment' && !nameOf(part)
export const isFile = (part: MessageStructureObject) =>
  part.disposition === 'attachment' ||
  (!part.id && !!nameOf(part)) ||
  part.type === 'message/rfc822' ||
  (!part.id && !part.type.startsWith('text/') && !part.type.startsWith('multipart/'))
/** A message with one part has no part number; the server calls it 1. */
export const numberOf = (part: MessageStructureObject) => part.part ?? '1'
/** Base64 travels in lines of 76 characters and a line break, for 57 bytes each. */
export const bytesOf = (part: MessageStructureObject) =>
  part.encoding === 'base64' ? Math.floor(((part.size ?? 0) * 57) / 78) : (part.size ?? 0)
export const fileOf = (part: MessageStructureObject): MailAttachment => ({
  id: numberOf(part),
  name:
    clean(nameOf(part), 200) ||
    (part.type === 'message/rfc822' ? 'message.eml' : `file-${numberOf(part)}`),
  type: part.type,
  bytes: bytesOf(part),
})

/** The files of a message that fit in one draft, in order; the others are only named. */
export async function filesThatFit(
  parts: MessageStructureObject[],
  read: (part: MessageStructureObject, max: number) => Promise<{ bytes: Buffer; over: boolean }>,
): Promise<ForwardedFiles> {
  const files: ForwardedFiles['files'] = []
  const leftOut: string[] = []
  let room: number = LIMITS.attachmentsBytes

  for (const part of parts.filter(isFile)) {
    const { name, type, bytes: expected } = fileOf(part)
    const max = Math.min(LIMITS.attachmentBytes, room)
    const found =
      files.length < LIMITS.attachments && expected <= max ? await read(part, max) : undefined

    if (!found || found.over) {
      leftOut.push(name)
      continue
    }
    files.push({ name, type: safeType(type), bytes: found.bytes })
    room -= found.bytes.length
  }

  return { files, leftOut }
}

export function summaryOf(
  row: AccountRow,
  folder: string,
  validity: string,
  item: FetchMessageObject,
): MessageSummary {
  const { envelope, flags } = item
  const date = new Date(envelope?.date ?? item.internalDate ?? 0)

  return {
    id: messageId({ folder, validity, uid: item.uid }),
    accountId: row._id,
    from: people(envelope?.from),
    to: people(envelope?.to),
    subject: clean(envelope?.subject, LIMITS.subjectChars),
    date: (Number.isNaN(date.getTime()) ? new Date(0) : date).toISOString(),
    read: flags?.has('\\Seen') ?? false,
    starred: flags?.has('\\Flagged') ?? false,
    answered: flags?.has('\\Answered') ?? false,
    hasAttachments: partsOf(item.bodyStructure).some(isFile),
  }
}

const DAYS = { d: 1, m: 31, y: 366 }

/** The start of a day, as `2026/12/01` or `2026-12-01`. */
function dayOf(value: string): Date {
  const [, year, month, day] = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/u.exec(value)?.map(Number) ?? []
  const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day))

  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month)
    throw mailErrors.searchUnsupported()

  return date
}

/** The start of the day some days, months or years ago, as `7d`, `2m` or `1y`. */
function daysBack(value: string): Date {
  const [, count, unit] = /^(\d{1,3})([dmy])$/u.exec(value) ?? []

  if (!count) throw mailErrors.searchUnsupported()
  const today = new Date()

  return new Date(
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate() - Number(count) * DAYS[unit as keyof typeof DAYS],
    ),
  )
}

const IS: Record<string, SearchObject> = {
  read: { seen: true },
  unread: { seen: false },
  starred: { flagged: true },
}
const FILTERS: Record<string, (value: string) => SearchObject | undefined> = {
  from: (from) => ({ from }),
  to: (to) => ({ to }),
  cc: (cc) => ({ cc }),
  subject: (subject) => ({ subject }),
  is: (value) => (Object.hasOwn(IS, value.toLowerCase()) ? IS[value.toLowerCase()] : undefined),
  before: (value) => ({ before: dayOf(value) }),
  after: (value) => ({ since: dayOf(value) }),
  newer_than: (value) => ({ since: daysBack(value.toLowerCase()) }),
}
/** Filters people know from Gmail that IMAP has no answer for. */
const ELSEWHERE = new Set([
  ...['has', 'in', 'label', 'category', 'filename', 'larger', 'smaller', 'size', 'older', 'newer'],
  ...['older_than', 'bcc', 'list', 'deliveredto'],
])

/**
 * The names Gmail uses. A filter this kind of account cannot apply is refused, never looked for as
 * a word: the answer would look right and be wrong. The other words are looked for anywhere.
 */
export function searchOf(q: string): SearchObject {
  const query: SearchObject = {}
  const words: string[] = []

  for (const [token] of q.matchAll(/(?:-?[a-z_]{1,20}:)?"[^"]*"|\S+/giu)) {
    const colon = token.indexOf(':')
    const name = token.slice(0, Math.max(colon, 0)).toLowerCase()
    const known = Object.hasOwn(FILTERS, name)
    const value = (known ? token.slice(colon + 1) : token).replaceAll('"', '').trim()
    const left = name.replace(/^-/u, '')

    if (ELSEWHERE.has(left) || (left !== name && Object.hasOwn(FILTERS, left)))
      throw mailErrors.searchUnsupported()
    if (!value) continue
    if (known) {
      const part = FILTERS[name]!(value)

      if (!part) throw mailErrors.searchUnsupported()
      Object.assign(query, part)
    } else words.push(value)
  }
  if (words.length) query.text = words.join(' ')

  return Object.keys(query).length ? query : { all: true }
}
