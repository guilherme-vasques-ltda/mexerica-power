import { Citrus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { RangeSwitch } from '../../components/ui/range-switch'
import { t } from '../../i18n'
import { CARD } from '../../views/settings/BillingParts'

import { formatCount, formatQuote, planName } from './preview-format'

import type { BillingQuote, PlanAudience, PlanInterval, PlanKind } from './preview-types'

export function ChoosePlan({
  audience,
  plan,
  interval,
  paidSeats,
  quote,
  isAdmin,
  onAudienceChange,
  onPlanChange,
  onIntervalChange,
  onPaidSeatsChange,
  onConfirm,
  showPlan = true,
  minPeople = 1,
  maxPeople,
  confirmLabel,
  canConfirm = true,
}: {
  audience: PlanAudience
  plan: PlanKind
  interval: PlanInterval
  paidSeats: number
  quote: BillingQuote | null
  isAdmin: boolean
  onAudienceChange: (value: PlanAudience) => void
  onPlanChange: (value: PlanKind) => void
  onIntervalChange: (value: PlanInterval) => void
  onPaidSeatsChange: (value: number) => void
  onConfirm: () => void
  showPlan?: boolean
  minPeople?: number
  maxPeople?: number
  confirmLabel?: string
  canConfirm?: boolean
}) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="billing-choose-plan-title">
      <div>
        <h2
          id="billing-choose-plan-title"
          className="flex items-center gap-2 text-[22px] font-semibold text-main"
        >
          <Citrus size={16} className="text-primary" aria-hidden="true" />
          {t('Choose a plan')}
        </h2>
        <p className="mt-1 text-[13px] text-secondary">
          {t('Choose the plan and people for this team.')}
        </p>
      </div>

      <div className={CARD}>
        <div className="flex flex-col gap-4">
          <RangeSwitch
            label={t('Audience')}
            options={[
              { value: 'personal', label: t('Personal') },
              { value: 'business', label: t('Business|cloud audience') },
            ]}
            value={audience}
            onChange={(value) => onAudienceChange(value as PlanAudience)}
          />
          {showPlan && (
            <RangeSwitch
              label={t('Plan')}
              options={[
                { value: 'cloud', label: planName('cloud') },
                { value: 'cloud_ai', label: planName('cloud_ai') },
              ]}
              value={plan}
              onChange={(value) => onPlanChange(value as PlanKind)}
            />
          )}
          <RangeSwitch
            label={t('Billing period')}
            options={[
              { value: 'month', label: t('Monthly') },
              { value: 'year', label: t('Yearly|billing') },
            ]}
            value={interval}
            onChange={(value) => onIntervalChange(value as PlanInterval)}
          />
          {audience === 'business' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-main">{t('People')}</span>
              <div className="flex items-center gap-2" role="group" aria-label={t('People')}>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  aria-label={t('Decrease people')}
                  disabled={paidSeats <= minPeople}
                  onClick={() => onPaidSeatsChange(Math.max(minPeople, paidSeats - 1))}
                >
                  −
                </Button>
                <output className="min-w-8 text-center tabular-nums text-main">
                  {formatCount(paidSeats)}
                </output>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  aria-label={t('Increase people')}
                  disabled={maxPeople !== undefined && paidSeats >= maxPeople}
                  onClick={() => onPaidSeatsChange(Math.min(maxPeople ?? Infinity, paidSeats + 1))}
                >
                  +
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <section className={CARD} aria-label={t('Total')}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] text-secondary">{t('Total')}</span>
          {quote ? (
            <output className="flex flex-wrap items-baseline gap-2" aria-live="polite">
              <span className="text-[20px] font-semibold text-main">{formatQuote(quote)}</span>
              <span className="text-[12px] text-secondary">
                {interval === 'year' ? t('per year') : t('per month')}
              </span>
            </output>
          ) : (
            <span role="status" className="text-[13px] text-tertiary">
              {t('Loading…')}
            </span>
          )}
        </div>
        {isAdmin ? (
          <Button type="button" disabled={!quote || !canConfirm} onClick={onConfirm}>
            {confirmLabel ?? t('Continue')}
          </Button>
        ) : (
          <p className="text-[12px] text-tertiary">
            {t('Only administrators can change the plan or add a person.')}
          </p>
        )}
      </section>
    </section>
  )
}
