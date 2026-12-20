// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  AlarmClock,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  CircleOff,
  RotateCcw,
} from 'lucide-react'

import { t } from '../../i18n'
import { snoozeTimes } from '../../views/inbox/snooze'

import type { TaskCompletionAction } from '../../../shared/mexerica/task-completion.ts'
import type { ContextMenuItem } from '../../components/ContextMenu'
import type { ConversationLifecycle, ConversationLifecycleChange } from './contract'

/** Never or Allow for a Task listed with automatic completion; Undo replaces Mark active. */
export function taskCompletionChoice(
  lifecycle: ConversationLifecycle,
  enabled: boolean,
): TaskCompletionAction | null {
  const auto = lifecycle.automaticCompletion

  if (auto?.never) return { automaticCompletion: 'allow' }
  if (enabled || auto?.completedAt) return { automaticCompletion: 'never' }

  return null
}

export function lifecycleMenuItems({
  lifecycle,
  sessionId,
  onState,
  onPickSnoozeTime,
  taskCompletion,
  onTaskCompletion,
}: {
  lifecycle: ConversationLifecycle
  sessionId: string
  onState?: (sessionId: string, change: ConversationLifecycleChange) => void
  onPickSnoozeTime?: (sessionId: string) => void
  /** Set only for a Task listed with automatic completion (the server announced it). */
  taskCompletion?: { enabled: boolean } | null
  onTaskCompletion?: (sessionId: string, action: TaskCompletionAction) => void
}): ContextMenuItem[] {
  const setLifecycle = (change: ConversationLifecycleChange) => onState?.(sessionId, change)
  const items: ContextMenuItem[] = []
  const completedAt = taskCompletion ? lifecycle.automaticCompletion?.completedAt : null

  if (completedAt) {
    items.push({
      key: 'undo-completion',
      label: t('Undo completion'),
      icon: RotateCcw,
      onSelect: () => onTaskCompletion?.(sessionId, { automaticCompletion: 'undo', completedAt }),
    })
  } else if (lifecycle.settledAt) {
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

  const choice = taskCompletion ? taskCompletionChoice(lifecycle, taskCompletion.enabled) : null

  if (choice)
    items.push(
      choice.automaticCompletion === 'allow'
        ? {
            key: 'allow-completion',
            label: t('Allow auto-complete'),
            icon: CheckCheck,
            onSelect: () => onTaskCompletion?.(sessionId, choice),
          }
        : {
            key: 'never-completion',
            label: t('Never auto-complete'),
            icon: CircleOff,
            onSelect: () => onTaskCompletion?.(sessionId, choice),
          },
    )

  return items
}
