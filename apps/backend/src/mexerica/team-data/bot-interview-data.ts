import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const interviews = () => db().collection('mexerica_bot_interviews')

/** What a Bot's interviews keep (MEP-1793). */
export const BOT_INTERVIEW_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_bot_interviews',
  holds:
    'Sample cases a person tried on their Bot, the answers and what the person thought of them',
  exported: false,
  why: 'The compatible team ZIP carries Bots and chats, not practice cases',
  eraseTeam: (teamId) => interviews().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => interviews().deleteMany({ userId }),
}
