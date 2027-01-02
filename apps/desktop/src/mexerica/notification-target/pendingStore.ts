// Original clean-room implementation for Mexerica (MEP-1572).
import { useSyncExternalStore } from 'react'
import { subscribeTo } from '../../../shared/mexerica/subscribe-to.ts'

import type { InboxResolution, InboxTarget } from './inboxResolve.ts'

/** An approval or question click waiting for the team's Inbox rows to say where it goes. */
export type PendingInboxTarget = {
  click: number
  teamId: string
  sessionId: string
  target: InboxTarget
  /** `waited`: the rows were not there at once, so the answer comes after a wait. */
  done: (outcome: Exclude<InboxResolution, { kind: 'waiting' }>, waited: boolean) => void
}

let pending: PendingInboxTarget | null = null
const listeners = new Set<() => void>()

const subscribe = subscribeTo(listeners)

export function setPendingInboxTarget(next: PendingInboxTarget | null) {
  pending = next
  for (const listener of listeners) listener()
}

export function clearPendingInboxTarget(click: number) {
  if (pending?.click === click) setPendingInboxTarget(null)
}

export const usePendingInboxTarget = (): PendingInboxTarget | null =>
  useSyncExternalStore(subscribe, () => pending)
