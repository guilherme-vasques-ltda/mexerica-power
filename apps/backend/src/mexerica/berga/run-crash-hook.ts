// The one line an interrupted turn calls (MEP-715): Berga decides from the
// cause whether a step crashed. It never throws into the turn that ended.
import { logError } from '@/lib/observability'

import { markRunCrashed } from './run-crash'

import type { RunEnd } from './run-crash'

type Task = { userId: string; teamId: string; sessionId: string }

export function noteBergaRunEnd(
  task: Task,
  end: RunEnd,
  mark: (task: Task, end: RunEnd) => Promise<boolean> = markRunCrashed,
): void {
  void Promise.resolve()
    .then(() => mark(task, end))
    .catch((error: unknown) => {
      logError('berga.dispatch.run_crash_record_failed', error, { session_id: task.sessionId })
    })
}
