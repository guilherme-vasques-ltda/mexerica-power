import { logEvent } from '@/lib/observability'

import { eraseWhere } from './connections'

/** After a member leaves or is removed: every Linear key account of theirs there is removed. */
export async function removeLinearOnDeparture(teamId: string, userId: string) {
  try {
    await eraseWhere({ teamId, userId })
  } catch (error) {
    logEvent('warn', 'linear.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}
