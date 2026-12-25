import { X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { PlaceDrawing } from './PlaceDrawing'
import { PlanningCard } from './PlanningCard'
import { useArrangement } from './useArrangement'

import type { LayoutPlanBlock } from '@mexerica/chat-ui'

export function LayoutPlan({ block }: { block: LayoutPlanBlock }) {
  const { title, columns, places } = block.props
  const { root, positions, change, undo } = useArrangement(places.map((_, i) => i))
  const [first, select] = useState<number>()
  const label = (id: number, slot: number) => `${slot + 1} · ${places[id].label}`
  const summary = positions.map(label).join('\n')

  function choose(slot: number) {
    if (first === undefined) {
      select(slot)

      return
    }
    select(undefined)
    if (slot === first) return
    const next = [...positions]

    next[first] = positions[slot]
    next[slot] = positions[first]
    change(next, next[slot])
    announce([label(next[first], first), label(next[slot], slot)].join(', '))
  }

  return (
    <PlanningCard
      type={block.type}
      title={title}
      summary={summary}
      undo={
        undo &&
        (() => {
          select(undefined)
          undo()
        })
      }
    >
      <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-1 text-secondary">
        <p role="status" className="min-w-0 break-words">
          {first === undefined
            ? t('Choose two places to swap them.')
            : t('Choose a new place for {name}.', { name: places[positions[first]].label })}
        </p>
        {first !== undefined && (
          <Button size="xs" variant="ghost" onClick={() => select(undefined)}>
            <X className="size-3.5" aria-hidden />
            {t('Cancel')}
          </Button>
        )}
      </div>
      <div
        ref={root}
        className="grid gap-x-1.5 gap-y-3 rounded-[10px] bg-surface-panel p-2"
        style={{ gridTemplateColumns: `repeat(${columns},minmax(0,1fr))` }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && first !== undefined) {
            e.stopPropagation()
            select(undefined)
          }
        }}
      >
        {positions.map((id, i) => {
          return (
            <Button
              key={id}
              variant="ghost"
              data-place={id}
              aria-pressed={first === i}
              onClick={() => choose(i)}
              className="h-auto min-w-0 flex-col gap-1.5 whitespace-normal px-1 py-3 text-main hover:bg-surface-raised aria-pressed:bg-state-selected aria-pressed:text-link aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-line-brand"
            >
              <PlaceDrawing symbol={places[id].symbol} />
              <span dir="auto" className="w-full break-words text-[12.5px] font-medium">
                {label(id, i)}
              </span>
            </Button>
          )
        })}
      </div>
    </PlanningCard>
  )
}
