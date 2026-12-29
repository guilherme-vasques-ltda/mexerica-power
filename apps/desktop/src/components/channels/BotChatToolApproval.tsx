// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ShieldCheck } from 'lucide-react'
import { useRef, useState } from 'react'
import { api } from '../../api'
import { locale, t } from '../../i18n'
import { ApprovalExplain } from '../../mexerica/approval-explain/ApprovalExplain'
import { saysWhatItAsks, whatItAsks } from '../../mexerica/approvals/what-it-asks'
import { UnknownApproval } from '../../mexerica/approvals/UnknownApproval'
import { approvalSentence } from '../../mexerica/chat/approval-copy'
import { statusOffer } from '../../mexerica/plan-status-approval/contract'
import { localExpiration } from '../../mexerica/plan-status-approval/format'
import { StatusControls } from '../../mexerica/plan-status-approval/StatusControls'
import { AlwaysInAutomation } from '../../mexerica/trigger-editor/AlwaysInAutomation'
import { Button } from '../ui/button'
import { toast, toastManager } from '../ui/toast'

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

  const asks = whatItAsks(approval)
  const known = saysWhatItAsks(asks)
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

  return (
    <div
      data-decision-card=""
      data-tool-approval={approval.toolCallId}
      className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2.5"
    >
      <div className="flex items-start gap-1.5 text-[12px] text-main">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-warning" strokeWidth={2} />
        <span className="min-w-0 break-words">
          {offer ? t('Authorization required') : approvalSentence(asks.action, botName)}
        </span>
      </div>
      {offer ? (
        <>
          <p className="mt-1 text-xs text-main">
            {t('View progress for plan {number}', { number: offer.planRef })}
          </p>
          <p className="mt-1 text-xs text-secondary">
            {[
              offer.botName,
              durable &&
                t('This request expires at {date}', { date: localExpiration(offer.waitUntil) }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <StatusControls
            decide={decidePlan}
            pending={pending}
            sevenDaysUntil={durable ? offer.sevenDaysUntil : undefined}
          />
        </>
      ) : (
        <>
          <ToolApprovalDetails
            description={approval.description === asks.action ? undefined : approval.description}
            input={asks.command ?? asks.details}
            command={asks.command !== undefined}
            risk={approval.risk}
          />
          {known && approval.explainable && !reply.result?.ok && (
            <ApprovalExplain
              onAsk={() => api.agentExplainToolApproval(botId, approval.waitId, teamId, locale)}
            />
          )}
          <ApprovalReplyStatus {...reply} />
        </>
      )}
      {!offer && !known && !reply.result?.ok && (
        <UnknownApproval
          disabled={reply.sending}
          onAskAgain={approval.askAgain && (() => void reply.decide('again'))}
          onDeny={() => void reply.decide('reject')}
        />
      )}
      {!offer && known && !reply.result?.ok && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            type="button"
            disabled={reply.sending}
            onClick={() => void reply.decide('allow')}
          >
            {t('Approve once')}
          </Button>
          {approval.automation && (
            <AlwaysInAutomation
              teamId={teamId}
              offer={approval.automation}
              disabled={reply.sending}
              onAllowed={() => void reply.decide('allow')}
            />
          )}
          <button
            type="button"
            disabled={reply.sending}
            onClick={() => void reply.decide('reject')}
            className="inline-flex h-8 items-center rounded-md px-3 text-[12px] font-medium text-tertiary transition-colors hover:text-status-danger"
          >
            {t('Deny')}
          </button>
        </div>
      )}
    </div>
  )
}
