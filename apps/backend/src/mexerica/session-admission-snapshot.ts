// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { localSessionHasWork } from '@/lib/agent/run-admission'
import { activeRunKey, activeRunReservationKey } from '@/lib/agent/run-store/shared'
import { redisEnabled, withRedis } from '@/lib/redis'

export function localAdmissionBlocked(userId: string, sessionId: string) {
  return Boolean(
    localSessionHasWork(userId, sessionId) ||
    localQueues.get(pendingKey(userId, sessionId))?.length,
  )
}

export async function readSessionAdmission(userId: string, sessionId: string) {
  if (localAdmissionBlocked(userId, sessionId)) return 'blocked'
  if (!redisEnabled()) return 'clear'
  const exists = await withRedis((redis) =>
    redis.exists(
      pendingKey(userId, sessionId),
      activeRunKey(userId, sessionId),
      activeRunReservationKey(userId, sessionId),
    ),
  )

  if (exists === null) return 'unknown'

  return exists ? 'blocked' : 'clear'
}
