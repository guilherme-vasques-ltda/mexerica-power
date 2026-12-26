// Who turned off reply suggestions in their Bot chats (MEP-1770). One row per person who did: no row
// is on, which is how everyone starts. The suggestions themselves are never stored.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { fenceRow } from '@/mexerica/team-data/fence'

import { defaults } from './preferences'

import type { ReplyPreferences } from './preferences'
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

// Account switch rows keep their ObjectId, also for servers one version behind.
// Personal instructions are separate per team, so saving them cannot turn the switch off.
type PreferencesRow = {
  _id: string
  teamId: string
  userId: string
  preferences: ReplyPreferences
  revision: string
}
const preferencesCollection = () => db().collection<PreferencesRow>('mexerica_reply_suggestions_v1')

export async function readPreferences(userId: string, teamId: string) {
  const row = await preferencesCollection().findOne({ _id: teamId + ':' + userId })

  return { preferences: row?.preferences ?? defaults, revision: row?.revision ?? 'default' }
}

export async function savePreferences(
  userId: string,
  teamId: string,
  preferences: ReplyPreferences,
  requireSameModel: boolean,
) {
  const owner = new ObjectId(userId)
  const revision = crypto.randomUUID()
  let saved = false

  await withTransaction(async (session) => {
    saved = false
    const team = {
      _id: new ObjectId(teamId),
      deletedAt: { $exists: false },
      members: { $elemMatch: { userId: owner, deletedAt: { $exists: false } } },
    }

    if (
      !(await fenceRow(users(), active(owner), session)) ||
      !(await fenceRow(teams(), team, session))
    )
      return

    const _id = teamId + ':' + userId

    // A disconnected model can stay selected while the person edits the other settings.
    if (requireSameModel) {
      const prior = (await preferencesCollection().findOne({ _id }, { session }))?.preferences
        .selection

      if (
        !prior ||
        prior.runtimeId !== preferences.selection?.runtimeId ||
        prior.model !== preferences.selection.model
      )
        throw new AppError(400, 'invalid_request', 'Unavailable reply model.')
    }
    await preferencesCollection().updateOne(
      { _id },
      { $set: { teamId, userId, preferences, revision } },
      { upsert: true, session },
    )
    saved = true
  })

  return saved ? { preferences, revision } : null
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
    await preferencesCollection().deleteMany({ userId }, { session })
  })
}

export const REPLY_SUGGESTIONS_DATA: TeamDataEntry = {
  collection: 'mexerica_reply_suggestions_v1',
  holds: 'Account switch and personal Bot reply settings by team',
  eraseTeam: (teamId) => preferencesCollection().deleteMany({ teamId }),
  exported: false,
  why: 'A person’s own choice, not team data',
  eraseAccount: eraseAccountReplySuggestions,
}
