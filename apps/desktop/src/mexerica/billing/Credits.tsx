import { AlertTriangle, Citrus, Lock } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { CARD, Pill } from '../../views/settings/BillingParts'

import { formatCount, formatQuote } from './preview-format'

import type { CreditBalances, CreditLevel, CreditPack, MonthlyLimitOption } from './preview-types'

const notices: Record<
  Exclude<CreditLevel, 'normal'>,
  { title: string; tone: 'warning' | 'muted' }
> = {
  low: { title: t('Low on credits'), tone: 'warning' },
  very_low: { title: t('Very low on credits'), tone: 'warning' },
  empty: { title: t('No credits left'), tone: 'muted' },
}

export function Credits({
  balances,
  level,
  packs,
  isAdmin,
  autoTopUpEnabled,
  monthlyLimit,
  limitOptions,
  onBuyPack,
  onUseOwnAI,
  onToggleAutoTopUp,
  onMonthlyLimitChange,
}: {
  balances: CreditBalances
  level: CreditLevel
  packs: readonly CreditPack[]
  isAdmin: boolean
  autoTopUpEnabled: boolean
  monthlyLimit: string | null
  limitOptions: readonly MonthlyLimitOption[]
  onBuyPack: (packId: string) => void
  onUseOwnAI: () => void
  onToggleAutoTopUp: (enabled: boolean) => void
  onMonthlyLimitChange: (value: string | null) => void
}) {
  const idPrefix = useId()
  const notice = level === 'normal' ? null : notices[level]
  const canEnableTopUp = monthlyLimit !== null
  const options = limitOptions.map(({ value, quote }) => ({
    value,
    label: formatQuote(quote),
  }))

  return (
    <section className="flex flex-col gap-4" aria-labelledby="billing-credits-title">
      <div>
        <h2
          id="billing-credits-title"
          className="flex items-center gap-2 text-[22px] font-semibold text-main"
        >
          <Citrus size={16} className="text-primary" aria-hidden="true" />
          {t('Credits')}
        </h2>
        <p className="mt-1 text-[13px] text-secondary">
          {t('Monthly credits are used before purchased credits.')}
        </p>
      </div>

      <section className={CARD} aria-label={t('Credits')}>
        {notice && (
          <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
            <AlertTriangle size={15} className="shrink-0 text-warning" />
            <Pill tone={notice.tone}>{notice.title}</Pill>
          </div>
        )}
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-[12px] text-tertiary">{t('Credits left this month')}</dt>
            <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-main">
              {formatCount(balances.monthly)}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-tertiary">{t('Purchased credits left')}</dt>
            <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-main">
              {formatCount(balances.purchased)}
            </dd>
          </div>
        </dl>
        {level === 'empty' && (
          <div className="flex flex-col gap-2 rounded-lg bg-surface-raised p-3">
            <p className="text-[13px] font-medium text-main">{t('No credits left')}</p>
            <p className="text-[12px] text-secondary">
              {t('Buy more credits, use your own AI, or wait for renewal.')}
            </p>
            <p className="text-[12px] text-tertiary">
              {t('Your conversations and files stay available.')}
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={onUseOwnAI}>
              {t('Use your own AI')}
            </Button>
          </div>
        )}
      </section>

      <section className={CARD} aria-label={t('Credits')}>
        <h3 className="font-semibold text-main">{t('Buy credits')}</h3>
        <ul className="flex flex-col gap-2">
          {packs.map((pack, index) => {
            const packId = `${idPrefix}-pack-${index}`

            return (
              <li
                key={pack.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-raised p-3"
              >
                <span id={`${packId}-credits`} className="text-[13px] text-main">
                  {t('{n} credits', { n: formatCount(pack.credits) })}
                </span>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    <span
                      id={`${packId}-quote`}
                      className="text-[13px] tabular-nums text-secondary"
                    >
                      {formatQuote(pack.quote)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-labelledby={`${packId}-credits ${packId}-action ${packId}-quote`}
                      onClick={() => onBuyPack(pack.id)}
                    >
                      <span id={`${packId}-action`}>{t('Buy credits')}</span>
                    </Button>
                  </div>
                ) : (
                  <span id={`${packId}-quote`} className="text-[13px] text-tertiary">
                    {formatQuote(pack.quote)}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {!isAdmin && (
          <p className="flex items-center gap-2 text-[12px] text-tertiary">
            <Lock size={14} className="shrink-0" />
            {t('Only workspace administrators can buy credit packs.')}
          </p>
        )}
      </section>

      <section className={CARD} aria-label={t('Automatic top-up')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-main">{t('Automatic top-up')}</h3>
          </div>
          {isAdmin ? (
            <Switch
              checked={autoTopUpEnabled && canEnableTopUp}
              disabled={!canEnableTopUp}
              label={t('Automatic top-up')}
              onChange={onToggleAutoTopUp}
            />
          ) : (
            <span className="flex items-center gap-2 text-[12px] text-tertiary">
              <Lock size={14} className="shrink-0" />
              {t('Only administrators can change billing settings.')}
            </span>
          )}
        </div>
        {isAdmin && (
          <label className="flex flex-col gap-1 text-[12px] text-secondary">
            {t('Monthly limit')}
            <AppSelect
              value={monthlyLimit ?? ''}
              onValueChange={(value) => onMonthlyLimitChange(value || null)}
              options={options}
              placeholder={t('Choose a monthly limit')}
              ariaLabel={t('Monthly limit')}
              className="w-full sm:max-w-xs"
            />
          </label>
        )}
        {!canEnableTopUp && (
          <p className="text-[12px] text-tertiary" role="status">
            {t('A monthly limit is required to enable automatic top-up.')}
          </p>
        )}
      </section>
    </section>
  )
}
