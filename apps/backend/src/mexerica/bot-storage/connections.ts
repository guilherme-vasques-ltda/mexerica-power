import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { createSealer } from '@/lib/byos/secrets/shared'

import { testBucket } from './bucket-test'
import { connectionTarget } from './connection-target'
import { BotStorageError } from './files'
import { S3BucketProvider } from './providers/s3'
import { ensureBotStorageIndexes, storageConnections, storageFiles } from './store'

import type { ConnectionInput } from './connection-target'
import type { BotStorageProvider } from './provider'
import type { S3BucketOptions } from './providers/s3'
import type { StorageConnection, StorageLocation, StorageSpace } from './types'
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

/** The bucket a person's new files go to in a team, if any. */
export async function findConnection(teamId: string, userId: string) {
  await ensureBotStorageIndexes()

  return await storageConnections().findOne({ teamId, userId, active: true })
}

/**
 * Connects the person's bucket after a test. The bucket a connection points to never changes:
 * new keys for the same bucket replace the old ones in place, and another bucket is a new
 * connection. The old one is retired, not deleted, so its files keep opening until none is left.
 */
export async function saveConnection(
  settings: Settings,
  owner: { teamId: string; userId: string },
  input: ConnectionInput,
  deps: ConnectionDeps = {},
): Promise<StorageConnection> {
  const keys = { accessKeyId: input.accessKeyId, secretAccessKey: input.secretAccessKey }
  const options = bucketOptions(settings, input, keys)
  const existing = await findConnection(owner.teamId, owner.userId)
  const same =
    existing !== null &&
    existing.service === input.service &&
    existing.bucket === input.bucket &&
    existing.region === options.region &&
    existing.endpoint === options.endpoint
  const secret = sealer(settings).seal(JSON.stringify(keys))

  await testBucket((deps.open ?? openBucket)(options))
  const at = (deps.now ?? (() => new Date()))()
  const fields = {
    accessKeyIdTail: input.accessKeyId.slice(-4),
    secret,
    state: 'ok' as const,
    updatedAt: at,
  }

  if (same) {
    const saved = await storageConnections().findOneAndUpdate(
      { _id: existing._id, active: true, updatedAt: existing.updatedAt },
      { $set: fields },
      { returnDocument: 'after' },
    )

    if (!saved) throw busy()
    cache.delete(saved._id)

    return saved
  }
  if (existing && !(await retire(existing, at))) throw busy()
  const connection: StorageConnection = {
    _id: randomUUID(),
    teamId: owner.teamId,
    userId: owner.userId,
    service: input.service,
    bucket: input.bucket,
    region: options.region,
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
    ...fields,
    active: true,
    createdAt: at,
  }

  try {
    await storageConnections().insertOne(connection)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) throw busy()
    throw error
  }

  return connection
}

/** Stops new files from going to the bucket; the ones already there keep opening. */
async function retire(connection: StorageConnection, at: Date): Promise<boolean> {
  const retired = await storageConnections().updateOne(
    { _id: connection._id, active: true, updatedAt: connection.updatedAt },
    { $unset: { active: '' }, $set: { state: 'retired', retiredAt: at, updatedAt: at } },
  )

  cache.delete(connection._id)

  return retired.modifiedCount === 1
}

/** Disconnects the bucket: new files go back to the server's own storage. */
export async function removeConnection(owner: { teamId: string; userId: string }) {
  const existing = await findConnection(owner.teamId, owner.userId)

  if (existing && !(await retire(existing, new Date()))) throw busy()
}

/** A retired connection is kept this long after its last file, past any upload still landing. */
const RETIRED_GRACE_MS = 86_400_000

/** Drops the keys of retired connections no file uses any more; returns how many went. */
export async function dropRetiredConnections(at = new Date(), limit = 100): Promise<number> {
  const retired = await storageConnections()
    .find({ state: 'retired', retiredAt: { $lte: new Date(at.getTime() - RETIRED_GRACE_MS) } })
    .limit(limit)
    .toArray()
  let dropped = 0

  for (const connection of retired) {
    if (
      await storageFiles().countDocuments({ 'location.connectionId': connection._id }, { limit: 1 })
    )
      continue
    await storageConnections().deleteOne({ _id: connection._id, state: 'retired' })
    cache.delete(connection._id)
    dropped++
  }

  return dropped
}

const cache = new Map<string, { updatedAt: number; provider: BotStorageProvider }>()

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

  if (cached && cached.updatedAt === connection.updatedAt.getTime()) return cached.provider
  const keys = JSON.parse(sealer(settings).open(connection.secret)) as SealedKeys
  const provider = (deps.open ?? openBucket)(bucketOptions(settings, connection, keys))

  cache.set(connection._id, { updatedAt: connection.updatedAt.getTime(), provider })

  return provider
}

/** Where a new file goes: the payer's bucket in the space's team, or the space's own place. */
export async function placeFile(settings: Settings, space: StorageSpace): Promise<StorageLocation> {
  if (!settings.s3) return space.location
  const connection = await storageConnections().findOne({
    teamId: space.teamId,
    userId: space.payerUserId,
    active: true,
    state: 'ok',
  })

  if (!connection) return space.location

  return {
    provider: 's3',
    connectionId: connection._id,
    bucket: connection.bucket,
    region: connection.region,
  }
}
