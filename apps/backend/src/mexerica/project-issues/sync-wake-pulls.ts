// An event about a linked pull request makes its Tasks' issues due. One linked to no conversation
// wakes nothing.
import { linkedConversations } from '@/lib/agent/session-resource-lookup'
import { logError } from '@/lib/observability'

import { wakeTasks } from './sync-wake'

export async function wakePullTasks(events: ({ key: string } | null)[]) {
  try {
    const sessions: string[] = []

    for (const key of new Set(events.flatMap((each) => each?.key ?? [])))
      for await (const row of linkedConversations(key)) sessions.push(row.sessionId)
    await wakeTasks(sessions)
  } catch (error) {
    logError('mexerica.project_issues.wake_failed', error)
  }
}
