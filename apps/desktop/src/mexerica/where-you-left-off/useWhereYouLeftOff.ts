import { useContext, useEffect, useRef, useState } from 'react'

import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab.ts'

import { useWhereYouLeftOffOn } from './preference.ts'
import { asksKey, briefOf, isReturn, lastWhole } from './rule.ts'
import { readVisit, saveVisit } from './visits.ts'

import type { Arrival, Brief, SeenMessage } from './rule.ts'

const isLooking = () => document.visibilityState !== 'hidden' && document.hasFocus()

/**
 * Remembers on this device when the person last looked at a conversation, and says what changed
 * when they return to it. Looking means it is on screen in a focused window: leaving for another
 * conversation, another app or for the day all count as leaving.
 */
export function useWhereYouLeftOff({
  userId,
  sessionId,
  visible,
  messages,
  hasEarlier,
  asks,
  busy,
  writing = false,
  unavailable,
}: {
  userId: string | undefined
  sessionId: string | undefined
  visible: boolean
  messages: readonly SeenMessage[]
  hasEarlier: boolean
  /** The ids of the questions and approvals this person may answer. */
  asks: readonly string[]
  /** A turn runs and waits for nobody: the news is still being made. */
  busy: boolean
  /** The last message is still being written. */
  writing?: boolean
  /** A conversation that failed or was archived says so itself. */
  unavailable: boolean
}): { brief: Brief; since: number; dismiss: () => void } | null {
  const on = useWhereYouLeftOffOn()
  const tab = useContext(WorkspaceTabContext)
  const onScreen = on && visible && (tab?.isActive ?? true)
  const [arrivals, setArrivals] = useState<Readonly<Record<string, Arrival>>>({})
  const latest = useRef<{ last?: string; loaded: boolean }>({ loaded: false })

  const end = (id: string) =>
    setArrivals((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)))

  useEffect(() => {
    if (!onScreen || !userId || !sessionId) return
    let looking = false
    // A conversation that never loaded was not seen, so what was known of it stays.
    const leave = () => {
      if (latest.current.loaded)
        saveVisit(userId, sessionId, {
          ...readVisit(userId, sessionId),
          at: Date.now(),
          last: latest.current.last,
        })
    }
    const sync = () => {
      const now = isLooking()

      if (now === looking) return
      looking = now
      if (!now) {
        leave()

        return
      }
      const visit = readVisit(userId, sessionId)
      const at = Date.now()

      if (isReturn(visit, at)) setArrivals((all) => ({ ...all, [sessionId]: { visit, now: at } }))
    }
    const close = () => {
      if (looking) leave()
      looking = false
    }

    sync()
    window.addEventListener('focus', sync)
    window.addEventListener('blur', sync)
    window.addEventListener('pagehide', close)
    document.addEventListener('visibilitychange', sync)

    return () => {
      close()
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', sync)
      window.removeEventListener('pagehide', close)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [onScreen, userId, sessionId])

  // After the effect above, whose cleanup still has to read the conversation being left.
  useEffect(() => {
    latest.current = { last: lastWhole(messages, writing), loaded: messages.length > 0 }
  }, [messages, writing, sessionId])

  const arrival = sessionId ? arrivals[sessionId] : undefined

  // A turn that starts ends the return for good: the card does not come back after it.
  if (arrival && sessionId && busy) end(sessionId)

  if (!arrival || !userId || !sessionId || !onScreen || busy || unavailable) return null
  const brief = briefOf(arrival, messages, asks, hasEarlier)

  return brief
    ? {
        brief,
        since: arrival.visit.at,
        dismiss: () => {
          saveVisit(userId, sessionId, {
            at: Date.now(),
            last: lastWhole(messages, writing),
            dismissed: asksKey(asks),
          })
          end(sessionId)
        },
      }
    : null
}
