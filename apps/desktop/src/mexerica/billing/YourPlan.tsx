import { Citrus, Lock } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CARD, Pill } from '../../views/settings/BillingParts'

import {
  formatCount,
  formatLocalDateTime,
  formatRenewalDate,
  paymentStateLabel,
  paymentStateTone,
  planName,
} from './preview-format'

import type { PlanSummary } from './preview-types'

export function YourPlan({
  plan,
  isAdmin,
  onChangePlan,
  onAddPerson,
}: {
  plan: PlanSummary
  isAdmin: boolean
  onChangePlan: () => void
  onAddPerson: () => void
}) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="billing-your-plan-title">
      <div>
        <h2
          id="billing-your-plan-title"
          className="flex items-center gap-2 text-[22px] font-semibold text-main"
        >
          <Citrus size={16} className="text-primary" aria-hidden="true" />
          {t('Your plan')}
        </h2>
        <p className="mt-1 text-[13px] text-secondary">
          {t('{audience} · {plan}', {
            audience: plan.audience === 'business' ? t('Business|cloud audience') : t('Personal'),
            plan: planName(plan.plan),
          })}
        </p>
      </div>

      <section className={CARD} aria-label={t('Your plan')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-main">{t('Status')}</span>
          <Pill tone={paymentStateTone(plan.paymentState)}>
            {paymentStateLabel(plan.paymentState)}
          </Pill>
        </div>
        <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="text-[12px] text-tertiary">
              {plan.paymentState === 'ending' ? t('Ends on|billing') : t('Renewal date')}
            </dt>
            <dd className="mt-0.5 text-main">
              <time dateTime={new Date(plan.periodEnd).toISOString()}>
                {formatRenewalDate(plan.periodEnd)}
              </time>
            </dd>
          </div>
          {plan.paymentState === 'suspended' && plan.keepUntil && (
            <div>
              <dt className="text-[12px] text-tertiary">{t('Data kept until')}</dt>
              <dd className="mt-0.5 text-main">
                <time dateTime={new Date(plan.keepUntil).toISOString()}>
                  {formatLocalDateTime(plan.keepUntil)}
                </time>
              </dd>
            </div>
          )}
          <div>
            <dt className="text-[12px] text-tertiary">{t('People used and paid for')}</dt>
            <dd className="mt-0.5 tabular-nums text-main">
              {formatCount(plan.seatsUsed)} / {formatCount(plan.paidSeats)}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-tertiary">{t('Credits left this month')}</dt>
            <dd className="mt-0.5 tabular-nums text-main">{formatCount(plan.credits.monthly)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-tertiary">{t('Purchased credits left')}</dt>
            <dd className="mt-0.5 tabular-nums text-main">{formatCount(plan.credits.purchased)}</dd>
          </div>
        </dl>
      </section>

      {isAdmin ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={onChangePlan}>
            {t('Change plan')}
          </Button>
          <Button type="button" onClick={onAddPerson}>
            {t('Add a person')}
          </Button>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-[12px] text-tertiary">
          <Lock size={14} className="shrink-0" />
          {t('Only administrators can change the plan or add a person.')}
        </p>
      )}
    </section>
  )
}
