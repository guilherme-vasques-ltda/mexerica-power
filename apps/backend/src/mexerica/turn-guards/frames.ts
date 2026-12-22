// Stream frames the turn guards add to a conversation. The `atlas-` prefix keeps
// clients that predate them ignoring them: each skips frame types it does not know,
// and older CLIs drop every `atlas-` frame outright.
import { createRepeatDetector } from './repeat-detector'
import { createRepeatedFailureDetector } from './repeated-failures'

import type { ObservedToolCall } from './repeat-detector'
import type { FailureToolUpdate } from './repeated-failures'
import type { TurnQuietState } from './turn-watchdog'

export const TURN_GUARD_FRAME = 'atlas-turn-guard'

type Emit = (frame: Record<string, unknown>) => void

export function turnQuietFrame(state: TurnQuietState): Record<string, unknown> {
  return { type: TURN_GUARD_FRAME, guard: 'quiet', quiet: state.quiet, since: state.since }
}

/** Both observations emit the same frame so existing clients render the same notice. */
export function createTurnRepeatGuard(emit: Emit, observeFailures = false) {
  const detector = createRepeatDetector()
  const failures = observeFailures ? createRepeatedFailureDetector() : undefined

  return {
    tool: (update: ObservedToolCall & FailureToolUpdate) => {
      const repeatedInput = detector.observe(update)
      const repeatedFailure = failures?.observe(update)
      const warning = repeatedInput ?? repeatedFailure

      if (warning) emit({ type: TURN_GUARD_FRAME, guard: 'repeat', ...warning })
    },
    stopFailures: () => failures?.stop(),
    clear: () => {
      detector.clear()
      failures?.stop()
    },
  }
}

/** The turn stopped for good and waits for a person (MEP-1574). Carries ids and a tool name, nothing more. */
export function turnPausedFrame(pause: {
  id: string
  code: string
  count: number
  tool: string | null
  canReassign: boolean
}): Record<string, unknown> {
  return {
    type: TURN_GUARD_FRAME,
    guard: 'paused',
    pauseId: pause.id,
    code: pause.code,
    count: pause.count,
    tool: pause.tool,
    canReassign: pause.canReassign,
  }
}
