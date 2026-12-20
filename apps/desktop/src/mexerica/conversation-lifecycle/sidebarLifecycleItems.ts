// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlarmClock, CalendarClock, CheckCircle2, RotateCcw } from 'lucide-react'

import { t } from '../../i18n'
import { snoozeTimes } from '../../views/inbox/snooze'

import type { ContextMenuItem } from '../../components/ContextMenu'
import type { ConversationLifecycle, ConversationLifecycleChange } from './contract'

export function lifecycleMenuItems({
  lifecycle,
  sessionId,
  onState,
  onPickSnoozeTime,
}: {
  lifecycle: ConversationLifecycle
  sessionId: string
  onState?: (sessionId: string, change: ConversationLifecycleChange) => void
  onPickSnoozeTime?: (sessionId: string) => void
}): ContextMenuItem[] {
  const setLifecycle = (change: ConversationLifecycleChange) => onState?.(sessionId, change)
  const items: ContextMenuItem[] = []

  if (lifecycle.settledAt) {
    items.push({
      key: 'mark-active',
      label: t('Mark active'),
      icon: RotateCcw,
      onSelect: () => setLifecycle({ state: 'active' }),
    })
  } else if (lifecycle.snoozedUntil) {
    items.push({
      key: 'cancel-snooze',
      label: t('Cancel snooze'),
      icon: RotateCcw,
      onSelect: () => setLifecycle({ state: 'active' }),
    })
  } else {
    items.push({
      key: 'done-for-now',
      label: t('Done for now'),
      icon: CheckCircle2,
      onSelect: () => setLifecycle({ state: 'settled' }),
    })
  }

  items.push({
    key: 'snooze',
    label: t('Snooze'),
    icon: AlarmClock,
    onSelect: () => {},
    submenu: [
      ...snoozeTimes(new Date()).map(({ label, until }) => ({
        key: `snooze-${String(until.getTime())}`,
        label,
        onSelect: () => setLifecycle({ state: 'snoozed', until: until.toISOString() }),
      })),
      { key: 'snooze-separator', separator: true as const },
      {
        key: 'snooze-pick',
        label: t('Pick date and time…'),
        icon: CalendarClock,
        onSelect: () => onPickSnoozeTime?.(sessionId),
      },
    ],
  })

  return items
}
