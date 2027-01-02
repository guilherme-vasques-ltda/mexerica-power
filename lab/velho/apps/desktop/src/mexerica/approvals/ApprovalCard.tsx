import { forwardRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ApprovalExplain } from '../approval-explain/ApprovalExplain'
import { payLabel, paymentTitle } from '../payment-card/payment'
import { PaymentAsked, PaymentSent } from '../payment-card/PaymentAsked'
import { PaymentKeptInSight } from '../payment-card/PaymentKeptInSight'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { AlwaysInAutomation } from '../trigger-editor/AlwaysInAutomation'

import { UnknownApproval } from './UnknownApproval'

import type { ApprovalExplanation } from '../../api/agent-chat-types'
import type { Payment } from '../payment-card/payment-field'
import type { PocketCardProps } from '../pocket/PocketCard'
import type { AutomationOffer } from '../trigger-editor/automationAction'
import type { ReactNode } from 'react'

type ApprovalCardProps = Omit<PocketCardProps, 'title' | 'why' | 'note'> & {
  /** The Agent that asks. */
  name?: string
  /** What would be done, whole; null when nothing says it. */
  action: string | null
  /** A payment, which the card says in its own words in place of the action. */
  payment?: Payment
  /** What the service receives, folded under a payment. */
  sent?: unknown
  /** Why it asks now, beside the action. */
  reason?: string
  /** False when the card cannot say what would be done: it then offers no Approve. */
  known?: boolean
  /** It says something, but not all of it reached this screen. */
  partial?: boolean
  /** Asks for the request in plain words, where the server offers it (MEP-1830). */
  explain?: { id: string; ask: () => Promise<ApprovalExplanation> }
  beforeDetails?: ReactNode
  wrapDetails?: (content: ReactNode) => ReactNode
  automation?: { teamId: string; offer: AutomationOffer }
  /** How the answer went, beside the choice. */
  status?: ReactNode
  /** An answer is on its way. */
  disabled?: boolean
  /** Part of what it asks is still to come, so it can only be refused. */
  incomplete?: boolean
  /** It was answered: no choice is left. */
  answered?: boolean
  hints?: { allow: string; deny: string }
  /** Absent where it can only be refused. */
  onAllow?: () => void
  onDeny: () => void
  onAskAgain?: () => void
}

/**
 * A request to allow an action, the same wherever it is answered: who asks, the whole action, and
 * in the pocket exactly what would run with one choice to make. `children` is always in sight.
 */
export const ApprovalCard = forwardRef<HTMLDivElement, ApprovalCardProps>(function ApprovalCard(
  {
    name,
    action,
    payment: paid,
    sent,
    reason,
    known = true,
    partial,
    explain,
    beforeDetails,
    wrapDetails,
    automation,
    status,
    disabled,
    incomplete,
    answered,
    hints,
    onAllow,
    onDeny,
    onAskAgain,
    children,
    ...card
  },
  ref,
) {
  // Cut on its way, it is not all there to approve, so it is told as any other.
  const payment = known ? paid : undefined
  const said = payment ? null : action
  const asks = name ? t('{name} needs your OK', { name }) : t('Needs your OK')
  const unexplained = name
    ? t('{name} sent a request without explaining it', { name })
    : t('A request that does not say what it would do')

  const detail = (
    <>
      <div className="flex flex-col gap-2 empty:hidden">{children}</div>
      {/* What was explained belongs to that request alone, never to the next one of the same step. */}
      {known && !answered && explain && <ApprovalExplain key={explain.id} onAsk={explain.ask} />}
    </>
  )

  return (
    <PocketCard
      ref={ref}
      data-decision-card=""
      title={payment ? paymentTitle(payment, name) : known || partial ? asks : unexplained}
      why={
        (said ?? reason) && (
          <>
            {said && (
              <span className="block text-main">{t('“{action}”|approval', { action: said })}</span>
            )}
            {reason && <span className="block">{reason}</span>}
          </>
        )
      }
      note={
        answered
          ? undefined
          : payment
            ? t('Nothing is paid before your answer.')
            : t('Nothing runs before your answer.')
      }
      {...card}
      {...(payment && { details: () => <PaymentSent payment={payment} input={sent} /> })}
    >
      <div className={payment ? undefined : '[&>:empty+*]:mt-0'}>
        {payment && <PaymentAsked payment={payment} />}
        {beforeDetails}
        {wrapDetails ? wrapDetails(detail) : detail}
        {!known && !answered && <UnknownApproval {...{ partial, disabled, onAskAgain, onDeny }} />}
        {payment && !answered && <PaymentKeptInSight payment={payment} />}
        {known && !answered && (
          <PocketActions>
            <Button
              size="sm"
              type="button"
              disabled={disabled || incomplete}
              title={hints?.allow}
              onClick={onAllow}
            >
              {payment ? payLabel(payment) : t('Approve once')}
            </Button>
            {automation && (
              <AlwaysInAutomation
                {...automation}
                disabled={disabled || incomplete}
                onAllowed={() => onAllow?.()}
              />
            )}
            <Button
              size="sm"
              type="button"
              variant="secondary"
              disabled={disabled}
              title={hints?.deny}
              onClick={onDeny}
            >
              {payment ? t("Don't pay") : t('Deny')}
            </Button>
          </PocketActions>
        )}
        {status}
      </div>
    </PocketCard>
  )
})
