// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'
import { api } from '../../api'
import { locale, t } from '../../i18n'
import { ApprovalCard } from '../../mexerica/approvals/ApprovalCard'
import { approvalMarks } from '../../mexerica/outside-signals/approval-marks'
import { saysWhatItAsks, whatItAsks } from '../../mexerica/approvals/what-it-asks'
import { statusOffer } from '../../mexerica/plan-status-approval/contract'
import { localExpiration } from '../../mexerica/plan-status-approval/format'
import { StatusControls } from '../../mexerica/plan-status-approval/StatusControls'
import { PocketCard } from '../../mexerica/pocket/PocketCard'
import { toast, toastManager } from '../ui/toast'

import { NativeApprovalDetails } from './NativeApprovalDetails'
import { useRecordedApprovalDetails } from './useRecordedApprovalDetails'
import { ApprovalReplyStatus } from './ApprovalReplyStatus'
import { useTicking } from './useBotWork'
import { useToolApproval } from './useToolApproval'
import { ToolApprovalDetails } from './ToolApprovalDetails'

import type { StatusAnswer } from '../../mexerica/plan-status-approval/contract'
import type { PendingToolApproval } from './toolApprovals'

/**
 * A tool call the Bot's turn waits on, in its owner's chat with it: allowed once
 * or rejected here, as in the Bot's own panel. A reject lets the Bot go on and say
 * it did not run it. The card leaves once the Bot's runtime drops the request.
 */
export function BotChatToolApproval({
  teamId,
  botId,
  approval,
  planStatus,
  botName,
}: {
  teamId: string
  botId: string
  approval: PendingToolApproval
  planStatus?: { offer: unknown; decide: (answer: StatusAnswer) => Promise<boolean> }
  botName?: string
}) {
  const reply = useToolApproval(
    botId,
    approval.toolCallId,
    teamId,
    approval.persistent ? approval.waitId : undefined,
  )

  const details = useRecordedApprovalDetails(
    teamId,
    botId,
    approval.needsDetails ? approval.waitId : undefined,
  )
  const call = details.data?.call
  const asks = whatItAsks(call ?? approval)
  const [sent, setSent] = useState(false)
  const [pending, setPending] = useState(false)
  const failedPlanToast = useRef<string | undefined>(undefined)
  const offer = statusOffer(planStatus?.offer)
  const now = useTicking(Boolean(offer))
  // Past it, the server takes the answer for this call only.
  const durable = offer !== undefined && now < offer.waitUntil

  if (sent || (reply.result?.ok && !reply.result.late)) return null
  const decidePlan = async (answer: StatusAnswer) => {
    if (!planStatus || pending) return
    setPending(true)
    if (failedPlanToast.current) toastManager.close(failedPlanToast.current)
    try {
      if (await planStatus.decide(answer)) setSent(true)
      else failedPlanToast.current = toast.error(t('Could not send your answer'))
    } catch (error: unknown) {
      failedPlanToast.current = toast.apiError(t('Could not send your answer'), error)
    } finally {
      setPending(false)
    }
  }

  if (offer)
    return (
      <PocketCard
        data-decision-card=""
        data-tool-approval={approval.toolCallId}
        agentId={botId}
        title={t('Authorization required')}
        why={t('View progress for plan {number}', { number: offer.planRef })}
        note={[
          offer.botName,
          durable &&
            t('This request expires at {date}', { date: localExpiration(offer.waitUntil) }),
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <StatusControls
          decide={decidePlan}
          pending={pending}
          sevenDaysUntil={durable ? offer.sevenDaysUntil : undefined}
        />
      </PocketCard>
    )

  return (
    <ApprovalCard
      data-tool-approval={approval.toolCallId}
      agentId={botId}
      name={botName}
      action={asks.action}
      payment={asks.payment}
      sent={asks.sent}
      known={saysWhatItAsks(asks)}
      partial={asks.cut}
      incomplete={approval.needsDetails && (!call || typeof call.input === 'string')}
      explain={
        approval.explainable
          ? {
              id: approval.waitId,
              ask: () => api.agentExplainToolApproval(botId, approval.waitId, teamId, locale),
            }
          : undefined
      }
      automation={approval.automation && { teamId, offer: approval.automation }}
      status={<ApprovalReplyStatus {...reply} />}
      disabled={reply.sending}
      answered={reply.result?.ok}
      onAllow={() => void reply.decide('allow')}
      onDeny={() => void reply.decide('reject')}
      onAskAgain={approval.askAgain ? () => void reply.decide('again') : undefined}
    >
      <ToolApprovalDetails
        description={asks.said}
        input={asks.details}
        command={asks.command}
        changes={asks.changes}
        risk={call ? approvalMarks(call).risk : approval.risk}
      />
      {details.data?.summary && <NativeApprovalDetails summary={details.data.summary} />}
      {approval.needsDetails && !details.data && (
        <NativeApprovalDetails
          loading={!details.isError}
          onRetry={details.isError ? () => void details.refetch() : undefined}
        />
      )}
    </ApprovalCard>
  )
}
