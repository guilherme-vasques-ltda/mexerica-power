import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { TriggerEditModal } from '../trigger-editor/TriggerEditModal'
import { ReadFailed } from '../whatsapp/ReadFailed'

import type { BotPackageCard, RoutineCheck } from './contract'

const statuses: Record<RoutineCheck['state'], () => string> = {
  on: () => t('On'),
  off: () => t('Off'),
  unverified: () => t('Unverified'),
  unread: () => t('Could not check'),
  deleted: () => t('Deleted'),
}

/** A read-only check in the package. The existing editor owns changes to a routine. */
export function RoutineChecks({
  teamId,
  routines,
  names,
  refresh,
  onOpenAutomations,
}: {
  teamId: string
  routines: readonly RoutineCheck[]
  /** What the package calls each routine, for one the server could not identify. */
  names: BotPackageCard['routines']
  refresh: () => void
  /** The Agent's list of automations, the one place that turns a routine on. */
  onOpenAutomations: (origin: HTMLElement) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const unread = routines.some(({ state }) => state === 'unread')

  return (
    <div className="space-y-2">
      {routines.length === 0 && <p className="text-xs text-tertiary">{t('Unverified')}</p>}
      <ul className="space-y-2">
        {routines.map((routine) => {
          const title =
            'name' in routine
              ? routine.name
              : (names.find(({ key }) => key === routine.key)?.name ?? routine.key)

          return (
            <li key={routine.key} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                <p dir="auto" className="font-medium text-primary">
                  {title}
                </p>
                <p className="text-xs text-tertiary">{statuses[routine.state]()}</p>
              </div>
              {'id' in routine && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={t('Open {name}', { name: title })}
                  onClick={() => setOpen(routine.id)}
                >
                  {t('Open automation')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {unread && <ReadFailed text={t('Could not check routines')} onRetry={refresh} />}
      <Button size="sm" variant="ghost" onClick={(event) => onOpenAutomations(event.currentTarget)}>
        {t('Open automations')}
      </Button>
      {open && (
        <TriggerEditModal
          teamId={teamId}
          triggerId={open}
          onClose={() => {
            setOpen(null)
            refresh()
          }}
        />
      )}
    </div>
  )
}
