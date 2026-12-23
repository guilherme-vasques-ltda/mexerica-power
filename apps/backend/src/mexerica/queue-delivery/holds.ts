// The messages this process took for a turn that its agent does not have yet. They stay reserved in
// Redis: a server that stops here leaves them to be put back where they waited.
import { withRedis } from '@/lib/redis'

import { claimsKey, HOLD_MS, settleClaims } from './claims'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Queue } from './claims'

type Held = { field: string; message: PendingUserMessage; over: boolean }
type Session = { queue: Queue; held: Held[]; timer: ReturnType<typeof setInterval> }

const sessions = new Map<string, Session>()
const sessionKey = (userId: string, sessionId: string) => `${userId}:${sessionId}`

const RENEW = `
  for i = 2, #ARGV do
    local stored = redis.call('HGET', KEYS[1], ARGV[i])
    if stored then
      local claim = cjson.decode(stored)
      claim.untilMs = tonumber(ARGV[1])
      redis.call('HSET', KEYS[1], ARGV[i], cjson.encode(claim))
    end
  end
  return 1
`

function renew({ queue, held }: Session) {
  void withRedis((c) =>
    c.eval(
      RENEW,
      1,
      claimsKey(queue.userId, queue.sessionId),
      String(Date.now() + HOLD_MS),
      ...held.map(({ field }) => field),
    ),
  ).catch(() => {})
}

export function hold(queue: Queue, fields: readonly string[], raws: readonly string[]): void {
  const held = raws.flatMap((raw, i): Held[] => {
    try {
      return [{ field: fields[i]!, message: JSON.parse(raw) as PendingUserMessage, over: false }]
    } catch {
      return []
    }
  })

  if (held.length === 0) return
  const key = sessionKey(queue.userId, queue.sessionId)
  const session = sessions.get(key)

  if (session) {
    session.held.push(...held)

    return
  }
  const opened: Session = {
    queue,
    held,
    timer: setInterval(() => {
      renew(opened)
    }, HOLD_MS / 3),
  }

  opened.timer.unref()
  sessions.set(key, opened)
}

export const heldMessages = (userId: string, sessionId: string): PendingUserMessage[] =>
  (sessions.get(sessionKey(userId, sessionId))?.held ?? []).map(({ message }) => message)

/** The reservations of this process, which nothing else may take for abandoned. */
export const heldFields = (userId: string, sessionId: string) =>
  new Set((sessions.get(sessionKey(userId, sessionId))?.held ?? []).map(({ field }) => field))

async function settleWhere(
  userId: string,
  sessionId: string,
  leaves: (held: Held) => boolean,
  back: (held: Held) => boolean,
): Promise<void> {
  const key = sessionKey(userId, sessionId)
  const session = sessions.get(key)
  const left = session?.held.filter(leaves) ?? []

  if (!session || left.length === 0) return
  session.held = session.held.filter((held) => !left.includes(held))
  if (session.held.length === 0) {
    clearInterval(session.timer)
    sessions.delete(key)
  }
  await settleClaims(
    session.queue,
    left.map((held) => ({ field: held.field, ...(back(held) ? { back: true as const } : {}) })),
  )
}

/** The agent has these, or they were stored in the queue again: their reservation is dropped. */
export const retireHeld = (userId: string, sessionId: string, ids: ReadonlySet<string>) =>
  settleWhere(
    userId,
    sessionId,
    ({ message }) => ids.has(message.id),
    () => false,
  )

/** Nothing started for these: they wait again where they waited. */
export const putBackHeld = (userId: string, sessionId: string, but: ReadonlySet<string>) =>
  settleWhere(
    userId,
    sessionId,
    ({ message }) => !but.has(message.id),
    () => true,
  )

/**
 * What became of these is known: their turn ended, or their sender was told. They leave for good
 * when the session is let go, unless the turn stored them in the queue again before that.
 */
export function heldOver(
  userId: string,
  sessionId: string,
  messages: readonly { id: string }[],
): void {
  const ids = new Set(messages.map(({ id }) => id))

  for (const held of sessions.get(sessionKey(userId, sessionId))?.held ?? [])
    if (ids.has(held.message.id)) held.over = true
}

/** The session is let go: whatever no turn accounted for waits again. Undefined when none is held. */
export function letGoHeld(userId: string, sessionId: string): Promise<void> | undefined {
  if (!sessions.has(sessionKey(userId, sessionId))) return undefined

  return settleWhere(
    userId,
    sessionId,
    () => true,
    ({ over }) => !over,
  )
}

/** Tests only: this process is gone, with what it held. */
export function forgetHeld(): void {
  for (const { timer } of sessions.values()) clearInterval(timer)
  sessions.clear()
}
