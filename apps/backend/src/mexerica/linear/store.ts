import { db } from '@/lib/db'

import type { LinearSecret } from './seal'
import type { LinearTaskStart } from './task-receipt'
import type { LinearVerb } from './types'
import type { Collection, ObjectId } from 'mongodb'

/** A person's own Linear account in one team, connected by a pasted personal key. Never shared. */
export type LinearKeyConnection = {
  _id: ObjectId
  teamId: string
  userId: string
  /** The person's entry in the team it was made in; it ends with that entry. */
  membership: number
  /** Linear's viewer id, the stable id of the account. */
  linearUser: string
  linearName: string
  organizationId: string
  organizationName: string
  organizationUrlKey: string | null
  /** The name shown in the app ("Linear", "Linear 2"), editable. */
  name: string
  /** The pasted key, sealed for this record; it never leaves the server. */
  token: LinearSecret
  /** The last 4 characters of the key, so the person can tell keys apart. */
  tokenTail: string
  /** `reconnect`: Linear refused the key; the person pastes a new one. */
  status: 'active' | 'reconnect'
  createdAt: Date
  updatedAt: Date
}

/** What one Bot of a person may do on one Linear account. `botId: '*'` is the default for new Bots. */
export type LinearGrant = {
  _id: ObjectId
  teamId: string
  /** The Bot owner. */
  userId: string
  /** The person's entry in the team it was made in. */
  membership: number
  /** The contract account id: key:…, oauth:… or workspace:…. */
  account: string
  /** A Bot's session id, or '*' for a Bot with no row of its own. */
  botId: string
  verbs: LinearVerb[]
  /** Bumped on every write of this row. */
  revision: number
  updatedAt: Date
}

export const linearKeys = (): Collection<LinearKeyConnection> =>
  db().collection<LinearKeyConnection>('mexerica_linear_keys')

export const linearGrants = (): Collection<LinearGrant> =>
  db().collection<LinearGrant>('mexerica_linear_grants')

/** One Linear tool operation, rate-limit counter or link between an issue and a PR/conversation. */
export type LinearToolUsage = {
  _id: ObjectId
  teamId: string
  account: string
  hourStart: Date
  count: number
  expiresAt: Date
}

export const linearToolUsage = (): Collection<LinearToolUsage> =>
  db().collection<LinearToolUsage>('mexerica_linear_tool_usage')

/** A PR/conversation link or an idempotent tool operation record. Operations expire on their own. */
export type LinearItemLink = {
  _id: ObjectId
  teamId: string
  userId: string
  account: string
  orgId: string
  issueId: string
  issueIdentifier?: string
  kind: 'pr' | 'conversation' | 'operation' | 'task-start'
  taskStart?: LinearTaskStart
  provider?: 'github' | 'gitlab' | 'url' | 'mexerica'
  url?: string
  title?: string
  attachmentId?: string | null
  sessionId?: string
  opKey?: string
  turnKey?: string
  callNo?: number
  argsHash?: string
  /** Deterministic UUID v4 sent as id on Linear creations for idempotency. */
  clientId?: string
  state?: 'pending' | 'partial' | 'done' | 'resolved'
  result?: unknown
  partial?: Record<string, unknown>
  /** Who currently owns the operation lease; others wait or get linear_busy. */
  owner?: string
  leaseUntil?: Date
  createdAt: Date
  updatedAt: Date
  expiresAt?: Date
}

export const linearItemLinks = (): Collection<LinearItemLink> =>
  db().collection<LinearItemLink>('mexerica_linear_item_links')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    linearKeys().createIndex({ teamId: 1, userId: 1, linearUser: 1 }, { unique: true }),
    linearKeys().createIndex({ userId: 1 }),
    linearGrants().createIndex({ teamId: 1, account: 1, userId: 1, botId: 1 }, { unique: true }),
    linearToolUsage().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    linearToolUsage().createIndex({ teamId: 1, account: 1, hourStart: 1 }, { unique: true }),
    linearItemLinks().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    linearItemLinks().createIndex(
      { teamId: 1, kind: 1, account: 1, issueId: 1, url: 1 },
      { unique: true, partialFilterExpression: { kind: 'pr' } },
    ),
    linearItemLinks().createIndex(
      { teamId: 1, kind: 1, sessionId: 1, orgId: 1, issueId: 1 },
      { unique: true, partialFilterExpression: { kind: 'conversation' } },
    ),
    linearItemLinks().createIndex(
      { teamId: 1, opKey: 1, turnKey: 1, callNo: 1 },
      { unique: true, partialFilterExpression: { kind: 'operation' } },
    ),
    linearItemLinks().createIndex(
      { teamId: 1, userId: 1, orgId: 1, issueId: 1 },
      { unique: true, partialFilterExpression: { kind: 'task-start' } },
      undefined,
    ),
    linearItemLinks().createIndex(
      { teamId: 1, sessionId: 1, kind: 1 },
      { partialFilterExpression: { kind: 'task-start' } },
      undefined,
    ),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const tokenContext = (connection: Pick<LinearKeyConnection, '_id'>) =>
  `linear-key:${connection._id.toHexString()}:token`
