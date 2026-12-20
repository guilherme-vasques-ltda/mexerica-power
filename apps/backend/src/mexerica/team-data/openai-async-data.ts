import { erase } from '../openai-async/store'

import type { TeamDataEntry } from './types'

export const OPENAI_ASYNC_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_openai_async_jobs',
    holds: 'Private text tasks, results, completion notices and sealed per-task credentials',
    exported: false,
    why: 'Short-lived private work linked to a personal provider connection',
    eraseTeam: (teamId) => erase({ teamId }),
    eraseAccount: (userId) => erase({ userId }),
    expiresWithin: '7 days',
  },
]
