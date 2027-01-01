// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ListOrdered } from 'lucide-react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { BarNumbers } from '../../../../../packages/skyberga/src/bar.ts'

export type NumbersAct = 'show' | 'hide' | 'next' | 'previous'

/** Asks for the numbers, beside Point. */
export function ShowNumbersButton({ onNumbers }: { onNumbers: (act: NumbersAct) => void }) {
  return (
    <Button data-bar-numbers size="xs" variant="secondary" onClick={() => onNumbers('show')}>
      <ListOrdered aria-hidden size={13} />
      {sky('Show numbers')}
    </Button>
  )
}

/** Under the bar while numbers are on screen: which ones, the others and the way out. */
export function NumbersRow({
  numbers: { state, from, to, total = 0 },
  onNumbers,
}: {
  numbers: BarNumbers
  onNumbers: (act: NumbersAct) => void
}) {
  if (state === 'clicking' || state === 'clicked') return null
  const paged =
    state !== 'changed' && from !== undefined && to !== undefined && total > to - from + 1

  return (
    <div data-numbers-row className="mx-2.5 mb-2 flex items-center gap-2 text-[12px] leading-4">
      <span className="min-w-0 flex-1 text-secondary">
        {paged &&
          sky('{from} to {to} of {total}', {
            from: String(from),
            to: String(to),
            total: String(total),
          })}
      </span>
      {paged && from > 1 && (
        <Button size="xs" variant="secondary" onClick={() => onNumbers('previous')}>
          {sky('Previous|numbers')}
        </Button>
      )}
      {paged && to < total && (
        <Button size="xs" variant="secondary" onClick={() => onNumbers('next')}>
          {sky('Next|numbers')}
        </Button>
      )}
      <Button size="xs" variant="ghost" onClick={() => onNumbers('hide')}>
        {sky('Hide numbers')}
        <kbd className="rounded border border-line-control px-1 text-[10px]">Esc</kbd>
      </Button>
    </div>
  )
}
