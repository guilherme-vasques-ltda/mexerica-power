// Who turned off reply suggestions in their Bot chats (MEP-1770). One row per person who did: no row
// is on, which is how everyone starts. The suggestions themselves are never stored.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { fenceRow } from '@/mexerica/team-data/fence'

import type { TeamDataEntry } from '@/mexerica/team-data/registry'

type Stored = { _id: ObjectId; updatedAt: Date }
const collection = () => db().collection<Stored>('mexerica_reply_suggestions_v1')

/** People whose account is active and not being erased. */
const active = (_id: ObjectId) => ({
  _id,
  deletedAt: { $exists: false },
  mexericaReplySuggestionsClosed: { $ne: true },
})

export async function replySuggestionsOn(userId: string): Promise<boolean> {
  const _id = new ObjectId(userId)
  const [off, person] = await Promise.all([
    collection().findOne({ _id }),
    users().findOne(active(_id), { projection: { _id: 1 } }),
  ])

  return off === null && person !== null
}

/** Writes only while the account is active and not being erased; false otherwise. */
export async function setReplySuggestions(userId: string, enabled: boolean): Promise<boolean> {
  const _id = new ObjectId(userId)
  let saved = false

  await withTransaction(async (session) => {
    saved = await fenceRow(users(), active(_id), session)
    if (!saved) return
    if (enabled) await collection().deleteOne({ _id }, { session })
    else
      await collection().updateOne(
        { _id },
        { $set: { updatedAt: new Date() } },
        { upsert: true, session },
      )
  })

  return saved
}

export async function eraseAccountReplySuggestions(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne(
      { _id },
      { $set: { mexericaReplySuggestionsClosed: true } },
      { session },
    )
    await collection().deleteOne({ _id }, { session })
  })
}

export const REPLY_SUGGESTIONS_DATA: TeamDataEntry = {
  collection: 'mexerica_reply_suggestions_v1',
  holds: 'Who turned off reply suggestions in their Bot chats',
  exported: false,
  why: 'A person’s own choice, not team data',
  eraseAccount: eraseAccountReplySuggestions,
}
