// The rounds of a conversation this computer kept (MEP-1305), read once per change of the
// conversation and shared by every card and the link of it.
import { useEffect, useSyncExternalStore } from 'react'

import { TURN_UNDO_ENABLED } from '../../../../shared/mexerica/turn-undo'
import { runtimeIsExecuting } from '../../../lib/runtimeExecution'

import type {
  CheckpointsReply,
  CheckpointsRequest,
  UndoItem,
  UndoTurn,
} from '../../../../shared/mexerica/turn-undo-screen'
import type { Tab } from '../../../components/agent/panel/model'

const EMPTY: UndoTurn[] = []
/** A round is saved a moment after its reply ends, so the list is read again shortly after. */
const REREAD_MS = [1_000, 4_000, 10_000]
const turns = new Map<string, UndoTurn[]>()
const asked = new Map<string, string>()
const listeners = new Set<() => void>()

/** Asks this computer; null where the app keeps no copies of rounds or the call failed. */
export async function askCheckpoints<R extends CheckpointsRequest>(
  request: R,
): Promise<CheckpointsReply<R['kind']> | null> {
  try {
    const bridge = TURN_UNDO_ENABLED ? window.api.mexericaCheckpoints : undefined

    return bridge ? await bridge(request) : null
  } catch {
    return null
  }
}

/** Reads the rounds again, for every card of the conversation at once. */
export async function refreshTurns(sessionId: string) {
  const list = await askCheckpoints({ kind: 'list', sessionId })
  const read = Array.isArray(list) ? list : EMPTY

  turns.set(sessionId, read)
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The conversation's rounds, oldest first; read again whenever `version` changes. */
export function useTurns(sessionId: string | undefined, version: string): UndoTurn[] {
  useEffect(() => {
    if (!sessionId || asked.get(sessionId) === version) return
    asked.set(sessionId, version)
    void refreshTurns(sessionId)
    const timers = REREAD_MS.map((ms) => setTimeout(() => void refreshTurns(sessionId), ms))

    return () => timers.forEach(clearTimeout)
  }, [sessionId, version])

  return useSyncExternalStore(
    subscribe,
    () => (sessionId ? (turns.get(sessionId) ?? EMPTY) : EMPTY),
    () => EMPTY,
  )
}

/** How many files a round changed, the ones past what it keeps included. */
export const filesOf = (turn: UndoTurn) => turn.created + turn.modified + turn.deleted + turn.more

/** Read again when the conversation grows or a round ends. */
export const turnsVersion = (tab: Tab) =>
  `${tab.messages.length}:${runtimeIsExecuting(tab.runtimeState)}`

/** One file of one round, as the page keeps what is picked. */
export const itemKey = (item: UndoItem) => `${item.checkpointId}/${item.rel}`
