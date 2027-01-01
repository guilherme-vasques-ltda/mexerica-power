// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ListOrdered } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { BarNumbers } from '../../../../../packages/skyberga/src/bar.ts'

export type NumbersAct = 'show' | 'hide' | 'next' | 'previous' | 'type'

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
  onText,
}: {
  numbers: BarNumbers
  onNumbers: (act: NumbersAct) => void
  /** What was written in the box, sent as anything else written to Skyberga. */
  onText?: (text: string) => void
}) {
  const [typed, setTyped] = useState('')

  if (state === 'clicking' || state === 'clicked') return null
  if (state === 'lost')
    return (
      <div data-numbers-row className="mx-2.5 mb-2 flex justify-end">
        <ShowNumbersButton onNumbers={onNumbers} />
      </div>
    )
  const paged =
    state !== 'changed' && from !== undefined && to !== undefined && total > to - from + 1

  return (
    <div data-numbers-row className="text-[12px] leading-4">
      {paged && (
        <div className="flex items-center gap-2 border-t border-line-control px-2.5 py-1.5">
          <span className="min-w-0 flex-1 text-main">
            {sky('{from} to {to} of {total}', {
              from: String(from),
              to: String(to),
              total: String(total),
            })}
          </span>
          {from > 1 && (
            <Button size="xs" variant="secondary" onClick={() => onNumbers('previous')}>
              {sky('Previous|numbers')}
            </Button>
          )}
          {to < total && (
            <Button size="xs" variant="secondary" onClick={() => onNumbers('next')}>
              {sky('Next|numbers')}
            </Button>
          )}
        </div>
      )}
      <form
        className="flex items-center gap-2 border-t border-line-control px-2.5 py-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          const text = typed.trim()

          setTyped('')
          if (text) onText?.(text)
        }}
      >
        <input
          type="text"
          inputMode="numeric"
          data-numbers-input
          aria-label={sky('Or type the number')}
          placeholder={sky('Or type the number')}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onPointerDown={() => onNumbers('type')}
          className="h-7 min-w-0 flex-1 rounded-md border border-line-control bg-surface-raised px-2 text-[12px] text-main placeholder:text-secondary focus:border-line-focus focus:outline-none"
        />
        <Button type="button" size="xs" variant="secondary" onClick={() => onNumbers('hide')}>
          {sky('Hide numbers')}
          <kbd className="rounded border border-line-control px-1 text-[10px]">Esc</kbd>
        </Button>
      </form>
    </div>
  )
}
