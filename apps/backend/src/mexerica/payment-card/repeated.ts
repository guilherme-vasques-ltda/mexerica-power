// A card says when it asks for a payment the AI already asked for in the same turn.
import { agentConversations } from '@/lib/agent/db/shared'

import type { PaymentMark } from './mark'

/** Asks whose card may not be on record yet: two at once would not see each other there. */
const coming = new Map<string, string>()
const COMING_MS = 10_000

/**
 * Whether this same payment was asked for in the turn and not refused, or may have been made before. `toolCallId` is the one asking,
 * whose own card may be on record from before a restart.
 */
export async function askedAlready(
  { userId, sessionId }: { userId: string; sessionId: string },
  { tool, calls: [call] }: PaymentMark,
  toolCallId: string,
): Promise<boolean> {
  const key = `${sessionId} ${tool} ${call}`
  const others = [...coming].flatMap(([id, one]) => (one === key && id !== toolCallId ? [id] : []))

  coming.set(toolCallId, key)
  setTimeout(() => coming.delete(toolCallId), COMING_MS).unref()
  // Lazy: Berga's graph imports the permission bridge, which asks this.
  const [{ turnSince }, { stepOf }] = await Promise.all([
    import('../berga/left-turn'),
    import('../berga/sent-once'),
  ])
  const row = await agentConversations().findOne(
    { sessionId },
    { projection: { approvalCards: 1 } },
  )
  const cards = row?.approvalCards ?? []
  const turn = (await turnSince(userId, sessionId)) ?? new Date(0)
  const same = cards.some(
    (one) =>
      one.toolCallId !== toolCallId &&
      one.payment?.tool === tool &&
      one.payment.calls[0] === call &&
      (one.askedAt > turn || one.unconfirmed) &&
      (one.status === 'waiting' || one.decision === 'allow'),
  )

  if (!same && others.every((id) => cards.some((one) => one.toolCallId === id))) return false

  // In a step of Berga the server's own card says it, right before the payment leaves.
  return !(await stepOf(userId, sessionId))
}
