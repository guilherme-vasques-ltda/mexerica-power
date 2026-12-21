import {
  AlarmClock,
  Archive,
  CheckCircle2,
  ChevronRight,
  MoreHorizontal,
  RotateCcw,
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { returnTime } from '../../views/inbox/snooze'
import { SnoozeItems, SnoozeMenu } from '../../views/inbox/SnoozeMenu'
import { useClockPresentation } from '../clock-format/preference'

import { useConversationLifecycleEnabled } from './preference'
import {
  useConversationLifecycleActions,
  useConversationArchiveGate,
  useConversationLifecycleStatus,
} from './queries'
import { SnoozeUntilDialog } from './SnoozeUntilDialog'
import { TaskCompletionNote } from './TaskCompletionNote'
import { useTaskCompletionAction, useTaskCompletionPreference } from './taskCompletion'

import type { ConversationLifecycle, ConversationLifecycleChange } from './contract'

function useLifecycleState(initial: ConversationLifecycle, teamId: string) {
  const [current, setCurrent] = useState(initial)
  const [lastInitial, setLastInitial] = useState(initial)
  const { setState, pending } = useConversationLifecycleActions(teamId)

  if (initial !== lastInitial) {
    setLastInitial(initial)
    setCurrent(initial)
  }

  const update = async (sessionId: string, change: ConversationLifecycleChange) => {
    const next = await setState(sessionId, change)

    if (next) setCurrent(next)

    return next
  }

  return { current, setCurrent, update, pending }
}

/** The first button: back to active when concluded or snoozed, else Done for now. */
function primaryAction(settled: boolean, snoozed: boolean) {
  if (settled)
    return { label: t('Mark active'), icon: RotateCcw, change: { state: 'active' } as const }
  if (snoozed)
    return { label: t('Cancel snooze'), icon: RotateCcw, change: { state: 'active' } as const }

  return { label: t('Done for now'), icon: CheckCircle2, change: { state: 'settled' } as const }
}

/** The lifecycle buttons for a task's detail dialog: Done for now, Snooze and Archive. */
export function TaskLifecycleButtons({
  teamId,
  sessionId,
  lifecycle,
  canArchive,
}: {
  teamId: string
  sessionId: string
  lifecycle: ConversationLifecycle
  canArchive?: boolean
}) {
  useClockPresentation()
  const enabled = useConversationLifecycleEnabled()
  const preference = useTaskCompletionPreference().data
  const automatic = preference?.supported ? preference : null
  const detail = useConversationLifecycleStatus(teamId, automatic ? sessionId : undefined, true)
  const { current, setCurrent, update, pending } = useLifecycleState(
    (automatic && detail.data?.lifecycle) || lifecycle,
    teamId,
  )
  const completion = useTaskCompletionAction(teamId)
  const gate = useConversationArchiveGate(teamId)
  const settled = Boolean(current.settledAt)
  const snoozed = Boolean(current.snoozedUntil)
  const completedAt = automatic ? current.automaticCompletion?.completedAt : null
  const runCompletion = async (action: Parameters<typeof completion.run>[1]) => {
    const next = await completion.run(sessionId, action)

    if (next) setCurrent(next)
  }

  if (!enabled) return null
  const primary = completedAt
    ? { label: t('Undo completion'), icon: RotateCcw, change: null }
    : primaryAction(settled, snoozed)

  return (
    <div className="flex flex-wrap items-center gap-2" data-lifecycle-actions>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={pending || completion.pending}
        onClick={() =>
          void (completedAt
            ? runCompletion({ automaticCompletion: 'undo', completedAt })
            : primary.change && update(sessionId, primary.change))
        }
      >
        <primary.icon aria-hidden className="size-3.5" />
        {primary.label}
      </Button>
      <SnoozeMenu
        onSnooze={(until) =>
          void update(sessionId, { state: 'snoozed', until: until.toISOString() })
        }
      />
      {snoozed && current.snoozedUntil && (
        <span className="text-[12px] text-tertiary">
          {t('Snoozed until {time}', { time: returnTime(current.snoozedUntil) })}
        </span>
      )}
      {canArchive !== false && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            void gate.requestArchive(sessionId).catch((err: unknown) => {
              toast.apiError(t('Could not archive task'), err)
            })
          }
        >
          <Archive aria-hidden className="size-3.5" />
          {t('Archive Task')}
        </Button>
      )}
      {automatic && (
        <TaskCompletionNote
          lifecycle={current}
          enabled={automatic.enabled}
          pending={completion.pending}
          onAction={(action) => void runCompletion(action)}
        />
      )}
      {gate.dialog}
    </div>
  )
}

/** A compact More menu with the lifecycle actions, for a project task row or card. */
export function TaskLifecycleMenu({
  teamId,
  sessionId,
  lifecycle,
  canArchive,
}: {
  teamId: string
  sessionId: string
  lifecycle: ConversationLifecycle
  canArchive?: boolean
}) {
  const enabled = useConversationLifecycleEnabled()
  const { current, update, pending } = useLifecycleState(lifecycle, teamId)
  const gate = useConversationArchiveGate(teamId)
  const [picking, setPicking] = useState(false)
  const settled = Boolean(current.settledAt)
  const snoozed = Boolean(current.snoozedUntil)

  if (!enabled) return null

  return (
    <>
      <Menu>
        <MenuTrigger
          aria-label={t('More actions')}
          className="projects-act inline-flex items-center justify-center rounded-md"
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </MenuTrigger>
        <MenuContent align="end" className="w-max min-w-[190px]">
          {settled ? (
            <MenuItem
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={pending}
              onClick={() => void update(sessionId, { state: 'active' })}
            >
              {t('Mark active')}
            </MenuItem>
          ) : snoozed ? (
            <MenuItem
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={pending}
              onClick={() => void update(sessionId, { state: 'active' })}
            >
              {t('Cancel snooze')}
            </MenuItem>
          ) : (
            <MenuItem
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              disabled={pending}
              onClick={() => void update(sessionId, { state: 'settled' })}
            >
              {t('Done for now')}
            </MenuItem>
          )}
          <MenuSubmenu>
            <MenuSubmenuTrigger
              icon={<AlarmClock className="h-3.5 w-3.5" />}
              chevron={<ChevronRight className="h-3 w-3" />}
            >
              {t('Snooze')}
            </MenuSubmenuTrigger>
            <MenuContent align="start" className="w-max min-w-[180px]">
              <SnoozeItems
                onSnooze={(until) =>
                  void update(sessionId, { state: 'snoozed', until: until.toISOString() })
                }
                onPickTime={() => setPicking(true)}
              />
            </MenuContent>
          </MenuSubmenu>
          {canArchive !== false && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<Archive className="h-3.5 w-3.5" />}
                onClick={() =>
                  void gate.requestArchive(sessionId).catch((err: unknown) => {
                    toast.apiError(t('Could not archive task'), err)
                  })
                }
              >
                {t('Archive Task')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {picking && (
        <SnoozeUntilDialog
          onClose={() => setPicking(false)}
          onSnooze={(until) => {
            setPicking(false)
            void update(sessionId, { state: 'snoozed', until: until.toISOString() })
          }}
        />
      )}
      {gate.dialog}
    </>
  )
}
