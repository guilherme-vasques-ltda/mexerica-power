import { DirectionProvider } from '@base-ui/react/direction-provider'
import { NumberField } from '@base-ui/react/number-field'
import { Slider } from '@base-ui/react/slider'
import { calculateEstimate } from '@mexerica/chat-ui'
import { useId, useState } from 'react'

import { isRtlLocale, locale, t } from '../../i18n'

import { PlanningCard } from './PlanningCard'

import type { QuantityEstimateBlock } from '@mexerica/chat-ui'

const number = new Intl.NumberFormat(locale)
const percent = new Intl.NumberFormat(locale, { style: 'percent' })

function Adjust({
  label,
  value,
  limit,
  percentage,
  onChange,
}: {
  label: string
  value: number
  limit: number
  percentage?: boolean
  onChange: (next: number) => void
}) {
  const id = useId()
  const min = percentage ? 0 : 1
  const format = (n: number) => (percentage ? percent.format(n / 100) : number.format(n))

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span id={id} dir="auto" className="min-w-0 break-words font-medium">
          {label}
        </span>
        <NumberField.Root
          value={value}
          min={min}
          max={limit}
          step={1}
          smallStep={1}
          locale={locale}
          onValueChange={(n) => {
            if (n !== null) onChange(Math.round(n))
          }}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-line-control bg-surface-raised px-2 py-1 focus-within:ring-2 focus-within:ring-line-focus"
        >
          <NumberField.Input
            aria-labelledby={id}
            className="w-16 bg-transparent text-end font-semibold tabular-nums outline-none"
          />
          {percentage && <span aria-hidden>%</span>}
        </NumberField.Root>
      </div>
      <Slider.Root
        min={min}
        max={limit}
        value={value}
        onValueChange={onChange}
        thumbAlignment="edge"
      >
        <Slider.Control className="flex h-8 cursor-pointer touch-none select-none items-center">
          <Slider.Track className="relative h-1.5 w-full rounded-full bg-line-control">
            <Slider.Indicator className="rounded-full bg-action-primary" />
            <Slider.Thumb
              aria-labelledby={id}
              getAriaValueText={(_, n) => format(n)}
              className="size-5 rounded-full border-2 border-action-primary bg-surface-raised outline-none focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-line-focus"
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
    </div>
  )
}

export function QuantityEstimate({ block }: { block: QuantityEstimateBlock }) {
  const initial = block.props
  const [values, setValues] = useState(initial)
  const {
    title,
    quantityLabel,
    groupLabel,
    extraLabel,
    resultLabel,
    quantity,
    perUnit,
    extraPercent,
    unitPrice,
    currency,
  } = values
  const { units, total } = calculateEstimate(values)
  const price = new Intl.NumberFormat(locale, { style: 'currency', currency })
  const summary = [
    `${quantityLabel}: ${number.format(quantity)}`,
    `${groupLabel}: ${number.format(perUnit)}`,
    `${extraLabel}: ${percent.format(extraPercent / 100)}`,
    `${resultLabel}: ${number.format(units)} × ${price.format(unitPrice)}`,
    `${t('Estimated cost')}: ${price.format(total)}`,
  ].join('\n')

  return (
    <PlanningCard
      type={block.type}
      title={title}
      summary={summary}
      reset={() => setValues(initial)}
    >
      <DirectionProvider direction={isRtlLocale(locale) ? 'rtl' : 'ltr'}>
        <div className="space-y-2">
          <Adjust
            label={quantityLabel}
            value={quantity}
            limit={Math.min(100000, Math.max(1000, initial.quantity * 2))}
            onChange={(quantity) => setValues({ ...values, quantity })}
          />
          <Adjust
            label={groupLabel}
            value={perUnit}
            limit={Math.min(100, Math.max(10, initial.perUnit * 2))}
            onChange={(perUnit) => setValues({ ...values, perUnit })}
          />
          <Adjust
            label={extraLabel}
            value={extraPercent}
            limit={100}
            percentage
            onChange={(extraPercent) => setValues({ ...values, extraPercent })}
          />
        </div>
      </DirectionProvider>
      <div
        aria-live="polite"
        aria-atomic="true"
        className="mt-2 flex flex-wrap justify-between gap-3 rounded-[10px] bg-surface-sunken px-4 py-3 text-[12px] text-secondary"
      >
        <div className="min-w-0">
          <div dir="auto" className="break-words">
            {resultLabel}
          </div>
          <div className="tabular-nums">
            <strong className="text-[20px] font-semibold text-main">{number.format(units)}</strong>{' '}
            × {price.format(unitPrice)}
          </div>
        </div>
        <div className="min-w-0">
          {t('Estimated cost')}
          <strong className="block break-words text-[20px] font-semibold tabular-nums text-main">
            {price.format(total)}
          </strong>
        </div>
      </div>
    </PlanningCard>
  )
}
