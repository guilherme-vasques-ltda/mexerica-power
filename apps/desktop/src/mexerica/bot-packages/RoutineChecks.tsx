import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { openBotEditor } from '../bot-settings/openBotEditor'
import { cachedSwitch } from '../cached-switch'
import { TriggerEditModal } from '../trigger-editor/TriggerEditModal'
import { ReadFailed } from '../whatsapp/ReadFailed'

import type { RoutineCheck } from './contract'

export const packageRoutineReview = cachedSwitch('mexerica.bot-packages.routine-review')
export const routineHint = () =>
  t('Both routines need Gmail. Check the account before turning them on.')

const titles: Readonly<Record<string, () => string>> = {
  'rascunhos-do-dia': () => t('Daily drafts'),
  'voz-em-dia': () => t('Monthly writing voice review'),
}
const statuses: Record<RoutineCheck['state'], () => string> = {
  on: () => t('On'),
  off: () => t('Off'),
  unverified: () => t('Unverified'),
  unread: () => t('Could not check'),
}

/** A read-only check in the package. The existing editor owns changes to a routine. */
export function RoutineChecks({
  teamId,
  bot,
  routines,
  refresh,
  onNavigate,
}: {
  teamId: string
  bot: string
  routines: readonly RoutineCheck[]
  refresh: () => void
  onNavigate?: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const unread = routines.some(({ state }) => state === 'unread')
  const unverified = routines.length === 0 || routines.some(({ state }) => state === 'unverified')

  return (
    <div className="space-y-2">
      {routines.length === 0 && <p className="text-xs text-tertiary">{t('Unverified')}</p>}
      <ul className="space-y-2">
        {routines.map((routine) => {
          const title = 'name' in routine ? routine.name : titles[routine.key]?.()

          if (!title) return null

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
      {(unread || unverified) && (
        <Button
          size="sm"
          variant="ghost"
          onClick={(event) => {
            onNavigate?.()
            openBotEditor(bot, 'automations', onNavigate ? undefined : event.currentTarget)
          }}
        >
          {t('Open automations')}
        </Button>
      )}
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
