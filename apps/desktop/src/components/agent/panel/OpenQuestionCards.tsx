// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useEffect, useMemo, useRef } from 'react'

import { ExpiredApprovals } from '../../../mexerica/approvals/ExpiredApprovals'
import { AlsoWaiting } from '../../../mexerica/approvals/AlsoWaiting'
import { expiredApproval } from '../../channels/toolApprovals'

import { ApprovalSelectionContext } from './approvalSelectionContext'
import { DecisionToolPart } from './ConnectCard'
import { CardConversationContext, ConnectCardContext } from './connectCardContext'
import { holdDecisions } from './decisionHold'
import { openQuestionParts } from './openQuestionParts'
import { WaitingApproval } from './WaitingApproval'

import type { Tab } from './model'
import type { WaitingCardDrawn } from './WaitingApproval'

/**
 * The conversation's open questions, drawn under its own transcript from the
 * request record the Inbox reads. A stored step usually draws the card itself;
 * when the runtime kept none, or kept one the transcript cannot read, this is
 * what keeps the question answerable in its own conversation instead of leaving
 * it open in the Inbox alone.
 */
export function OpenQuestionCards({
  tab,
  now,
  onWaitingCardDrawn,
}: {
  tab: Tab
  now: number
  onWaitingCardDrawn: WaitingCardDrawn
}) {
  const open = useContext(ConnectCardContext)?.openQuestions
  const conversation = useContext(CardConversationContext)
  const cards = useMemo(() => openQuestionParts(tab.messages, open), [tab.messages, open])

  const approvals = useContext(ApprovalSelectionContext)
  const late = tab.approvalCards?.filter(
    (card) =>
      card.status === 'timed_out' && card.canAnswer && !approvals?.tools.has(card.toolCallId),
  )
  const waiting = approvals?.fallback
  const others = tab.foreign ? [] : (approvals?.others ?? [])
  const shown = [
    ...cards.map((part) => part.toolCallId),
    ...(late ?? []).map((card) => card.waitId),
  ].join(' ')
  const drawn = useRef<string[]>(undefined)

  // The questions are read after the transcript: one that comes then is new content below it.
  useEffect(() => {
    const before = drawn.current
    const now = shown.split(' ').filter(Boolean)

    drawn.current = now
    if (now.every((id) => before?.includes(id))) return
    const follow = onWaitingCardDrawn()

    // The chat then moves under the pointer: a click on its way to something else is no answer.
    if (before && follow) holdDecisions()

    return follow
  }, [shown, onWaitingCardDrawn])

  if (cards.length === 0 && !late?.length && !waiting && !others.length) return null
  // Open questions accept replies through the server queue, even while the
  // runtime is busy or offline. Only the viewer's permission gates the card.
  const canReply = !tab.readOnly

  return (
    <div className="flex flex-col gap-2.5">
      {late && late.length > 0 && conversation && (
        <ExpiredApprovals
          approvals={late.map((card) => expiredApproval(card, tab.runtimeState?.tools))}
          sessionId={conversation.sessionId}
          teamId={conversation.teamId}
          botName={conversation.name}
        />
      )}
      {waiting && (
        <WaitingApproval
          key={waiting.waitId}
          card={waiting}
          now={now}
          streaming={tab.streaming}
          others={(open?.length ?? 0) + (late?.length ?? 0)}
          onDrawn={onWaitingCardDrawn}
        />
      )}
      {approvals && <AlsoWaiting approvals={others} onSelect={approvals.select} />}
      {cards.map((part) => (
        <DecisionToolPart key={part.toolCallId} part={part} now={now} canReply={canReply} />
      ))}
    </div>
  )
}
