// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import * as visits from '../mexerica/mark-unread/visits.ts'

import type { CanMarkUnread, UnreadMarkFields } from '../../shared/mexerica/mark-unread'

// Server-authoritative unread state. The backend counts assistant turn
// boundaries per conversation (`activitySeq`) and keeps the owner's read
// marker (`readSeq`); every device renders from those, so a read anywhere
// clears the badge everywhere on the next list refresh.

export type ConversationReadRow = {
  sessionId: string
  teamId?: string
  activitySeq?: number
  readSeq?: number
  lastActiveAt?: string
} & UnreadMarkFields &
  CanMarkUnread

type ReadState = {
  lastActiveAt?: string
  teamId?: string
  activitySeq: number
  readSeq: number
  /** Highest `activitySeq` delivered with a transcript fetch, i.e. what a view can show. */
  displayedSeq: number
  /** Marker sent but not yet confirmed; dropped on failure so the next read retries. */
  pendingReadSeq: number
  /** Mexerica (MEP-1774): `readSeq` belongs to this mark; a higher one may bring it down. */
  markVersion: number
  markedFrom?: string
  /** A mark on its way to the server shows at once. */
  marking?: { from?: string }
  canMark: boolean
}

const PROBE_DELAY_MS = 750
const states = new Map<string, ReadState>()
const readers = new Map<string, Set<() => boolean>>()
const listeners = new Set<() => void>()
let snapshot: ReadonlySet<string> = new Set()
let activityTimes: ReadonlyMap<string, string> = new Map()
let marks = ''

function seq(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function isSessionBeingRead(sessionId: string): boolean {
  return [...(readers.get(sessionId) ?? [])].some((isReading) => isReading())
}

function isUnread(sessionId: string, state: ReadState): boolean {
  if (state.marking) return true

  return (
    state.activitySeq > Math.max(state.readSeq, state.pendingReadSeq) &&
    (!isSessionBeingRead(sessionId) || visits.isHeld(sessionId))
  )
}

function publish() {
  const next = new Set([...states].filter(([id, state]) => isUnread(id, state)).map(([id]) => id))

  const nextTimes = new Map(
    [...states].flatMap(([id, state]) =>
      state.lastActiveAt ? [[id, state.lastActiveAt] as const] : [],
    ),
  )
  const unreadChanged = next.size !== snapshot.size || [...next].some((id) => !snapshot.has(id))
  const timesChanged =
    nextTimes.size !== activityTimes.size ||
    [...nextTimes].some(([id, time]) => activityTimes.get(id) !== time)

  const nextMarks = [...states]
    .filter(([, state]) => state.canMark)
    .map(([id]) => `${id}:${String(next.has(id))}:${unreadFrom(id) ?? ''}`)
    .join()

  if (!unreadChanged && !timesChanged && nextMarks === marks) return
  marks = nextMarks
  if (unreadChanged) snapshot = next
  if (timesChanged) activityTimes = nextTimes
  for (const listener of listeners) listener()
}

function receive(row: ConversationReadRow, displayed: boolean) {
  if (!row.sessionId || row.activitySeq === undefined) return
  const state = states.get(row.sessionId) ?? {
    activitySeq: 0,
    readSeq: 0,
    displayedSeq: 0,
    pendingReadSeq: 0,
    markVersion: 0,
    canMark: false,
  }
  const activitySeq = seq(row.activitySeq)

  const activityAt = Date.parse(row.lastActiveAt ?? '')

  if (Number.isFinite(activityAt) && activityAt > (Date.parse(state.lastActiveAt ?? '') || 0))
    state.lastActiveAt = row.lastActiveAt
  state.teamId = row.teamId ?? state.teamId
  state.activitySeq = Math.max(state.activitySeq, activitySeq)
  const markVersion = seq(row.readMarkVersion)

  // An answer from before the latest mark says nothing of what was read since.
  if (markVersion > state.markVersion) {
    Object.assign(state, { markVersion, readSeq: 0, pendingReadSeq: 0 })
    visits.visitMarked(row.sessionId, row.unreadFromMessageId)
  }
  if (markVersion === state.markVersion) {
    state.readSeq = Math.max(state.readSeq, seq(row.readSeq))
    state.markedFrom = row.unreadFromMessageId
  }
  if (displayed) {
    state.displayedSeq = Math.max(state.displayedSeq, activitySeq)
    visits.visitShown(row.sessionId)
  }
  states.set(row.sessionId, state)
}

/** List rows only update what is known; `displayed` rows came with a transcript. */
export function receiveConversationReadStates(
  rows: readonly ConversationReadRow[],
  displayed = false,
) {
  for (const row of rows) {
    receive(row, displayed)
    const state = states.get(row.sessionId)

    if (state) state.canMark = row.canMarkUnread === true
  }
  if (displayed) for (const row of rows) markSessionRead(row.sessionId)
  publish()
}

/** Advance the server marker to what this device has shown, if it is on screen. */
export function markSessionRead(sessionId: string) {
  const state = states.get(sessionId)

  if (state && isSessionBeingRead(sessionId) && !visits.isHeld(sessionId))
    sendRead(sessionId, state, state.displayedSeq)
}

/**
 * A Bot opens in its chat, so its own session is never on screen. Opening it
 * reads what it had done by then; a later turn still reads as unread.
 */
export function botReader(sessionId: string) {
  const target = states.get(sessionId)?.activitySeq ?? 0

  return () => {
    const state = states.get(sessionId)

    if (state) sendRead(sessionId, state, target)
  }
}

function sendRead(sessionId: string, state: ReadState, target: number) {
  if (target <= Math.max(state.readSeq, state.pendingReadSeq)) return
  state.pendingReadSeq = target
  publish()
  void window.api
    .agentMarkConversationRead(sessionId, target, state.teamId, state.markVersion)
    .then((confirmed) => {
      receive({ sessionId, ...confirmed }, false)
    })
    .catch(() => {
      // The next transcript fetch while on screen retries.
    })
    .finally(() => {
      if (state.pendingReadSeq === target) state.pendingReadSeq = 0
      publish()
    })
}

/**
 * Mexerica (MEP-1774): makes it unread for this person on every device, from `messageId` or as a
 * whole. Open here, it stays unread until they leave it and come back. Throws when it did not work.
 */
export async function markSessionUnread(sessionId: string, messageId?: string) {
  const state = states.get(sessionId)

  if (!state || state.marking) return
  const undoHold = visits.holdVisit(sessionId, true)

  state.marking = { from: messageId }
  publish()
  try {
    const marked = await window.api.mexericaMarkUnread(sessionId, messageId, state.teamId)

    state.marking = undefined
    receive({ sessionId, ...marked }, false)
  } catch (error) {
    state.marking = undefined
    undoHold()
    throw error
  } finally {
    publish()
  }
}

/** Takes the mark back without leaving the conversation. */
export function markSessionReadNow(sessionId: string) {
  const state = states.get(sessionId)

  if (!state) return
  visits.holdVisit(sessionId, false)
  sendRead(sessionId, state, state.activitySeq)
}

/** The reply this conversation is, or on opening was, unread from. */
export function unreadFrom(sessionId: string): string | undefined {
  const state = states.get(sessionId)

  if (state?.marking) return state.marking.from

  return (state && isUnread(sessionId, state) && state.markedFrom) || visits.visitedFrom(sessionId)
}

/** A manual mark made or resolved while this visit was opening takes priority. */
export const hasManualUnreadOpening = (sessionId: string) =>
  Boolean(states.get(sessionId)?.marking) ||
  visits.isHeld(sessionId) ||
  Boolean(visits.visitedFrom(sessionId))

export const canMarkUnread = (sessionId: string) => states.get(sessionId)?.canMark === true
export const isMarkedUnread = (sessionId: string) => snapshot.has(sessionId)

/** Redraws when a mark, or where the action exists, changes. */
export function useUnreadMarks<T>(read: () => T): T {
  return useSyncExternalStore(subscribe, read, read)
}

/** A turn ended in this conversation. If it is on screen, fetch its new marker right away. */
export function observeSessionTurn(sessionId: string) {
  const teamId = states.get(sessionId)?.teamId

  if (!sessionId || !isSessionBeingRead(sessionId)) return
  setTimeout(() => {
    void window.api
      .agentGetConversation(sessionId, teamId, { tail: 1 })
      .then((detail) => {
        receiveConversationReadStates([detail], true)
      })
      .catch(() => {
        // The catch-up poll fetches the same state shortly.
      })
  }, PROBE_DELAY_MS)
}

// Register each mounted view separately: closing one of two views must not
// clear the other's read ownership. Focus is evaluated at notification time.
export function registerSessionReader(sessionId: string, isReading: () => boolean) {
  const entries = readers.get(sessionId) ?? new Set<() => boolean>()
  const reader = () => isReading()

  visits.startVisit(sessionId, unreadFrom(sessionId))
  entries.add(reader)
  readers.set(sessionId, entries)
  markSessionRead(sessionId)
  publish()

  return () => {
    entries.delete(reader)
    if (entries.size === 0) {
      readers.delete(sessionId)
      visits.endVisit(sessionId)
    }
    publish()
  }
}

/** Focus or visibility changed for a mounted reader. */
export function refreshSessionReader(sessionId: string) {
  markSessionRead(sessionId)
  publish()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot() {
  return snapshot
}

export function useAgentUnreadSessions(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** The activity timestamp and unread marker arrive in the same server response. */
export function useAgentActivityTimes(): ReadonlyMap<string, string> {
  return useSyncExternalStore(
    subscribe,
    () => activityTimes,
    () => activityTimes,
  )
}
