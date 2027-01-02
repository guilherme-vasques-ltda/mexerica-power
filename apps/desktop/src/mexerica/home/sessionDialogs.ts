import { useSyncExternalStore } from 'react'
import { subscribeTo } from '../../../shared/mexerica/subscribe-to.ts'

import type { BotSection } from './sections.ts'

/** The Session dialog that is open, if any. Held here so a Bot's menu can open it too. */
export type SessionDialog =
  | { kind: 'create'; teamId: string; withSessionId?: string }
  | { kind: 'rename'; teamId: string; section: BotSection }
  | { kind: 'delete'; teamId: string; section: BotSection }

let current: SessionDialog | null = null
const listeners = new Set<() => void>()

export function openSessionDialog(dialog: SessionDialog | null) {
  current = dialog
  for (const listener of listeners) listener()
}

const subscribe = subscribeTo(listeners)

export const useSessionDialog = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  )
