// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The one pause of Skyberga. Quick commands, Live, the browser and work in several steps all ask here
// before each step, and nobody else keeps a "paused" of their own: the session controller owns it.
import { isDeepStrictEqual } from 'node:util'

import type { Activity, BarJob } from '../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createHalt } from './halt.ts'
import type { SkybergaSessionController } from './session-controller.ts'

/** The executor has 2.5 s to be gone after a pause, so Continue waits a little longer than that. */
const READY_MS = 3000

const BY_HAND = new Set<string>(['manual', 'escape', 'takeover', 'mouse', 'keyboard'])

const NOTHING: Activity = { step: null, needs: null, hold: false, missed: false, job: null }

export type Go = {
  /** Pausing and continuing change the generation: the grant from before is refused. */
  grant: SkybergaGrant
  /** The screen may have changed since the grant that was passed: read it before acting. */
  lookAgain: boolean
  /** Only a lost connection came in between: the person did not pause or change anything here. */
  dropped?: true
}

type Sessions = Pick<SkybergaSessionController, 'grant' | 'snapshot' | 'command' | 'subscribe'>

export function createWork(controller: Sessions, readyMs = READY_MS) {
  let current: { sessionId: string; abort: AbortController } | null = null
  /** Moves at each pause asked here, also while already paused: a waiting Continue gives way. */
  let pauses = 0

  let activity: Activity = NOTHING
  const listeners = new Set<() => void>()

  function show(next: Partial<Activity>) {
    const merged = { ...activity, ...next }

    if (isDeepStrictEqual(merged, activity)) return
    activity = merged
    for (const listener of listeners) listener()
  }

  const session = () => {
    const grant = controller.grant()

    return grant && { grant, snapshot: controller.snapshot(grant)! }
  }
  const command = (type: 'pause' | 'resume' | 'stop') => {
    const grant = controller.grant()

    return grant
      ? controller.command(grant, {
          type,
          sessionId: grant.sessionId,
          generation: grant.generation,
        })
      : null
  }

  /** Settles at the next change of the session, or when `signal` ends. */
  function change(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        off()
        signal.removeEventListener('abort', done)
        resolve()
      }
      const off = controller.subscribe(done)

      signal.addEventListener('abort', done, { once: true })
    })
  }

  function signal(sessionId: string): AbortSignal | null {
    if (controller.grant()?.sessionId !== sessionId) return null
    if (current?.sessionId !== sessionId) {
      current?.abort.abort()
      current = { sessionId, abort: new AbortController() }
    }

    return current.abort.signal
  }

  /** The last thing published was a request that ran out. */
  let ranOut = false
  /** The person or a safety check paused it, before or after the connection was lost. */
  let held = false
  /** Since this generation, only a lost connection changed it. */
  let since = 0
  let last = { generation: 0, paused: false }
  const unsubscribe = controller.subscribe((snapshot) => {
    const returning = last.paused && !held

    if (snapshot.state === 'paused_human') held ||= snapshot.pauseReason !== 'disconnected'
    // Pointing leaves a pause and comes back to it.
    else if (snapshot.state !== 'pointing' && snapshot.state !== 'confirming_crop') held = false
    const pausing = snapshot.state === 'paused_human'

    if (snapshot.generation !== last.generation && !returning && !(pausing && !held))
      since = snapshot.generation
    last = { generation: snapshot.generation, paused: pausing }
    const expired = snapshot.state === 'error' && snapshot.error === 'approval_expired'

    if (expired) show({ missed: true })
    // The next request or a pause takes its place on the bar, and the person can close it: only
    // that takes the session from the error straight to idle.
    else if (
      snapshot.state === 'awaiting_approval' ||
      snapshot.state === 'paused_human' ||
      (snapshot.state === 'idle' && ranOut)
    )
      show({ missed: false })
    ranOut = expired
    // What ended is told until the next action. Only looking at the screen does not take it away.
    if (activity.job?.over && snapshot.state === 'acting') show({ job: null })
    if (snapshot.state !== 'stopped') return
    show(NOTHING)
    if (current?.sessionId === snapshot.sessionId) {
      current.abort.abort()
      current = null
    }
  })
  const paused = () => session()?.snapshot.state === 'paused_human'
  /** By the person's own hand: not by a safety check or a lost connection. */
  const pausedByPerson = () => {
    const now = session()?.snapshot

    return now?.state === 'paused_human' && BY_HAND.has(now.pauseReason)
  }
  const ready = () => {
    const now = session()?.snapshot

    return now?.state === 'paused_human' && now.canResume
  }
  /** Paused by a lost connection and by nothing else. */
  const dropped = () => paused() && !held
  const halt = createHalt(controller)

  return {
    ...halt,
    paused,
    pausedByPerson,
    /** Cuts the queue and the step in course before it returns. */
    pause() {
      pauses++
      if (paused()) held = true
      else void command('pause')
    },
    /** False while something still keeps it paused, such as a password field in focus. */
    async resume(): Promise<boolean> {
      const asked = pauses
      const from = controller.grant()
      const deadline = AbortSignal.timeout(readyMs)

      for (;;) {
        const now = session()

        if (!now || now.grant.sessionId !== from?.sessionId || asked !== pauses) return false
        if (now.snapshot.state !== 'paused_human') return true
        // Another pause, from the panel or the keyboard, is newer than this Continue.
        if (now.grant.generation !== from.generation) return false
        if (now.snapshot.canResume) return (await command('resume'))?.ok === true
        if (deadline.aborted) return false
        await change(deadline)
      }
    },
    /**
     * The connection is back. What it alone paused goes on as with Continue: the screen is read
     * again, and a step that may have gone out is not repeated.
     */
    async comeBack(): Promise<void> {
      const id = controller.grant()?.sessionId
      const ended = id && signal(id)

      if (!ended) return
      while (!ended.aborted && dropped()) {
        if (!ready()) await change(ended)
        else if ((await command('resume'))?.ok || ready()) return
      }
    },
    /** Waits for `comeBack`. False when a lost connection still holds the session after `ms`. */
    async returned(ms: number): Promise<boolean> {
      // A timer refuses a fraction, and what is left of a deadline is one.
      const limit = AbortSignal.timeout(Math.ceil(ms))

      while (dropped()) {
        if (limit.aborted) return false
        await change(limit)
      }

      return true
    },
    stop() {
      void command('stop')
    },
    step: (step: string | null, { hold = false } = {}) => show({ step, hold: hold && !!step }),
    needs: (needs: string | null) => show({ needs }),
    /** The work in several steps, as its own record has it. */
    job: (job: BarJob | null) => show({ job }),
    activity: () => activity,
    onActivity(listener: () => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    /** For work that outlives a pause: it ends only when the session does. */
    signal,
    /**
     * Ask before each step. Goes on at once while running and waits while paused. Null when the
     * session ended or `signal` did.
     */
    async checkpoint(grant: SkybergaGrant, signal: AbortSignal): Promise<Go | null> {
      for (;;) {
        const now = session()

        if (signal.aborted || now?.grant.sessionId !== grant.sessionId) return null
        const { state } = now.snapshot

        if (state !== 'paused_human' && state !== 'pointing' && state !== 'confirming_crop')
          return {
            grant: now.grant,
            lookAgain: now.grant.generation !== grant.generation,
            ...(now.grant.generation !== grant.generation &&
              grant.generation >= since && { dropped: true as const }),
          }
        await change(signal)
      }
    },
    dispose() {
      halt.dispose()
      unsubscribe()
      listeners.clear()
      current?.abort.abort()
      current = null
    },
  }
}

export type SkybergaWork = ReturnType<typeof createWork>
