// The pilot follows one explicitly selected message. Never interpret email as an instruction.
import { z } from 'zod'

import { validTimeZone } from '../berga/brief-policy'

import { flatParts, headerOf, peopleOf, textOf } from './gmail-message'

import type { GmailMessage } from './gmail-message'

const linkID = z.string().regex(/^[a-f0-9-]{36}$/u)
const decisionLink = z
  .object({ projectId: linkID, decisionId: linkID, version: z.number().int().positive().safe() })
  .strict()

export type DecisionLink = z.infer<typeof decisionLink>

export const gmailId = /^[a-f0-9]{1,32}$/u
const origin = { accountId: z.string().uuid(), messageId: z.string().regex(gmailId) }
const existing = { ...origin, version: z.string().uuid() }
const date = z.string().datetime()
const shared = {
  ...origin,
  version: z.string().uuid().optional(),
  sentConsent: z.literal(true),
  reviewedCheck: z.string().uuid().optional(),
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
  z.object({ action: z.literal('save'), ...shared, mode: z.literal('mine') }).strict(),
  z
    .object({
      action: z.literal('save'),
      ...shared,
      mode: z.literal('reply'),
      decisionLink: decisionLink.nullable().optional(),
    })
    .strict(),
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
  checkVersion?: string
  decisionLink?: DecisionLink
  deadlineEvidence?: string[]
  deadlineVersion?: string
  acceptedDeadlines?: string[]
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

/** Quoted text is not evidence. Interleaved unquoted text needs human review. */
function freshText(message: GmailMessage) {
  const part = flatParts(message.payload).find(
    (item) =>
      item.mimeType === 'text/plain' &&
      !item.filename &&
      item.body?.data &&
      !/^attachment/iu.test(headerOf(item, 'content-disposition')),
  )
  const data = part?.body?.data

  if (!part || !data || data.length > 100_000) return { text: '', interleaved: false }
  const plain = textOf(part, Buffer.from(data, 'base64url')).trim()
  const fresh = []
  let quoted = false

  for (const line of plain.split(/\r?\n/u)) {
    const value = line.trim()

    if (
      value.startsWith('>') ||
      /^(?:-+\s*(?:forwarded|original|mensagem)|on .*wrote:|em .*escreveu:|from:|de:)/iu.test(value)
    ) {
      quoted = true
      continue
    }
    if (quoted && value) return { text: '', interleaved: true }
    if (!quoted) fresh.push(line)
  }

  return { text: fresh.join('\n').trim(), interleaved: false }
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

  return proof !== null && proof[1] === reference
}

const cancellation =
  /^(?:cancelado|cancelada|pode desconsiderar|desconsidere|cancelled|canceled|please disregard)[.!]?$/iu
const deadlineWords = /(?:prazo|entrega|data|deadline|due date|delivery)/iu
const changedPortuguese =
  /(?:mud(?:ei|ou|ar)|pass(?:ou|ar|amos)|adia(?:r|d[oa]|mos)|alter(?:ei|ado)|nov[oa])/iu
const changedEnglish = /(?:change|mov(?:e|ed|ing)|postpon|reschedul|new)/iu
const dateWord =
  /(?:amanhã|hoje|segunda|terça|quarta|quinta|sexta|sábado|domingo|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d)/iu
const timeRequest = /(?:até|para|by|until|\bto)\s+\S/iu
const partial =
  /\b(?:parcial|partial|depois|falta|later|vou|ainda|pending|aguarde|i will|working on)\b/iu
const incompleteDelivery =
  /\b(?:primeira parte|first (?:part|installment)|envio o restante|enviarei o restante|mando o resto|send the remainder)\b/iu
const deliveryPortuguese =
  /(?:^|[.,:]\s+)(?:seguem? (?:a |o |as |os |em anexo)|(?:já )?(?:enviei|encaminhei|respondi) )/iu
const deliveryEnglish =
  /(?:^|[.,:]\s+)(?:attached (?:is|are) |(?:i )?(?:have )?(?:sent|attached) )/iu
const futureDelivery = /(?:amanhã|em breve|assim que|tomorrow|shortly|as soon as|next week)/iu
const reversal =
  /(?:retiro|retirad[ao]|retifico|não (?:aprovo|confirmo)|revog|withdraw|retract|rescind|not approv|no longer approv)/iu
const acknowledgment = /^(?:vou (?:olhar|verificar)|i will check)[.!]?$/iu

function dateChange(text: string) {
  const changed = changedPortuguese.test(text) || changedEnglish.test(text)

  return (
    (deadlineWords.test(text) && changed) ||
    (dateWord.test(text) &&
      timeRequest.test(text) &&
      (changed || deadlineWords.test(text) || /(?:precisamos|need it)/iu.test(text)))
  )
}

/** Walk verified replies from the selected source. An unrelated later message cannot reopen a closed watch. */
export function inspectThread(watch: FollowUp, owner: string, messages: GmailMessage[]) {
  const source = messages.find(
    (message) => message.id === watch.messageId && message.threadId === watch.threadId,
  )
  const peer = source && sourcePeer(source, owner, watch.mode)

  if (!source || !peer) return { state: 'unavailable' as const, deadlineEvidence: [] }
  const chain = new Set([headerOf(source.payload, 'message-id').trim()])
  const answers = messages
    .filter(
      (message) =>
        message.threadId === watch.threadId &&
        valid(message) &&
        Number(message.internalDate) > Number(source.internalDate),
    )
    .sort((a, b) => Number(a.internalDate) - Number(b.internalDate))
  let outcome: 'pending' | 'review' | 'closed' = 'pending'
  let unverified = false
  let contradiction = false
  const changed = new Set<string>()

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
      unverified = true
      continue
    }

    chain.add(messageId)
    const { text, interleaved } = freshText(answer)

    if (interleaved || reversal.test(text)) {
      contradiction = true
      continue
    }
    if (dateChange(text)) {
      if (gmailId.test(answer.id) && !watch.acceptedDeadlines?.includes(answer.id))
        changed.add(answer.id)
      continue
    }
    if (cancellation.test(text)) {
      if (watch.mode === 'approval') contradiction = true
      else outcome = 'closed'
      continue
    }
    if (sent !== (watch.mode === 'mine')) continue
    if (watch.mode === 'approval') {
      if (approved(text, watch.reference)) outcome = 'closed'
      else if (!acknowledgment.test(text)) outcome = 'review'
      continue
    }
    if (
      !text ||
      (watch.mode === 'mine' &&
        (partial.test(text) ||
          incompleteDelivery.test(text) ||
          futureDelivery.test(text) ||
          !(deliveryPortuguese.test(text) || deliveryEnglish.test(text))))
    ) {
      outcome = 'review'
      continue
    }
    outcome = 'closed'
  }

  if (contradiction || changed.size)
    return { state: 'review' as const, deadlineEvidence: [...changed].slice(-32) }

  return {
    state: outcome === 'pending' && unverified ? ('review' as const) : outcome,
    deadlineEvidence: [],
  }
}
