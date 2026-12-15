import { ShieldCheck } from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { statusOffer } from '../../mexerica/plan-status-approval/contract'
import { localExpiration } from '../../mexerica/plan-status-approval/format'
import { StatusControls } from '../../mexerica/plan-status-approval/StatusControls'
import { Button } from '../ui/button'
import { toast, toastManager } from '../ui/toast'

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
}: {
  teamId: string
  botId: string
  approval: PendingToolApproval
  planStatus?: { offer: unknown; decide: (answer: StatusAnswer) => Promise<boolean> }
}) {
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)
  const failedPlanToast = useRef<string | undefined>(undefined)

  if (sent) return null
  const offer = statusOffer(planStatus?.offer)
  const title = approval.title
    ? t('Authorization required — {reason}', { reason: approval.title })
    : t('Authorization required')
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
  const decide = (decision: 'allow' | 'reject') => {
    setSent(true)
    setFailed(false)
    api.agentDecideToolApproval(botId, approval.toolCallId, teamId, decision).catch(() => {
      setSent(false)
      setFailed(true)
    })
  }

  return (
    <div
      data-decision-card=""
      data-tool-approval={approval.toolCallId}
      className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2.5"
    >
      <div className="flex items-start gap-1.5 text-[12px] text-main">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-warning" strokeWidth={2} />
        <span className="min-w-0 break-words">{offer ? t('Authorization required') : title}</span>
      </div>
      {offer ? (
        <>
          <p className="mt-1 text-xs text-main">
            {t('View progress for plan {number}', { number: offer.planRef })}
          </p>
          <p className="mt-1 text-xs text-secondary">
            {offer.botName && `${offer.botName} · `}
            {t('This request expires at {date}', { date: localExpiration(offer.waitUntil) })}
          </p>
          <StatusControls
            decide={decidePlan}
            pending={pending}
            sevenDaysUntil={offer.sevenDaysUntil}
          />
        </>
      ) : (
        <ToolApprovalDetails description={approval.description} input={approval.input} />
      )}
      {failed && (
        <div className="mt-1.5 text-[12px] text-status-danger">
          {t('Could not send your answer')}
        </div>
      )}
      {!offer && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button size="sm" type="button" onClick={() => decide('allow')}>
            {t('Approve once')}
          </Button>
          <button
            type="button"
            onClick={() => decide('reject')}
            className="inline-flex h-8 items-center rounded-md px-3 text-[12px] font-medium text-tertiary transition-colors hover:text-status-danger"
          >
            {t('Deny')}
          </button>
        </div>
      )}
    </div>
  )
}
