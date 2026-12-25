// The one write of a person's Capy links (MEP-1940).
import type { AgentAccountDoc, CapyLink } from './agents'
import type { Collection } from 'mongodb'

export const CAPY_LINK_LIMIT = 50

/** Replaces one source's link in a single write; null removes it. False when the key changed or
 * a new source finds no room: the write itself holds the limit, so requests cannot race past it. */
export async function saveCapyLink(
  accounts: Collection<AgentAccountDoc>,
  saved: AgentAccountDoc,
  {
    source,
    sourceId,
    mexericaProject,
  }: Omit<CapyLink, 'mexericaProject'> & { mexericaProject: string | null },
) {
  const others = {
    $filter: {
      input: { $ifNull: ['$links', []] },
      cond: {
        $not: [
          { $and: [{ $eq: ['$$this.source', source] }, { $eq: ['$$this.sourceId', sourceId] }] },
        ],
      },
    },
  }
  const links =
    mexericaProject === null
      ? others
      : { $concatArrays: [others, [{ $literal: { source, sourceId, mexericaProject } }]] }
  const room =
    mexericaProject === null
      ? {}
      : {
          $or: [
            { [`links.${CAPY_LINK_LIMIT - 1}`]: { $exists: false } },
            { links: { $elemMatch: { source, sourceId } } },
          ],
        }
  const result = await accounts.updateOne({ _id: saved._id, 'key.iv': saved.key.iv, ...room }, [
    { $set: { links } },
  ])

  return result.matchedCount === 1
}
