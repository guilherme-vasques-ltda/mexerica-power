// A Task as the project's area lists one: a conversation of the project that is not a Bot, a group,
// an outside chat or a Berga.
import { agentConversations } from '@/lib/agent/db'
import { loadLinks } from '@/lib/agent/db/resource-links'
import { NOT_BERGA } from '@/mexerica/berga/marker'
import { NOT_SKYBERGA_CHAT } from '@/mexerica/skyberga/chat-marker'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export const trabalhoFilter = {
  ...NOT_BERGA,
  ...NOT_SKYBERGA_CHAT,
  kind: { $exists: false },
  avatar: { $exists: false },
  external: { $exists: false },
  projectBotOf: { $exists: false },
  // A cited Agent's side conversation is not a Trabalho (MEP-2961).
  'projectVisit.visitId': { $exists: false },
}

export async function findTrabalho(teamId: string, sessionId: string) {
  const row = await agentConversations().findOne({ ...trabalhoFilter, teamId, sessionId })

  if (row) await loadLinks([row])

  return row
}

export const pullsOf = (row: AgentConversation): SessionResource[] =>
  (row.linkedResources ?? []).filter((each) => each.provider !== 'linear' && each.kind !== 'issue')

export const reportedDone = (row: AgentConversation) => row.taskReport?.status === 'done'

/** The Linear issue the conversation itself already carries, in that organization. */
export const issueOfRow = (row: AgentConversation, orgId: string) =>
  (row.linkedResources ?? []).find(
    (each) => each.provider === 'linear' && each.integrationId === orgId,
  )?.resourceId ?? null

/** A title someone chose. Any other may be the person's own words; so may one kept after they were removed. */
export const chosenTitle = (row: AgentConversation) =>
  row.titleManuallySet || (row.titleNamed === row.title && row.firstMessage) ? row.title.trim() : ''

/** Once one of them merged, those closed without merging no longer count. */
export const countedPulls = (pulls: SessionResource[]) =>
  pulls.some((pull) => pull.state === 'merged')
    ? pulls.filter((pull) => pull.state !== 'closed')
    : pulls

/** Not archived, not reported done and not wholly merged. */
export function isOpen(row: AgentConversation) {
  const pulls = countedPulls(pullsOf(row))

  return (
    !row.archivedAt &&
    !reportedDone(row) &&
    !(pulls.length > 0 && pulls.every((pull) => pull.state === 'merged'))
  )
}
