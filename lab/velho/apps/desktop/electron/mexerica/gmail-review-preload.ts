import { ipcRenderer } from 'electron'

import type { ReviewDecision } from '../../src/mexerica/gmail-review/contract'

/** The Gmail review's three calls (MEP-805); see gmail-reviews.ts. */
export const gmailReviewPreloadApi = {
  mexericaGmailReviews: (sessionId: string, teamId: string) =>
    ipcRenderer.invoke('mexerica:gmailReviews', sessionId, teamId),
  mexericaGmailReview: (sessionId: string, teamId: string, approvalId: string) =>
    ipcRenderer.invoke('mexerica:gmailReview', sessionId, teamId, approvalId),
  mexericaDecideGmailReview: (
    sessionId: string,
    teamId: string,
    approvalId: string,
    decision: ReviewDecision,
  ) => ipcRenderer.invoke('mexerica:decideGmailReview', sessionId, teamId, approvalId, decision),
}
