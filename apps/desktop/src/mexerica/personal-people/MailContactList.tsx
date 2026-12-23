import { useRef } from 'react'

import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { useVirtualRows } from '../virtual-rows/useVirtualRows'

import type { MailSuggestion } from '../../../../../packages/personal-areas/src/people-from-mail'

export type MailRow = MailSuggestion & { chosen: boolean; fill: boolean }

/** Below this many rows every row is drawn; above it, only the ones in view. */
const VIRTUAL_FROM = 40
const ROW_HEIGHT = 71

const day = (date: string) =>
  new Date(date).toLocaleDateString(locale, { day: 'numeric', month: 'short' })

/** Who would enter People, to check one by one: nobody is joined to someone by name alone. */
export function MailContactList({
  rows,
  disabled,
  onChange,
}: {
  rows: readonly MailRow[]
  disabled: boolean
  onChange: (address: string, next: Partial<MailRow>) => void
}) {
  const list = useRef<HTMLUListElement>(null)
  const virtual = rows.length > VIRTUAL_FROM
  const { virtualizer, margin } = useVirtualRows(list, {
    count: rows.length,
    getItemKey: (index) => rows[index].address,
    estimateSize: () => ROW_HEIGHT,
    enabled: virtual,
  })
  const drawn = virtualizer.getVirtualItems()
  const first = drawn.at(0)
  const last = drawn.at(-1)
  const shown = virtual
    ? drawn.map(({ index }) => ({ row: rows[index], index }))
    : rows.map((row, index) => ({ row, index }))

  return (
    <ul
      ref={list}
      className="rounded-md border border-main"
      aria-label={t('People')}
      style={
        virtual
          ? {
              paddingTop: first ? first.start - margin : 0,
              paddingBottom: virtualizer.getTotalSize() - (last ? last.end - margin : 0),
            }
          : undefined
      }
    >
      {shown.map(({ row, index }) => (
        <li
          key={row.address}
          ref={virtual ? virtualizer.measureElement : undefined}
          data-index={index}
          aria-setsize={rows.length}
          aria-posinset={index + 1}
          className="flex items-start gap-3 border-b border-main px-3 py-2 last:border-b-0"
        >
          <Checkbox
            className="mt-2"
            aria-label={row.address}
            checked={row.chosen}
            disabled={disabled}
            onCheckedChange={(chosen) => onChange(row.address, { chosen })}
          />
          <div className="min-w-0 flex-1 space-y-1">
            {row.fill && row.into ? (
              <p className="flex h-8 items-center text-[13px] font-medium text-main">
                {row.into.name}
              </p>
            ) : (
              <input
                className={`${fieldClass} h-8`}
                aria-label={t('Name of {address}', { address: row.address })}
                value={row.name}
                maxLength={120}
                disabled={disabled}
                onChange={(event) => onChange(row.address, { name: event.target.value })}
              />
            )}
            <p className="text-[12px] text-secondary [overflow-wrap:anywhere]">
              {row.address} ·{' '}
              {t('Emails sent: {count}, last on {date}', {
                count: row.sent.toLocaleString(locale),
                date: day(row.last),
              })}
            </p>
            {row.maybe && !row.sure && (
              <p className="text-[12px] text-secondary">
                {t('This may be {name}, who is already in People.', { name: row.maybe.name })}
              </p>
            )}
          </div>
          {row.into && (
            <AppSelect
              size="sm"
              triggerClassName="w-auto max-w-[180px]"
              ariaLabel={t('Where to save {address}', { address: row.address })}
              value={row.fill ? 'fill' : 'new'}
              disabled={disabled}
              options={[
                { value: 'new', label: t('New person') },
                { value: 'fill', label: t('Add to {name}', { name: row.into.name }) },
              ]}
              onValueChange={(value) => onChange(row.address, { fill: value === 'fill' })}
            />
          )}
        </li>
      ))}
    </ul>
  )
}
