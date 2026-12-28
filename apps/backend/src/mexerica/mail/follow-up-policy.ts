// The pilot follows one explicitly selected message. Never interpret email as an instruction.
import { z } from 'zod'

import { validTimeZone } from '../berga/brief-policy'

import { flatParts, headerOf, peopleOf, textOf } from './gmail-message'

import type { GmailMessage } from './gmail-message'

export const gmailId = /^[a-f0-9]{1,32}$/u
const origin = { accountId: z.string().uuid(), messageId: z.string().regex(gmailId) }
const existing = { ...origin, version: z.string().uuid() }
const date = z.string().datetime()
const shared = {
  ...origin,
  version: z.string().uuid().optional(),
  sentConsent: z.literal(true),
  dueAt: date,
  timeZone: z.string().max(80).refine(validTimeZone),
  peer: z.string().email().max(254).toLowerCase(),
}

export const followUpBody = z.union([
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('dismiss'), ...existing }).strict(),
  z.object({ action: z.literal('snooze'), ...existing, until: date }).strict(),
  z.object({ action: z.literal('save'), ...shared, mode: z.enum(['mine', 'reply']) }).strict(),
  z
    .object({
      action: z.literal('save'),
      ...shared,
      mode: z.literal('approval'),
      reference: z.string().regex(/^\d{1,16}$/u),
    })
    .strict(),
])
export type FollowUpAction = z.infer<typeof followUpBody>
export type FollowUpState = { followUps?: FollowUp[]; followUpVersion?: string }
export type FollowUp = {
  messageId: string
  threadId: string
  version: string
  consent: number
  mode: 'mine' | 'reply' | 'approval'
  reference?: string
  dueAt: string
  timeZone: string
  nextAt: string
}

function direct(message: GmailMessage, name: string) {
  const people = peopleOf(message.payload, name)

  return people.length === 1 ? people[0]?.address.toLowerCase() : undefined
}

function valid(message: GmailMessage) {
  return (
    !['TRASH', 'SPAM', 'DRAFT'].some((label) => message.labelIds?.includes(label)) &&
    Number(message.internalDate) > 0
  )
}

function forward(message: GmailMessage) {
  return /^\s*(?:fw|fwd|enc|rv)\s*:/iu.test(headerOf(message.payload, 'subject'))
}

/** Accept only one clearly addressed request. Always derive the peer from the original. */
export function sourcePeer(message: GmailMessage, owner: string, mode: FollowUp['mode']) {
  if (!valid(message) || forward(message) || !headerOf(message.payload, 'message-id')) return
  const from = direct(message, 'from')
  const to = direct(message, 'to')

  if (
    !from ||
    !to ||
    from === to ||
    peopleOf(message.payload, 'cc').length ||
    peopleOf(message.payload, 'bcc').length
  )
    return
  if (mode === 'mine') return to === owner && !message.labelIds?.includes('SENT') ? from : undefined

  return from === owner && message.labelIds?.includes('SENT') ? to : undefined
}

/** No snippets, HTML, forwarded attachments or quoted history as proof of an approval. */
function freshText(message: GmailMessage) {
  const part = flatParts(message.payload).find(
    (item) =>
      item.mimeType === 'text/plain' &&
      !item.filename &&
      item.body?.data &&
      !/^attachment/iu.test(headerOf(item, 'content-disposition')),
  )
  const data = part?.body?.data

  if (!part || !data || data.length > 100_000) return ''
  const plain = textOf(part, Buffer.from(data, 'base64url')).trim()

  const fresh = []

  for (const line of plain.split(/\r?\n/u)) {
    if (
      /^(?:>|-+\s*(?:forwarded|original|mensagem)|on .*wrote:|em .*escreveu:|from:|de:)/iu.test(
        line.trim(),
      )
    )
      break
    fresh.push(line)
  }

  return fresh.join('\n').trim()
}

function automatic(message: GmailMessage) {
  const auto = headerOf(message.payload, 'auto-submitted')

  return (
    (auto && auto.toLowerCase() !== 'no') ||
    headerOf(message.payload, 'x-autoreply') ||
    /^(?:automatic reply|resposta automática|out of office|auto:)/iu.test(
      headerOf(message.payload, 'subject'),
    )
  )
}

function approved(text: string, reference?: string) {
  const proof =
    /^(?:aprovo|aprovad[ao]|i approve|approved)\s+(?:(?:a|o|the)\s+)?(?:(?:proposta|proposal)\s+)?#?(\d{1,16})[.!]?$/iu.exec(
      text,
    )

  return !!proof && proof[1] === reference
}

/** Use the latest relevant direct reply. Ambiguous text never settles the request. */
export function inspectThread(watch: FollowUp, owner: string, messages: GmailMessage[]) {
  const source = messages.find(
    (item) => item.id === watch.messageId && item.threadId === watch.threadId,
  )
  const peer = source && sourcePeer(source, owner, watch.mode)

  if (!source || !peer) return { state: 'unavailable' as const }
  const preview = { peer, excerpt: freshText(source).slice(0, 200) }
  const answer = messages
    .filter(
      (item) =>
        item.threadId === watch.threadId &&
        valid(item) &&
        Number(item.internalDate) > Number(source.internalDate) &&
        item.id !== source.id,
    )
    .sort((a, b) => Number(b.internalDate) - Number(a.internalDate))[0]

  if (!answer) return { ...preview, state: 'pending' as const }
  const review = { ...preview, state: 'review' as const }
  const sent = answer.labelIds?.includes('SENT') === true
  const from = direct(answer, 'from')

  if (
    forward(answer) ||
    automatic(answer) ||
    direct(answer, 'to') !== (sent ? peer : owner) ||
    from !== (sent ? owner : peer) ||
    headerOf(answer.payload, 'in-reply-to').trim() !== headerOf(source.payload, 'message-id').trim()
  )
    return review
  const text = freshText(answer)

  if (!text) return review
  if (
    /^(?:cancelado|cancelada|pode desconsiderar|desconsidere|cancelled|canceled|please disregard)[.!]?$/iu.test(
      text,
    )
  )
    return { state: 'closed' as const }
  if (sent !== (watch.mode === 'mine')) return review
  if (watch.mode === 'approval' && /^(?:vou (?:olhar|verificar)|i will check)[.!]?$/iu.test(text))
    return { ...preview, state: 'pending' as const }
  if (watch.mode === 'approval')
    return approved(text, watch.reference) ? { state: 'closed' as const } : review
  if (
    watch.mode === 'mine' &&
    /\b(?:parcial|partial|depois|falta|later|vou|ainda|pending|aguarde|i will|working on)\b/iu.test(
      text,
    )
  )
    return review

  return { state: 'closed' as const }
}
