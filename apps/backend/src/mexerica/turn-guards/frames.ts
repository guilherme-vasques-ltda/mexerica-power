// Stream frames the turn guards add to a conversation. The `atlas-` prefix keeps
// clients that predate them ignoring them: each skips frame types it does not know,
// and older CLIs drop every `atlas-` frame outright.
import { createRepeatDetector } from './repeat-detector'

import type { ObservedToolCall } from './repeat-detector'

export const TURN_GUARD_FRAME = 'atlas-turn-guard'

type Emit = (frame: Record<string, unknown>) => void

/** Per turn: feeds each tool update to a fresh detector and emits its warnings. */
export function createTurnRepeatGuard(emit: Emit): {
  tool: (update: ObservedToolCall) => void
  clear: () => void
} {
  const detector = createRepeatDetector()

  return {
    tool: (update) => {
      const warning = detector.observe(update)

      if (warning) emit({ type: TURN_GUARD_FRAME, guard: 'repeat', ...warning })
    },
    clear: detector.clear,
  }
}
