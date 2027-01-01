// A post is stored first and wakes its Agents next. This row says so before either happens, so a
// server that dies in between leaves behind what is still owed (MEP-2656).
import { db } from '@/lib/db'

import type { TeamDataEntry } from '../team-data/types'

const COLLECTION = 'mexerica_owed_wakes'
const DAY = 86_400_000

/** Longer than a post takes to be stored and wake its Agents on a healthy server. */
export const GRACE_MS = 20_000

export type OwedWake = {
  _id: string
  teamId: string
  channelId: string
  postId: string
  at: Date
  nextAt: Date
  /** Who the post was for, once known: asked again, the answer could differ. */
  recipients?: string[]
  signedIn?: true
  /** It waits for a turn of its own, never steered into a running one. */
  waits?: true
  /** How many times each Agent was woken again. */
  again?: Record<string, number>
}

export const owedWakes = () => db().collection<OwedWake>(COLLECTION)

const rowId = (channelId: string, postId: string) => `${channelId}:${postId}`

export const setupOwedWakes = () =>
  Promise.all([
    owedWakes().createIndex({ nextAt: 1 }),
    owedWakes().createIndex({ at: 1 }, { expireAfterSeconds: DAY / 1_000 }),
    owedWakes().createIndex({ teamId: 1 }),
  ])

export async function oweWakes(
  row: Pick<OwedWake, 'teamId' | 'channelId' | 'postId' | 'signedIn' | 'waits'>,
  now = new Date(),
) {
  await owedWakes().updateOne(
    { _id: rowId(row.channelId, row.postId) },
    { $setOnInsert: { ...row, at: now, nextAt: new Date(now.getTime() + GRACE_MS) } },
    { upsert: true },
  )
}

export const owedTo = (channelId: string, postId: string, recipients: string[]) =>
  owedWakes().updateOne({ _id: rowId(channelId, postId) }, { $set: { recipients } })

export const settleOwed = (channelId: string, postId: string) =>
  owedWakes().deleteOne({ _id: rowId(channelId, postId) })

/** A wait of hours, as for a computer that is off, is looked at less and less, up to every ten minutes. */
export const waitMore = (row: OwedWake, now = new Date()) => {
  const wait = Math.min(Math.max(now.getTime() - row.at.getTime(), GRACE_MS), 600_000)

  return owedWakes().updateOne(
    { _id: row._id },
    { $set: { nextAt: new Date(now.getTime() + wait) } },
  )
}

/** Hands one due row to this server alone; if it dies too, the row is due again. */
export const claimOwed = (now = new Date()) =>
  owedWakes().findOneAndUpdate(
    { nextAt: { $lte: now } },
    { $set: { nextAt: new Date(now.getTime() + GRACE_MS) } },
    { sort: { nextAt: 1 }, returnDocument: 'after' },
  )

export const OWED_WAKES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: COLLECTION,
    holds: 'Posts whose Agents were not confirmed awake yet, for up to a day',
    exported: false,
    why: 'Delivery state of this server; a migrated conversation must not wake its Agents again',
    eraseTeam: (teamId) => owedWakes().deleteMany({ teamId }),
  },
]
