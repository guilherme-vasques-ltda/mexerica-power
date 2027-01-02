// A list of files on the undo page: the name in the folder, what the round did and why one is
// left out (MEP-1305).
import { Checkbox } from '../../../components/ui/checkbox'
import { locale } from '../../../i18n'
import { formatSize } from '../../files/contract'

import { changeText, reasonText } from './skipCopy'
import { itemKey } from './useCheckpoints'

import type { UndoItem } from '../../../../shared/mexerica/turn-undo-screen'

function sizes(item: UndoItem) {
  const size = (bytes?: number) => (bytes === undefined ? '' : formatSize(bytes, locale))

  if (item.change === 'created') return size(item.afterSize)
  if (item.change === 'deleted') return size(item.beforeSize)

  return [size(item.beforeSize), size(item.afterSize)].filter(Boolean).join(' → ')
}

export function UndoItems({
  title,
  items,
  picked,
  onPick,
}: {
  title: string
  items: UndoItem[]
  picked?: Set<string>
  onPick?: (key: string, on: boolean) => void
}) {
  return (
    <section className="mt-6">
      <h2 className="text-[14px] font-semibold text-main">{title}</h2>
      <ul className="mt-2 divide-y divide-line-control/70 rounded-xl border border-line-control/70 bg-surface-raised px-4">
        {items.map((item) => (
          <li key={itemKey(item)} className="flex items-start gap-3 py-2.5">
            {picked && onPick && (
              <Checkbox
                className="mt-0.5"
                aria-label={item.rel}
                checked={picked.has(itemKey(item))}
                onCheckedChange={(on) => onPick(itemKey(item), on)}
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="break-all font-mono text-[12.5px] text-main" dir="ltr">
                {item.rel}
              </p>
              <p className="mt-0.5 text-[12px] text-tertiary">
                {item.reason ? reasonText(item) : changeText(item.change)}
              </p>
            </div>
            <span className="shrink-0 text-[12px] tabular-nums text-tertiary">{sizes(item)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
