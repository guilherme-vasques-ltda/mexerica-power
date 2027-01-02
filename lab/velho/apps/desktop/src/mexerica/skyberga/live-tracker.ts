// Which Live snapshot the panel keeps when words about Live arrive out of order. Main pushes
// every change, in order. A read or a command's answer can land long after it was asked, and
// by then main may have said something newer: a late answer never puts an old stream, with its
// microphone shown live, back on screen. The same rule as `session-tracker.ts`.
import type { LiveSnapshot } from '../../../../../packages/skyberga/src/v1.4.ts'

/** Whether `next` is a newer word than `current` about the same stream, or about another one. */
export function isNewerLive(current: LiveSnapshot | null, next: LiveSnapshot): boolean {
  if (current?.sessionId !== next.sessionId) return true
  if (next.generation !== current.generation) return next.generation > current.generation

  return next.revision > current.revision
}

export type LiveAsked = {
  /** Applies the snapshot an answer carried, if it may still count. Returns what is kept. */
  answer: (next: LiveSnapshot | null) => LiveSnapshot | null
  /** Nothing newer was heard from main since the question was sent. */
  stillNewest: () => boolean
}

export type LiveTracker = {
  current: () => LiveSnapshot | null
  /** A snapshot main pushed. Returns what is kept, and whether this push was the one kept. */
  push: (next: LiveSnapshot) => LiveSnapshot | null
  /** Marks a read (no session named) or a command of that session. */
  ask: (sessionId?: string) => LiveAsked
}

export function createLiveTracker(): LiveTracker {
  let snapshot: LiveSnapshot | null = null
  /** Counts questions and pushes, in the order this panel saw them. */
  let clock = 0
  /** The count at the newest word from main that was kept. */
  let newest = 0

  function answerFor(sessionId: string | undefined, askedAt: number, next: LiveSnapshot | null) {
    if (next === null) return snapshot
    // A command's answer speaks for the session it was sent to, and for no other.
    if (sessionId !== undefined && next.sessionId !== sessionId) return snapshot
    if (snapshot?.sessionId === next.sessionId) {
      if (isNewerLive(snapshot, next)) snapshot = next
    } else {
      // Another stream than the one kept, or the first one: it comes in only while main has
      // said nothing newer since this was asked.
      if (askedAt < newest) return snapshot
      snapshot = next
    }

    return snapshot
  }

  return {
    current: () => snapshot,
    push(next) {
      if (isNewerLive(snapshot, next)) {
        snapshot = next
        newest = ++clock
      }

      return snapshot
    },
    ask(sessionId) {
      const askedAt = ++clock

      return {
        answer: (next) => answerFor(sessionId, askedAt, next),
        stillNewest: () => askedAt > newest,
      }
    },
  }
}
