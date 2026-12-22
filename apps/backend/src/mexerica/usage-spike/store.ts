// Each person's switch, time zone and last notice about a day far above their normal (MEP-1775).
// One row per account, so there is at most one notice a day whatever the number of teams.
import { ObjectId } from 'mongodb'

import { USAGE_SPIKE_EVERY_MS } from '@/config/mexerica-usage-spike'
import { db, withTransaction } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { fenceRow } from '../team-data/fence'

import type { UsageSpike } from './decide'
import type { TeamDataEntry } from '../team-data/types'

export type StoredNotice = UsageSpike & { teamId: string; day: string; shown: boolean }

type Stored = {
  _id: ObjectId
  /** Absent until the person changes it: on. */
  enabled?: boolean
  /** Reported by the app; until then nothing is compared, since "today" would be a guess. */
  timeZone?: string
  /** When each team was last compared. */
  checks?: Record<string, Date>
  notice?: StoredNotice
}

const collection = () => db().collection<Stored>('mexerica_usage_spike_v1')

export const readSpikeRow = (userId: string) => collection().findOne({ _id: new ObjectId(userId) })

/** Writes only while the account is active and not being erased; false otherwise. */
export async function saveSpikeChoice(
  userId: string,
  choice: Partial<Pick<Stored, 'enabled' | 'timeZone'>>,
): Promise<boolean> {
  const _id = new ObjectId(userId)
  let saved = false

  await withTransaction(async (session) => {
    saved = await fenceRow(
      users(),
      { _id, deletedAt: { $exists: false }, mexericaUsageSpikeClosed: { $ne: true } },
      session,
    )
    if (saved) await collection().updateOne({ _id }, { $set: choice }, { upsert: true, session })
  })

  return saved
}

/** Takes this team's turn to be compared; null when it is off, not known yet or too soon. */
export function takeCheck(userId: string, teamId: string, now: Date) {
  const last = `checks.${teamId}`

  return collection().findOneAndUpdate(
    {
      _id: new ObjectId(userId),
      enabled: { $ne: false },
      timeZone: { $exists: true },
      [last]: { $not: { $gt: new Date(now.getTime() - USAGE_SPIKE_EVERY_MS) } },
    },
    { $set: { [last]: now } },
  )
}

/** The day's one notice: of two servers writing together, one wins. Never creates the row. */
export async function saveNotice(userId: string, notice: StoredNotice): Promise<boolean> {
  const { modifiedCount } = await collection().updateOne(
    {
      _id: new ObjectId(userId),
      enabled: { $ne: false },
      // Days sort as text, so moving to a zone where it is still yesterday tells nothing again.
      'notice.day': { $not: { $gte: notice.day } },
    },
    { $set: { notice } },
  )

  return modifiedCount === 1
}

/** True for the one app that gets to show the notice. */
export async function claimNotice(userId: string, teamId: string, day: string): Promise<boolean> {
  const { modifiedCount } = await collection().updateOne(
    {
      _id: new ObjectId(userId),
      enabled: { $ne: false },
      'notice.teamId': teamId,
      'notice.day': day,
      'notice.shown': false,
    },
    { $set: { 'notice.shown': true } },
  )

  return modifiedCount === 1
}

export async function eraseAccountUsageSpike(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne({ _id }, { $set: { mexericaUsageSpikeClosed: true } }, { session })
    await collection().deleteOne({ _id }, { session })
  })
}

export async function eraseTeamUsageSpike(teamId: string) {
  const last = `checks.${teamId}`

  await collection().updateMany({ [last]: { $exists: true } }, { $unset: { [last]: '' } })
  await collection().updateMany({ 'notice.teamId': teamId }, { $unset: { notice: '' } })
}

export const USAGE_SPIKE_DATA: TeamDataEntry = {
  collection: 'mexerica_usage_spike_v1',
  holds: 'Each person’s switch, time zone and last notice about unusual use, with its totals',
  exported: false,
  why: 'A person’s own notice, not team data',
  eraseTeam: eraseTeamUsageSpike,
  eraseAccount: eraseAccountUsageSpike,
}
