import { useState } from 'react'

import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { inputClasses } from '../../../views/settings/styles'
import { approxUsd, calculate, calculatorUnit, dayText } from '../cost'
import { costBlockName, costProviderName } from '../cost-names'
import { SettingsCard, SettingsRow } from '../SettingsCard'

import type { VoicePrice } from '../cost'

const rowLabel = (price: VoicePrice) =>
  [costBlockName(price.block), costProviderName(price.provider), price.models?.join(', ')]
    .filter(Boolean)
    .join(' · ')

/** "If I use X a month, it comes to about Y": worked out here, with the prices the server lists. */
export function CostCalculator({ prices }: { prices: VoicePrice[] }) {
  const [picked, setPicked] = useState('0')
  const [amount, setAmount] = useState('60')
  const price = prices[Number(picked)]

  if (!price) return null
  const unit = calculatorUnit(price)
  const total = calculate(price, Number(amount.replace(',', '.')))

  return (
    <SettingsCard
      title={t('Calculator')}
      description={t('Worked out on this computer from the list price; nothing is used or saved.')}
      footer={
        <a
          href={price.source}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-main hover:underline"
        >
          {t("Price from {provider}'s page, checked on {day}", {
            provider: costProviderName(price.provider),
            day: dayText(price.checkedAt),
          })}
        </a>
      }
    >
      <SettingsRow label={t('If I use')}>
        <AppSelect
          size="sm"
          ariaLabel={t('Service')}
          value={picked}
          onValueChange={setPicked}
          options={prices.map((row, index) => ({ value: String(index), label: rowLabel(row) }))}
        />
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            inputMode="decimal"
            value={amount}
            aria-label={
              unit === 'minutes' ? t('Minutes a month') : t('Thousand characters a month')
            }
            onChange={(event) => setAmount(event.target.value)}
            className={`${inputClasses} w-28 tabular-nums`}
          />
          <span className="text-[12px] text-tertiary">
            {unit === 'minutes' ? t('minutes a month') : t('thousand characters a month')}
          </span>
        </div>
        <p role="status" className="text-[13px] tabular-nums text-main">
          {price.upTo
            ? t('it comes to up to {amount} a month', { amount: approxUsd(total) })
            : t('it comes to {amount} a month', { amount: approxUsd(total) })}
        </p>
      </SettingsRow>
    </SettingsCard>
  )
}
