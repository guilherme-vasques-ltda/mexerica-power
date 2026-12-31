import { useContext, useEffect, useState } from 'react'

import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab.ts'
import { useBroadcastModeEnabled } from '../broadcast-mode/broadcastStore.ts'
import { isLooking } from '../where-you-left-off/visits.ts'

import { reminderAccount, requestReminder } from './client.ts'
import { returnReminders } from './preference.ts'

import type { ReminderScope, ReturnReminder } from '../../../shared/mexerica/return-reminder.ts'

export function useReturnReminder(scope: ReminderScope | undefined, visible: boolean) {
  const enabled = returnReminders.use()
  const presenting = useBroadcastModeEnabled()
  const account = reminderAccount()
  const tab = useContext(WorkspaceTabContext)
  const onScreen = enabled && !presenting && visible && (tab?.isActive ?? true)
  const [shown, setShown] = useState<{ scope: string; note: ReturnReminder } | null>(null)
  const { userId, teamId, sessionId } = scope ?? {}
  const identity = JSON.stringify([account, teamId, sessionId])

  useEffect(() => {
    if (!onScreen || !account || !userId || !teamId || !sessionId) return
    const current = { userId, teamId, sessionId }
    let looking = false
    const leave = () => {
      if (!looking) return
      looking = false
      setShown((display) => (display?.scope === identity ? null : display))
      void requestReminder(current, { action: 'leave' }).catch(() => {})
    }
    const sync = () => {
      if (!isLooking()) {
        leave()

        return
      }
      if (looking) return
      looking = true
      void requestReminder(current, { action: 'take' })
        .then((note) => {
          if (looking && note && typeof note === 'object' && reminderAccount() === account)
            setShown({ scope: identity, note })
        })
        .catch(() => {})
    }
    const unsubscribe = window.api?.onReturnReminderChanged?.((owner, conversation, forgotten) => {
      if (!forgotten || owner !== account || (conversation && conversation !== sessionId)) return
      looking = false
      setShown((display) => (display?.scope === identity ? null : display))
    })

    sync()
    window.addEventListener('focus', sync)
    window.addEventListener('blur', leave)
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', sync)

    return () => {
      leave()
      unsubscribe?.()
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', leave)
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [onScreen, account, userId, teamId, sessionId, identity])

  if (!onScreen || shown?.scope !== identity) return null

  return {
    note: shown.note,
    dismiss: () => setShown((current) => (current?.note.id === shown.note.id ? null : current)),
  }
}
