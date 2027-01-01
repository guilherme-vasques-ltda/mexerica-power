import { ObjectId } from 'mongodb'

import { teams, users } from '@/lib/identity/shared'

export type Administrator = { userId: string; email: string; language: string | null }

/** Who runs the team today and can be written to. Nobody who left, lost the role or is blocked. */
export async function currentAdministrators(teamId: string): Promise<Administrator[]> {
  if (!ObjectId.isValid(teamId)) return []
  const team = await teams().findOne(
    { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
    { projection: { members: 1 } },
  )
  const ids = (team?.members ?? [])
    .filter((member) => member.role === 'ADMINISTRATOR' && !member.deletedAt)
    .map((member) => member.userId)

  if (!ids.length) return []
  const accounts = await users()
    .find(
      {
        _id: { $in: ids },
        deletedAt: { $exists: false },
        mexericaBlockedAt: { $exists: false },
      },
      { projection: { email: 1, language: 1 } },
    )
    .toArray()

  return accounts.map(({ _id, email, language }) => ({
    userId: _id.toHexString(),
    email: email?.trim() ?? '',
    language: language ?? null,
  }))
}
