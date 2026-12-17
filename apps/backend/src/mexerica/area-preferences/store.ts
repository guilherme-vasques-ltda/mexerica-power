// Which personal areas (My tasks, People, Notes, the calendar) each person turned off (MEP-978).
// One row per account. Turning an area off only hides it; the area's own data is untouched.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { fenceRow } from '../team-data/fence'

import type { TeamDataEntry } from '../team-data/registry'

export const AREA_KEY = /^[a-z][a-z0-9-]{0,31}$/u
export const MAX_AREAS = 20

type Stored = { _id: ObjectId; hidden: string[]; updatedAt: Date }
const collection = () => db().collection<Stored>('mexerica_area_preferences_v1')

/** Known and unknown keys alike are kept, so no client drops what a newer one wrote. */
export function cleanAreas(values: readonly string[]): string[] {
  return [...new Set(values)].filter((value) => AREA_KEY.test(value)).slice(0, MAX_AREAS)
}

export async function hiddenAreasOf(userId: string): Promise<string[]> {
  const row = await collection().findOne({ _id: new ObjectId(userId) })

  return row ? cleanAreas(row.hidden) : []
}

export type PersonalAreaKey = 'tasks' | 'people' | 'notes' | 'agenda'

/** Whether a Bot may offer this person's area; every area is on until they turn it off. */
export async function personalAreaEnabled(owner: { userId: string }, area: PersonalAreaKey) {
  return !(await hiddenAreasOf(owner.userId)).includes(area)
}

/** Writes only while the account is active and not being erased. */
export async function saveHiddenAreas(userId: string, hidden: readonly string[]) {
  const _id = new ObjectId(userId)
  const clean = cleanAreas(hidden)
  let saved: string[] | null = null

  await withTransaction(async (session) => {
    saved = null
    const active = await fenceRow(
      users(),
      { _id, deletedAt: { $exists: false }, mexericaAreaPreferencesClosed: { $ne: true } },
      session,
    )

    if (!active) return
    if (clean.length)
      await collection().updateOne(
        { _id },
        { $set: { hidden: clean, updatedAt: new Date() } },
        { upsert: true, session },
      )
    else await collection().deleteOne({ _id }, { session })
    saved = clean
  })

  return saved as string[] | null
}

export async function eraseAccountAreaPreferences(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne({ _id }, { $set: { mexericaAreaPreferencesClosed: true } }, { session })
    await collection().deleteOne({ _id }, { session })
  })
}

export const AREA_PREFERENCES_DATA: TeamDataEntry = {
  collection: 'mexerica_area_preferences_v1',
  holds: 'Which personal areas each person turned off',
  exported: false,
  why: 'A person’s own display choice, not team data',
  eraseAccount: eraseAccountAreaPreferences,
}
