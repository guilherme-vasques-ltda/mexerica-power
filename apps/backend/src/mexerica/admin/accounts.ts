import { getLastActiveByUser } from '@/lib/agent/db/admin'
import { escapeRegExp, teams, users } from '@/lib/identity/shared'
import { userSessions } from '@/lib/identity/sessions'

import type { SignInCountryFields } from '../sign-in-country'
import type { ObjectId } from 'mongodb'

export const ACCOUNT_SORTS = ['created', 'lastUse', 'email', 'name'] as const
export type AccountSort = (typeof ACCOUNT_SORTS)[number]
export type AccountOrder = 'asc' | 'desc'
export type SignInMethod = 'email' | 'google' | 'apple' | 'oidc'

export type AccountRow = {
  id: string
  email: string
  name: string
  createdAt: string
  signInMethods: SignInMethod[]
  teams: { id: string; name: string }[]
  lastUseAt: string | null
  /** Two letters; the account's sign-up, set once. Absent on an account made before this. */
  signupCountry: string | null
  /** Two letters; the latest sign-in's, or the latest open session's for an account that has none. */
  lastCountry: string | null
  language: string
}

export type AccountsPage = {
  accounts: AccountRow[]
  total: number
  nextCursor: string | null
  hasMore: boolean
}

type AccountDoc = SignInCountryFields & {
  _id: ObjectId
  email?: string
  name?: string
  username?: string
  language?: string
  createdAt: Date
  hasPassword: boolean
  googleID?: string
  appleID?: string
  oidcID?: string
}

const SCAN_CAP = 5000
const PAGE_MAX = 100
const PAGE_DEFAULT = 50
const MAX_QUERY = 100

export function signInMethods(doc: AccountDoc): SignInMethod[] {
  return [
    doc.hasPassword ? ('email' as const) : null,
    doc.googleID ? ('google' as const) : null,
    doc.appleID ? ('apple' as const) : null,
    doc.oidcID ? ('oidc' as const) : null,
  ].filter((method) => method !== null)
}

/** The latest open session of each person: when it was last used and the country it came from. */
async function openSessions(now: Date) {
  const rows = await userSessions()
    .aggregate<{ _id: string; lastUsedAt: Date; countries: (string | null)[] }>([
      { $match: { expiresAt: { $gt: now } } },
      { $sort: { lastUsedAt: -1 } },
      {
        $group: {
          _id: '$userId',
          lastUsedAt: { $first: '$lastUsedAt' },
          countries: { $push: { $ifNull: ['$country', null] } },
        },
      },
    ])
    .toArray()

  return new Map(
    rows.map((row) => [
      row._id,
      { lastUsedAt: row.lastUsedAt, country: row.countries.find((c) => c) ?? null },
    ]),
  )
}

function newest(a: Date | undefined, b: Date | undefined): Date | null {
  if (a && b) return a > b ? a : b

  return a ?? b ?? null
}

const text = (value: string | undefined) => (value ?? '').toLocaleLowerCase()

/**
 * Every account of this server as the admin sees it: who it is, when it joined, how it signs in,
 * its teams, when it last used the app and from which country. Search and order run here, over
 * the accounts themselves; nothing a person wrote in a conversation is read.
 */
export async function listAccounts(
  options: {
    q?: string
    sort?: AccountSort
    order?: AccountOrder
    limit?: number
    cursor?: string
  } = {},
  now = new Date(),
): Promise<AccountsPage> {
  const limit = Math.max(1, Math.min(PAGE_MAX, options.limit ?? PAGE_DEFAULT))
  const offset = Math.max(0, Math.floor(Number(options.cursor ?? 0)) || 0)
  const sort = options.sort ?? 'created'
  const direction = (options.order ?? 'desc') === 'asc' ? 1 : -1
  const q = options.q?.trim().slice(0, MAX_QUERY)
  const filter: Record<string, unknown> = { deletedAt: { $exists: false } }

  if (q) {
    const re = new RegExp(escapeRegExp(q), 'i')

    filter.$or = [{ email: re }, { name: re }, { username: re }]
  }
  const [docs, lastActive, sessions] = await Promise.all([
    users()
      .aggregate<AccountDoc>([
        { $match: filter },
        { $limit: SCAN_CAP },
        {
          $project: {
            email: 1,
            name: 1,
            username: 1,
            language: 1,
            createdAt: 1,
            googleID: 1,
            appleID: 1,
            oidcID: 1,
            countryCode: 1,
            lastSignInCountry: 1,
            hasPassword: { $gt: [{ $strLenCP: { $ifNull: ['$passwordHash', ''] } }, 0] },
          },
        },
      ])
      .toArray(),
    getLastActiveByUser(),
    openSessions(now),
  ])
  const rows = docs.map((doc) => {
    const id = doc._id.toHexString()

    return {
      doc,
      lastUse: newest(lastActive.get(id), sessions.get(id)?.lastUsedAt),
      sessionCountry: sessions.get(id)?.country ?? null,
    }
  })
  const key = (row: (typeof rows)[number]): number | string =>
    sort === 'created'
      ? row.doc.createdAt.getTime()
      : sort === 'lastUse'
        ? (row.lastUse?.getTime() ?? 0)
        : sort === 'email'
          ? text(row.doc.email)
          : text(row.doc.name)

  rows.sort((a, b) => {
    const [x, y] = [key(a), key(b)]

    if (x === y) return b.doc.createdAt.getTime() - a.doc.createdAt.getTime()

    return (x < y ? -1 : 1) * direction
  })
  const page = rows.slice(offset, offset + limit)
  const hasMore = rows.length > offset + limit
  const byUser = await teamsOf(page.map((row) => row.doc._id))

  return {
    accounts: page.map(({ doc, lastUse, sessionCountry }) => ({
      id: doc._id.toHexString(),
      email: doc.email ?? '',
      name: doc.name ?? '',
      createdAt: doc.createdAt.toISOString(),
      signInMethods: signInMethods(doc),
      teams: byUser.get(doc._id.toHexString()) ?? [],
      lastUseAt: lastUse ? lastUse.toISOString() : null,
      signupCountry: doc.countryCode ?? null,
      lastCountry: doc.lastSignInCountry ?? sessionCountry,
      language: doc.language ?? '',
    })),
    total: rows.length,
    nextCursor: hasMore ? String(offset + limit) : null,
    hasMore,
  }
}

/** The live teams each of these people belongs to, in one read. */
async function teamsOf(ids: ObjectId[]) {
  const wanted = new Set(ids.map((id) => id.toHexString()))
  const out = new Map<string, { id: string; name: string }[]>()

  if (!wanted.size) return out
  const docs = await teams()
    .find(
      {
        deletedAt: { $exists: false },
        members: { $elemMatch: { userId: { $in: ids }, deletedAt: { $exists: false } } },
      },
      { projection: { name: 1, members: 1, createdAt: 1 } },
    )
    .sort({ createdAt: 1 })
    .toArray()

  for (const team of docs) {
    for (const member of team.members) {
      const user = member.userId.toHexString()

      if (member.deletedAt || !wanted.has(user)) continue
      out.set(user, [...(out.get(user) ?? []), { id: team._id.toHexString(), name: team.name }])
    }
  }

  return out
}
