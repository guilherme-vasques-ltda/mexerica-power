import { useContext, useEffect, useState } from 'react'

import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab.ts'
import { isLooking } from '../where-you-left-off/visits.ts'

import { returnReminders } from './preference.ts'
import { leaveReminder, takeReminder } from './store.ts'

import type { ReminderScope, ReturnReminder } from './store.ts'

export function useReturnReminder(scope: ReminderScope | undefined, visible: boolean) {
  const enabled = returnReminders.use()
  const tab = useContext(WorkspaceTabContext)
  const onScreen = enabled && visible && (tab?.isActive ?? true)
  const [shown, setShown] = useState<{ scope: string; note: ReturnReminder } | null>(null)
  const { userId, teamId, sessionId } = scope ?? {}
  const identity = JSON.stringify([userId, teamId, sessionId])

  useEffect(() => {
    if (!onScreen || !userId || !teamId || !sessionId) return
    const current = { userId, teamId, sessionId }
    let looking = false
    const leave = () => {
      if (!looking) return
      looking = false
      setShown((display) => (display?.scope === identity ? null : display))
      void leaveReminder(current, Date.now()).catch(() => {})
    }
    const sync = () => {
      if (!isLooking()) {
        leave()

        return
      }
      if (looking) return
      looking = true
      void takeReminder(current, Date.now(), () => looking && isLooking())
        .then((note) => {
          if (looking && note) setShown({ scope: identity, note })
        })
        .catch(() => {})
    }

    sync()
    window.addEventListener('focus', sync)
    window.addEventListener('blur', leave)
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', sync)

    return () => {
      leave()
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', leave)
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [onScreen, userId, teamId, sessionId, identity])

  if (!onScreen || shown?.scope !== identity) return null

  return {
    note: shown.note,
    dismiss: () => setShown((current) => (current?.note.id === shown.note.id ? null : current)),
  }
}
