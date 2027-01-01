// Something happened to a conversation: its ledger, and those of the other Tasks on the same issue,
// are due at once. Kept apart from the reconciler so the writers of those events may call it.
import { logError } from '@/lib/observability'

import { taskLinks } from './sync-store'

import type { TaskLink } from './sync-store'
import type { Filter } from 'mongodb'

let listener = () => {}

export function onIssueWake(listen: () => void) {
  listener = listen
}

/** A ledger backing off from a failure keeps its wait, so an outage is not hammered. */
export async function makeDue(filter: Filter<TaskLink>) {
  const { modifiedCount } = await taskLinks().updateMany(
    { ...filter, lastError: null },
    { $set: { nextAttemptAt: new Date(0), wokenAt: new Date() }, $unset: { waitingSince: '' } },
  )

  if (modifiedCount > 0) listener()
}

/** Never fails the event that called it: the sweep finds the same later. */
export async function wakeTasks(sessionIds: string[]) {
  if (sessionIds.length === 0) return
  try {
    const own = await taskLinks()
      .find({ sessionId: { $in: sessionIds } })
      .toArray()
    const issues = own.flatMap(({ teamId, issueId }) => (issueId ? [{ teamId, issueId }] : []))

    await makeDue({ $and: [{ $or: [{ sessionId: { $in: sessionIds } }, ...issues] }] })
  } catch (error) {
    logError('mexerica.project_issues.wake_failed', error)
  }
}
