import { GMAIL_REVIEWS, gmailReviewStore } from '../gmail-review-store'

import type { TeamDataEntry } from './registry'

export const GMAIL_REVIEW_DATA: TeamDataEntry[] = [
  {
    collection: GMAIL_REVIEWS,
    holds: 'Gmail messages an agent proposed for its owner to review, and their outcome receipts',
    exported: false,
    why: 'A proposal is bound to a live conversation token and the account it was checked against',
    eraseTeam: (teamId) => gmailReviewStore.eraseTeam(teamId),
    eraseAccount: (userId) => gmailReviewStore.eraseAccount(userId),
    expiresWithin: '24 hours after the proposing token expires, plus MongoDB TTL cleanup',
  },
]
