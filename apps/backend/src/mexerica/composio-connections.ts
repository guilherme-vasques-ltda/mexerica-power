import { createHash, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { publicBackendUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { canonicalIds } from './composio-id-case'
import { requirePersonalKeyMasking } from './composio-personal-key'

import type { createComposioCatalog } from './composio-catalog'
import type { TeamCatalogKind } from './composio-google-toolkits'
import type { ComposioProject } from './composio-project-tools'

export type ComposioConnection = {
  _id: ObjectId
  teamId: string
  userId?: string
  /** `team`: a team connection (MEP-96); it has no `userId`, its administrator is `authorizedBy`. */
  space: 'personal' | 'team'
  toolkit: string
  serviceName: string
  composioUserId: string
  composioAccountId: string
  authConfigId: string
  projectCandidate?: true
  /** Connected with the member's own key on the hosted page, through the generic key flow. */
  genericKey?: true
  projectBinding?: { revision: string; project: ComposioProject }
  membership?: number // Its team entry (see `membershipIn`); absent on earlier rows.
  /**
   * The older record this row was moved from, which stays: a member's personal record (for
   * triggers and the profile), or a team's Figma or Trello binding (MEP-99), still served by its
   * own route.
   */
  migratedFrom?: { kind: 'personal' | TeamCatalogKind; id: ObjectId }
  /** The name and number the older record had, taken once by the names API. */
  migratedName?: { name?: string; number?: number }
  /** A team connection's members whose bots may use it; empty or missing: no one. */
  memberAllowList?: string[]
  /** The team entry each listed member had when listed: once they leave, even if they come back, they are out. */
  listedAs?: Record<string, number>
  /** Counts the changes to a team connection's list; a list saved from an older one is refused. */
  listRevision?: number
  /** When the administrator who authorized a team connection left; it waits for a reconnection. */
  orphanedAt?: Date
  /** Who authorized a team connection, kept apart so no server reads the row as their own. */
  authorizedBy?: string
  /** When its owner's own connection became a team connection; taking it back clears it. */
  sharedAt?: Date
  identity: string | null
  /** `active_key`: a key connection, a value earlier builds do not treat as active. */
  status: 'active' | 'active_key' | 'needs_reconnect'
  createdAt: Date
  updatedAt: Date
}

export type PendingConnection = {
  _id: string
  teamId: string
  userId: string
  toolkit: string
  serviceName: string
  composioAccountId: string
  authConfigId: string
  projectCandidate?: true
  personalKey?: true
  personalKeyAlias?: string
  personalKeyCodeHash?: string
  /** A key attempt only a build that knows it can finish; earlier builds cannot adopt it. */
  genericKey?: true
  genericCodeHash?: string
  reconnectOf?: ObjectId
  /** An administrator's attempt for the team; only the team completion adopts it. */
  space?: 'team'
  teamCodeHash?: string
  codeHash?: string
  expiresAt: Date
  /** Absent on attempts saved by an earlier build. */
  openedAt?: Date
  membership?: number // The team entry it was opened in; absent on earlier attempts.
  /** A completion is turning it into a connection right now. */
  processing?: boolean
  /** Its member was deleted while Composio opened the link. */
  cancelled?: boolean
  attempts?: number
  nextAttemptAt?: Date
  /** A sweep is revoking it at Composio; it can no longer become a connection. */
  revokingAt?: Date
}

export type Request = <T>(method: string, path: string, body?: unknown) => Promise<T>
export type Catalog = Pick<ReturnType<typeof createComposioCatalog>, 'findService'>

export const MAX_CONNECTIONS_PER_MEMBER = 50
export const MAX_CONNECTIONS_PER_TEAM = 50
export const MAX_PENDING_PER_MEMBER = 5
export const PENDING_TTL_MS = 10 * 60 * 1000
export const EXPIRED_SWEEP_BATCH = 20
const ACCOUNT_ID = /^ca_[A-Za-z0-9_-]{1,128}$/u

export const validComposioAccountId = (id: unknown): id is string =>
  typeof id === 'string' && ACCOUNT_ID.test(id)

export const composioConnections = () =>
  db().collection<ComposioConnection>('mexerica_composio_connections')
export const pendingConnections = () =>
  db().collection<PendingConnection>('mexerica_composio_connection_pending')

export const discardReservation = (state: string) =>
  pendingConnections().deleteOne({ _id: state, composioAccountId: '' })

/** A member's own rows: a team connection is never one of them, whoever authorized it. */
export const PERSONAL_ROWS = { space: { $ne: 'team' as const } }
export async function ownedComposioConnection(teamId: string, userId: string, id: string) {
  return ObjectId.isValid(id)
    ? composioConnections().findOne({ _id: new ObjectId(id), teamId, userId, ...PERSONAL_ROWS })
    : null
}

export async function activeComposioAccount(request: Request, connection: ComposioConnection) {
  const account = await request<{
    id?: unknown
    alias?: unknown
    status?: string
    user_id?: string
    toolkit?: { slug?: string }
    auth_config?: { id?: string }
  }>('GET', `/connected_accounts/${encodeURIComponent(connection.composioAccountId)}`)

  return (
    account?.status === 'ACTIVE' &&
    account.user_id === connection.composioUserId &&
    account.toolkit?.slug === connection.toolkit &&
    account.auth_config?.id === connection.authConfigId
  )
}

let indexes: Promise<unknown> | undefined

// An attempt is only forgotten once Composio confirmed its account is gone, so no TTL
// may remove it; an index an earlier build created with one is replaced.
async function dropPendingTtl() {
  const existing = await pendingConnections()
    .listIndexes()
    .toArray()
    .catch(() => [])

  if (existing.some((index) => index.name === 'expiresAt_1' && 'expireAfterSeconds' in index)) {
    await pendingConnections().dropIndex('expiresAt_1')
  }
}

/** Replaces an attempt index an earlier build created with a TTL. */
export const migratePendingIndexes = () =>
  dropPendingTtl().then(() => pendingConnections().createIndex({ expiresAt: 1 }))

export function ready() {
  indexes ??= Promise.all([
    composioConnections().createIndex({ teamId: 1, userId: 1, toolkit: 1, createdAt: 1 }),
    composioConnections().createIndex({ composioAccountId: 1 }, { unique: true }),
    composioConnections().createIndex({ teamId: 1, space: 1, toolkit: 1, createdAt: 1 }),
    ...['userId', 'authorizedBy', 'memberAllowList'].map((key) =>
      composioConnections().createIndex({ [key]: 1 }, { sparse: true }),
    ),
    composioConnections().createIndex(
      { 'migratedFrom.id': 1 },
      { unique: true, partialFilterExpression: { 'migratedFrom.id': { $exists: true } } },
    ),
    migratePendingIndexes(),
    pendingConnections().createIndex({ teamId: 1, userId: 1 }),
    pendingConnections().createIndex({ nextAttemptAt: 1, expiresAt: 1 }),
    canonicalIds(),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const composioUserIdFor = (teamId: string, userId: string) => `${teamId}:${userId}`

export function composioConnectionCallbackUrl(): string | null {
  const base = publicBackendUrl()

  return base?.startsWith('https://')
    ? `${base.replace(/\/$/u, '')}/composio-connections/callback`
    : null
}

export function connectLink(link: { redirect_url?: unknown; connected_account_id?: unknown }) {
  const accountId = link.connected_account_id
  const redirect = typeof link.redirect_url === 'string' ? URL.parse(link.redirect_url) : null

  if (
    !validComposioAccountId(accountId) ||
    redirect?.protocol !== 'https:' ||
    redirect.hostname !== 'connect.composio.dev' ||
    redirect.port ||
    redirect.username ||
    redirect.password
  ) {
    throw new AppError(502, 'composio_invalid_link', 'Composio returned an invalid connection link')
  }

  return { accountId, authorizeUrl: redirect.href }
}

export function displayIdentity(account: { state?: { val?: { displayName?: unknown } } }) {
  const value = account.state?.val?.displayName

  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').trim()

  return trimmed && trimmed.length <= 256 ? trimmed : null
}

export async function deleteComposioAccountWith(request: Request, accountId: string) {
  try {
    await request('DELETE', `/connected_accounts/${encodeURIComponent(accountId)}`)
  } catch (error) {
    const status =
      error instanceof AppError
        ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus
        : undefined

    if (status !== 404) throw error
  }
}

/** The browser's return: only mints the one-time code; the query's account id is never read. */
export async function mintCompletionCode(state: string) {
  const code = randomBytes(24).toString('base64url')
  const hash = sha256(code)
  const pending = await pendingConnections().findOneAndUpdate(
    {
      _id: state,
      cancelled: { $ne: true },
      expiresAt: { $gt: new Date() },
      $or: [
        { personalKey: { $ne: true }, codeHash: { $exists: false } },
        {
          personalKey: true,
          genericKey: { $ne: true },
          codeHash: '',
          personalKeyCodeHash: { $exists: false },
        },
        { genericKey: true, codeHash: '', genericCodeHash: { $exists: false } },
        { space: 'team', codeHash: '', teamCodeHash: { $exists: false } },
      ],
    },
    [
      {
        $set: {
          codeHash: {
            $cond: [{ $or: ['$personalKey', { $eq: ['$space', 'team'] }] }, '', hash],
          },
          personalKeyCodeHash: {
            $cond: [
              { $eq: ['$genericKey', true] },
              '',
              { $cond: ['$personalKey', hash, '$$REMOVE'] },
            ],
          },
          genericCodeHash: { $cond: [{ $eq: ['$genericKey', true] }, hash, '$$REMOVE'] },
          teamCodeHash: { $cond: [{ $eq: ['$space', 'team'] }, hash, '$$REMOVE'] },
        },
      },
    ],
  )

  if (!pending) {
    throw new AppError(404, 'composio_connection_not_found', 'No connection is waiting')
  }

  return { state, code }
}

export const COMPOSIO_NAME_PREFIX = 'composio-'

/** The account Composio holds for this attempt, when it is active and exactly the one asked for. */
export async function verifiedComposioAccount(request: Request, pending: PendingConnection) {
  if (pending.personalKey) await requirePersonalKeyMasking(request)
  const account = await request<{
    id?: unknown
    alias?: unknown
    status?: string
    user_id?: string
    toolkit?: { slug?: string }
    auth_config?: { id?: string }
    state?: { val?: { displayName?: unknown } }
  }>('GET', `/connected_accounts/${encodeURIComponent(pending.composioAccountId)}`)

  if (
    account.status !== 'ACTIVE' ||
    account.user_id !== composioUserIdFor(pending.teamId, pending.userId) ||
    account.toolkit?.slug !== pending.toolkit ||
    account.auth_config?.id !== pending.authConfigId ||
    (pending.personalKeyAlias !== undefined &&
      (account.id !== pending.composioAccountId || account.alias !== pending.personalKeyAlias))
  ) {
    return null
  }

  return { identity: pending.personalKey ? null : displayIdentity(account) }
}
