import { ListChecks } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { stepLabel } from './labels'
import { PlanChecklist } from './PlanChecklist'
import { planProgress } from './plan'

import type { PlanSnapshot } from './plan'

/**
 * Where the bot is in its own checklist while a turn runs, above the composer.
 * It shows what the bot wrote and nothing the app decided; with every step
 * dropped there is nothing to show.
 */
export function PlanStrip({ items, partial }: PlanSnapshot) {
  const progress = planProgress(items, partial)
  const opened = useRef(false)

  // The strip goes away when the turn ends; with the list open and the focus lost with it,
  // the focus moves to the newest line under an answer, which is the one that replaces it.
  useEffect(
    () => () => {
      if (opened.current)
        window.setTimeout(() => {
          const active = document.activeElement

          if (active && active !== document.body) return
          const lines = document.querySelectorAll<HTMLElement>('[data-planned-line] button')

          lines[lines.length - 1]?.focus()
        }, 0)
    },
    [],
  )

  if (progress.total === 0 && !partial) return null
  const label = stepLabel(progress)

  return (
    <div
      data-composer-overlay=""
      className="mx-4 mb-1.5 flex items-center gap-2 rounded-xl border border-line-control/60 bg-surface-raised py-1 ps-3 pe-1 text-xs"
    >
      <ListChecks aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span aria-live="polite" title={label} className="min-w-0 flex-1 truncate text-secondary">
        {label}
      </span>
      <PlanChecklist
        items={items}
        partial={partial}
        onOpenChange={(open) => {
          opened.current = open
        }}
        trigger={
          <Button variant="ghost" size="xs">
            {t('View checklist')}
          </Button>
        }
      />
    </div>
  )
}
