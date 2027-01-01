import { logEvent } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { eraseWhere } from './accounts'
import { inboxAccounts, ready } from './store'

/** After a member leaves or is removed: their accounts in that team's Inbox are removed. */
export async function removePersonalInboxOnDeparture(teamId: string, userId: string) {
  try {
    await eraseWhere({ teamId, userId })
  } catch (error) {
    logEvent('warn', 'personal_inbox.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/** Accounts of someone no longer in the team, or of an earlier entry of someone who came back. */
export async function reconcileInboxDepartures(): Promise<number> {
  await ready()
  let erased = 0

  for (const { _id } of await inboxAccounts()
    .aggregate<{ _id: { teamId: string; userId: string } }>([
      { $group: { _id: { teamId: '$teamId', userId: '$userId' } } },
    ])
    .toArray()) {
    const membership = membershipIn(await teamMembers(_id.teamId), _id.userId)

    if (membership.state === 'ended') {
      await eraseWhere(_id)
      erased++
    } else if (membership.state === 'active') {
      const older = { ..._id, membership: { $ne: membership.generation } }

      if (await inboxAccounts().countDocuments(older, { limit: 1 })) {
        await eraseWhere(older)
        erased++
      }
    }
  }

  return erased
}
