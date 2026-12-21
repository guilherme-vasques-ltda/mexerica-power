// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlarmClock, CalendarClock } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'
import { useClockPresentation } from '../../mexerica/clock-format/preference'
import { SnoozeUntilDialog } from '../../mexerica/conversation-lifecycle/SnoozeUntilDialog'

import { snoozeTimes } from './snooze'

import type { ReactElement } from 'react'

/** The snooze presets plus a custom date and time, shared by every snooze menu. */
export function SnoozeItems({
  onSnooze,
  onPickTime,
}: {
  onSnooze: (until: Date) => void
  onPickTime: () => void
}) {
  const { format } = useClockPresentation()

  return (
    <>
      {snoozeTimes(new Date(), format).map(({ label, until }) => (
        <MenuItem key={until.getTime()} onClick={() => onSnooze(until)}>
          {label}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem icon={<CalendarClock className="h-3.5 w-3.5" />} onClick={onPickTime}>
        {t('Pick date and time…')}
      </MenuItem>
    </>
  )
}

/**
 * Snooze as one of a question card's option buttons, in the Inbox and in a chat
 * alike: a menu of when the question comes back.
 */
export function SnoozeMenu({
  className,
  onSnooze,
  trigger,
}: {
  /** The option buttons' own class, so it reads as one of them. */
  className?: string
  onSnooze: (until: Date) => void
  /** A caller's own trigger, for surfaces with their own button look. */
  trigger?: ReactElement
}) {
  const [picking, setPicking] = useState(false)
  const button = trigger ?? (
    <Button variant="secondary" size="sm" className={className}>
      <AlarmClock aria-hidden className="size-3.5" />
      {t('Snooze')}
    </Button>
  )

  return (
    <>
      <Menu>
        <MenuTrigger render={button} />
        <MenuContent align="start">
          <SnoozeItems onSnooze={onSnooze} onPickTime={() => setPicking(true)} />
        </MenuContent>
      </Menu>
      {picking && (
        <SnoozeUntilDialog
          onClose={() => setPicking(false)}
          onSnooze={(until) => {
            setPicking(false)
            onSnooze(until)
          }}
        />
      )}
    </>
  )
}
