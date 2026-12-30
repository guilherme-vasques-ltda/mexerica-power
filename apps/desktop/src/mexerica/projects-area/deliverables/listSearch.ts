import { foldForSearch } from '../../search/inboxMatch.ts'

import type { AgentConversation } from '../../../api/agent-types'
import type { DeliverableSummary } from './contract'

/** Only names from the viewer's conversation listing. A job's title is not its Agent's name. */
export function deliverableAgentNames(rows?: readonly AgentConversation[]) {
  return new Map(
    (rows ?? [])
      .filter((row) => row.kind !== 'channel' && !row.credentialSource && !row.archivedAt)
      .map((row) => [row.sessionId, row.title.trim()]),
  )
}

export function searchDeliverables(
  items: DeliverableSummary[],
  query: string,
  authorOf: (item: DeliverableSummary) => string,
) {
  const words = foldForSearch(query).split(/\s+/u).filter(Boolean)

  if (words.length === 0) return items

  return items.filter((item) => {
    const text = foldForSearch(`${item.title} ${authorOf(item)}`)

    return words.every((word) => text.includes(word))
  })
}
