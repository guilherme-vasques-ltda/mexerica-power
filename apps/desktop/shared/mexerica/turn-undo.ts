// Which round of a conversation a prompt starts (MEP-1305). The server names it in the prompt's
// `_meta`; this computer keeps the files of that round and strips the key before the agent sees it.

export const TURN_META = 'ai.mexerica/turn'
export const TURN_META_VERSION = 1

/**
 * Keeps the files of each round a Bot runs on this computer, to undo it from the chat, once the
 * server announces it stores each round's key on its reply (`turnUndo` 2 or later). Here, not in
 * `src/mexerica/availability.ts`, so the Electron side reads it without importing the renderer.
 */
export const TURN_UNDO_ENABLED = true as boolean

/** The server's announcement from which this app keeps rounds: each key stored on its reply. */
export const TURN_UNDO_SERVER = 2

export const serverKeepsTurnKeys = (turnUndo: unknown) =>
  typeof turnUndo === 'number' && turnUndo >= TURN_UNDO_SERVER

export type TurnMeta = {
  v: typeof TURN_META_VERSION
  teamId: string
  sessionId: string
  turnKey: string
  owner: string
}

const ID = /^[\w.:@-]{1,200}$/u

export function isTurnMeta(value: unknown): value is TurnMeta {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const meta = value as Record<string, unknown>

  return (
    meta.v === TURN_META_VERSION &&
    Object.keys(meta).length === 5 &&
    ['teamId', 'sessionId', 'turnKey', 'owner'].every(
      (key) => typeof meta[key] === 'string' && ID.test(meta[key]),
    )
  )
}
