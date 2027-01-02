import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/**
 * The Bot's computer had no free memory for this message: nothing ran, and the server keeps the
 * message and sends it again by itself. The run still reports it as a failed request.
 */
export function waitsForMemory(snapshot: RuntimeExecution | undefined): boolean {
  const error = (
    snapshot?.lastOutcome as { error?: { data?: { reason?: unknown } | null } } | null | undefined
  )?.error

  return snapshot?.phase === 'failed' && error?.data?.reason === 'machine_memory_full'
}
