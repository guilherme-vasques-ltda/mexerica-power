import { createHash } from 'node:crypto'

import type { Listed, TaskCounts } from './brief-types'
import type { ConversationTaskState } from '@/lib/agent/task-state'

// Only the final digest is persisted. Nothing here is used to grant access.
const fingerprint = (values: unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex')

/** A retry with a different timestamp or report id does not change the work. */
export function taskChangeKey(
  sessionId: string,
  report: NonNullable<ConversationTaskState['taskReport']>,
): string {
  const data = report.data

  return fingerprint([
    sessionId,
    report.status,
    report.summary,
    data?.priority,
    data?.dueAt,
    data?.dueDate,
    data?.deadline,
  ])
}

export const taskSetKey = (keys: string[]) =>
  fingerprint(keys.toSorted((a, b) => a.localeCompare(b, 'en')))

/** Never infer sameness from counts alone. Older readers can omit changeKey. */
export function summaryContent(tasks: TaskCounts | null, later: Listed[]): string | undefined {
  if (!tasks?.changeKey) return undefined
  // A calendar time is part of the event. For mail and PRs, `at` is when a signal arrived.
  const notices = later.map(({ id, kind, at, sourceTitle }) =>
    fingerprint([
      id,
      sourceTitle,
      kind === 'meeting' || kind === 'meeting_changed' ? at : undefined,
    ]),
  )

  return fingerprint([tasks.changeKey, notices.toSorted((a, b) => a.localeCompare(b, 'en'))])
}
