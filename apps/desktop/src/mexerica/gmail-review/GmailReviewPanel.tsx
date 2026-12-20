// The Gmail review in a chat (MEP-805): the oldest email waiting, one decision at a
// time, never retried. When the answer is lost the card reads the server's record
// before saying anything, and hides the email until it knows nothing went out.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { decisionFor, reviewRefusal } from './contract'
import { mustTrack, receiptNotice, refusalNotice, statusNotice, unknownNotice } from './copy'
import { GmailReviewCard } from './GmailReviewCard'
import { gmailReviewKey, useGmailReviewList, useTrackedReview } from './useGmailReviews'

import type { PendingReview, Refusal, ReviewReceipt } from './contract'
import type { Notice } from './copy'
import type { ReviewChoice } from './GmailReviewCard'

type Scope = { userId: string; teamId: string; sessionId: string }
type Asked = { review: PendingReview; choice: ReviewChoice }

const TONE: Record<Notice['tone'], string> = {
  done: 'text-secondary',
  warn: 'text-warning',
  error: 'text-error',
}

function NoticeLine({ notice }: { notice: Notice }) {
  return (
    <p
      role={notice.tone === 'error' ? 'alert' : 'status'}
      aria-live={notice.tone === 'error' ? undefined : 'polite'}
      className={`mb-2 text-sm ${TONE[notice.tone]}`}
    >
      {notice.text}
    </p>
  )
}

/**
 * What this window learned first; else the server's own record, as of when it was
 * read, so a reopened panel still says what became of the last decision.
 */
function noticeOf(args: {
  tracked: PendingReview | ReviewReceipt | null | undefined
  local: Notice | null
  receipts: ReviewReceipt[]
  readAt: number
}): Notice | null {
  const { tracked } = args

  if (tracked && tracked.status !== 'executing') return statusNotice(tracked.status)

  return args.local ?? receiptNotice(args.receipts, args.readAt)
}

function ReviewPanel({ userId, teamId, sessionId }: Scope) {
  const queryClient = useQueryClient()
  const list = useGmailReviewList({ userId, teamId, sessionId })
  const [notice, setNotice] = useState<Notice | null>(null)
  const [refused, setRefused] = useState<{ id: string; refusal: Refusal } | null>(null)
  const [tracking, setTracking] = useState<string | null>(null)
  const [done, setDone] = useState<string[]>([])
  const sending = useRef(false)
  const tracked = useTrackedReview({ userId, teamId, sessionId, approvalId: tracking })

  const { mutate, isPending } = useMutation({
    mutationFn: ({ review, choice }: Asked) =>
      window.api.mexericaDecideGmailReview(
        sessionId,
        teamId,
        review.approvalId,
        decisionFor(review, choice),
      ),
    retry: false,
    onMutate: () => {
      setTracking(null)
      setNotice(null)
      setRefused(null)
    },
    onSuccess: (outcome) => {
      setDone((ids) => [...ids, outcome.approvalId])
      setNotice(outcome.status === 'unknown' ? unknownNotice() : statusNotice(outcome.status))
    },
    onError: (error, { review }) => {
      const refusal = reviewRefusal(error)

      if (refusal.code === 'invalid_field') {
        setRefused({ id: review.approvalId, refusal })
      } else if (mustTrack(refusal)) {
        setTracking(review.approvalId)
        setNotice({
          tone: 'warn',
          text:
            refusal.code === 'network'
              ? t('Lost the connection. Checking whether the email was sent…')
              : t('Checking the result…'),
        })
      } else {
        setDone((ids) => [...ids, review.approvalId])
        setNotice(refusalNotice(refusal))
      }
    },
    onSettled: () => {
      sending.current = false
      void queryClient.invalidateQueries({ queryKey: gmailReviewKey(userId, teamId, sessionId) })
    },
  })

  const decide = (review: PendingReview, choice: ReviewChoice) => {
    // A second click before the first is answered must never send twice.
    if (sending.current) return
    sending.current = true
    mutate({ review, choice })
  }

  const trackedState = tracking ? tracked.data : undefined
  const shownNotice = noticeOf({
    tracked: trackedState,
    local: notice,
    receipts: list.data?.receipts ?? [],
    readAt: list.dataUpdatedAt,
  })
  // While the result of a lost decision is unknown, its email is not offered again.
  const hidden = (id: string) =>
    done.includes(id) || (id === tracking && trackedState?.status !== 'pending')
  const waiting = (list.data?.pending ?? []).filter((review) => !hidden(review.approvalId))
  const review = waiting.at(0)

  if (!review && !shownNotice) return null

  return (
    <div>
      {shownNotice && <NoticeLine notice={shownNotice} />}
      {review && (
        <GmailReviewCard
          key={`${review.approvalId}:${review.revision}`}
          review={review}
          more={waiting.length - 1}
          moreAfter={Boolean(list.data?.nextCursor)}
          busy={isPending}
          refusal={refused?.id === review.approvalId ? refused.refusal : null}
          decide={(choice) => decide(review, choice)}
        />
      )}
    </div>
  )
}

/** Mounted per chat; a change of account, team or chat starts over with nothing kept. */
export function GmailReviewPanel({ teamId, sessionId }: { teamId: string; sessionId: string }) {
  const userId = useCurrentUser()?.id

  if (!userId) return null

  return (
    <ReviewPanel
      key={`${userId}:${teamId}:${sessionId}`}
      userId={userId}
      teamId={teamId}
      sessionId={sessionId}
    />
  )
}
