// Citing a project's deliverable with "@" in a conversation (MEP-1308). The chip sends only the
// deliverable's link, ids and nothing else: the Bot reads the content through its deliverables
// tool with the access of the person who cites it, and the chip shows the title only to someone
// who can read it.
import { ATLAS_WEB_BASE_URL } from '../../../lib/webBaseUrl.ts'

import { isDeliverableId } from './contract.ts'

import type { DeliverableSummary } from './contract.ts'

export type MentionDeliverable = Pick<
  DeliverableSummary,
  'id' | 'projectId' | 'title' | 'kind' | 'folder'
>

export type DeliverableMentionTarget = {
  type: 'deliverable'
  teamId: string
  projectId: string
  deliverableId: string
}

/** The link a cited deliverable sends: the same address its page opens at. */
export function deliverableMentionUrl(teamId: string, projectId: string, id: string): string {
  return `${ATLAS_WEB_BASE_URL}/teams/${encodeURIComponent(teamId)}/projects/${encodeURIComponent(projectId)}/deliverables/${encodeURIComponent(id)}`
}

/** The deliverable a link's segments after `/teams/<team>/` name, when its ids are well formed. */
export function parseDeliverableLink(
  teamId: string,
  rest: readonly string[],
): DeliverableMentionTarget | null {
  const [section, projectId, page, deliverableId] = rest

  if (rest.length !== 4 || section !== 'projects' || page !== 'deliverables') return null
  if (!isDeliverableId(projectId) || !isDeliverableId(deliverableId)) return null

  return { type: 'deliverable', teamId, projectId, deliverableId }
}

/** The project's deliverables whose title or folder holds the query, in the list's order. */
export function matchDeliverables(
  items: readonly MentionDeliverable[],
  query: string,
  limit = 5,
): MentionDeliverable[] {
  const needle = query.toLowerCase()

  return items
    .filter((item) => [item.title, item.folder].some((v) => v.toLowerCase().includes(needle)))
    .slice(0, limit)
}
