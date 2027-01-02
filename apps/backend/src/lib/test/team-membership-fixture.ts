import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

export async function seedActiveTeam(teamId: string, ownerId: string, ...memberIds: string[]) {
  const owner = new ObjectId(ownerId)
  const now = new Date()

  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Test team',
    avatarUrl: '',
    ownerID: owner,
    contactEmails: [],
    members: [
      { userId: owner, role: 'ADMINISTRATOR', joinedAt: now },
      ...memberIds.map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR' as const,
        joinedAt: now,
      })),
    ],
    createdAt: now,
    updatedAt: now,
  })
}

export async function removeTestTeam(teamId: string) {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
}
