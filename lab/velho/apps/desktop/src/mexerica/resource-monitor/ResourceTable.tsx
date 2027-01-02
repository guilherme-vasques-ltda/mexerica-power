import { ArrowDown } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { locale, t } from '../../i18n'

import type { NamedResourceRow, ResourceMetric } from './model'

type Props = {
  rows: NamedResourceRow[]
  selected: readonly string[]
  metric: ResourceMetric
  disabled: boolean
  maxed: boolean
  onSelect: (id: string, checked: boolean) => void
  onSort: (metric: ResourceMetric) => void
}

const percent = new Intl.NumberFormat(locale, { style: 'percent' })
const memory = new Intl.NumberFormat(locale, {
  style: 'unit',
  unit: 'megabyte',
  unitDisplay: 'short',
  maximumFractionDigits: 1,
})

export function ResourceTable({
  rows,
  selected,
  metric,
  disabled,
  maxed,
  onSelect,
  onSort,
}: Props) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={t('Bot resource use')} className="w-full text-start">
        <thead className="text-[12px] text-secondary">
          <tr>
            <th scope="col" className="px-2 py-2">
              <span className="sr-only">{t('Selected')}</span>
            </th>
            <th scope="col" className="px-2 py-2 text-start font-medium">
              {t('Bots and tasks')}
            </th>
            {(['cpu', 'memory'] as const).map((column) => (
              <th
                key={column}
                scope="col"
                aria-sort={metric === column ? 'descending' : undefined}
                className="px-2 text-end font-medium"
              >
                <Button size="xs" variant="ghost" onClick={() => onSort(column)}>
                  {column === 'cpu' ? t('CPU') : t('Memory')}
                  {metric === column && <ArrowDown className="size-3" aria-hidden />}
                </Button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const checked = selected.includes(row.id)

            return (
              <tr key={row.id} className={checked ? 'bg-state-selected' : 'odd:bg-surface-panel'}>
                <td className="w-8 px-2 text-center">
                  <label className="flex size-6 items-center justify-center">
                    <Checkbox
                      checked={checked}
                      aria-label={t('Select {name}', { name: row.name })}
                      disabled={disabled || (maxed && !checked)}
                      onCheckedChange={(next) => onSelect(row.id, next)}
                    />
                  </label>
                </td>
                <th scope="row" className="min-w-32 px-2 py-3 text-start">
                  <div className="break-words font-medium text-primary">{row.name}</div>
                  {row.bot && (
                    <div className="text-[12px] font-normal text-secondary">{row.bot}</div>
                  )}
                </th>
                <td className="whitespace-nowrap px-4 text-end tabular-nums">
                  {row.cpu === null ? <Missing /> : percent.format(row.cpu / 100)}
                </td>
                <td className="whitespace-nowrap px-4 text-end tabular-nums">
                  {row.memory === null ? <Missing /> : memory.format(row.memory / 1_000_000)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Missing() {
  return (
    <span className="text-tertiary">
      <span aria-hidden>—</span>
      <span className="sr-only">{t('Unavailable')}</span>
    </span>
  )
}
