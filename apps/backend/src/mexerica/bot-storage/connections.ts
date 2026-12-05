import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { createSealer } from '@/lib/byos/secrets/shared'

import { testBucket } from './bucket-test'
import { connectionTarget } from './connection-target'
import { BotStorageError } from './files'
import { S3BucketProvider } from './providers/s3'
import { ensureBotStorageIndexes, storageConnectionHeads, storageConnections } from './store'

import type { ConnectionInput } from './connection-target'
import type { BotStorageProvider } from './provider'
import type { S3BucketOptions } from './providers/s3'
import type {
  StorageConnection,
  StorageConnectionHead,
  StorageLocation,
  StorageSpace,
} from './types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'

type Settings = Pick<MexericaBotStorageSettings, 's3' | 's3Endpoints' | 'encryptionKeyId'>

const sealer = (settings: Settings) =>
  createSealer({
    subject: 'bucket keys',
    keyEnvs: ['MEXERICA_BOT_STORAGE_ENCRYPTION_KEY'],
    keyId: () => settings.encryptionKeyId,
    recovery: 'Connect the bucket again.',
  })

type SealedKeys = { accessKeyId: string; secretAccessKey: string }

/** What an app may see of a connection: never a key, only the last characters of its id. */
export function publicConnection(connection: StorageConnection) {
  return {
    id: connection._id,
    service: connection.service,
    bucket: connection.bucket,
    region: connection.region,
    ...(connection.endpoint ? { endpoint: connection.endpoint } : {}),
    accessKeyIdTail: connection.accessKeyIdTail,
    state: connection.state,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  }
}

function bucketOptions(
  settings: Settings,
  connection: Pick<ConnectionInput, 'service' | 'bucket' | 'region' | 'endpoint'>,
  keys: SealedKeys,
): S3BucketOptions {
  const target = connectionTarget(settings, connection)

  return { kind: 's3', bucket: connection.bucket, ...target, ...keys }
}

export type ConnectionDeps = {
  /** Builds the bucket client; tests swap it. */
  open?: (options: S3BucketOptions) => BotStorageProvider
  now?: () => Date
}

const openBucket = (options: S3BucketOptions) => new S3BucketProvider(options)

const busy = () =>
  new BotStorageError(409, 'storage_connection_busy', 'This bucket is being changed; try again')

/** The pointer to the one connection a person's new files go to in a team; moved in one write. */
const headId = (teamId: string, userId: string) => `${teamId}:${userId}`

/** The bucket a person's new files go to in a team, if any. */
export async function findConnection(teamId: string, userId: string) {
  await ensureBotStorageIndexes()
  const head = await storageConnectionHeads().findOne({ _id: headId(teamId, userId) })

  return head ? await storageConnections().findOne({ _id: head.connectionId }) : null
}

/**
 * Connects the person's bucket after a test. A connection is one bucket of one person in one team
 * and never points anywhere else: new keys replace the old ones in place, even on a bucket the
 * person left, so every file kept there opens with them. Which bucket takes new files is a single
 * pointer, switched in one write, so no upload ever lands between the old and the new bucket.
 */
export async function saveConnection(
  settings: Settings,
  owner: { teamId: string; userId: string },
  input: ConnectionInput,
  deps: ConnectionDeps = {},
): Promise<StorageConnection> {
  const keys = { accessKeyId: input.accessKeyId, secretAccessKey: input.secretAccessKey }
  const options = bucketOptions(settings, input, keys)
  const target = {
    teamId: owner.teamId,
    userId: owner.userId,
    service: input.service,
    bucket: input.bucket,
    region: options.region,
  }

  await ensureBotStorageIndexes()
  const head = await storageConnectionHeads().findOne({ _id: headId(owner.teamId, owner.userId) })
  const prior = await storageConnections().findOne({
    ...target,
    endpoint: options.endpoint ?? { $exists: false },
  })

  await testBucket((deps.open ?? openBucket)(options))
  const at = (deps.now ?? (() => new Date()))()
  const fields = {
    accessKeyIdTail: input.accessKeyId.slice(-4),
    secret: sealer(settings).seal(JSON.stringify(keys)),
    state: 'ok' as const,
    updatedAt: at,
    idleSince: at,
  }
  const connection = prior
    ? await storageConnections().findOneAndUpdate(
        { _id: prior._id, updatedAt: prior.updatedAt },
        { $set: fields },
        { returnDocument: 'after' },
      )
    : await insertConnection({
        _id: randomUUID(),
        ...target,
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...fields,
        createdAt: at,
      })

  if (!connection) throw busy()
  cache.delete(connection._id)
  try {
    await pointTo(owner, head, connection._id, at)
  } catch (error) {
    if (prior) await putBack(prior, at)
    throw error
  }
  if (head && head.connectionId !== connection._id) await markLeft(head.connectionId, at)

  return connection
}

async function insertConnection(connection: StorageConnection) {
  try {
    await storageConnections().insertOne(connection)

    return connection
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) throw busy()
    throw error
  }
}

/** Gives a connection back the keys it had when a save lost its race, unless saved again since. */
async function putBack(prior: StorageConnection, at: Date) {
  const { accessKeyIdTail, secret, state } = prior

  await storageConnections().updateOne(
    { _id: prior._id, updatedAt: at },
    { $set: { accessKeyIdTail, secret, state, updatedAt: new Date(), idleSince: at } },
  )
  cache.delete(prior._id)
}

/** Moves the pointer from what the caller saw to `connectionId`, or fails if it moved since. */
async function pointTo(
  owner: { teamId: string; userId: string },
  seen: StorageConnectionHead | null,
  connectionId: string,
  at: Date,
) {
  if (!seen) {
    try {
      await storageConnectionHeads().insertOne({
        _id: headId(owner.teamId, owner.userId),
        ...owner,
        connectionId,
        updatedAt: at,
      })
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw busy()
      throw error
    }

    return
  }
  const moved = await storageConnectionHeads().updateOne(
    { _id: seen._id, connectionId: seen.connectionId, updatedAt: seen.updatedAt },
    { $set: { connectionId, updatedAt: at } },
  )

  if (moved.modifiedCount !== 1) throw busy()
}

/** Marks a connection no new file goes to; its files keep opening until none is left. */
async function markLeft(connectionId: string, at: Date) {
  await storageConnections().updateOne(
    { _id: connectionId },
    { $set: { state: 'retired', idleSince: at } },
  )
}

/** Disconnects the bucket: new files go back to the server's own storage. */
export async function removeConnection(owner: { teamId: string; userId: string }) {
  await ensureBotStorageIndexes()
  const head = await storageConnectionHeads().findOne({ _id: headId(owner.teamId, owner.userId) })

  if (!head) return
  const removed = await storageConnectionHeads().deleteOne({
    _id: head._id,
    connectionId: head.connectionId,
    updatedAt: head.updatedAt,
  })

  if (removed.deletedCount !== 1) throw busy()
  await markLeft(head.connectionId, new Date())
}

const cache = new Map<string, { updatedAt: number; provider: BotStorageProvider }>()

/** Forgets the opened client of a connection whose keys went. */
export const forgetConnection = (id: string) => cache.delete(id)

/** The provider of a file kept in a person's bucket, opened from the sealed keys. */
export async function connectionProvider(
  settings: Settings,
  location: StorageLocation,
  deps: ConnectionDeps = {},
): Promise<BotStorageProvider> {
  const id = location.provider === 's3' ? location.connectionId : undefined
  const connection = id ? await storageConnections().findOne({ _id: id }) : null

  if (
    !connection ||
    location.provider !== 's3' ||
    connection.bucket !== location.bucket ||
    connection.region !== location.region
  )
    throw new BotStorageError(
      503,
      'storage_provider_unavailable',
      'This bucket is no longer connected',
    )
  const cached = cache.get(connection._id)

  if (cached?.updatedAt === connection.updatedAt.getTime()) return cached.provider
  const keys = JSON.parse(sealer(settings).open(connection.secret)) as SealedKeys
  const provider = (deps.open ?? openBucket)(bucketOptions(settings, connection, keys))

  cache.set(connection._id, { updatedAt: connection.updatedAt.getTime(), provider })

  return provider
}

/** Where a new file goes: the payer's bucket in the space's team, or the space's own place. */
export async function placeFile(settings: Settings, space: StorageSpace): Promise<StorageLocation> {
  if (!settings.s3) return space.location
  const head = await storageConnectionHeads().findOne({
    _id: headId(space.teamId, space.payerUserId),
  })
  const connection = head && (await storageConnections().findOne({ _id: head.connectionId }))

  if (!connection || connection.state === 'reconnect') return space.location

  return {
    provider: 's3',
    connectionId: connection._id,
    bucket: connection.bucket,
    region: connection.region,
  }
}
