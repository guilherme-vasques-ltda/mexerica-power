import clsx from 'clsx'
import { useMemo } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

import { t } from '../../i18n'

import { buildPieSlices, formatPieNumber } from './pieSlices'

import type { ChartPayload } from '../../components/agent/chartPayload'
import type { PieSlice } from './pieSlices'

function PieTooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: { payload?: PieSlice }[]
}) {
  const slice = payload?.[0]?.payload

  if (!active || !slice) return null

  return (
    <div className="rounded-md border border-line-control bg-surface-raised px-2.5 py-1.5 text-[12px] shadow-lg">
      <div className="flex items-center gap-2">
        <span
          className="inline-block size-2 shrink-0 rounded-sm"
          style={{ backgroundColor: slice.color }}
        />
        <span className="font-medium text-main">{slice.name}</span>
      </div>
      <div className="mt-0.5 font-mono text-secondary">
        {formatPieNumber(slice.value)} ({slice.percentage}%)
      </div>
    </div>
  )
}

/** Pie and donut chart body using Recharts, with theme palette, % legend, and donut center total. */
export function PieChartView({
  payload,
  className,
  fill = false,
}: {
  payload: ChartPayload
  className?: string
  fill?: boolean
}) {
  const isDonut = payload.type === 'donut'
  const otherLabel = t('Other')
  const computed = useMemo(() => buildPieSlices(payload, otherLabel), [payload, otherLabel])

  if (!computed) return null

  return (
    <div className={clsx('flex w-full flex-col gap-2', fill && 'h-full', className)}>
      <div className={clsx('relative w-full', fill ? 'min-h-0 flex-1' : 'h-56')}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={computed.slices}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={isDonut ? '56%' : 0}
              outerRadius="82%"
              paddingAngle={computed.slices.length > 1 ? 1.5 : 0}
              stroke="rgb(var(--color-surface-sheet))"
              strokeWidth={1.5}
              isAnimationActive={false}
            >
              {computed.slices.map((slice) => (
                <Cell key={slice.name} fill={slice.color} />
              ))}
            </Pie>
            <Tooltip content={<PieTooltipContent />} />
          </PieChart>
        </ResponsiveContainer>
        {isDonut && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] text-tertiary">{t('Total')}</span>
            <span className="font-mono text-[15px] font-semibold text-main">
              {formatPieNumber(computed.total)}
            </span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 pb-1 text-[11.5px] text-secondary">
        {computed.slices.map((slice) => (
          <div key={slice.name} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block size-2 shrink-0 rounded-sm"
              style={{ backgroundColor: slice.color }}
            />
            <span className="max-w-[160px] truncate text-main">{slice.name}</span>
            <span className="font-mono text-tertiary">{slice.percentage}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}
