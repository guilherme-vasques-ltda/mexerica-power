import { useQuery } from '@tanstack/react-query'

import type { PendingReview, ReviewList, ReviewReceipt } from './contract'

const POLL_MS = 5_000
const TRACK_MS = 2_000

/** Per account, team and chat; never kept once the panel lets go of it. */
export const gmailReviewKey = (userId: string, teamId: string, sessionId: string) =>
  ['user', userId, 'team', teamId, 'gmail-reviews', sessionId] as const

/**
 * The chat's reviews, refreshed on focus and every few seconds while the window is
 * in front. Null means the server does not offer the review: asking then stops.
 */
export function useGmailReviewList(args: { userId: string; teamId: string; sessionId: string }) {
  const { userId, teamId, sessionId } = args

  return useQuery<ReviewList | null>({
    queryKey: gmailReviewKey(userId, teamId, sessionId),
    queryFn: () => window.api.mexericaGmailReviews(sessionId, teamId),
    enabled: Boolean(userId),
    refetchInterval: (query) => (query.state.data === null ? false : POLL_MS),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
    gcTime: 0,
  })
}

/** Still being sent, or not read yet: ask again. A pending one went nowhere. */
const settled = (state: PendingReview | ReviewReceipt | null | undefined) =>
  state != null && state.status !== 'executing'

/** One review whose decision lost its answer, read until it settles. */
export function useTrackedReview(args: {
  userId: string
  teamId: string
  sessionId: string
  approvalId: string | null
}) {
  const { userId, teamId, sessionId, approvalId } = args

  return useQuery<PendingReview | ReviewReceipt | null>({
    queryKey: [...gmailReviewKey(userId, teamId, sessionId), 'one', approvalId ?? ''],
    queryFn: () => window.api.mexericaGmailReview(sessionId, teamId, approvalId ?? ''),
    enabled: Boolean(userId && approvalId),
    refetchInterval: (query) => (settled(query.state.data) ? false : TRACK_MS),
    retry: false,
    gcTime: 0,
  })
}
