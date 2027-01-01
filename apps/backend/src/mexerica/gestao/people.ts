// People: every live account of this server once, with its full name and address, for operators who
// hold `people.read`. Accounts come from sign-ups alone, so one with no team, plan or device is
// here too, and a guest with no account is not.
import { ObjectId } from 'mongodb'

import { signInEvents, signInsRecordedSince } from '../sign-in-events/store'

import { ACCOUNT_PROJECTION, accountRows, decodeCursor, encodeCursor, IN_FULL } from './accounts'
import { devicesOf } from './devices'
import { ONLINE_WINDOW_MS, onlineSignals } from './presence'
import { accountProfile } from './profiles'

import type { AccountDoc, GestaoAccountRow } from './accounts'
import type { GestaoDevice } from './devices'
import type { Signal } from './presence'
import type { GestaoAccountProfile } from './profiles'

import { users } from '@/lib/identity/shared'

export type GestaoPerson = GestaoAccountRow & {
  /** The latest sign-in on record; null when none was recorded. */
  lastSignInAt: string | null
  /** Apps with a signal inside the window; empty when the person is not online. */
  online: Signal[]
  blockedAt: string | null
}

/** The list says no more than it shows; the rest is in each person's record. */
export type GestaoPersonRow = Omit<GestaoPerson, 'signInMethods' | 'teamCount' | 'lastUseAt'>

export type GestaoPeoplePage = {
  people: GestaoPersonRow[]
  /** Accounts the search matches. */
  total: number
  /** People online on the whole server, whatever the search. */
  onlineTotal: number
  onlineWindowMinutes: number
  generatedAt: string
  signInsRecordedSince: string | null
  nextCursor: string | null
}

export type GestaoPersonProfile = GestaoAccountProfile &
  GestaoPerson & {
    devices: GestaoDevice[]
    signInsRecordedSince: string | null
  }

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function blockedSince(ids: string[]): Promise<Map<string, Date>> {
  const found = await users()
    .find(
      { _id: { $in: ids.map((id) => new ObjectId(id)) }, mexericaBlockedAt: { $exists: true } },
      { projection: { mexericaBlockedAt: 1 } },
    )
    .toArray()

  return new Map(found.map((row) => [row._id.toHexString(), row.mexericaBlockedAt!]))
}

async function lastSignIns(ids: string[]): Promise<Map<string, Date>> {
  const found = await signInEvents()
    .aggregate<{ _id: string; at: Date }>([
      { $match: { userId: { $in: ids } } },
      { $group: { _id: '$userId', at: { $max: '$at' } } },
    ])
    .toArray()

  return new Map(found.map((row) => [row._id, row.at]))
}

export async function listPeople(
  options: { query?: string; online?: boolean; limit: number; cursor?: string },
  now = new Date(),
): Promise<GestaoPeoplePage> {
  const signals = await onlineSignals(now)
  const onlineIds = [...signals.keys()].filter((id) => ObjectId.isValid(id))
  const live = { deletedAt: { $exists: false } }
  const text = options.query ? { $regex: escaped(options.query), $options: 'i' } : null
  const match = {
    ...live,
    ...(options.online ? { _id: { $in: onlineIds.map((id) => new ObjectId(id)) } } : {}),
    ...(text
      ? {
          $or: [
            { name: text },
            { email: text },
            ...(/^[a-f0-9]{24}$/i.test(options.query ?? '')
              ? [{ _id: new ObjectId(options.query) }]
              : []),
          ],
        }
      : {}),
  }
  const after = decodeCursor(options.cursor)
  const page = after
    ? {
        $and: [
          match,
          {
            $or: [
              { createdAt: { $lt: after.at } },
              { createdAt: after.at, _id: { $lt: after.id } },
            ],
          },
        ],
      }
    : match
  const [docs, total, onlineTotal, since] = await Promise.all([
    users()
      .aggregate<AccountDoc>([
        { $match: page },
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: options.limit + 1 },
        { $project: ACCOUNT_PROJECTION },
      ])
      .toArray(),
    users().countDocuments(match),
    users().countDocuments({ ...live, _id: { $in: onlineIds.map((id) => new ObjectId(id)) } }),
    signInsRecordedSince(),
  ])
  const shown = docs.slice(0, options.limit)
  const last = shown.at(-1)
  const ids = shown.map((doc) => doc._id.toHexString())
  const [rows, signIns, blocked] = await Promise.all([
    accountRows(shown, now, IN_FULL),
    lastSignIns(ids),
    blockedSince(ids),
  ])

  return {
    people: rows.map(({ signInMethods: _methods, teamCount: _teams, lastUseAt: _use, ...row }) => ({
      ...row,
      lastSignInAt: signIns.get(row.id)?.toISOString() ?? null,
      online: signals.get(row.id) ?? [],
      blockedAt: blocked.get(row.id)?.toISOString() ?? null,
    })),
    total,
    onlineTotal,
    onlineWindowMinutes: ONLINE_WINDOW_MS / 60_000,
    generatedAt: now.toISOString(),
    signInsRecordedSince: since?.toISOString() ?? null,
    nextCursor: docs.length > options.limit && last ? encodeCursor(last) : null,
  }
}

export async function readPerson(
  id: string,
  now = new Date(),
): Promise<GestaoPersonProfile | null> {
  const profile = await accountProfile(id, now, IN_FULL)

  if (!profile) return null
  const [signals, signIns, devices, since, blocked] = await Promise.all([
    onlineSignals(now, [id]),
    lastSignIns([id]),
    devicesOf(id),
    signInsRecordedSince(),
    blockedSince([id]),
  ])

  return {
    ...profile,
    lastSignInAt: signIns.get(id)?.toISOString() ?? null,
    online: signals.get(id) ?? [],
    blockedAt: blocked.get(id)?.toISOString() ?? null,
    devices,
    signInsRecordedSince: since?.toISOString() ?? null,
  }
}
