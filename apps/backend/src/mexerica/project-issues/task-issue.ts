// Which issue a Task is on: the ledger says so once it does, otherwise what the conversation
// carries.
import { linkedConversations } from '@/lib/agent/session-resource-lookup'

import { taskResourceKey } from '../linear/task-delivery'

import { taskLinks } from './sync-store'
import { issueOfRow } from './sync-trabalho'

import type { LinkPlace } from './link'
import type { TaskLink } from './sync-store'
import type { AgentConversation } from '@/lib/agent/db'

export function effectiveIssue(
  row: AgentConversation,
  task: TaskLink | undefined,
  orgId: string | null,
) {
  if (task && (task.issueId || task.unlinked)) return task.issueId

  return orgId ? issueOfRow(row, orgId) : null
}

/** The conversations that may be on an issue; `effectiveIssue` has the last word on each. */
export async function sessionsNaming(place: LinkPlace, orgId: string | null, issueId: string) {
  const known = await taskLinks()
    .find({ ...place, issueId })
    .toArray()
  const sessions = new Set(known.map((task) => task.sessionId))

  if (orgId)
    for await (const row of linkedConversations(taskResourceKey(orgId, issueId)))
      if (row.teamId === place.teamId) sessions.add(row.sessionId)

  return [...sessions]
}
