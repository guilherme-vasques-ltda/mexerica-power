import { db } from '@/lib/db'

import { escape, teamPrefix } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const usage = () => db().collection<{ _id: string }>('mexerica_skyberga_jev_usage')

// The usage id is JSON.stringify([teamId, payerUserId, sessionId]). Match whole fields.
export const SKYBERGA_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_skyberga_jev_usage',
    holds: 'Decision call counts, tokens and cost per team, payer and session',
    exported: false,
    why: 'Usage record of the source server',
    eraseTeam: (id) => usage().deleteMany({ _id: teamPrefix('[' + JSON.stringify(id) + ',') }),
    eraseAccount: (id) =>
      usage().deleteMany({
        _id: new RegExp(String.raw`^\["(?:[^"\\]|\\.)*",` + escape(JSON.stringify(id)) + ','),
      }),
  },
  {
    collection: 'mexerica_skyberga_jev_budget',
    holds: 'Daily decision budget reserved per person',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: '2 days',
  },
]
