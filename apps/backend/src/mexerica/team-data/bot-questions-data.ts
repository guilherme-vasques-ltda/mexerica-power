import { eraseQuestionStarts, QUESTION_STARTS_COLLECTION } from '../bot-questions/stamp'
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

export const QUESTION_STARTS_TEAM_DATA: TeamDataEntry = {
  collection: QUESTION_STARTS_COLLECTION,
  holds: 'Receipts for requests and Agent questions already seen by a conversation',
  exported: false,
  why: 'Prevents retries from resetting a question count or restoring a spent reply',
  eraseTeam: (teamId) => eraseQuestionStarts({ teamId }),
  eraseAccount: (userId) => eraseQuestionStarts({ userId }),
}
