import { eraseQuestionUsage, QUESTION_USAGE_COLLECTION } from '../bot-questions/usage'

import type { TeamDataEntry } from './types'

export const BOT_QUESTIONS_TEAM_DATA: TeamDataEntry = {
  collection: QUESTION_USAGE_COLLECTION,
  holds: 'Daily counts of questions each Agent sent to other Agents',
  exported: false,
  why: 'Daily limit state',
  expiresWithin: '2 days',
  eraseTeam: (teamId) => eraseQuestionUsage({ teamId }),
  eraseAccount: (userId) => eraseQuestionUsage({ userId }),
}
