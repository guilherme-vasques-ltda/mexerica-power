import { AppError } from '@/lib/errors'
import { redisEnabled, withRedis } from '@/lib/redis'

import type { PreviewWait } from './decision-waiter'

const TTL_SECONDS = 300
const localReceipts = new Map<string, number>()
const receiptKey = (wait: PreviewWait) =>
  `openab:native-cua-summary:${JSON.stringify([wait.userId, wait.sessionId, wait.waitId, wait.createdAt])}`

/** Record only that this viewer retrieved this pending summary. */
export async function recordNativeCuaSummaryRead(wait: PreviewWait): Promise<void> {
  const key = receiptKey(wait)

  if (redisEnabled()) {
    if ((await withRedis((redis) => redis.set(key, '1', 'EX', TTL_SECONDS))) !== 'OK')
      throw new AppError(503, 'approval_summary_unavailable', 'Could not load approval details')

    return
  }
  const oldest = localReceipts.keys().next().value

  if (localReceipts.size >= 1024 && oldest) localReceipts.delete(oldest)
  localReceipts.set(key, Date.now() + TTL_SECONDS * 1000)
}

/** Applies to both REST decisions and approvals submitted in a chat continuation. */
export async function requireNativeCuaSummary(wait: PreviewWait): Promise<void> {
  if (!wait.nativeCuaSummary) return
  const key = receiptKey(wait)
  const seen = redisEnabled()
    ? (await withRedis((redis) => redis.get(key))) === '1'
    : (localReceipts.get(key) ?? 0) > Date.now()

  if (!seen)
    throw new AppError(
      409,
      'approval_summary_required',
      'Review the approval details before allowing this request',
    )
}
