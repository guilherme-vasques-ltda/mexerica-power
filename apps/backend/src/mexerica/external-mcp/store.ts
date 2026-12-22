import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { getNuphosUserForCredential } from '@/lib/identity/auth'
import { teams } from '@/lib/identity/shared'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { externalClients, externalConnections, externalKeys, externalRequests } from './collections'

import type { ExternalConnection, ExternalKey, ExternalRequest, KeyOwner } from './collections'
import type { NuphosUser } from '@/lib/identity'

const MINUTE = 60 * 1000
const CODE_TTL_MS = MINUTE
const REQUEST_TTL_MS = 10 * MINUTE

export const ACCESS_TTL_MS = 10 * MINUTE
/** A registration nobody approved goes in a day; an approved one outlasts any connection. */
const NEW_CLIENT_TTL_MS = 24 * 60 * MINUTE
const USED_CLIENT_TTL_MS = 90 * 24 * 60 * MINUTE

const inFuture = (ms: number) => new Date(Date.now() + ms)
const live = () => ({ expiresAt: { $gt: new Date() } })

export async function setupExternalMcpIndexes() {
  const ttl = { expireAfterSeconds: 0, name: 'external_mcp_ttl' }

  await Promise.all([
    externalClients().createIndex({ expiresAt: 1 }, ttl),
    externalRequests().createIndex({ expiresAt: 1 }, ttl),
    externalConnections().createIndex({ expiresAt: 1 }, ttl),
    externalConnections().createIndex(
      { userId: 1, teamId: 1, clientId: 1 },
      { name: 'external_mcp_owner', unique: true },
    ),
    externalKeys().createIndex({ expiresAt: 1 }, ttl),
    externalKeys().createIndex({ connectionId: 1 }, { name: 'external_mcp_connection' }),
    externalKeys().createIndex({ userId: 1 }, { name: 'external_mcp_person' }),
  ])
}

export async function registerExternalClient(name: string | null, redirectUris: string[]) {
  const client = {
    _id: `mxa_${generateOpaqueToken()}`,
    name,
    redirectUris,
    expiresAt: inFuture(NEW_CLIENT_TTL_MS),
  }

  await externalClients().insertOne(client)

  return client
}

export const findExternalClient = (id: string) => externalClients().findOne({ _id: id, ...live() })

/** Keeps the request on the server, so the browser carries only a handle to it. */
export async function openRequest(request: Omit<ExternalRequest, '_id' | 'expiresAt'>) {
  const handle = generateOpaqueToken()

  await externalRequests().insertOne({
    ...request,
    _id: hashToken(handle),
    expiresAt: inFuture(REQUEST_TTL_MS),
  })

  return handle
}

export const findRequest = (handle: string) =>
  externalRequests().findOne({ _id: hashToken(handle), ...live() })

/** Answers a request once: a second answer finds nothing. */
export const closeRequest = (handle: string) =>
  externalRequests().findOneAndDelete({ _id: hashToken(handle), ...live() })

async function issueKey(kind: ExternalKey['kind'], owner: KeyOwner, expiresAt: Date) {
  const key = generateOpaqueToken()
  const { connectionId, userId, teamId, clientId } = owner

  await externalKeys().insertOne({
    _id: hashToken(key),
    kind,
    connectionId,
    userId,
    teamId,
    clientId,
    expiresAt,
  })

  return key
}

/** The person said yes. The connection itself starts when the app trades the code. */
export async function issueCode(
  request: ExternalRequest,
  choice: { userId: string; teamId: string; botIds: string[]; durationMs: number },
  clientName: string | null,
) {
  const code = generateOpaqueToken()
  const { userId, teamId, botIds, durationMs } = choice
  const { clientId, redirectUri, codeChallenge } = request
  const connection = {
    _id: randomUUID(),
    userId,
    teamId,
    clientId,
    clientName,
    redirectUri,
    botIds,
    grantedAt: new Date(),
    expiresAt: inFuture(durationMs),
  }

  await externalKeys().insertOne({
    _id: hashToken(code),
    kind: 'code',
    connectionId: connection._id,
    userId,
    teamId,
    clientId,
    expiresAt: inFuture(CODE_TTL_MS),
    grant: { connection, codeChallenge },
  })
  await externalClients().updateOne(
    { _id: clientId },
    { $set: { expiresAt: inFuture(USED_CLIENT_TTL_MS) } },
  )

  return code
}

/**
 * Spends a single-use key. A key seen twice was copied, so the connection it belongs to ends
 * (OAuth 2.1, 4.1.3 and 4.3.1) and everyone holding a key of it signs in again.
 */
export async function spendKey(kind: 'code' | 'refresh', key: string, clientId: string) {
  const _id = hashToken(key)
  const spent = await externalKeys().findOneAndUpdate(
    { _id, kind, clientId, usedAt: { $exists: false }, ...live() },
    { $set: { usedAt: new Date() } },
  )

  if (spent) return spent
  const replayed = await externalKeys().findOne({ _id, kind, clientId, usedAt: { $exists: true } })

  if (replayed) await endConnection(replayed.connectionId, replayed.userId)

  return null
}

/** Undoes a permission before its code reaches the app. */
export const takeBackCode = (code: string) => externalKeys().deleteOne({ _id: hashToken(code) })

/** Which connection an unspent renewal key belongs to, read before spending it. */
export const renewalOf = (key: string, clientId: string) =>
  externalKeys().findOne(
    { _id: hashToken(key), kind: 'refresh', clientId, usedAt: { $exists: false }, ...live() },
    { projection: { connectionId: 1 } },
  )

/**
 * Starts the connection, in place of an earlier one of the same app in the same team. False when
 * its code is gone by then: the person signed out everywhere, or the code was seen twice.
 */
export async function startConnection(connection: ExternalConnection, codeId: string) {
  const { userId, teamId, clientId } = connection
  const earlier = await externalConnections().findOneAndDelete({ userId, teamId, clientId })

  if (earlier) await externalKeys().deleteMany({ connectionId: earlier._id })
  await externalConnections().insertOne(connection)
  if (await externalKeys().findOne({ _id: codeId }, { projection: { _id: 1 } })) return true
  await endConnection(connection._id, userId)

  return false
}

/** A short access key and the key that renews it, neither outliving the connection. */
export async function issueKeys(connection: ExternalConnection) {
  const owner = { ...connection, connectionId: connection._id }
  const accessUntil = Math.min(Date.now() + ACCESS_TTL_MS, connection.expiresAt.getTime())

  return {
    access: await issueKey('access', owner, new Date(accessUntil)),
    refresh: await issueKey('refresh', owner, connection.expiresAt),
    expiresIn: Math.max(0, Math.floor((accessUntil - Date.now()) / 1000)),
  }
}

/** In the team now, and since before `grantedAt`: leaving ends a connection even for who returns. */
async function inTeamSince(userId: string, teamId: string, grantedAt: Date) {
  if (!ObjectId.isValid(teamId)) return false
  const team = await teams().findOne(
    {
      _id: new ObjectId(teamId),
      deletedAt: { $exists: false },
      members: {
        $elemMatch: {
          userId: new ObjectId(userId),
          deletedAt: { $exists: false },
          joinedAt: { $not: { $gt: grantedAt } },
        },
      },
    },
    { projection: { _id: 1 } },
  )

  return team !== null
}

/** Whether the person behind a grant still stands: account, not being deleted, sign-ins and team, read now. */
export async function grantHolder(grant: ExternalConnection): Promise<NuphosUser | null> {
  const user = await getNuphosUserForCredential(grant.userId, grant.grantedAt)

  if (!user || (await accountDeletionRequested(grant.userId))) return null
  if (!(await inTeamSince(grant.userId, grant.teamId, grant.grantedAt))) return null

  return user
}

export const findConnection = (id: string) => externalConnections().findOne({ _id: id, ...live() })

/** The connection an access key opens, checked against the stored state on every call. */
export async function connectionForAccess(key: string) {
  const found = await externalKeys().findOne({ _id: hashToken(key), kind: 'access', ...live() })
  const connection = found && (await findConnection(found.connectionId))

  return connection && (await grantHolder(connection))
    ? { connection, expiresAt: found.expiresAt }
    : null
}

export const connectionsOf = (userId: string) =>
  externalConnections()
    .find({ userId, ...live() })
    .sort({ grantedAt: -1 })
    .toArray()

export const markUsed = (id: string) =>
  externalConnections().updateOne({ _id: id }, { $set: { lastUsedAt: new Date() } })

/** Ends a connection of `userId` at once: its keys open nothing without it. */
export async function endConnection(id: string, userId: string) {
  const { deletedCount } = await externalConnections().deleteOne({ _id: id, userId })

  await externalKeys().deleteMany({ connectionId: id, userId })

  return deletedCount > 0
}

/**
 * Ends every connection of a person. The keys go first, codes included, so a connection starting
 * meanwhile either is deleted here or finds its code gone (`startConnection`).
 */
export async function endConnectionsOf(userId: string) {
  await externalKeys().deleteMany({ userId })
  await externalConnections().deleteMany({ userId })
}

/** The app gives a key back (RFC 7009), which ends its connection. */
export async function endConnectionByKey(key: string, clientId: string) {
  const found = await externalKeys().findOne({ _id: hashToken(key), clientId })

  if (found) await endConnection(found.connectionId, found.userId)
}
