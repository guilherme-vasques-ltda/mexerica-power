import { useEffect } from 'react'

import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { isMac } from '../../lib/platform'
import { useAnsweredOnDevice, useInboxListing } from '../../views/inbox/useInbox'
import { useActiveSilence, useNoticeSilence } from '../notice-silence/useNoticeSilence'
import { currentVoiceToTextAccount } from '../voice/voice-to-text'

import { pendingQuestionIndicator } from './model'
import { questionIndicator } from './preference'

function QuestionIndicator({ teamId, owner }: { teamId: string; owner: string }) {
  const listing = useInboxListing(teamId)
  const answered = useAnsweredOnDevice()
  const silence = useNoticeSilence(true)
  const until = useActiveSilence(silence.data?.supported ? silence.data.silencedUntil : null)
  const current =
    listing.isSuccess && silence.isSuccess && silence.data.supported && until === null
      ? pendingQuestionIndicator(listing.data, answered, owner, teamId)
      : null
  const count = current?.count
  const sessionId = current?.sessionId
  const questionId = current?.questionId

  // Refresh even on identical reads: the main process discards an old snapshot if
  // this window can no longer confirm its questions or the account's silence.
  useEffect(() => {
    const value =
      count && sessionId && questionId ? { count, sessionId, questionId, owner, teamId } : null

    void window.api.mexericaQuestionIndicator?.(value).catch(() => {})
  }, [count, sessionId, questionId, owner, teamId, listing.dataUpdatedAt])
  useEffect(
    () => () => void window.api.mexericaQuestionIndicator?.(null).catch(() => {}),
    [owner, teamId],
  )

  return null
}

/** Only the active pane reports what the signed-in account could open in this window. */
export function QuestionIndicatorHost({ teamId, userId }: { teamId: string; userId: string }) {
  const pane = useWorkspacePane()
  const enabled = questionIndicator.use()
  const owner = currentVoiceToTextAccount(userId)

  if (
    !isMac ||
    !enabled ||
    !owner ||
    !(pane?.active ?? true) ||
    !window.api.mexericaQuestionIndicator
  )
    return null

  return <QuestionIndicator key={JSON.stringify([owner, teamId])} teamId={teamId} owner={owner} />
}
