// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { digest } from '@/mexerica/memory-control/settings'

import type { ClientSession } from 'mongodb'

type Pool = {
  userId: string | null
  teamId: string | null
  scope: 'personal' | 'team'
  restrictedToSessionId?: string
}
type Counter = { _id: string; userId: string | null; teamId: string | null; writes: number }

/** Mongo snapshots alone permit two writers that both see no matching hash.
 * Touch one counter per isolated pool first. No per-fact lock or content is kept.
 * Legacy duplicates remain readable until the owner corrects or forgets them. */
export async function inMemoryPool<T>(
  pool: Pool,
  operation: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const { teamId, scope } = pool
  const userId = scope === 'personal' ? pool.userId : null
  const _id = digest(scope, userId, teamId, pool.restrictedToSessionId ?? null)
  let result!: T

  // Two first writes may race the counter upsert before it exists. Mongo's
  // transaction helper already retries transient write conflicts.
  for (let attempt = 0; ; attempt++) {
    try {
      await withTransaction(async (session) => {
        await db()
          .collection<Counter>('mexerica_memory_writes')
          .updateOne(
            { _id },
            { $setOnInsert: { teamId, userId }, $inc: { writes: 1 } },
            { upsert: true, session },
          )
        result = await operation(session)
      })

      return result
    } catch (error) {
      if (attempt || !(error instanceof MongoServerError && error.code === 11000)) throw error
    }
  }
}
