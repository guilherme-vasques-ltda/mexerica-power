// Original clean-room implementation for Mexerica (MEP-1572).
import { useSyncExternalStore } from 'react'

import type { JournalChatTarget } from '../../components/agent/JournalPanel'

/** What a notification wants shown in a conversation, for whichever pane shows that conversation. */
export type NotificationLocate = {
  click: number
  sessionId: string
  target: JournalChatTarget
  missingNotice?: string
  /** Asked before each look: still the newest click, in its own account and team. */
  stillGo: () => boolean
}

let current: NotificationLocate | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function setNotificationLocate(next: NotificationLocate | null) {
  current = next
  for (const listener of listeners) listener()
}

/** Done with it, found or not: only the click that set it can end it. */
export function consumeNotificationLocate(click: number) {
  if (current?.click === click) setNotificationLocate(null)
}

/** The waiting locate, when it is for the conversation this pane shows. */
export function useNotificationLocate(sessionId: string | undefined): NotificationLocate | null {
  const locate = useSyncExternalStore(subscribe, () => current)

  return locate && sessionId && locate.sessionId === sessionId ? locate : null
}

export const currentNotificationLocate = (): NotificationLocate | null => current
