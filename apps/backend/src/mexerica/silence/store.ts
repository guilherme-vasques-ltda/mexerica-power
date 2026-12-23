// Until when each person silenced their notices (MEP-1773). One row per account, the same in every
// team and on every device; no row means notices ring. Nothing runs at the end: whoever is about
// to ring asks `mayNotifyNow` with this value.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { activeSilence, silenceEnd } from '../../../../../packages/notice-rule/src/notice-rule.ts'
import { fenceRow } from '../team-data/fence'

import type {
  SilenceChoice,
  SilencedUntil,
} from '../../../../../packages/notice-rule/src/notice-rule.ts'
import type { TeamDataEntry } from '../team-data/registry'

type Stored = { _id: ObjectId; until: string; updatedAt: Date }
const collection = () => db().collection<Stored>('mexerica_notice_silence_v1')

/** The silence in force for this person; null once it ended. */
export async function silencedUntilOf(userId: string, now = new Date()): Promise<SilencedUntil> {
  if (!ObjectId.isValid(userId)) return null
  const row = await collection().findOne({ _id: new ObjectId(userId) })

  return activeSilence(row?.until, now)
}

export type SilenceChange = { choice: SilenceChoice | 'off'; timeZone: string }

/** Null when the account is gone or being erased. The end is counted on the server's clock. */
export async function saveSilence(
  userId: string,
  { choice, timeZone }: SilenceChange,
  now = new Date(),
): Promise<{ silencedUntil: SilencedUntil } | null> {
  const _id = new ObjectId(userId)
  const until = choice === 'off' ? null : silenceEnd(choice, now, timeZone)
  let saved = false

  await withTransaction(async (session) => {
    saved = false
    const active = await fenceRow(
      users(),
      { _id, deletedAt: { $exists: false }, mexericaNoticeSilenceClosed: { $ne: true } },
      session,
    )

    if (!active) return
    if (until)
      await collection().updateOne(
        { _id },
        { $set: { until, updatedAt: now } },
        { upsert: true, session },
      )
    else await collection().deleteOne({ _id }, { session })
    saved = true
  })

  return saved ? { silencedUntil: until } : null
}

export async function eraseAccountSilence(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne({ _id }, { $set: { mexericaNoticeSilenceClosed: true } }, { session })
    await collection().deleteOne({ _id }, { session })
  })
}

export const NOTICE_SILENCE_DATA: TeamDataEntry = {
  collection: 'mexerica_notice_silence_v1',
  holds: 'Until when each person silenced their notices',
  exported: false,
  why: 'A person’s own choice for their devices, not team data',
  eraseAccount: eraseAccountSilence,
}
