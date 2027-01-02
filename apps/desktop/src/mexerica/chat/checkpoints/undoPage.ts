import { useSyncExternalStore } from 'react'

import type { RemoteHistory } from '../../../../shared/mexerica/turn-undo-screen'
// The undo page of a conversation, open in its place (MEP-1305).

export type UndoPageState = { sessionId: string; remote?: RemoteHistory; checkpointIds?: string[] }

let page: UndoPageState | null = null
const listeners = new Set<() => void>()

const set = (next: UndoPageState | null) => {
  page = next
  for (const listener of listeners) listener()
}

/** Opens the page for these rounds, or for every round of the conversation. */
export const openUndoPage = (sessionId: string, checkpointIds?: string[], remote?: RemoteHistory) =>
  set({ sessionId, checkpointIds, remote })

export const closeUndoPage = () => set(null)

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The page open for this conversation, if any. */
export function useUndoPage(sessionId: string | undefined): UndoPageState | null {
  const open = useSyncExternalStore(
    subscribe,
    () => page,
    () => null,
  )

  return open && open.sessionId === sessionId ? open : null
}
