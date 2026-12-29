import { ObjectId } from 'mongodb'

import { teams, users } from '@/lib/identity/shared'
import { ANONYMIZED_AT, REMOVED_PERSON_NAME } from '@/mexerica/removed-person'

/** The valid ObjectIds among `ids`; anything else names no account. */
function objectIds(ids: readonly string[]): ObjectId[] {
  return Array.from(
    new Set(ids.filter((id) => typeof id === 'string' && ObjectId.isValid(id))),
  ).map((id) => new ObjectId(id))
}

export type DirectoryUser = { name: string; username: string; avatarURL: string; removed?: true }

/**
 * Display names for user ids, read from the accounts themselves so they are
 * current. Deleted accounts still resolve; an unknown id is left out.
 */
export async function fetchDirectoryUsers(
  userIds: readonly string[],
): Promise<Record<string, DirectoryUser>> {
  const ids = objectIds(userIds)

  if (!ids.length) return {}
  const docs = await users()
    .find(
      { _id: { $in: ids } },
      { projection: { name: 1, username: 1, avatarURL: 1, [ANONYMIZED_AT]: 1 } },
    )
    .toArray()
  const out: Record<string, DirectoryUser> = {}

  for (const doc of docs) {
    // Mexerica: an anonymized account's random username names no one (MEP-1272).
    const removed = ANONYMIZED_AT in doc

    out[doc._id.toHexString()] = {
      name: removed ? REMOVED_PERSON_NAME : (doc.name ?? ''),
      username: removed ? '' : (doc.username ?? ''),
      avatarURL: removed ? '' : (doc.avatarURL ?? ''),
      ...(removed ? { removed: true as const } : {}),
    }
  }

  return out
}

/** Display names for team ids, read from the teams themselves. */
export async function fetchDirectoryTeams(
  teamIds: readonly string[],
): Promise<Record<string, { name: string; avatarUrl: string }>> {
  const ids = objectIds(teamIds)

  if (!ids.length) return {}
  const docs = await teams()
    .find({ _id: { $in: ids } }, { projection: { name: 1, avatarUrl: 1 } })
    .toArray()
  const out: Record<string, { name: string; avatarUrl: string }> = {}

  for (const doc of docs) {
    out[doc._id.toHexString()] = {
      name: doc.name ?? '',
      avatarUrl: doc.avatarUrl ?? '',
    }
  }

  return out
}
