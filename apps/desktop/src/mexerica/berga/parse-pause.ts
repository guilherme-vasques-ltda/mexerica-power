import { count, isRaw } from './parse-raw.ts'

import type { BergaRequest } from './types.ts'

export function parsePause(value: unknown, id: string): BergaRequest['pause'] {
  if (!isRaw(value) || value.id !== id) return
  const {
    revision,
    state,
    pendingCount,
    startingCount,
    runningCount,
    waitingCount,
    uncertainCount,
  } = value

  if (state !== 'running' && state !== 'pausing' && state !== 'paused') return

  if (
    !count(revision) ||
    !count(pendingCount) ||
    !count(startingCount) ||
    !count(runningCount) ||
    !count(waitingCount) ||
    !count(uncertainCount)
  )
    return

  return {
    id,
    revision,
    state,
    pendingCount,
    startingCount,
    runningCount,
    waitingCount,
    uncertainCount,
  }
}
