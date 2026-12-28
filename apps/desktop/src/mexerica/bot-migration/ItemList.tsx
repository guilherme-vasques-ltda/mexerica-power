// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

type Props<T, K extends string | number> = {
  title: string
  items: T[]
  value: (item: T, index: number) => K
  label: (item: T) => ReactNode
  limit: number
  selected?: K[]
  change: (keys: K[]) => void
  disabled: boolean
}

export function ItemList<T, K extends string | number>({
  title,
  items,
  value,
  label,
  limit,
  selected,
  change,
  disabled,
}: Props<T, K>) {
  const [open, setOpen] = useState(false)

  if (!items.length) return null
  const total = items.length
  const picked = new Set(selected)
  const canSelectAll = !picked.size && total <= limit

  function toggle(key: K, checked: boolean) {
    if (checked) picked.add(key)
    else picked.delete(key)
    // Preserve source order when the same selection is made in a different click order.
    change(items.map(value).filter((item) => picked.has(item)))
  }

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer py-1 text-secondary">
        {selected
          ? t('{title} ({selected}/{total} selected)', { title, selected: picked.size, total })
          : `${title} · ${total}`}
        {total > limit && (
          <span className="ms-2 text-status-warning">
            {t('Select up to {count} at a time.', { count: limit })}
          </span>
        )}
      </summary>
      {open && (
        <div role="group" aria-label={title} className="space-y-1 py-1 ps-4">
          {selected && total > 1 && (canSelectAll || picked.size > 0) && (
            <Button
              variant="ghost"
              size="xs"
              disabled={disabled}
              onClick={() => change(canSelectAll ? items.map(value) : [])}
            >
              {canSelectAll ? t('Select all') : t('Clear selection')}
            </Button>
          )}
          {items.map((item, index) => {
            const key = value(item, index)
            const checked = picked.has(key)

            return selected ? (
              <label key={key} className="flex items-start gap-2 py-1">
                <Checkbox
                  checked={checked}
                  disabled={disabled || (!checked && picked.size >= limit)}
                  onCheckedChange={(next) => toggle(key, next)}
                />
                <span className="min-w-0 whitespace-pre-wrap" dir="auto">
                  {label(item)}
                </span>
              </label>
            ) : (
              <p key={key} className="whitespace-pre-wrap" dir="auto">
                {label(item)}
              </p>
            )
          })}
        </div>
      )}
    </details>
  )
}
