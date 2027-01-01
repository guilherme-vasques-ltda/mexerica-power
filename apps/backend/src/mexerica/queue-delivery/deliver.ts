// The moment a queued message leaves the queue: as its agent gets it. And what is done about one
// whose turn never got that far.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { pendingKey, QUEUED_SESSIONS_KEY, tryRedis } from '@/lib/agent/pending-messages'

import { CLAIMED_SESSIONS_KEY, claimsKey, HOLD_MS, settleClaims } from './claims'
import { heldFields, heldMessages, heldOver, hold, putBackHeld, retireHeld } from './holds'
import { recordDelivered, recordReturned, takenElsewhere } from './record'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { TakeClaim } from './claims'

type Turn = {
  userId: string
  sessionId: string
  /** The queued send this turn runs, which waits in the queue until the agent answers. */
  queued?: PendingUserMessage
  /** The ids of the messages that started the turn. */
  inputs: readonly string[]
}

/**
 * A send that runs at once never waits in the queue. Reserved like one that did, it goes there if
 * its server dies before the agent has it (MEP-2656). However its turn ends otherwise, it is over.
 */
export async function reserveDirect(
  userId: string,
  sessionId: string,
  message: PendingUserMessage,
): Promise<void> {
  if (!config.redis.enabled || message.computerWait) return
  const field = `${randomUUID()}:1`
  const raw = JSON.stringify(message)
  const claim = { raw, turn: true, owner: field, steerId: field, untilMs: Date.now() + HOLD_MS }

  hold(
    { userId, sessionId, key: pendingKey(userId, sessionId), index: QUEUED_SESSIONS_KEY },
    [field],
    [raw],
  )
  heldOver(userId, sessionId, [message])
  await tryRedis((c) =>
    c
      .multi()
      .hset(claimsKey(userId, sessionId), field, JSON.stringify(claim))
      .sadd(CLAIMED_SESSIONS_KEY, `${userId}:${sessionId}`)
      .exec(),
  )
}

/**
 * Called as the agent is about to get the prompt. False when another turn has the messages this
 * one runs: it must stop, and anything else it took waits again.
 */
export async function deliverHeld({ userId, sessionId, queued, inputs }: Turn): Promise<boolean> {
  const messages = [...(queued ? [queued] : []), ...heldMessages(userId, sessionId)]

  if (messages.length === 0) return true
  if (!(await recordDelivered(sessionId, messages))) {
    const gone = await takenElsewhere(sessionId, messages)

    if (inputs.some((id) => gone.has(id))) {
      await putBackHeld(userId, sessionId, gone)
      await retireHeld(userId, sessionId, gone)

      return false
    }
    await recordDelivered(
      sessionId,
      messages.filter(({ id }) => !gone.has(id)),
    )
  }
  // The prompt does not wait for Redis: a reservation left behind is known to be delivered.
  void retireHeld(userId, sessionId, new Set(messages.map(({ id }) => id)))

  return true
}

/** What a turn folds in, without what another turn already gave to the agent. */
export async function undelivered(
  { userId, sessionId }: { userId: string; sessionId: string },
  messages: PendingUserMessage[],
): Promise<PendingUserMessage[]> {
  const gone = await takenElsewhere(sessionId, messages)

  if (gone.size === 0) return messages
  await retireHeld(userId, sessionId, gone)

  return messages.filter(({ id }) => !gone.has(id))
}

/** Puts back a message whose turn is gone, or drops its reservation when the agent has it. */
export async function returnAbandoned(
  userId: string,
  sessionId: string,
  field: string,
  claim: TakeClaim,
): Promise<boolean> {
  const next = await recordReturned(sessionId, JSON.parse(claim.raw) as PendingUserMessage)

  await settleClaims(
    { userId, sessionId, key: pendingKey(userId, sessionId), index: QUEUED_SESSIONS_KEY },
    [{ field, ...(next ? { back: JSON.stringify(next) } : {}) }],
  )

  return next !== null
}

/** What a server that stopped left reserved for its turn; another server's live turn has some too. */
async function reservedElsewhere(userId: string, sessionId: string) {
  const stored = await tryRedis((c) => c.hgetall(claimsKey(userId, sessionId)))
  const mine = heldFields(userId, sessionId)

  return Object.entries(stored ?? {})
    .filter(([field]) => !mine.has(field))
    .map(([field, value]) => ({ field, claim: JSON.parse(value) as TakeClaim }))
    .filter(({ claim }) => claim.turn)
}

/** Whether claiming the session may put a message back ahead of those waiting (recoverAbandoned). */
export const mayRecoverAbandoned = async (userId: string, sessionId: string) =>
  (await reservedElsewhere(userId, sessionId)).length > 0

/**
 * Called by whoever just claimed the session: no other turn runs, so what one still holds was left
 * by a server that stopped. It goes back before anything that arrived later runs.
 */
export async function recoverAbandoned(userId: string, sessionId: string): Promise<void> {
  for (const { field, claim } of await reservedElsewhere(userId, sessionId))
    await returnAbandoned(userId, sessionId, field, claim)
}
