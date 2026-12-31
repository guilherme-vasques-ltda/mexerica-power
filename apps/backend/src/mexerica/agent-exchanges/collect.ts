import { toolNameOf } from '@/lib/agent/db/transcript-tool-output'

import type { AgentMessage } from '@/lib/agent/db'

const EXCERPT = 280

export type ExchangeSide = {
  sessionId: string
  /** Messages in this conversation that the other one sent. */
  received: AgentMessage[]
  /** This conversation's replies that may carry a send to the other one. */
  sent: AgentMessage[]
  /** Ids of its sends that the server said never ran. */
  undelivered: ReadonlySet<string>
  /** Ids of received messages still waiting for a turn, though already on screen. */
  waiting: ReadonlySet<string>
}

export type ExchangeEntry = {
  messageId: string
  from: string
  to: string
  sentAt: string
  /** Silence is never a failure: without proof either way a send stays unconfirmed. */
  state: 'delivered' | 'undelivered' | 'unconfirmed'
  text: string
  /** Where it can be read in a conversation. */
  at: { sessionId: string; messageId: string; index: number }
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : null

// The receipt is stored as an object, as JSON text, or as MCP text content.
function receipt(output: unknown): Record<string, unknown> | null {
  if (typeof output === 'string') {
    try {
      return record(JSON.parse(output))
    } catch {
      return null
    }
  }
  const content = Array.isArray(output) ? output : record(output)?.content

  if (!Array.isArray(content)) return record(output)

  return receipt(record(content.find((item) => record(item)?.type === 'text'))?.text)
}

const excerpt = (text: unknown) =>
  typeof text === 'string' ? text.trim().slice(0, EXCERPT).trim() : ''

const removed = (message: AgentMessage) =>
  Boolean(message.moderationRemovedAt || message.textRemovedAt)

const textOf = (message: AgentMessage) =>
  removed(message)
    ? ''
    : excerpt(
        message.parts
          .map((part) => (record(part)?.type === 'text' ? record(part)?.text : ''))
          .join(''),
      )

/** The sends to `peer` that one stored reply carries, by their receipts. */
function sends(message: AgentMessage, peer: string) {
  return message.parts.flatMap((part) => {
    const call = record(part)
    const name = call ? (toolNameOf(call) ?? '') : ''

    if (!call || call.state === 'output-error') return []
    if (!name.endsWith('send_message_to_thread') && !name.endsWith('create_thread')) return []
    const answer = receipt(call.output)

    if (answer?.threadId !== peer || typeof answer.messageId !== 'string') return []

    return [
      {
        messageId: answer.messageId,
        text: removed(message) ? '' : excerpt(record(call.input)?.prompt),
      },
    ]
  })
}

/** A copy on the recipient's screen is not enough: the turn that wrote it may not have run. */
const proven = (from: ExchangeSide, to: ExchangeSide, id: string) => {
  if (from.undelivered.has(id)) return 'undelivered'

  return to.waiting.has(id) ? 'unconfirmed' : 'delivered'
}

function delivered(to: ExchangeSide, from: ExchangeSide): ExchangeEntry[] {
  return to.received
    .filter((message) => !message.metadata?.botTopicRelay)
    .map((message) => ({
      messageId: message.messageId,
      from: from.sessionId,
      to: to.sessionId,
      sentAt: message.metadata?.sentAt ?? message.createdAt.toISOString(),
      state: proven(from, to, message.messageId),
      text: textOf(message),
      at: { sessionId: to.sessionId, messageId: message.messageId, index: message.index },
    }))
}

function pending(from: ExchangeSide, to: ExchangeSide): ExchangeEntry[] {
  return from.sent.flatMap((message) =>
    sends(message, to.sessionId).map((send) => ({
      messageId: send.messageId,
      from: from.sessionId,
      to: to.sessionId,
      sentAt: message.createdAt.toISOString(),
      state: from.undelivered.has(send.messageId)
        ? ('undelivered' as const)
        : ('unconfirmed' as const),
      text: send.text,
      at: { sessionId: from.sessionId, messageId: message.messageId, index: message.index },
    })),
  )
}

/**
 * The messages two conversations sent each other, oldest first, one per message id. What the
 * recipient holds wins over the sender's receipt, whatever order they are read in.
 */
export function collectExchange(one: ExchangeSide, other: ExchangeSide): ExchangeEntry[] {
  const entries = new Map<string, ExchangeEntry>()

  for (const entry of [
    ...delivered(one, other),
    ...delivered(other, one),
    ...pending(one, other),
    ...pending(other, one),
  ]) {
    const key = `${entry.to}:${entry.messageId}`

    if (!entries.has(key)) entries.set(key, entry)
  }

  return [...entries.values()].toSorted((a, b) => a.sentAt.localeCompare(b.sentAt))
}

/** Every id `from` sent that a notice could be about, with or without the recipient's copy. */
export const sentIds = (from: ExchangeSide, to: ExchangeSide) => [
  ...new Set([...delivered(to, from), ...pending(from, to)].map((entry) => entry.messageId)),
]
