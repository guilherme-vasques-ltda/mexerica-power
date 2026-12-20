import { currentEntry } from '../official-mcp/membership'

import { googleCalendarAvailable } from './availability'
import { listAccounts } from './connections'

/**
 * The member's Google accounts in Calendars, as connections their Bots' permissions name one by
 * one. Every action of an account is classified (read, create, edit, delete), so each Bot can be
 * given only some of them.
 */
export async function calendarPolicyConnections(userId: string, teamId: string) {
  if (!googleCalendarAvailable()) return []
  const membership = await currentEntry(teamId, userId)

  if (membership === null) return []

  return (await listAccounts({ teamId, userId, membership })).map((account) => ({
    connection: `google-calendar:${account.id}`,
    source: 'personal' as const,
    service: 'google-calendar',
    name: account.label ?? account.email,
    account: account.email,
    reach: 'dispatch' as const,
    classified: true,
    active: account.status === 'active',
  }))
}
