import { bool } from './env'

/** Reviewing a Gmail message before it is sent (MEP-805). Off unless set. */
export function mexericaGmailReviewConfig() {
  return {
    /** An agent proposes; the owner reviews, may edit, and sends from the Desktop. */
    enabled: bool('MEXERICA_GMAIL_REVIEW', false),
  }
}
