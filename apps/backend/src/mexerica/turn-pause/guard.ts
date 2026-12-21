// MEP-1574: one per turn. Watches the turn's tool steps and, when the observer says the turn has
// gone on too long, pauses it: records why, tells the app, and lets go of the run without Stop's
// cleanup, so the session and the queue are kept for the person's decision.
import { logError } from '@/lib/observability'
import { turnPausedFrame } from '@/mexerica/turn-guards/frames'

import { createPauseObserver } from './observer'
import { findTurnPause, openTurnPause, settleTurnPause } from './store'

import type { PausedToolUpdate } from './observer'
import type { NewTurnPause, TurnPause } from './store'
import type { TurnPauseLimits } from '@/config/mexerica-turn-pause'

/** What interrupts the run when a turn is paused, so the turn knows it was a pause and not a Stop. */
export class TurnPaused extends Error {
  override name = 'TurnPaused'
}

export type TurnPauseGuardArgs = {
  limits: TurnPauseLimits
  ttlMs: number
  scope: {
    teamId: string
    sessionId: string
    ownerUserId: string
    turnKey: string
    streamId: () => string
    channelId?: string
  }
  signal: () => AbortSignal
  emit: (frame: Record<string, unknown>) => void
  interrupt: (reason: Error) => void
  /** True while a person is deciding something for this conversation: no pause then. */
  waiting: () => boolean | Promise<boolean>
  store?: {
    open: (pause: NewTurnPause) => Promise<TurnPause | null>
    find: (id: string) => Promise<TurnPause | null>
    cancel: (id: string) => Promise<unknown>
  }
  now?: () => Date
}

const liveStore: NonNullable<TurnPauseGuardArgs['store']> = {
  open: openTurnPause,
  find: findTurnPause,
  cancel: (id) => settleTurnPause(id, 'cancelled', { via: 'stop' }),
}

export function createTurnPauseGuard(args: TurnPauseGuardArgs) {
  const observer = createPauseObserver(args.limits)
  const store = args.store ?? liveStore
  const now = args.now ?? (() => new Date())
  let holds = 0
  let busy = false
  let finished = false

  const attempt = async () => {
    if (finished || busy) return
    const verdict = observer.current()

    if (!verdict || holds > 0 || args.signal().aborted) return
    busy = true
    try {
      if (await args.waiting()) return
      if (holds > 0 || args.signal().aborted) return
      const pausedAt = now()
      const { scope } = args
      const pause = await store.open({
        teamId: scope.teamId,
        sessionId: scope.sessionId,
        ownerUserId: scope.ownerUserId,
        turnKey: scope.turnKey,
        streamId: scope.streamId(),
        code: verdict.code,
        count: verdict.count,
        tool: verdict.tool,
        summary: observer.summary(),
        ...(scope.channelId ? { channelId: scope.channelId } : {}),
        pausedAt,
        expiresAt: new Date(pausedAt.getTime() + args.ttlMs),
      })

      finished = true
      if (!pause) return
      // A Stop that came while the pause was being written wins: nothing is announced or paused.
      if (args.signal().aborted || (await store.find(pause._id))?.status !== 'paused') {
        await store.cancel(pause._id)

        return
      }
      args.emit(
        turnPausedFrame({
          id: pause._id,
          code: pause.code,
          count: pause.count,
          tool: pause.tool,
          canReassign: Boolean(pause.channelId),
        }),
      )
      args.interrupt(new TurnPaused('The turn was paused for the person to decide.'))
    } catch (error) {
      logError('agent.turn_pause.failed', error, { session_id: args.scope.sessionId })
    } finally {
      busy = false
    }
  }

  return {
    tool: (update: PausedToolUpdate) => {
      if (finished) return
      if (observer.observe(update)) void attempt()
    },
    /** A person's wait begins; the turn is not paused until the returned release is called. */
    hold: () => {
      let released = false

      holds++

      return () => {
        if (released) return
        released = true
        holds--
        if (holds === 0) void attempt()
      }
    },
    dispose: () => {
      finished = true
    },
  }
}
