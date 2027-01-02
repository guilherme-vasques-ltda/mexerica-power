// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QUEUED_SESSIONS_KEY } from '@/lib/agent/pending-messages'
import { RUNTIME_HANDOFFS_KEY } from '@/lib/claude-code-preview/runtime-handoff-store'
import { redisEnabled, withRedis } from '@/lib/redis'
import { offerLeftRun } from '@/mexerica/calm-shutdown/left-runs'

import { getActiveAgentRunForSession } from './ownership'
import { ACTIVE_RUNS_KEY, activeRunKey } from './shared'

// Each index holds `userId:sessionId`; an active run's key has nothing after it.
const INDEXED = [
  { index: QUEUED_SESSIONS_KEY, prefix: 'atlas:agentrun-pending:', parts: (n: number) => n >= 2 },
  { index: ACTIVE_RUNS_KEY, prefix: 'atlas:agentrun-active:', parts: (n: number) => n === 2 },
]

/**
 * Replicas from before the indexes found queues and runs by SCAN and wrote no
 * entries. One pass at boot indexes what is there; every write keeps it since.
 */
export async function backfillRunIndexes(): Promise<void> {
  let cursor = '0'

  do {
    const page = await withRedis((c) => c.scan(cursor, 'MATCH', 'atlas:agentrun-*', 'COUNT', 1_000))

    if (!page) return
    cursor = page[0]
    await withRedis((c) => {
      const write = c.pipeline()

      for (const name of page[1])
        for (const { index, prefix, parts } of INDEXED) {
          const member = name.slice(prefix.length)

          if (name.startsWith(prefix) && parts(member.split(':').length)) write.sadd(index, member)
        }

      return write.exec()
    })
  } while (cursor !== '0')
}

/** One batch of indexed runs; recovery must also work while every desktop is disconnected. */
export async function sweepAbandonedAgentRuns(cursor = '0'): Promise<string> {
  if (!redisEnabled()) return '0'
  const page = await withRedis((redis) => redis.sscan(ACTIVE_RUNS_KEY, cursor, 'COUNT', 200))

  if (!page) return cursor
  for (const member of page[1]) {
    const [userId, ...rest] = member.split(':')
    const sessionId = rest.join(':')

    if (!userId || !sessionId || (await getActiveAgentRunForSession(userId, sessionId))) continue
    // A hash that expired or was deleted without its entry.
    await offerLeftRun(
      { userId, sessionId },
      {
        guard: activeRunKey(userId, sessionId),
        runs: ACTIVE_RUNS_KEY,
        handoffs: RUNTIME_HANDOFFS_KEY,
      },
    )
  }

  return page[0]
}
