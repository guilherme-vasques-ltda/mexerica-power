// What webhook bot dispatch keeps, for the MEP-183 team-data registry.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

export const BOT_DISPATCH_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_sleep_reviews',
    holds: 'Review delivery state, a reply pending delivery, and estimated Box time saved',
    exported: false,
    why: 'Review delivery state and usage estimates; delivered reviews are in the conversation export',
    expiresWithin: '395 days',
    eraseTeam: (teamId) =>
      collection('mexerica_sleep_reviews').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_sleep_reviews').deleteMany({ ownerId: userId }),
  },
  {
    collection: 'mexerica_bot_dispatch_deliveries',
    holds: 'Short-lived webhook delivery leases, deduplication keys, and outbound comment IDs',
    exported: false,
    why: 'Short-lived webhook deduplication state, not team content',
    expiresWithin: '30 days',
    eraseTeam: (teamId) =>
      collection('mexerica_bot_dispatch_deliveries').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_bot_dispatch_deliveries').deleteMany({ ownerId: userId }),
  },
  {
    collection: 'mexerica_bot_dispatch_sessions',
    holds: 'Atomic resource-to-work-session mapping for GitHub and Linear webhook dispatches',
    exported: false,
    why: 'Routing lock for webhook dispatches, not exported in the team ZIP',
    eraseTeam: (teamId) =>
      collection('mexerica_bot_dispatch_sessions').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_bot_dispatch_sessions').deleteMany({ ownerId: userId }),
  },
]
