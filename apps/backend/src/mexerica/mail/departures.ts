import { logEvent } from '@/lib/observability'

import { owned } from './accounts'
import { eraseMailDrafts } from './drafts'
import { deactivateMail } from './plugin'
import { eraseMailSignIns } from './sign-in/flow'
import { eraseMailConnections } from './sign-in/grants'

const deferred = (error: unknown) => {
  logEvent('warn', 'mail.departure.deferred', {
    errorName: error instanceof Error ? error.name : 'unknown',
  })
}

/** After a member leaves or is removed: running mail work stops and their accounts there are removed. */
export async function removeMailOnDeparture(teamId: string, userId: string) {
  const scope = { teamId: teamId.toLowerCase(), userId }

  await deactivateMail(scope).catch(deferred)
  await eraseMailSignIns(owned(scope)).catch(deferred)
  await eraseMailConnections(owned(scope), { later: true }).catch(deferred)
  await eraseMailDrafts(scope).catch(deferred)
}
