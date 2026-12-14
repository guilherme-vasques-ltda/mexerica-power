// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { forgetReads } from './read-cache'

import type { Scope } from './contract'

const TTL = 60 * 60_000
const MAX = 500
// Only opaque resume points of a service, per person, connection and thread; never text.
const cursors = new Map<string, { from: string; at: number }>()
const key = (scope: Scope, connection: string, thread: string) =>
  JSON.stringify([scope.userId, connection, thread])

export function resumePoint(scope: Scope, connection: string, thread: string) {
  const cached = cursors.get(key(scope, connection, thread))

  return cached && Date.now() - cached.at < TTL ? cached.from : undefined
}

export function remember(scope: Scope, connection: string, thread: string, from?: string) {
  const id = key(scope, connection, thread)

  cursors.delete(id)
  if (!from) return
  if (cursors.size >= MAX) cursors.delete(cursors.keys().next().value!)
  cursors.set(id, { from, at: Date.now() })
}

/** Drops resume points of a connection: on disconnect, revocation or a new credential. */
export function forgetConnection(scope: Scope, connection: string) {
  forgetReads(scope, connection)
  const prefix = JSON.stringify([scope.userId, connection]).slice(0, -1) + ','

  for (const id of cursors.keys()) if (id.startsWith(prefix)) cursors.delete(id)
}

export const cursorCount = () => cursors.size
