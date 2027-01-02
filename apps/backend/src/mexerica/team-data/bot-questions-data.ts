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
  holds: 'Receipts for new requests, received Agent questions, and keyed Agent sends',
  exported: false,
  why: 'Prevents retries from resetting counts, restoring replies, or spending twice',
  eraseTeam: (teamId) => eraseQuestionStarts({ teamId }),
  eraseAccount: (userId) => eraseQuestionStarts({ userId }),
}
