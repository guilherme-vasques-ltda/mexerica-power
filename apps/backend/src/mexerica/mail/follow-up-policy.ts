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
  localTime: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u)
    .optional(),
  timeZone: z.string().max(80).refine(validTimeZone),
  peer: z.string().email().max(254).toLowerCase(),
}

export const followUpBody = z.union([
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('dismiss'), ...existing }).strict(),
  z.object({ action: z.literal('retry'), ...existing }).strict(),
  z.object({ action: z.literal('detail'), ...existing }).strict(),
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
  checkAt?: Date
  checkedAt?: string
  state?: 'pending' | 'review' | 'unavailable'
  failures?: number
  lease?: { id: string; until: Date }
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
  if (
    !valid(message) ||
    forward(message) ||
    automatic(message) ||
    !headerOf(message.payload, 'message-id')
  )
    return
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

const cancellation =
  /^(?:cancelado|cancelada|pode desconsiderar|desconsidere|cancelled|canceled|please disregard)[.!]?$/iu
const deadlineInPortuguese =
  /\b(?:até (?:amanhã|hoje|segunda|terça|quarta|quinta|sexta|sábado|domingo|\d)|novo prazo|prazo mudou)/iu
const deadlineInEnglish =
  /\b(?:deadline (?:is now|changed)|by (?:tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d)|due (?:on|by))/iu
const tentative =
  /\b(?:parcial|partial|depois|falta|later|vou|ainda|pending|aguarde|i will|working on)\b/iu

/** Walk verified replies from the selected source. An unrelated later message cannot reopen a closed watch. */
export function inspectThread(watch: FollowUp, owner: string, messages: GmailMessage[]) {
  const source = messages.find(
    (message) => message.id === watch.messageId && message.threadId === watch.threadId,
  )
  const peer = source && sourcePeer(source, owner, watch.mode)

  if (!source || !peer) return { state: 'unavailable' as const }
  const chain = new Set([headerOf(source.payload, 'message-id').trim()])
  const answers = messages
    .filter(
      (message) =>
        message.threadId === watch.threadId &&
        valid(message) &&
        Number(message.internalDate) > Number(source.internalDate),
    )
    .sort((a, b) => Number(a.internalDate) - Number(b.internalDate))
  let state: 'pending' | 'review' = 'pending'
  let moved = false

  for (const answer of answers) {
    const sent = answer.labelIds?.includes('SENT') === true
    const messageId = headerOf(answer.payload, 'message-id').trim()

    if (
      forward(answer) ||
      automatic(answer) ||
      direct(answer, 'to') !== (sent ? peer : owner) ||
      direct(answer, 'from') !== (sent ? owner : peer) ||
      peopleOf(answer.payload, 'cc').length ||
      peopleOf(answer.payload, 'bcc').length ||
      !messageId ||
      chain.has(messageId) ||
      !chain.has(headerOf(answer.payload, 'in-reply-to').trim())
    ) {
      state = 'review'
      continue
    }

    chain.add(messageId)
    const text = freshText(answer)

    if (cancellation.test(text)) return { state: 'closed' as const }
    if (!sent && (deadlineInPortuguese.test(text) || deadlineInEnglish.test(text))) {
      moved = true
      continue
    }
    if (sent !== (watch.mode === 'mine')) continue
    if (watch.mode === 'approval') {
      if (approved(text, watch.reference)) return { state: 'closed' as const }
      if (!/^(?:vou (?:olhar|verificar)|i will check)[.!]?$/iu.test(text)) state = 'review'
      continue
    }
    if (text && (watch.mode === 'reply' || !tentative.test(text)))
      return { state: 'closed' as const }
    state = 'review'
  }

  return { state: moved ? ('review' as const) : state }
}
