import { logEvent } from '@/lib/observability'

import { issueConsents } from '../project-issues/sync-store'

import { eraseWhere } from './connections'

/** After a member leaves or is removed: every Linear key account of theirs there is removed, and what they agreed to. */
export async function removeLinearOnDeparture(teamId: string, userId: string) {
  try {
    await issueConsents().deleteMany({ teamId, userId })
    await eraseWhere({ teamId, userId })
  } catch (error) {
    logEvent('warn', 'linear.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}
