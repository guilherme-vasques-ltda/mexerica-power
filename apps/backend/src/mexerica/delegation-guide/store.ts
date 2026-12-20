// Where the delegation guides live: one row for the team and one per person (MEP-1304).
import { db } from '@/lib/db'

import type { GuideScope, SavedGuides } from './guide'

export type GuideOwner = { teamId: string; userId: string }

type Doc = { _id: string; teamId: string; userId?: string; text: string; updatedAt: Date }

export const DELEGATION_GUIDES = 'mexerica_delegation_guides'

const guides = () => db().collection<Doc>(DELEGATION_GUIDES)

const idOf = ({ teamId, userId }: GuideOwner, scope: GuideScope) =>
  scope === 'team' ? `team:${teamId}` : `person:${teamId}:${userId}`

export async function readGuides(owner: GuideOwner): Promise<SavedGuides> {
  const rows = await guides()
    .find({ _id: { $in: [idOf(owner, 'team'), idOf(owner, 'personal')] } })
    .toArray()
  const saved = (scope: GuideScope) => {
    const row = rows.find((doc) => doc._id === idOf(owner, scope))

    return row ? { text: row.text, updatedAt: row.updatedAt.toISOString() } : null
  }

  return { team: saved('team'), personal: saved('personal') }
}

/** Saves one guide; null restores the default by removing the row. */
export async function saveGuide(owner: GuideOwner, scope: GuideScope, text: string | null) {
  const _id = idOf(owner, scope)

  if (text === null) {
    await guides().deleteOne({ _id })

    return
  }
  await guides().updateOne(
    { _id },
    {
      $set: {
        teamId: owner.teamId,
        ...(scope === 'personal' ? { userId: owner.userId } : {}),
        text,
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  )
}

export const eraseTeamGuides = (teamId: string) => guides().deleteMany({ teamId })

export const eraseAccountGuides = (userId: string) => guides().deleteMany({ userId })
