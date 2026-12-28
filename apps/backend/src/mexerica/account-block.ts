// An account blocked by the server's operators: it stays, with its data, but no sign-in starts and
// no credential it already has is accepted, and what it had running stops. account-standing.ts is
// the check every turn, channel, Trigger and token asks. Lifting the block brings back none of the
// old credentials, and keeps every link and Trigger.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'
import { signOutEverywhere } from '@/lib/identity/password'
import { users } from '@/lib/identity/shared'
import { endLiveCallsOf } from '@/mexerica/voice/live-calls'

const live = (userId: string) => ({ _id: new ObjectId(userId), deletedAt: { $exists: false } })

async function endAccess(userId: string) {
  endLiveCallsOf(userId)
  await signOutEverywhere(userId)
}

/** Not waited on: a computer may be slow to answer, and nothing the turn asks for is accepted now. */
function stopOpenTurns(userId: string) {
  void import('./account-turns')
    .then(({ stopTurnsOf }) => stopTurnsOf(userId))
    .catch((error: unknown) => {
      logError('account.block.stop_turns_failed', error)
    })
}

/** The mark first, which already refuses everything; asking again finishes a cleanup that failed. */
export async function blockAccount(userId: string, now = new Date()): Promise<boolean> {
  const { matchedCount } = await users().updateOne(live(userId), [
    {
      $set: {
        mexericaBlockedAt: { $ifNull: ['$mexericaBlockedAt', now] },
        sessionsInvalidBefore: Math.floor(now.getTime() / 1000),
        updatedAt: now,
      },
    },
  ])

  if (!matchedCount) return false
  stopOpenTurns(userId)
  await endAccess(userId)

  return true
}

/** What a sign-in left behind while the block was being set goes before the block does. */
export async function unblockAccount(userId: string, now = new Date()): Promise<boolean> {
  await endAccess(userId)
  const second = Math.floor(now.getTime() / 1000)
  const { matchedCount } = await users().updateOne(live(userId), {
    $unset: { mexericaBlockedAt: '' },
    // Whole seconds, as tokens count them: one issued right after this is good.
    $set: {
      sessionsInvalidBefore: second,
      mexericaUnblockedAt: new Date(second * 1000),
      updatedAt: now,
    },
  })

  return matchedCount === 1
}
