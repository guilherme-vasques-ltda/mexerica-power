// Accounts as the management area lists and finds them: masked on the server, paged by a stable
// cursor and found only by the exact address or id, never by a fragment. Nothing a person wrote is
// read.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { db } from '@/lib/db'
import { userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { signInMethods } from '../admin/accounts'

import { maskEmail, maskName } from './masking'

import type { SignInMethod } from '../admin/accounts'

export type GestaoAccountRow = {
  id: string
  email: string
  name: string
  createdAt: string
  signInMethods: SignInMethod[]
  teamCount: number
  /** The latest of a Bot conversation's activity and an open session's use; null when neither. */
  lastUseAt: string | null
  deletion: 'requested' | 'in_progress' | null
}

export type GestaoAccountsPage = {
  accounts: GestaoAccountRow[]
  /** Every account the filter matches, counted on its own; not the page size. */
  total: number
  nextCursor: string | null
}

export type GestaoAccountFilter = { createdFrom?: Date; createdTo?: Date }

const PAGE_MAX = 100
const PAGE_DEFAULT = 50

/** How a person's or a team's own words leave the server: masked, unless the caller may see them. */
export type Shown = { email: (value?: string) => string; name: (value?: string) => string }

export const MASKED: Shown = { email: maskEmail, name: maskName }
export const IN_FULL: Shown = { email: (value = '') => value, name: (value = '') => value }

export type AccountDoc = {
  _id: ObjectId
  email?: string
  name?: string
  createdAt: Date
  hasPassword: boolean
  googleID?: string
  appleID?: string
  oidcID?: string
}

export const ACCOUNT_PROJECTION = {
  email: 1,
  name: 1,
  createdAt: 1,
  googleID: 1,
  appleID: 1,
  oidcID: 1,
  hasPassword: { $gt: [{ $strLenCP: { $ifNull: ['$passwordHash', ''] } }, 0] },
}

const deletionRequests = () =>
  db().collection<{ _id: string; status: string }>('account_deletion_requests')

/** The cursor names the last row of the previous page: its creation time and id. */
export function encodeCursor(row: { createdAt: Date; _id: ObjectId }): string {
  return Buffer.from(JSON.stringify([row.createdAt.getTime(), row._id.toHexString()])).toString(
    'base64url',
  )
}

export function decodeCursor(cursor: string | undefined): { at: Date; id: ObjectId } | null {
  if (!cursor) return null
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))

    if (
      Array.isArray(value) &&
      value.length === 2 &&
      Number.isSafeInteger(value[0]) &&
      typeof value[1] === 'string' &&
      ObjectId.isValid(value[1])
    )
      return { at: new Date(value[0] as number), id: new ObjectId(value[1]) }
  } catch {
    // An unreadable cursor is refused below like any other.
  }
  throw new RangeError('invalid cursor')
}

export async function accountRows(
  docs: AccountDoc[],
  now: Date,
  shown = MASKED,
): Promise<GestaoAccountRow[]> {
  const ids = docs.map((doc) => doc._id)
  const hex = ids.map((id) => id.toHexString())

  if (!ids.length) return []
  const [conversations, sessions, memberships, deletions] = await Promise.all([
    agentConversations()
      .aggregate<{ _id: string; at: Date }>([
        { $match: { userId: { $in: hex } } },
        { $group: { _id: '$userId', at: { $max: '$lastActiveAt' } } },
      ])
      .toArray(),
    userSessions()
      .aggregate<{ _id: string; at: Date }>([
        { $match: { userId: { $in: hex }, expiresAt: { $gt: now } } },
        { $group: { _id: '$userId', at: { $max: '$lastUsedAt' } } },
      ])
      .toArray(),
    teams()
      .aggregate<{ _id: ObjectId; count: number }>([
        { $match: { deletedAt: { $exists: false }, 'members.userId': { $in: ids } } },
        { $unwind: '$members' },
        { $match: { 'members.userId': { $in: ids }, 'members.deletedAt': { $exists: false } } },
        { $group: { _id: '$members.userId', count: { $sum: 1 } } },
      ])
      .toArray(),
    deletionRequests()
      .find({ _id: { $in: hex }, status: { $ne: 'completed' } }, { projection: { status: 1 } })
      .toArray(),
  ])
  const at = new Map<string, Date>()

  for (const row of [...conversations, ...sessions]) {
    const seen = at.get(row._id)

    if (row.at instanceof Date && (!seen || row.at > seen)) at.set(row._id, row.at)
  }
  const teamCount = new Map(memberships.map((row) => [row._id.toHexString(), row.count]))
  const deletion = new Map(deletions.map((row) => [row._id, row.status]))

  return docs.map((doc) => {
    const id = doc._id.toHexString()
    const state = deletion.get(id)

    return {
      id,
      email: shown.email(doc.email),
      name: shown.name(doc.name),
      createdAt: doc.createdAt.toISOString(),
      signInMethods: signInMethods(doc),
      teamCount: teamCount.get(id) ?? 0,
      lastUseAt: at.get(id)?.toISOString() ?? null,
      deletion: state === 'requested' || state === 'in_progress' ? state : null,
    }
  })
}

function accountFilter(filter: GestaoAccountFilter) {
  const createdAt: Record<string, Date> = {}

  if (filter.createdFrom) createdAt.$gte = filter.createdFrom
  if (filter.createdTo) createdAt.$lt = filter.createdTo

  return {
    deletedAt: { $exists: false },
    ...(Object.keys(createdAt).length ? { createdAt } : {}),
  }
}

/** Newest first, a page at a time; a cursor keeps its place when accounts are added meanwhile. */
export async function listGestaoAccounts(
  options: { filter?: GestaoAccountFilter; limit?: number; cursor?: string } = {},
  now = new Date(),
): Promise<GestaoAccountsPage> {
  const limit = Math.max(1, Math.min(PAGE_MAX, Math.floor(options.limit ?? PAGE_DEFAULT)))
  const base = accountFilter(options.filter ?? {})
  const after = decodeCursor(options.cursor)
  const page = after
    ? {
        $and: [base],
        $or: [{ createdAt: { $lt: after.at } }, { createdAt: after.at, _id: { $lt: after.id } }],
      }
    : base
  const [docs, total] = await Promise.all([
    users()
      .aggregate<AccountDoc>([
        { $match: page },
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: limit + 1 },
        { $project: ACCOUNT_PROJECTION },
      ])
      .toArray(),
    users().countDocuments(base),
  ])
  const shown = docs.slice(0, limit)
  const last = shown.at(-1)

  return {
    accounts: await accountRows(shown, now),
    total,
    nextCursor: docs.length > limit && last ? encodeCursor(last) : null,
  }
}

/** One account by its exact address (any case) or id; a fragment finds nothing. */
export async function findGestaoAccount(
  by: { email: string } | { id: string },
  now = new Date(),
  shown = MASKED,
): Promise<GestaoAccountRow | null> {
  let match: Record<string, unknown>

  if ('id' in by) {
    if (!ObjectId.isValid(by.id) || !/^[a-f0-9]{24}$/i.test(by.id)) return null
    match = { _id: new ObjectId(by.id) }
  } else {
    const email = by.email.trim().toLowerCase()

    if (!email || email.length > 254 || !email.includes('@')) return null
    match = { email }
  }
  const docs = await users()
    .aggregate<AccountDoc>([
      { $match: { ...match, deletedAt: { $exists: false } } },
      { $limit: 1 },
      { $project: ACCOUNT_PROJECTION },
    ])
    .toArray()

  return (await accountRows(docs, now, shown))[0] ?? null
}
