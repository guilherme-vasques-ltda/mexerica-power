// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { planServices, planStatus, statusText } from './model'
import { PluginPlanCard } from './PlanCard'

import type { Destination, Plan, PluginOp } from './contract'

/** A sent, finished or cancelled plan: one line in the chat that opens to the full card. */
export function PluginPlanRow({
  plan,
  destinations,
  busy,
  stale = false,
  onOperation,
}: {
  plan: Plan
  destinations: Destination[]
  busy: boolean
  stale?: boolean
  onOperation: (op: PluginOp) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const summary = [plan.project, planServices(plan), statusText[planStatus(plan)]].join(' · ')

  return (
    <section className="plugin-plan-row" data-plugin-plan-row={plan.id}>
      <button
        type="button"
        className="plugin-plan-summary"
        aria-expanded={open}
        aria-label={`${t('Development plan')} · ${summary} · ${open ? t('Collapse') : t('Expand')}`}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          aria-hidden
          size={14}
          className={
            open ? 'shrink-0 rotate-90 transition-transform' : 'shrink-0 transition-transform'
          }
        />
        <span className="shrink-0 font-medium">{t('Development plan')}</span>
        <span className="min-w-0 truncate text-secondary">{summary}</span>
      </button>
      {open && (
        <PluginPlanCard
          inRow
          plan={plan}
          destinations={destinations}
          busy={busy}
          stale={stale}
          onOperation={onOperation}
        />
      )}
    </section>
  )
}
