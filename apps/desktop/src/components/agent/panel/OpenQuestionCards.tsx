// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useEffect, useMemo, useRef } from 'react'

import { ExpiredApprovals } from '../../../mexerica/approvals/ExpiredApprovals'
import { AlsoWaiting } from '../../../mexerica/approvals/AlsoWaiting'
import { expiredApproval, waitingToolApprovals } from '../../channels/toolApprovals'

import { DecisionToolPart } from './ConnectCard'
import { CardConversationContext, ConnectCardContext } from './connectCardContext'
import { holdDecisions } from './decisionHold'
import { openQuestionParts } from './openQuestionParts'
import { WaitingApproval } from './WaitingApproval'

import type { AgentApprovalCard } from '../../../api/agent-input-request'
import type { Tab } from './model'
import type { ToolPart } from './parts'
import type { WaitingCardDrawn } from './WaitingApproval'

const canAnswer = (card: AgentApprovalCard) => card.status === 'waiting' && card.canAnswer

/**
 * The approval that waits and this transcript never got the buttons of, the oldest first. One at a
 * time, and none while the transcript shows buttons or its stream may still bring them: an answer
 * always belongs to the one approval on screen.
 */
function waitingCard(tab: Tab, tools: ReadonlyMap<string, ToolPart>) {
  if (tab.readOnly || (tab.streaming && !tab.connected)) return null
  const asked = [...tools.values()].findLast((part) => part.state === 'approval-requested')
  const live = tab.approvalCards?.find((card) => card.toolCallId === asked?.toolCallId)

  if (asked && (!live || canAnswer(live))) return null

  return tab.approvalCards?.find((card) => {
    const part = tools.get(card.toolCallId)

    return (
      canAnswer(card) &&
      !part?.approval &&
      !(part?.state === 'output-error' && part.errorText === 'Permission denied')
    )
  })
}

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

  const tools = useMemo(
    () =>
      new Map(
        tab.messages.flatMap((message) =>
          message.parts.flatMap((part) => (part.type === 'tool' ? [[part.toolCallId, part]] : [])),
        ),
      ),
    [tab.messages],
  )
  const late = tab.approvalCards?.filter(
    (card) => card.status === 'timed_out' && card.canAnswer && !tools.has(card.toolCallId),
  )
  const waiting = waitingCard(tab, tools)
  // Only one shows its buttons at a time; the rest are named, so the count matches what is seen.
  const inFront =
    waiting?.toolCallId ??
    [...tools.values()].findLast((part) => part.state === 'approval-requested')?.toolCallId
  const others =
    tab.readOnly || tab.foreign
      ? []
      : waitingToolApprovals(tab.runtimeState, tab.approvalCards).filter(
          ({ toolCallId }) => toolCallId !== inFront,
        )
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
      <AlsoWaiting approvals={others} />
      {cards.map((part) => (
        <DecisionToolPart key={part.toolCallId} part={part} now={now} canReply={canReply} />
      ))}
    </div>
  )
}
