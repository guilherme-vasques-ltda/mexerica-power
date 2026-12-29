import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { activeRunKey, activeRunReservationKey } from '@/lib/agent/run-store/shared'
import { redisEnabled, withRedis } from '@/lib/redis'

const BATCH = 500

type SessionRef = { userId: string; sessionId: string }

/** Whether none of these sessions has a turn running or a message queued; unknown is not idle. */
async function sessionsIdle(sessions: SessionRef[]): Promise<boolean> {
  const localIdle = sessions.every(
    ({ userId, sessionId }) =>
      !localQueues.get(pendingKey(userId, sessionId))?.length &&
      !getLocalActiveAgentRun(userId, sessionId),
  )

  if (!localIdle) return false
  const replies = await withRedis((redis) => {
    const batch = redis.pipeline()

    for (const { userId, sessionId } of sessions)
      batch.exists(
        pendingKey(userId, sessionId),
        activeRunKey(userId, sessionId),
        activeRunReservationKey(userId, sessionId),
      )

    return batch.exec()
  })

  return (
    replies?.length === sessions.length && replies.every(([error, count]) => !error && count === 0)
  )
}

/** Whether a restart of this computer's Desktop would interrupt nothing the server knows of. */
export async function desktopWorkIsIdle(userId: string, deviceId: string): Promise<boolean> {
  if (!redisEnabled()) return false
  const conversations = agentConversations()
  const scope = onDevice(userId, deviceId)
  const waiting = await conversations.findOne(
    {
      $and: [
        { $or: [{ userId }, scope] },
        { $or: [{ 'inputRequests.status': 'open' }, { 'waitingAnswers.0': { $exists: true } }] },
      ],
    },
    { projection: { _id: 1 } },
  )

  if (waiting) return false
  const cursor = conversations
    .find(scope)
    .project<SessionRef>({ _id: 0, userId: 1, sessionId: 1 })
    .batchSize(BATCH)
  let batch: SessionRef[] = []

  for await (const session of cursor) {
    batch.push(session)
    if (batch.length < BATCH) continue
    if (!(await sessionsIdle(batch))) return false
    batch = []
  }

  return batch.length === 0 || sessionsIdle(batch)
}
