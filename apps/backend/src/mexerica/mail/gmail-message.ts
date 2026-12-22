// A Gmail message in the shapes the rest of E-mail already reads. Everything in it is untrusted.
import addressparser from 'nodemailer/lib/addressparser'

import { LIMITS } from './contract'
import { clean, isFile, partsOf, people } from './message-view'

import type { AccountRow } from './accounts'
import type { MailPerson, MessageSummary } from './contract'
import type { MessageStructureObject } from 'imapflow'

export type GmailPart = {
  partId?: string
  mimeType?: string
  filename?: string
  headers?: { name?: string; value?: string }[]
  body?: { attachmentId?: string; size?: number; data?: string }
  parts?: GmailPart[]
}
export type GmailMessage = {
  id: string
  threadId?: string
  labelIds?: string[]
  internalDate?: string
  payload?: GmailPart
}

export const headerOf = (part: GmailPart | undefined, name: string): string =>
  part?.headers?.find((header) => header.name?.toLowerCase() === name)?.value ?? ''

export const peopleOf = (part: GmailPart | undefined, name: string): MailPerson[] =>
  people(addressparser(headerOf(part, name), { flatten: true }))

/** Gmail gives the whole of a one-part message no number. */
export const partNumber = (part: GmailPart) => part.partId || 'body'

export const flatParts = (part: GmailPart | undefined): GmailPart[] =>
  part ? [part, ...(part.parts ?? []).flatMap(flatParts)] : []

export function structureOf(part: GmailPart): MessageStructureObject {
  const type = part.mimeType?.toLowerCase() || 'application/octet-stream'
  const id = headerOf(part, 'content-id')
  const disposition = headerOf(part, 'content-disposition').split(';')[0]?.trim().toLowerCase()

  return {
    part: partNumber(part),
    type,
    size: part.body?.size ?? 0,
    ...(id ? { id } : {}),
    ...(disposition ? { disposition } : {}),
    ...(part.filename ? { dispositionParameters: { filename: part.filename } } : {}),
    ...(part.parts?.length ? { childNodes: part.parts.map(structureOf) } : {}),
  } as MessageStructureObject
}

/** Gmail answers text in UTF-8; the charset the sender named is only for bytes that are not. */
export function textOf(part: GmailPart, bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const named = /charset="?([\w.:-]{1,40})/iu.exec(headerOf(part, 'content-type'))?.[1]

    try {
      return new TextDecoder((named ?? 'latin1') as Bun.Encoding).decode(bytes)
    } catch {
      return bytes.toString('latin1')
    }
  }
}

export function gmailSummary(row: AccountRow, message: GmailMessage): MessageSummary {
  const labels = new Set(message.labelIds)
  const date = new Date(Number(message.internalDate) || 0)

  return {
    id: message.id,
    accountId: row._id,
    from: peopleOf(message.payload, 'from'),
    to: peopleOf(message.payload, 'to'),
    subject: clean(headerOf(message.payload, 'subject'), LIMITS.subjectChars),
    date: (Number.isNaN(date.getTime()) ? new Date(0) : date).toISOString(),
    read: !labels.has('UNREAD'),
    starred: labels.has('STARRED'),
    // Gmail keeps no such mark.
    answered: false,
    hasAttachments: !!message.payload && partsOf(structureOf(message.payload)).some(isFile),
  }
}
