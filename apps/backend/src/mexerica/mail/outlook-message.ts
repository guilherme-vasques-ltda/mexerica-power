// An Outlook message in the shapes the rest of E-mail already reads. Everything in it is untrusted.
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import { clean, people } from './message-view'

import type { AccountRow } from './accounts'
import type { MailPerson, MessageSummary } from './contract'
import type { MessageStructureObject } from 'imapflow'

type Person = { emailAddress?: { name?: string; address?: string } }
export type OutlookMessage = {
  id: string
  subject?: string | null
  from?: Person | null
  toRecipients?: Person[]
  ccRecipients?: Person[]
  replyTo?: Person[]
  receivedDateTime?: string
  isRead?: boolean
  flag?: { flagStatus?: string }
  hasAttachments?: boolean
  body?: { contentType?: string; content?: string }
  internetMessageId?: string
  internetMessageHeaders?: { name?: string; value?: string }[]
}
export type OutlookFile = {
  '@odata.type'?: string
  id: string
  name?: string | null
  contentType?: string | null
  size?: number
  isInline?: boolean
  contentId?: string | null
  contentBytes?: string
}

export const SUMMARY = 'id,subject,from,toRecipients,receivedDateTime,isRead,flag,hasAttachments'

export const outlookPeople = (list: Person[] | undefined): MailPerson[] =>
  people((list ?? []).map(({ emailAddress }) => emailAddress ?? {}))

export function outlookSummary(row: AccountRow, message: OutlookMessage): MessageSummary {
  const date = new Date(message.receivedDateTime ?? 0)

  return {
    id: message.id,
    accountId: row._id,
    from: outlookPeople(message.from ? [message.from] : []),
    to: outlookPeople(message.toRecipients),
    subject: clean(message.subject ?? '', LIMITS.subjectChars),
    date: (Number.isNaN(date.getTime()) ? new Date(0) : date).toISOString(),
    read: message.isRead ?? false,
    starred: message.flag?.flagStatus === 'flagged',
    // Outlook does not say it in the message.
    answered: false,
    hasAttachments: message.hasAttachments ?? false,
  }
}

/** A message inside another one, or a link to a file kept elsewhere, brings no bytes of its own. */
export const hasBytes = (file: OutlookFile) =>
  !/\.(?:item|reference)Attachment$/u.test(file['@odata.type'] ?? '')

export const partOf = (file: OutlookFile) =>
  ({
    part: file.id,
    type: file.contentType?.toLowerCase() || 'application/octet-stream',
    size: file.size ?? 0,
    // Some mail apps mark every file as shown inside; only an image can be.
    ...(file.isInline && file.contentType?.toLowerCase().startsWith('image/')
      ? { id: file.contentId || file.id, disposition: 'inline' }
      : { disposition: 'attachment' }),
    dispositionParameters: { filename: file.name ?? '' },
  }) as MessageStructureObject

/** The names Microsoft gives go into an address, so only their own characters pass. */
export function outlookId(id: string): string {
  if (!/^[\w=-]{1,900}$/u.test(id)) throw mailErrors.notFound()

  return encodeURIComponent(id)
}
