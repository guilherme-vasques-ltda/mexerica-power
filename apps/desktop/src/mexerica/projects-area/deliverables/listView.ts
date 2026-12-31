// What the deliverables list shows after the server answered (MEP-2639): the search over title and
// folder, and the order. Both work on the list the person may already read; nothing is fetched.
import { fold } from '../../mention/query.ts'

import type { DeliverableSummary } from './contract.ts'

export type DeliverableOrder = 'folder' | 'recent'

/** The items whose title and folder hold every word of the query, in any case or accent. */
export function searchDeliverables(
  items: readonly DeliverableSummary[],
  query: string,
): DeliverableSummary[] {
  const words = fold(query).split(' ').filter(Boolean)

  return items.filter((item) => {
    const text = fold(`${item.title} ${item.folder}`)

    return words.every((word) => text.includes(word))
  })
}

/** By title, then by id, so two items of the same name never trade places. */
export const byTitle = (a: DeliverableSummary, b: DeliverableSummary) =>
  a.title.localeCompare(b.title) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** When the title or text last changed; an older server only says when it was last saved. */
export const changedAt = (item: Pick<DeliverableSummary, 'updatedAt' | 'textChangedAt'>) =>
  item.textChangedAt ?? item.updatedAt

const time = (item: DeliverableSummary) => Date.parse(changedAt(item)) || 0

/** The newest change first. */
export const byLastChange = (a: DeliverableSummary, b: DeliverableSummary) =>
  time(b) - time(a) || byTitle(a, b)
