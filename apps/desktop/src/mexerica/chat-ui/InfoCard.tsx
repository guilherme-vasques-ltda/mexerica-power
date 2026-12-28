import clsx from 'clsx'
import { ArrowDown, ArrowRight, ArrowUp, Quote } from 'lucide-react'
import { useContext } from 'react'

import { IndicatorQuote, quoteIndicator } from '../chat-quote/indicatorQuote'

import { t } from '../../i18n'

import { deltaTone, formatAsOf, formatStatValue } from './infoCardFormat'

import type { InfoCardDelta } from './infoCardFormat'
import type { InfoCardBlock, InfoCardStat } from '@mexerica/chat-ui'

const ARROWS = { up: ArrowUp, down: ArrowDown, flat: ArrowRight }

const DIRECTION_LABEL = {
  up: () => t('Up|trend'),
  down: () => t('Down|trend'),
  flat: () => t('No change|trend'),
}

function DeltaBadge({ delta }: { delta: InfoCardDelta }) {
  const Icon = ARROWS[delta.direction]
  const tone = deltaTone(delta)

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-0.5 text-[12px] font-medium tabular-nums',
        tone === 'good' && 'text-status-success',
        tone === 'bad' && 'text-status-danger',
        tone === 'neutral' && 'text-tertiary',
      )}
    >
      <Icon aria-hidden className="size-3" strokeWidth={2} />
      <span className="sr-only">{DIRECTION_LABEL[delta.direction]()} </span>
      {delta.value}
    </span>
  )
}

function Stat({ stat, period, title }: { stat: InfoCardStat; period?: string; title: string }) {
  const quote = useContext(IndicatorQuote)
  const value = formatStatValue(stat.value)
  const delta = stat.delta && [DIRECTION_LABEL[stat.delta.direction](), stat.delta.value].join(' ')
  const amount = (
    <span className="text-[22px] font-bold leading-none text-main tabular-nums">{value}</span>
  )

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="truncate text-[12px] text-tertiary" title={stat.label}>
        {stat.label}
      </dt>
      <dd className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        {quote ? (
          <button
            type="button"
            aria-label={[t('Quote'), stat.label, value, stat.unit].filter(Boolean).join(' ')}
            title={t('Quote')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-tertiary hover:text-main focus-visible:outline-2"
            onClick={(e) =>
              quoteIndicator(
                e.currentTarget,
                [stat.label, value, stat.unit, delta, period, title],
                quote,
              )
            }
          >
            {amount}
            <Quote aria-hidden className="size-3.5" />
          </button>
        ) : (
          amount
        )}
        {stat.unit && <span className="text-[12px] text-secondary">{stat.unit}</span>}
        {stat.delta && <DeltaBadge delta={stat.delta} />}
      </dd>
    </div>
  )
}

/** info-card@1 (MEP-1092): a short summary with a few big numbers, drawn from Bot data as text only. */
export function InfoCard({ block }: { block: InfoCardBlock }) {
  const { title, subtitle, stats, source, asOf } = block.props
  const meta = [source, asOf ? formatAsOf(asOf) : undefined].filter(Boolean).join(' · ')

  return (
    <section
      aria-label={title}
      className="my-2 rounded-xl border border-line-control bg-surface-muted p-4"
    >
      <h3 className="text-[14px] font-medium text-main">{title}</h3>
      {subtitle && <p className="mt-0.5 text-[12.5px] text-tertiary">{subtitle}</p>}
      <dl className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-4">
        {stats.map((stat, i) => (
          <Stat
            key={`${String(i)}-${stat.label}`}
            stat={stat}
            title={title}
            period={asOf ? formatAsOf(asOf) : subtitle}
          />
        ))}
      </dl>
      {meta && <p className="mt-3 text-[12px] text-tertiary">{meta}</p>}
    </section>
  )
}
