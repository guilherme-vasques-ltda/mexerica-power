import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { formatCount, formatLocalDateTime, formatQuote } from '../billing/preview-format'
import { cloudDisplayStatus } from './cloud-customer'

import type {
  CloudCustomerAudience,
  CloudCustomerAnswer,
  CloudCustomerOffer,
} from '../../../shared/mexerica/cloud-customer.ts'
import type { CloudDisplayStatus } from './cloud-customer'
import type { ReactNode } from 'react'

/** What goes around the buttons that open the computers, once they are ready. */
export type ReadyActions = (deviceIds: string[], open: ReactNode) => ReactNode

function statusLabel(status: CloudDisplayStatus): string {
  switch (status) {
    case 'waiting_payment':
      return t('Awaiting payment')
    case 'confirming':
      return t('Confirming payment')
    case 'preparing':
      return t('Preparing')
    case 'connecting':
      return t('Connecting')
    case 'ready':
      return t('Ready')
    case 'payment_late':
      return t('Payment due|billing')
    case 'suspended':
      return t('Suspended')
    case 'needs_support':
      return t('Needs support')
    case 'ending':
      return t('Ending')
    case 'ended':
      return t('Ended')
    case 'refund_requested':
      return t('Refund in progress')
    case 'refunded':
      return t('Refunded')
  }
}

function offerPrice(offer: CloudCustomerOffer) {
  const fractionDigits =
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: offer.currency,
    }).resolvedOptions().maximumFractionDigits ?? 2

  return formatQuote({ amount: offer.amountMinor / 10 ** fractionDigits, currency: offer.currency })
}

function audienceLabel(audience: CloudCustomerAudience) {
  return audience === 'business' ? t('Business|cloud audience') : t('Personal')
}

export function CloudCustomerStatus({
  answer,
  isAdmin,
  busy,
  supportNeeded,
  onOpenPayment,
  onOpenComputer,
  onResume,
  onOpenSupport,
  readyActions,
}: {
  answer: CloudCustomerAnswer
  isAdmin: boolean
  busy: boolean
  supportNeeded?: boolean
  onOpenPayment: (url: string) => void
  onOpenComputer?: (deviceId: string) => void
  onResume: () => void
  onOpenSupport?: () => void
  readyActions?: ReadyActions
}) {
  const status = supportNeeded ? 'needs_support' : cloudDisplayStatus(answer)
  const plan = answer.kind === 'hidden' ? undefined : answer.plan
  const computers = answer.kind === 'hidden' ? undefined : answer.computers
  const purchase = answer.kind === 'hidden' ? undefined : answer.purchase
  const resumeOffer = answer.kind === 'hidden' ? undefined : answer.resumeOffer
  const paymentUrl = status === 'waiting_payment' ? purchase?.paymentUrl : undefined
  const isSubscription = answer.kind === 'subscription'

  const open =
    status === 'ready' && computers?.length && onOpenComputer
      ? computers.map(({ deviceId }, index) => (
          <Button
            key={deviceId}
            type="button"
            variant="secondary"
            aria-label={
              computers.length === 1
                ? t('Open computer')
                : t('Open computer {n}', { n: formatCount(index + 1) })
            }
            onClick={() => onOpenComputer(deviceId)}
          >
            {computers.length === 1
              ? t('Open computer')
              : t('Open computer {n}', { n: String(index + 1) })}
          </Button>
        ))
      : null

  if (!status && !plan && !paymentUrl) return null

  return (
    <section
      aria-labelledby="cloud-customer-status-title"
      className="rounded-xl border border-subtle p-4"
    >
      {status && (
        <h2 id="cloud-customer-status-title" className="text-[17px] font-semibold text-main">
          {statusLabel(status)}
        </h2>
      )}
      {plan && (
        <p className="mt-2 text-[13px] text-secondary">
          {t('Audience')}: {audienceLabel(plan.audience)} · {t('People')}:{' '}
          {formatCount(plan.people)} · {t('Computers')}: {formatCount(plan.units)} ·{' '}
          {plan.interval === 'year' ? t('Yearly|billing') : t('Monthly')}
          {isAdmin && plan.amountMinor !== undefined && plan.currency && (
            <>
              {' '}
              ·{' '}
              {offerPrice({ revision: '', currency: plan.currency, amountMinor: plan.amountMinor })}
            </>
          )}
        </p>
      )}
      {isSubscription && answer.refund?.status === 'requested' && status !== 'refund_requested' && (
        <p className="mt-2 text-[13px] text-secondary">{t('Refund in progress')}</p>
      )}
      {isSubscription &&
        answer.status === 'renewalDue' &&
        answer.graceUntil &&
        !answer.suspended && (
          <p className="mt-2 text-[13px] text-secondary">
            {t('The computer works until {date}.', {
              date: formatLocalDateTime(answer.graceUntil),
            })}
          </p>
        )}
      {status === 'suspended' && (
        <p className="mt-2 text-[13px] text-secondary">
          {t('The computer is stopped. Files are waiting for payment.')}
        </p>
      )}
      {isSubscription && answer.status === 'ending' && answer.periodEnd && (
        <p className="mt-2 text-[13px] text-secondary">
          {t('Ends on|billing')}: {formatLocalDateTime(answer.periodEnd)}
        </p>
      )}
      {isSubscription && answer.status === 'ended' && answer.keepUntil && (
        <p className="mt-2 text-[13px] text-secondary">
          {t('Data kept until')}: {formatLocalDateTime(answer.keepUntil)}
          {resumeOffer && isAdmin && (
            <>
              {' '}
              · {offerPrice(resumeOffer)}{' '}
              {resumeOffer.interval === 'year' ? t('per year') : t('per month')}
            </>
          )}
        </p>
      )}
      {status === 'needs_support' && (
        <p className="mt-2 text-[13px] text-secondary">{t('Contact support')}</p>
      )}
      {paymentUrl && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-secondary">{t('Checkout opens in your browser.')}</span>
          <Button type="button" variant="secondary" onClick={() => onOpenPayment(paymentUrl)}>
            {t('Open')}
          </Button>
        </div>
      )}
      {open &&
        computers &&
        (readyActions?.(
          computers.map(({ deviceId }) => deviceId),
          open,
        ) ?? <div className="mt-3 flex flex-wrap gap-2">{open}</div>)}
      {isSubscription &&
        answer.status === 'ended' &&
        answer.keepUntil &&
        resumeOffer &&
        isAdmin &&
        !supportNeeded && (
          <Button className="mt-3" type="button" disabled={busy} onClick={onResume}>
            {t('Resume')}
          </Button>
        )}
      {status === 'needs_support' && onOpenSupport && (
        <Button className="mt-3" type="button" variant="secondary" onClick={onOpenSupport}>
          {t('Support')}
        </Button>
      )}
    </section>
  )
}
