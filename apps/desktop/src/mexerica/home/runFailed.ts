import { runtimeTurnActive } from '../../lib/runtimeExecution.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/**
 * A run that failed for real, for the sidebar's red counter. A turn the person
 * stopped (phase 'stopped' at rest) is not counted, and a working turn is not
 * failed even though the runtime state is active.
 */
export function runFailed(snapshot: RuntimeExecution | undefined): boolean {
  if (!snapshot) return false
  if (snapshot.phase === 'failed' || snapshot.phase === 'resume_failed') return true
  if (snapshot.state === 'idle' || snapshot.state === 'dormant') return false

  return !runtimeTurnActive(snapshot)
}
