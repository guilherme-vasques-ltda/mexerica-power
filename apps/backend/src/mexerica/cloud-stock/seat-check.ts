import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { seatsUsed } from '../plans'

import type { ClientSession } from 'mongodb'

export async function requireSeatsCoverCurrentMembers(
  teamId: string,
  people: number,
  session: ClientSession,
) {
  const team = await db()
    .collection<{ members?: { deletedAt?: Date | null }[] }>('teams')
    .findOne(
      { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
      { projection: { members: 1 }, session },
    )

  if (!team) throw new AppError(404, 'not_found', 'Team not found')
  if (!Number.isSafeInteger(people) || people < 1 || people < seatsUsed(team.members ?? []))
    throw new AppError(409, 'seats_below_members', 'The offer must cover every active team member')
}
