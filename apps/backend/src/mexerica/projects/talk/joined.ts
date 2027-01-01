// Who joins a members-only project, for the line in its conversation (MEP-2716).
import type { ProjectDoc } from '../schema'

const JOINS_KEPT = 50

/** The record of who joins, when a members-only project gains people who could not read it. */
export function joinedTalk(
  current: ProjectDoc,
  visibility: ProjectDoc['visibility'],
  members: string[],
  at: Date,
) {
  if (visibility !== 'members' || current.visibility === 'team') return undefined
  const had = new Set(current.visibility === 'members' ? current.memberIds : [])
  const added = members.filter((id) => !had.has(id) && id !== current.createdBy)

  if (!added.length) return undefined

  return [...(current.talkJoined ?? []), ...added.map((userId) => ({ userId, at }))].slice(
    -JOINS_KEPT,
  )
}
