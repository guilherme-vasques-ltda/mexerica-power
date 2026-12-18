import { createHash, randomBytes } from 'node:crypto'

import { db } from '@/lib/db'

import type { OfficialMcpProviderId } from './providers'
import type { OfficialMcpSecret } from './seal'
import type { Collection, ObjectId } from 'mongodb'

/** One client per provider and callback, registered through DCR. Public: no secret is issued. */
export type OfficialMcpClient = {
  _id: string
  provider: OfficialMcpProviderId
  redirectUri: string
  clientId: string
  createdAt: Date
}

/**
 * A sign-in in flight. `authorizing` waits for the provider; `exchanging` took the code once;
 * `approved` holds the sealed grant until the starting app claims it with the one-time code.
 */
export type OfficialMcpPending = {
  /** sha256 of the state sent to the provider. */
  _id: string
  provider: OfficialMcpProviderId
  teamId: string
  userId: string
  phase: 'authorizing' | 'exchanging' | 'approved'
  /** sha256 of the secret the starting app holds; completion needs it. */
  initiatorHash: string
  /** The person's entry in the team when the sign-in started; another entry cannot use it. */
  membership: number
  clientId: string
  redirectUri: string
  scopes: string[]
  verifier: OfficialMcpSecret
  grant?: OfficialMcpSecret
  codeHash?: string
  createdAt: Date
  expiresAt: Date
}

export type OfficialMcpGrant = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
  scopes: string[]
}

/** A person's own connection to one provider in one team. Never shared with the team. */
export type OfficialMcpConnection = {
  _id: ObjectId
  teamId: string
  userId: string
  provider: OfficialMcpProviderId
  /** The person's entry in the team it was made in; it ends with that entry. */
  membership: number
  /** `reconnect`: the grant is unusable and was discarded; `closing`: being disconnected. */
  status: 'active' | 'reconnect' | 'closing'
  /** Bumped on every write of the grant; a refresh that started on an older one is discarded. */
  generation: number
  clientId: string
  scopes: string[]
  grant?: OfficialMcpSecret
  accessExpiresAt?: Date | null
  /** Bots of this person allowed to use the connection, by the person, one by one. */
  botIds: string[]
  lease?: { id: string; until: Date }
  createdAt: Date
  updatedAt: Date
}

export const officialMcpClients = (): Collection<OfficialMcpClient> =>
  db().collection<OfficialMcpClient>('mexerica_official_mcp_clients')

export const officialMcpPending = (): Collection<OfficialMcpPending> =>
  db().collection<OfficialMcpPending>('mexerica_official_mcp_pending')

export const officialMcpConnections = (): Collection<OfficialMcpConnection> =>
  db().collection<OfficialMcpConnection>('mexerica_official_mcp_connections')

/** A pending sign-in is kept a day after it expires, so the sweep can still revoke its grant. */
export const PENDING_KEEP_SECONDS = 24 * 60 * 60

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    officialMcpClients().createIndex({ provider: 1, redirectUri: 1 }, { unique: true }),
    officialMcpPending().createIndex({ teamId: 1, userId: 1, provider: 1 }),
    officialMcpPending().createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: PENDING_KEEP_SECONDS },
    ),
    officialMcpConnections().createIndex({ teamId: 1, userId: 1, provider: 1 }, { unique: true }),
    officialMcpConnections().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const randomToken = () => randomBytes(32).toString('base64url')

/** What a grant envelope is bound to: the record it lives in. */
export const pendingContext = (stateHash: string, field: 'verifier' | 'grant') =>
  `pending:${stateHash}:${field}`

export const connectionContext = (connection: Pick<OfficialMcpConnection, '_id'>) =>
  `connection:${connection._id.toHexString()}:grant`
