// Which queued messages already went to their agent, kept with the conversation. The queue may offer
// a message again after a restart or a lost reply; this is what stops a second run. One document
// decides, so of two turns holding the same message only one gives it to the agent.
import { agentConversations } from '@/lib/agent/db/shared'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** Tries of a message: `starting` was being given, `delivered` was, `returned` never will be. */
type Delivery = Partial<Record<'starting' | 'delivered' | 'returned', string[]>>
type Recorded = { queueDelivery?: Delivery }

// Far more tries than one conversation can have undecided at once.
const KEPT = 500

// With its sender: a send's id is chosen by its client, and never speaks for another person's.
const tryKey = ({ id, actorUserId = '', attempts = 0 }: PendingUserMessage) =>
  `${actorUserId}:${id}#${attempts}`
const add = (field: keyof Delivery, keys: string[]) => ({
  $push: { [`queueDelivery.${field}`]: { $each: keys, $slice: -KEPT } } as never,
})

async function read(sessionId: string): Promise<Delivery> {
  const doc = (await agentConversations().findOne(
    { sessionId },
    { projection: { queueDelivery: 1 } },
  )) as Recorded | null

  return doc?.queueDelivery ?? {}
}

/** Before a queued send is stored: a copy left behind by a stopped server is then known as unsent. */
export async function recordStarting(sessionId: string, message: PendingUserMessage) {
  await agentConversations().updateOne({ sessionId }, add('starting', [tryKey(message)]))
}

export async function deliveryOf(
  sessionId: string,
  message: PendingUserMessage,
): Promise<'delivered' | 'starting' | undefined> {
  const { delivered, starting } = await read(sessionId)

  if (delivered?.includes(tryKey(message))) return 'delivered'

  return starting?.includes(tryKey(message)) ? 'starting' : undefined
}

/** Those another turn already gave, or may give, to the agent. */
export async function takenElsewhere(
  sessionId: string,
  messages: readonly PendingUserMessage[],
): Promise<Set<string>> {
  if (messages.length === 0) return new Set()
  const { delivered = [], returned = [] } = await read(sessionId)
  const gone = new Set([...delivered, ...returned])

  return new Set(messages.filter((m) => gone.has(tryKey(m))).map(({ id }) => id))
}

/** Records these as delivered, all or none. False when any of them is another turn's. */
export async function recordDelivered(
  sessionId: string,
  messages: readonly PendingUserMessage[],
): Promise<boolean> {
  const keys = messages.map(tryKey)
  const { matchedCount } = await agentConversations().updateOne(
    {
      sessionId,
      'queueDelivery.delivered': { $nin: keys },
      'queueDelivery.returned': { $nin: keys },
    } as never,
    add('delivered', keys),
  )

  return matchedCount === 1 || (await takenElsewhere(sessionId, messages)).size === 0
}

/**
 * Ends the try of a message whose turn is gone, so that turn can no longer deliver it. Returns the
 * message for its next try, or null when its agent already has it.
 */
export async function recordReturned(
  sessionId: string,
  message: PendingUserMessage,
): Promise<PendingUserMessage | null> {
  const key = tryKey(message)

  await agentConversations().updateOne(
    { sessionId, 'queueDelivery.delivered': { $ne: key } } as never,
    add('returned', [key]),
  )
  if ((await deliveryOf(sessionId, message)) === 'delivered') return null

  // Counted: it runs even if the turn that is gone had stored it (turn-history).
  return { ...message, attempts: (message.attempts ?? 0) + 1 }
}
