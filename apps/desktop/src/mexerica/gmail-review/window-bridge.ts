import type {
  DecisionOutcome,
  PendingReview,
  ReviewDecision,
  ReviewList,
  ReviewReceipt,
} from './contract'

export type GmailReviewWindowApi = {
  /** Null when this server does not offer the review. */
  mexericaGmailReviews(sessionId: string, teamId: string): Promise<ReviewList | null>
  mexericaGmailReview(
    sessionId: string,
    teamId: string,
    approvalId: string,
  ): Promise<PendingReview | ReviewReceipt | null>
  mexericaDecideGmailReview(
    sessionId: string,
    teamId: string,
    approvalId: string,
    decision: ReviewDecision,
  ): Promise<DecisionOutcome>
}
