// Tells a turn that is waiting on a person, one running a long tool in silence
// and one that is really stuck apart. Only the last kind may be stopped: a turn
// waiting on a person is exempt, and a silent tool only turns the turn "quiet"
// so the person can choose to Stop it.

export const TURN_QUIET_AFTER_MS = 3 * 60_000

export type TurnQuietState = { quiet: boolean; since: number }

/** What the end of the stall window means for the turn. */
export type StallVerdict = 'exempt' | 'quiet' | 'stall'

type Timers = {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

export type TurnWatchdog = {
  /** One `session/update` frame of the turn's session; `progress` when it shows the turn advancing. */
  observe: (params: unknown, progress: boolean) => void
  /** Marks a wait on a person; call the returned function once it is answered. */
  humanWait: () => () => void
  checkStall: () => StallVerdict
  status: () => { waitingOnHuman: boolean; toolsInFlight: number; quiet: boolean }
  dispose: () => void
}

const TOOL_UPDATES = new Set(['tool_call', 'tool_call_update'])
const RUNNING = new Set(['pending', 'in_progress'])
// The runtime also takes these as the end of a tool: adapters send them outside the schema.
const FINISHED = new Set(['completed', 'failed', 'cancelled', 'stopped'])

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>)
  },
}

function toolTransition(params: unknown): { toolCallId: string; status: string } | null {
  const update = (params as { update?: unknown } | undefined)?.update

  if (!update || typeof update !== 'object') return null
  const { sessionUpdate, toolCallId, status, _meta } = update as Record<string, unknown>

  if (!TOOL_UPDATES.has(String(sessionUpdate)) || typeof toolCallId !== 'string' || !toolCallId)
    return null
  // A terminal exit ends the tool even when no terminal status follows.
  if ((_meta as { terminal_exit?: unknown } | undefined)?.terminal_exit !== undefined)
    return { toolCallId, status: 'completed' }

  return typeof status === 'string' ? { toolCallId, status } : null
}

export function createTurnWatchdog(
  options: {
    quietAfterMs?: number
    onQuiet?: (state: TurnQuietState) => void
    onStall?: () => void
    now?: () => number
    timers?: Timers
  } = {},
): TurnWatchdog {
  const quietAfterMs = options.quietAfterMs ?? TURN_QUIET_AFTER_MS
  const now = options.now ?? Date.now
  const timers = options.timers ?? realTimers
  const toolsInFlight = new Set<string>()
  let humanWaits = 0
  // The window running when a person answers began before the answer, so its end proves nothing.
  let answeredInWindow = false
  let lastEventAt = now()
  let quiet = false
  let stalled = false
  let disposed = false
  let quietTimer: unknown

  const setQuiet = (next: boolean) => {
    if (quiet === next || disposed) return
    quiet = next
    options.onQuiet?.({ quiet, since: quiet ? lastEventAt : now() })
  }
  const schedule = () => {
    if (quietTimer !== undefined) timers.clear(quietTimer)
    quietTimer = undefined
    if (disposed || quiet || humanWaits > 0 || toolsInFlight.size === 0) return
    quietTimer = timers.set(
      () => {
        quietTimer = undefined
        if (humanWaits === 0 && toolsInFlight.size > 0) setQuiet(true)
      },
      Math.max(0, lastEventAt + quietAfterMs - now()),
    )
  }

  return {
    observe: (params, progress) => {
      if (disposed) return
      const tool = toolTransition(params)

      if (tool && RUNNING.has(tool.status)) toolsInFlight.add(tool.toolCallId)
      if (tool && FINISHED.has(tool.status)) toolsInFlight.delete(tool.toolCallId)
      if (!progress && !tool) return
      lastEventAt = now()
      answeredInWindow = false
      setQuiet(false)
      schedule()
    },
    humanWait: () => {
      let released = false

      humanWaits++
      setQuiet(false)
      schedule()

      return () => {
        if (released) return
        released = true
        humanWaits--
        answeredInWindow = true
        lastEventAt = now()
        schedule()
      }
    },
    checkStall: () => {
      if (humanWaits > 0 || answeredInWindow) {
        answeredInWindow = false

        return 'exempt'
      }
      if (toolsInFlight.size > 0) {
        setQuiet(true)

        return 'quiet'
      }
      if (!stalled && !disposed) {
        stalled = true
        options.onStall?.()
      }

      return 'stall'
    },
    status: () => ({ waitingOnHuman: humanWaits > 0, toolsInFlight: toolsInFlight.size, quiet }),
    dispose: () => {
      disposed = true
      if (quietTimer !== undefined) timers.clear(quietTimer)
      quietTimer = undefined
    },
  }
}
