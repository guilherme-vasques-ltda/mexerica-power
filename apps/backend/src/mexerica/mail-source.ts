import { microsoftToolProvider } from '@/lib/personal-credentials/microsoft'

import {
  MAIL_DEPTH,
  MAIL_FIELD_BYTES,
  MAIL_NODES,
  MAIL_TEXT_BYTES,
  mailRecord,
} from './mail-budget'

export type MailSource = {
  readonly channel: 'personal' | 'catalog'
  readonly toolkit: string
  readonly action: string
}

export const MAIL_CONTAINERS = new Set([
  'data',
  'response_data',
  'responseData',
  'result',
  'messages',
  'emails',
  'threads',
  'items',
  'value',
  'message',
  'draft',
  'drafts',
  'hitsContainers',
  'hits_containers',
  'hits',
])

const MAILBOXES = new Set([
  'gmail',
  'outlook',
  'mail',
  'fastmail',
  'zoho_mail',
  'zohomail',
  'imap',
  'resend',
])
// Explicit provider metadata actions. Message and thread label mutations can
// return messages and continue through the mail projection.
const NON_MESSAGE_GMAIL = new Set([
  'GMAIL_GET_PROFILE',
  'GMAIL_WHO_AM_I',
  'GMAIL_LIST_LABELS',
  'GMAIL_GET_LABEL',
  'GMAIL_CREATE_LABEL',
  'GMAIL_PATCH_LABEL',
  'GMAIL_UPDATE_LABEL',
  'GMAIL_DELETE_LABEL',
  'GMAIL_GET_CONTACTS',
  'GMAIL_GET_PEOPLE',
  'GMAIL_SEARCH_PEOPLE',
  'GMAIL_UPDATE_CONTACT',
  'GMAIL_LIST_FILTERS',
  'GMAIL_GET_FILTER',
  'GMAIL_CREATE_FILTER',
  'GMAIL_DELETE_FILTER',
  'GMAIL_LIST_SEND_AS',
  'GMAIL_SETTINGS_SEND_AS_GET',
  'GMAIL_PATCH_SEND_AS',
  'GMAIL_UPDATE_SEND_AS',
])
const NON_MESSAGE_OUTLOOK = new Set([
  'OUTLOOK_CREATE_CONTACT',
  'OUTLOOK_GET_CONTACT',
  'OUTLOOK_LIST_CONTACTS',
  'OUTLOOK_UPDATE_CONTACT',
  'OUTLOOK_DELETE_CONTACT',
  'OUTLOOK_SEARCH_PEOPLE',
  'OUTLOOK_GET_USER_BY_EMAIL',
  'OUTLOOK_GET_PROFILE',
  'OUTLOOK_CREATE_MAIL_FOLDER',
  'OUTLOOK_GET_MAIL_FOLDER',
  'OUTLOOK_GET_MAILBOX_SETTINGS',
  'OUTLOOK_LIST_MAIL_FOLDERS',
  'OUTLOOK_LIST_CHILD_MAIL_FOLDERS',
  'OUTLOOK_UPDATE_MAIL_FOLDER',
  'OUTLOOK_DELETE_MAIL_FOLDER',
])
const READING = /(?:^|_)(?:SEARCH|FETCH|LIST|READ|GET|QUERY)(?:_|$)/u
const EMAIL_OPERATION = /(?:^|_)(?:EMAILS?|MAIL|MAILBOX)(?:_|$)/u
const MESSAGE_OPERATION = /(?:^|_)(?:MESSAGES?|EMAILS?|THREADS?|DRAFTS?)(?:_|$)/u

export const readsMail = (action: string): boolean =>
  READING.test(action) && MESSAGE_OPERATION.test(action)
export const downloadsAttachment = (action: string): boolean =>
  action === 'GMAIL_GET_ATTACHMENT' || action === 'OUTLOOK_DOWNLOAD_OUTLOOK_ATTACHMENT'

export type MailSelection = 'mail' | 'other' | 'inspect'

export function mailSelection({ toolkit, action, channel }: MailSource): MailSelection {
  if (toolkit === 'gmail' && NON_MESSAGE_GMAIL.has(action)) return 'other'
  if (
    toolkit === 'outlook-calendar' ||
    (toolkit === 'outlook' &&
      (microsoftToolProvider(action) === 'outlook-calendar' || NON_MESSAGE_OUTLOOK.has(action)))
  )
    return 'other'
  if (MAILBOXES.has(toolkit)) return 'mail'

  return channel === 'catalog' ? 'inspect' : 'other'
}

function mailMime(row: Record<string, unknown>) {
  const mime = row.mimeType ?? row.mime_type
  const headers = row.headers

  if (
    typeof mime !== 'string' ||
    !/^(?:text\/(?:plain|html)|multipart\/|message\/rfc822)/iu.test(mime)
  )
    return false
  if (!Array.isArray(headers) || headers.length > MAIL_NODES) return false
  let from = false
  let subject = false

  for (const header of headers) {
    if (!mailRecord(header) || typeof header.name !== 'string' || typeof header.value !== 'string')
      continue
    const name = header.name.toLowerCase()

    from ||= name === 'from' && /^[^\r\n]{0,256}[^\s@]+@[^\s@]+/u.test(header.value.slice(0, 512))
    subject ||= name === 'subject'
    if (from && subject) return true
  }

  return false
}

function mailRecordShape(row: Record<string, unknown>, inMailList: boolean) {
  return (
    typeof row.subject === 'string' &&
    (inMailList ||
      typeof row.message_id === 'string' ||
      typeof row.messageId === 'string' ||
      (('from' in row || 'sender' in row) &&
        ('bodyPreview' in row ||
          'snippet' in row ||
          'messageText' in row ||
          'message_text' in row ||
          mailRecord(row.body))))
  )
}

/** Only follows recognized envelopes when the catalog toolkit is unfamiliar. */
export function resultLooksLikeMail(action: string, data: unknown): boolean {
  const explicit = EMAIL_OPERATION.test(action) && READING.test(action)
  const pending = [{ value: data, depth: 0, mailList: false, decoded: false }]
  let nodes = 0
  let bytes = 0

  while (pending.length > 0) {
    const { value, depth, mailList, decoded } = pending.pop()!

    if (++nodes > MAIL_NODES) return false
    if (depth > MAIL_DEPTH) continue
    if (
      typeof value === 'string' &&
      !decoded &&
      value.length <= MAIL_FIELD_BYTES &&
      /^\s*[[{]/u.test(value)
    ) {
      bytes += Buffer.byteLength(value)
      if (bytes > MAIL_TEXT_BYTES) return false

      try {
        pending.push({
          value: JSON.parse(value) as unknown,
          depth: depth + 1,
          mailList,
          decoded: true,
        })
      } catch {
        // Only recognized structure can corroborate an unfamiliar toolkit.
      }
    } else if (Array.isArray(value)) {
      if (value.length > MAIL_NODES - nodes - pending.length) continue
      for (const item of value) pending.push({ value: item, depth: depth + 1, mailList, decoded })
    } else if (mailRecord(value)) {
      if (mailMime(value) || (mailRecord(value.payload) && mailMime(value.payload))) return true
      if (explicit && mailRecordShape(value, mailList)) return true
      for (const key of MAIL_CONTAINERS) {
        if (Object.hasOwn(value, key)) {
          pending.push({
            value: value[key],
            depth: depth + 1,
            mailList: key === 'emails' || key === 'messages',
            decoded,
          })
        }
      }
    }
  }

  return false
}
