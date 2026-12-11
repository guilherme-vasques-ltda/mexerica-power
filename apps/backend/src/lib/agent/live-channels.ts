// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redisEnabled } from '@/lib/redis'

// Redis distinguishes an empty audience from one we cannot prove.
export async function liveChannels(
  userId: string,
  run: { streamId: string; channelIds?: string[] },
) {
  if (redisEnabled()) {
    const { knownRunChannels } = await import('./run-store')

    return knownRunChannels(userId, run.streamId)
  }

  return run.channelIds ?? null
}
