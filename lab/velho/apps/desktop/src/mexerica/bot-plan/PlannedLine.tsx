import { ListChecks } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { summaryLabel } from './labels'
import { PlanChecklist } from './PlanChecklist'
import { planProgress } from './plan'

import type { PlanSnapshot } from './plan'

/** Under the last answer of a turn that had a checklist: what it came to, and the list on demand. */
export function PlannedLine({ items, partial }: PlanSnapshot) {
  const progress = planProgress(items, partial)

  if (progress.total === 0 && !partial) return null

  return (
    <div data-planned-line="" className="flex items-center gap-1.5 text-[12px] text-tertiary">
      <ListChecks aria-hidden className="size-3.5 shrink-0" />
      <span>{summaryLabel(progress)}</span>
      <span aria-hidden>·</span>
      <PlanChecklist
        items={items}
        partial={partial}
        trigger={
          <Button variant="ghost" size="xs">
            {t('View checklist')}
          </Button>
        }
      />
    </div>
  )
}
