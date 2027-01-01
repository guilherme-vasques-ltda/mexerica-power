// Where a Trabalho of a project stands for the person (MEP-1974). Only what the app knows is said:
// work that was sent without an answer, or that is in a queue, has no signal here.
import type { AreaTask } from '../model.ts'

export type WorkGroup = 'waiting' | 'failed' | 'working' | 'review' | 'stopped' | 'ready'

/**
 * An answer that ended is not yet checked by anyone: it is ready only once the person marks it done.
 * What waits for them or is going on says so whatever they marked before.
 */
export function workGroupOf(task: AreaTask): WorkGroup {
  if (task.state === 'waiting' || task.state === 'working') return task.state
  if (task.lifecycle?.settledAt) return 'ready'
  if (task.lifecycle?.snoozedUntil) return 'stopped'
  if (task.state === 'failed') return 'failed'
  if (task.state !== 'done') return 'stopped'

  return 'review'
}
