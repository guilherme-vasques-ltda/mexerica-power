import { db } from '@/lib/db'

import type { InboxSource } from './types'
import type { CalendarSecret } from '../google-calendar/seal'
import type { Collection, ObjectId } from 'mongodb'

export type Owner = { teamId: string; userId: string; membership: number }

/** A person's own account at a source, in one team. Never shared, and no Agent reaches it. */
export type InboxAccountRow = Owner & {
  _id: ObjectId
  source: InboxSource
  externalUserId: string
  workspaceId: string
  name: string
  person: string
  workspace: string
  status: 'active' | 'reconnect'
  /** Bumped when the authorization changes, not when its token is renewed. */
  generation: number
  scopes: string[]
  grant?: CalendarSecret
  lease?: { id: string; until: Date }
  createdAt: Date
  updatedAt: Date
}

export type InboxPendingRow = Owner & {
  /** sha256 of the state sent to the source. */
  _id: string
  source: InboxSource
  phase: 'authorizing' | 'exchanging' | 'approved'
  /** The sign-in asked to write, for a source whose answer does not say what it granted. */
  write?: true
  /** sha256 of the secret the starting app holds; completion needs it. */
  initiatorHash: string
  secret: CalendarSecret
  approved?: CalendarSecret
  codeHash?: string
  createdAt: Date
  expiresAt: Date
}

/** What the person did with one item, up to one version of it. Ids and times only. */
export type InboxMarkRow = Owner & {
  accountId: string
  key: string
  version: number
  read?: boolean
  dismissed?: boolean
  snoozedUntil?: Date
  updatedAt: Date
}

export const inboxAccounts = (): Collection<InboxAccountRow> =>
  db().collection<InboxAccountRow>('mexerica_inbox_accounts')

export const inboxPending = (): Collection<InboxPendingRow> =>
  db().collection<InboxPendingRow>('mexerica_inbox_pending')

export const inboxMarks = (): Collection<InboxMarkRow> =>
  db().collection<InboxMarkRow>('mexerica_inbox_marks')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    inboxAccounts().createIndex(
      { teamId: 1, userId: 1, source: 1, workspaceId: 1, externalUserId: 1 },
      { unique: true },
    ),
    inboxAccounts().createIndex({ userId: 1 }),
    inboxAccounts().createIndex({ source: 1, workspaceId: 1, externalUserId: 1 }),
    inboxPending().createIndex({ userId: 1 }),
    inboxPending().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    inboxMarks().createIndex({ accountId: 1, key: 1 }, { unique: true }),
    inboxMarks().createIndex({ teamId: 1, userId: 1 }),
    inboxMarks().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const pendingContext = (stateHash: string, field: 'secret' | 'approved') =>
  `personal-inbox-pending:${stateHash}:${field}`

export const accountContext = (row: Pick<InboxAccountRow, '_id'>) =>
  `personal-inbox-account:${row._id.toHexString()}:grant`
