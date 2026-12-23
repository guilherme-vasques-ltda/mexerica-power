// MEP-1574: one per turn. Watches the turn's tool steps and, when the observer says the turn has
// gone on too long, pauses it: records why, tells the app, and lets go of the run without Stop's
// cleanup, so the session and the queue are kept for the person's decision.
import { logError } from '@/lib/observability'
import { turnPausedFrame } from '@/mexerica/turn-guards/frames'

import { createPauseObserver } from './observer'
import { findTurnPause, openTurnPause, settleTurnPause, withdrawTurnPause } from './store'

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
    chatPostId?: () => Promise<string | undefined>
    askedByTeammate?: true
  }
  signal: () => AbortSignal
  emit: (frame: Record<string, unknown>) => void
  interrupt: (reason: Error) => void
  /** True while a person is deciding something for this conversation: no pause then. */
  waiting: () => boolean | Promise<boolean>
  /** The same question answered at once from what is already known, for the last look before the pause is announced. */
  waitingNow?: () => boolean
  store?: {
    open: (pause: NewTurnPause) => Promise<TurnPause | null>
    find: (id: string) => Promise<TurnPause | null>
    cancel: (id: string) => Promise<unknown>
    /** Takes back a pause that was written and not announced. */
    withdraw: (id: string) => Promise<unknown>
  }
  now?: () => Date
}

const liveStore: NonNullable<TurnPauseGuardArgs['store']> = {
  open: openTurnPause,
  find: findTurnPause,
  cancel: (id) => settleTurnPause(id, 'cancelled', { via: 'stop' }),
  withdraw: withdrawTurnPause,
}

export function createTurnPauseGuard(args: TurnPauseGuardArgs) {
  const observer = createPauseObserver(args.limits)
  const store = args.store ?? liveStore
  const now = args.now ?? (() => new Date())
  let holds = 0
  let busy = false
  let finished = false
  let disposed = false
  // Counts everything that can change whether the turn may be paused: a tool starting or
  // ending, a wait beginning or ending. An attempt that sees it move has been overtaken.
  let epoch = 0
  let again = false

  const quiet = () =>
    holds === 0 && !observer.running() && !args.signal().aborted && !args.waitingNow?.()

  const clear = async () => quiet() && !(await args.waiting())

  const attempt = async () => {
    if (finished) return
    if (busy) {
      again = true

      return
    }
    const verdict = observer.current()

    if (!verdict || holds > 0 || args.signal().aborted) return
    busy = true
    const seen = epoch

    try {
      if (!(await clear()) || disposed) return
      const { scope } = args
      const chatPostId = scope.channelId ? await scope.chatPostId?.() : undefined
      const pausedAt = now()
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
        ...(chatPostId ? { chatPostId } : {}),
        ...(scope.askedByTeammate ? { askedByTeammate: true as const } : {}),
        pausedAt,
        expiresAt: new Date(pausedAt.getTime() + args.ttlMs),
      })

      if (!pause) {
        finished = true

        return
      }
      // The pause is on record but not yet announced: a wait that began while it was written
      // (an approval, a form, a tool) takes it back, and the turn is looked at again when that ends.
      if (disposed || !(await clear())) {
        await store.withdraw(pause._id)

        return
      }
      finished = true
      // A Stop that came while the pause was being written wins: nothing is announced or paused.
      if (args.signal().aborted || (await store.find(pause._id))?.status !== 'paused') {
        await store.cancel(pause._id)

        return
      }
      // The last look, with nothing awaited between it and what follows: if anything began or
      // ended while the pause was being written, the pause is taken back and the turn looked at again.
      if (disposed || epoch !== seen || !quiet()) {
        finished = disposed
        again = !disposed
        await store.withdraw(pause._id)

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
      if (again && !finished) {
        again = false
        void attempt()
      }
    }
  }

  return {
    tool: (update: PausedToolUpdate) => {
      // Seen even while an attempt is writing its pause: its last look needs to know.
      epoch++
      if (observer.observe(update)) void attempt()
    },
    /** A person's wait begins; the turn is not paused until the returned release is called. */
    hold: () => {
      let released = false

      holds++
      epoch++

      return () => {
        if (released) return
        released = true
        holds--
        epoch++
        if (holds === 0) void attempt()
      }
    },
    /** The turn is over: an attempt still being written takes its pause back and says nothing. */
    dispose: () => {
      disposed = true
      finished = true
    },
  }
}
