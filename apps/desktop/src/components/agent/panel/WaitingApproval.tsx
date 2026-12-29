// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react'

import { api } from '../../../api'
import { locale } from '../../../i18n'
import { isNameless, whatItAsks } from '../../../mexerica/approvals/what-it-asks'
import { UnknownApproval } from '../../../mexerica/approvals/UnknownApproval'
import { approvalSentence } from '../../../mexerica/chat/approval-copy'
import { approvalMarks } from '../../../mexerica/outside-signals/approval-marks'
import { ApprovalReplyStatus } from '../../channels/ApprovalReplyStatus'
import { useToolApproval } from '../../channels/useToolApproval'

import { CardConversationContext } from './connectCardContext'
import { holdDecisions } from './decisionHold'
import { AuthorizationActionContext } from './parts'
import { ToolPartView } from './ToolPartView'

import type { ToolApprovalDetails } from '../../../api/agent-chat-types'
import type { AgentApprovalCard } from '../../../api/agent-input-request'

/** The conversation follows the card, or marks it unseen; gives back what stops the follow. */
export type WaitingCardDrawn = () => (() => void) | undefined

/** How long an open stream has to draw the card itself. */
const LIVE_CARD_MS = 1_000

/**
 * An approval that still waits and whose request this window never streamed: the app was reloaded,
 * or the chat was opened while the card waited. It is the transcript's own card, drawn only once
 * the server says what the call is, which it says only to the person the card waits for.
 */
export function WaitingApproval({
  card,
  now,
  streaming,
  others,
  onDrawn,
}: {
  card: AgentApprovalCard
  now: number
  streaming: boolean
  /** How many other cards the chat shows: this one moves when that changes. */
  others: number
  onDrawn: WaitingCardDrawn
}) {
  const { sessionId = '', teamId = '', name } = useContext(CardConversationContext) ?? {}
  const { waitId, toolCallId, toolName, explainable } = card
  const reply = useToolApproval(sessionId, toolCallId, teamId, waitId)
  const answered = reply.sending || Boolean(reply.result?.ok)
  const [details, setDetails] = useState<ToolApprovalDetails>()
  const call = details?.call
  // A long input arrives cut, as text: nobody approves what they cannot see whole.
  const open = !reply.result?.ok || reply.result.late
  const whole = call && typeof call.input !== 'string'
  const drawn = details && open

  // Each read of the conversation brings a new `card`, so details that did not come are asked again.
  useEffect(() => {
    if (details || !sessionId) return
    const timer = window.setTimeout(
      () => {
        // Answered elsewhere, or out of reach: without what it asks, there is nothing to approve.
        api.agentNativeCuaSummary(sessionId, waitId, teamId).then(setDetails, () => {})
      },
      streaming ? LIVE_CARD_MS : 0,
    )

    return () => window.clearTimeout(timer)
  }, [card, details, sessionId, streaming, teamId, waitId])

  // It comes, moves, is answered or leaves: a press meant for one card never answers another.
  useLayoutEffect(() => {
    if (!drawn) return
    holdDecisions()

    return holdDecisions
  }, [answered, drawn, others])

  // It is only as tall as its details once they are read, after the chat went to its end. The
  // scroll this starts is over well within the pause above.
  useEffect(() => (drawn ? onDrawn() : undefined), [drawn, onDrawn])

  const loadNativeCuaSummary = useCallback(() => Promise.resolve(details?.summary), [details])

  if (!drawn) return null
  if (!whole)
    return (
      <div
        data-decision-card=""
        data-tool-call-id={toolCallId}
        className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2.5 text-[12.5px] text-main"
      >
        {approvalSentence(
          whatItAsks({
            title: call?.title ?? card.action?.title,
            description: card.action?.description,
          }).action,
          name,
        )}
        {!reply.result?.ok && (
          <UnknownApproval
            partial
            disabled={reply.sending}
            onAskAgain={card.askAgain ? () => void reply.decide('again') : undefined}
            onDeny={() => void reply.decide('reject')}
          />
        )}
        <ApprovalReplyStatus {...reply} />
      </div>
    )

  return (
    <AuthorizationActionContext.Provider
      value={{
        teamId,
        readOnly: false,
        ownButtonsOnly: true,
        activeToolCallId: answered ? null : toolCallId,
        decide: (_id, choice) => void reply.decide(choice === 'once' ? 'allow' : 'reject'),
        loadNativeCuaSummary,
        explain: (id) => api.agentExplainToolApproval(sessionId, id, teamId, locale),
      }}
    >
      {/* The second click of a double one began on the card that was here before. */}
      <div onClickCapture={(event) => event.detail > 1 && event.stopPropagation()}>
        <ToolPartView
          now={now}
          part={{
            type: 'tool',
            toolCallId,
            toolName,
            state: 'approval-requested',
            input: call.input ?? (isNameless(call.title) ? undefined : { title: call.title }),
            approval: {
              id: waitId,
              title: call.title,
              ...(details.summary && { hasNativeCuaSummary: true }),
              ...(explainable && { explainable: true }),
              ...approvalMarks(call),
            },
          }}
        />
        <ApprovalReplyStatus {...reply} />
      </div>
    </AuthorizationActionContext.Provider>
  )
}
