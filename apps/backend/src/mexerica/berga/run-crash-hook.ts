// The one line an interrupted turn calls (MEP-715): Berga decides from the
// cause whether a step crashed. It never throws into the turn that ended.
import { logError } from '@/lib/observability'

import { markRunCrashed, noteCrash, noteCutShort } from './run-crash'
import { cancelRepeat, isVerifying } from './until/cancel'

import type { RunEnd } from './run-crash'

type Task = { userId: string; teamId: string; sessionId: string }

/** A cancel ends a repeating step, and one whose attempt already closed waits on the checks, not on its Task. */
async function record(task: Task, end: RunEnd) {
  await noteCutShort(task)
  if (end === 'cancelled') return cancelRepeat(task)
  await noteCrash(task)

  return (await isVerifying(task)) ? false : markRunCrashed(task, end)
}

export function noteBergaRunEnd(
  task: Task,
  end: RunEnd,
  mark: (task: Task, end: RunEnd) => Promise<boolean> = record,
): void {
  void Promise.resolve()
    .then(() => mark(task, end))
    .catch((error: unknown) => {
      logError('berga.dispatch.run_crash_record_failed', error, { session_id: task.sessionId })
    })
}
