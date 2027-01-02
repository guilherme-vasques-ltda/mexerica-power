// Which snapshot the panel keeps when words about the session arrive out of order. Main pushes
// every change, in order; a read or a command's answer can land long after it was asked, and by
// then main may have pushed a newer session. An answer is weighed by when it was asked, never by
// when it arrived, so a late one cannot put an old session back under the Stop button.
import { isSessionSnapshot } from '../../../../../packages/skyberga/src/v1.3.ts'

import { acceptSnapshot } from './bridge.ts'

import type { SessionSnapshot } from './bridge.ts'

/** A read or a command, marked at the moment it was sent. */
export type Asked = {
  /** Applies the snapshot the answer carried, if it may still count. Returns what is kept. */
  answer: (next: unknown) => SessionSnapshot | null
  /** Whether the panel still shows the session and generation the question was asked under. */
  stillThere: () => boolean
}

export type SessionTracker = {
  current: () => SessionSnapshot | null
  /** A snapshot main pushed: the newest word on which session is live. */
  push: (next: unknown) => SessionSnapshot | null
  /**
   * Marks a question. A command of a session gives its `sessionId`, and its answer then only
   * ever updates that session; a read or a `start` gives none, and its answer may bring a
   * session in only while nothing newer was heard since it was asked.
   */
  ask: (sessionId?: string) => Asked
}

function place(snapshot: SessionSnapshot | null): string {
  return snapshot ? `${snapshot.sessionId}/${String(snapshot.generation)}` : ''
}

export function createSessionTracker(): SessionTracker {
  let snapshot: SessionSnapshot | null = null
  /** Counts questions and pushes, in the order this panel saw them. */
  let clock = 0
  /** The count at the newest word accepted about which session is live. */
  let newest = 0

  function answerFor(sessionId: string | undefined, askedAt: number, next: unknown) {
    if (!isSessionSnapshot(next)) return snapshot
    // The answer to a session's command speaks for that session, and only while it is the one
    // on screen.
    if (sessionId !== undefined && next.sessionId !== sessionId) return snapshot
    if (snapshot?.sessionId === next.sessionId) {
      snapshot = acceptSnapshot(snapshot, next)
    } else {
      // Another session than the one kept: main said something newer after this was asked.
      if (sessionId !== undefined || askedAt < newest) return snapshot
      snapshot = next
    }
    newest = Math.max(newest, askedAt)

    return snapshot
  }

  return {
    current: () => snapshot,
    push(next) {
      const kept = acceptSnapshot(snapshot, next)

      if (isSessionSnapshot(next)) newest = ++clock
      snapshot = kept

      return snapshot
    },
    ask(sessionId) {
      const askedAt = ++clock
      const askedIn = place(snapshot)

      return {
        answer: (next) => answerFor(sessionId, askedAt, next),
        stillThere: () => place(snapshot) === askedIn,
      }
    },
  }
}
