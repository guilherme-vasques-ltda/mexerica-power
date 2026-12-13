// The management area's first screen: how many accounts and teams there are, how many are new, who
// was active and which deletions are open. Every figure says its window and how it is counted.
import { db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { activePeople } from '../admin/metrics'

import type { ActivePeople } from '../admin/metrics'

const DAY_MS = 86_400_000
const CACHE_MS = 60_000

export type GestaoOverview = {
  generatedAt: string
  /** Windows are rolling, counted back from `generatedAt`; dates are UTC. */
  timezone: 'UTC'
  accounts: { total: number; new1d: number; new7d: number; new30d: number }
  teams: { total: number; new30d: number }
  /** People whose turn ran in the window: who sent it, or the owner of an automated one. */
  active: ActivePeople & { counts: 'turns' }
  deletions: { open: number; dueIn7d: number; overdue: number }
}

const deletionRequests = () =>
  db().collection<{ _id: string; status: string; dueAt: Date }>('account_deletion_requests')

export async function gestaoOverview(now: Date): Promise<GestaoOverview> {
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS)
  const liveAccount = { deletedAt: { $exists: false } }
  const liveTeam = { deletedAt: { $exists: false } }
  const open = { status: { $ne: 'completed' } }
  const [
    total,
    new1d,
    new7d,
    new30d,
    teamTotal,
    teamNew30d,
    active,
    openDeletions,
    dueIn7d,
    overdue,
  ] = await Promise.all([
    users().countDocuments(liveAccount),
    users().countDocuments({ ...liveAccount, createdAt: { $gte: since(1), $lte: now } }),
    users().countDocuments({ ...liveAccount, createdAt: { $gte: since(7), $lte: now } }),
    users().countDocuments({ ...liveAccount, createdAt: { $gte: since(30), $lte: now } }),
    teams().countDocuments(liveTeam),
    teams().countDocuments({ ...liveTeam, createdAt: { $gte: since(30), $lte: now } }),
    activePeople(now),
    deletionRequests().countDocuments(open),
    deletionRequests().countDocuments({
      ...open,
      dueAt: { $gte: now, $lt: new Date(now.getTime() + 7 * DAY_MS) },
    }),
    deletionRequests().countDocuments({ ...open, dueAt: { $lt: now } }),
  ])

  return {
    generatedAt: now.toISOString(),
    timezone: 'UTC',
    accounts: { total, new1d, new7d, new30d },
    teams: { total: teamTotal, new30d: teamNew30d },
    active: { ...active, counts: 'turns' },
    deletions: { open: openDeletions, dueIn7d, overdue },
  }
}

let cached: { expiresAt: number; value: GestaoOverview } | null = null

/** Counted at most once a minute: the panel reads it on every open. */
export async function cachedGestaoOverview(now = new Date()): Promise<GestaoOverview> {
  if (cached && cached.expiresAt > now.getTime()) return cached.value
  const value = await gestaoOverview(now)

  cached = { expiresAt: now.getTime() + CACHE_MS, value }

  return value
}

export function forgetGestaoOverview() {
  cached = null
}
