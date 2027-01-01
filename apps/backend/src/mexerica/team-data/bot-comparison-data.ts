import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const comparisons = () => db().collection('mexerica_bot_comparisons')

/** What comparing a Bot's answers before and after new instructions keeps. */
export const BOT_COMPARISON_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_bot_comparisons',
  holds:
    'Approved sample cases of a Bot, the answers under two versions of its instructions and which the person preferred',
  exported: false,
  why: 'The compatible team ZIP carries Bots and chats, not practice cases',
  eraseTeam: (teamId) => comparisons().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => comparisons().deleteMany({ userId }),
}
