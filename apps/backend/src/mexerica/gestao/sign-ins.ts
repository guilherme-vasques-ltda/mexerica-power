// Completed sign-ins over whole Brasília days. How many sign-ins and how many people are counted
// apart: one person may sign in many times. Days before recording began are not empty days.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'

import {
  SIGN_IN_EVENT_RETENTION_DAYS,
  signInEvents,
  signInsRecordedSince,
} from '../sign-in-events/store'

import { decodeCursor, encodeCursor } from './accounts'

import type { SignInEvent } from '../sign-in-events/store'

const DAY_MS = 86_400_000

export type GestaoSignIns = {
  timezone: 'America/Sao_Paulo'
  signIns: number
  people: number
  /** Before this, only sessions still open then are known: the totals are a minimum. */
  recordedSince: string | null
  retentionDays: number
  entries: {
    id: string
    at: string
    app: SignInEvent['app']
    system: SignInEvent['system']
    source: SignInEvent['source']
    /** Null when the account is gone. */
    account: { id: string; name: string; email: string } | null
  }[]
  nextCursor: string | null
}

/** A Brasília day's first instant; null for a day that does not exist. Brazil has kept UTC-3 all year since 2019. */
export function brasiliaDay(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const utc = new Date(`${value}T00:00:00Z`)

  return Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== value
    ? null
    : new Date(`${value}T00:00:00-03:00`)
}

/** `from` and `to` are first instants of Brasília days; both days are included. */
export async function listSignIns(options: {
  from: Date
  to: Date
  userId?: string
  limit: number
  cursor?: string
}): Promise<GestaoSignIns> {
  const match = {
    at: { $gte: options.from, $lt: new Date(options.to.getTime() + DAY_MS) },
    ...(options.userId ? { userId: options.userId } : {}),
  }
  const after = decodeCursor(options.cursor)
  const page = after
    ? {
        $and: [
          match,
          { $or: [{ at: { $lt: after.at } }, { at: after.at, _id: { $lt: after.id } }] },
        ],
      }
    : match
  const [found, signIns, people, since] = await Promise.all([
    signInEvents()
      .find(page)
      .sort({ at: -1, _id: -1 })
      .limit(options.limit + 1)
      .toArray(),
    signInEvents().countDocuments(match),
    signInEvents()
      .aggregate<{ count: number }>([
        { $match: match },
        { $group: { _id: '$userId' } },
        { $count: 'count' },
      ])
      .toArray(),
    signInsRecordedSince(),
  ])
  const shown = found.slice(0, options.limit)
  const last = shown.at(-1)
  const ids = [...new Set(shown.map((event) => event.userId))].filter((id) => ObjectId.isValid(id))
  const accounts = await users()
    .find(
      { _id: { $in: ids.map((id) => new ObjectId(id)) }, deletedAt: { $exists: false } },
      { projection: { name: 1, email: 1 } },
    )
    .toArray()
  const byId = new Map(accounts.map((account) => [account._id.toHexString(), account]))

  return {
    timezone: 'America/Sao_Paulo',
    signIns,
    people: people[0]?.count ?? 0,
    recordedSince: since?.toISOString() ?? null,
    retentionDays: SIGN_IN_EVENT_RETENTION_DAYS,
    entries: shown.map((event) => {
      const account = byId.get(event.userId)

      return {
        id: event._id.toHexString(),
        at: event.at.toISOString(),
        app: event.app,
        system: event.system,
        source: event.source,
        account: account ? { id: event.userId, name: account.name, email: account.email } : null,
      }
    }),
    nextCursor:
      found.length > options.limit && last
        ? encodeCursor({ createdAt: last.at, _id: last._id })
        : null,
  }
}
