import { Citrus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ChoosePlan } from '../billing/ChoosePlan'
import { LoadFailed } from '../../views/settings/shared'
import { CloudCustomerStatus } from './CloudCustomerStatus'

import type {
  CloudCustomerAudience,
  CloudCustomerAnswer,
  CloudCustomerOffer,
  CloudCustomerSelection,
} from '../../../shared/mexerica/cloud-customer.ts'
import type { ReadyActions } from './CloudCustomerStatus'

export function CloudCustomerContent({
  answer,
  offer,
  selection,
  isAdmin,
  busy,
  hasPurchase,
  notificationActive,
  supportNeeded,
  notice,
  choosing,
  memberCount,
  minimumPeople,
  maxPeople,
  canConfirm,
  readFailed,
  offerFailed,
  onRetryRead,
  onRetryOffer,
  onOpenPayment,
  onOpenComputer,
  onOpenSupport,
  readyActions,
  onBuy,
  onResume,
  onToggleNotification,
  onAudienceChange,
  onIntervalChange,
  onPeopleChange,
}: {
  answer: CloudCustomerAnswer
  offer?: CloudCustomerOffer
  selection: CloudCustomerSelection
  isAdmin: boolean
  busy: boolean
  hasPurchase: boolean
  notificationActive: boolean
  supportNeeded: boolean
  notice: 'quote_changed' | 'seats_below_members' | null
  /** The plan choice stays while an offer loads or is refused, so another one can be picked. */
  choosing: boolean
  memberCount?: number
  minimumPeople: number
  maxPeople?: number
  canConfirm: boolean
  readFailed: boolean
  offerFailed: boolean
  onRetryRead: () => void
  onRetryOffer: () => void
  onOpenPayment: (url: string) => void
  onOpenComputer?: (deviceId: string) => void
  onOpenSupport?: () => void
  readyActions?: ReadyActions
  onBuy: () => void
  onResume: () => void
  onToggleNotification: () => void
  onAudienceChange: (audience: CloudCustomerSelection['audience']) => void
  onIntervalChange: (interval: CloudCustomerSelection['interval']) => void
  onPeopleChange: (people: number) => void
}) {
  return (
    <section className="flex flex-col gap-4" aria-label="Cloud">
      <h2 className="flex items-center gap-2 text-[20px] font-semibold text-main">
        <Citrus aria-hidden="true" className="size-4 text-primary" /> Cloud
      </h2>
      {readFailed && <LoadFailed message={t('Couldn’t load your plan.')} onRetry={onRetryRead} />}
      {offerFailed && <LoadFailed message={t('Couldn’t load your plan.')} onRetry={onRetryOffer} />}
      <CloudCustomerStatus
        answer={answer}
        isAdmin={isAdmin}
        busy={busy}
        supportNeeded={supportNeeded}
        onOpenPayment={onOpenPayment}
        onOpenComputer={onOpenComputer}
        onResume={onResume}
        onOpenSupport={onOpenSupport}
        readyActions={readyActions}
      />
      {notice === 'quote_changed' && (
        <p role="status" className="text-[13px] text-secondary">
          {t('The offer changed. Review the new amount before buying.')}
        </p>
      )}
      {notice === 'seats_below_members' && memberCount !== undefined && (
        <p role="status" className="text-[13px] text-secondary">
          {t('Your team has {n} people; this offer supports up to {max}.', {
            n: String(memberCount),
            max: String(selection.people),
          })}
        </p>
      )}
      {memberCount !== undefined && maxPeople !== undefined && memberCount > maxPeople && (
        <p role="status" className="text-[13px] text-secondary">
          {t('Your team has {n} people; this offer supports up to {max}.', {
            n: String(memberCount),
            max: String(maxPeople),
          })}
        </p>
      )}
      {choosing && !hasPurchase && (
        <>
          {offer?.units && offer.units > 1 && (
            <p className="text-[13px] text-secondary">
              {t('Includes {n} computers.', { n: String(offer.units) })}
            </p>
          )}
          <ChoosePlan
            audience={selection.audience}
            plan="cloud"
            interval={selection.interval}
            paidSeats={selection.people}
            quote={offer ? quoteFor(offer) : null}
            isAdmin
            showPlan={false}
            minPeople={minimumPeople}
            maxPeople={maxPeople}
            confirmLabel={t('Buy')}
            canConfirm={canConfirm && !busy}
            onAudienceChange={onAudienceChange}
            onPlanChange={() => undefined}
            onIntervalChange={onIntervalChange}
            onPaidSeatsChange={onPeopleChange}
            onConfirm={onBuy}
          />
        </>
      )}
      {answer.kind === 'offer' && !isAdmin && (
        <p className="text-[13px] text-secondary">
          {t('Audience')}: {audienceLabel(answer.offer.audience)} · {t('People')}:{' '}
          {String(answer.offer.people ?? 1)} · {t('Computers')}: {String(answer.offer.units ?? 1)}{' '}
          {t('Only administrators can change the plan or add a person.')}
        </p>
      )}
      {!isAdmin && answer.kind === 'subscription' && answer.plan && (
        <p className="text-[13px] text-secondary">
          {t('Only administrators can change the plan or add a person.')}
        </p>
      )}
      {!isAdmin && answer.kind === 'unavailable' && answer.reason === 'permission' && (
        <p className="text-[13px] text-secondary">
          {t('Only administrators can change the plan or add a person.')}
        </p>
      )}
      {notificationActive && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[13px] text-secondary">
            {t('Notifications')}: {t('Active')}
          </p>
          {isAdmin && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={onToggleNotification}
            >
              {t('Remove')}
            </Button>
          )}
        </div>
      )}
      {answer.kind === 'unavailable' &&
        answer.reason === 'stock' &&
        isAdmin &&
        !notificationActive && (
          <Button type="button" variant="secondary" disabled={busy} onClick={onToggleNotification}>
            {t('Notify me')}
          </Button>
        )}
      {answer.kind === 'unavailable' && !['stock', 'permission'].includes(answer.reason) && (
        <p className="text-[13px] text-secondary">{t('Unavailable')}</p>
      )}
    </section>
  )
}

function quoteFor(offer: CloudCustomerOffer) {
  const digits =
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: offer.currency,
    }).resolvedOptions().maximumFractionDigits ?? 2

  return { amount: offer.amountMinor / 10 ** digits, currency: offer.currency }
}

function audienceLabel(audience: CloudCustomerAudience | undefined) {
  return audience === 'business' ? t('Business|cloud audience') : t('Personal')
}
