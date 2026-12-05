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

/** Why the bucket refused, in words that carry no key, address or message from the service. */ export type ConnectionDeps =
  {
    /** Builds the bucket client; tests swap it. */
    open?: (options: S3BucketOptions) => BotStorageProvider
    now?: () => Date
  }

const openBucket = (options: S3BucketOptions) => new S3BucketProvider(options)

/** The person's connection in a team, if any. */
export async function findConnection(teamId: string, userId: string) {
  await ensureBotStorageIndexes()

  return await storageConnections().findOne({ teamId, userId })
}

async function filesIn(connectionId: string): Promise<boolean> {
  return (
    (await storageFiles().countDocuments({ 'location.connectionId': connectionId }, { limit: 1 })) >
    0
  )
}

/** A hold older than this is from an upload that died half way and no longer counts. */
const HOLD_MS = 5 * 60_000

/** No upload is between choosing this bucket and recording its file. */
const free = (at: Date) => ({
  holds: { $not: { $elemMatch: { at: { $gt: new Date(at.getTime() - HOLD_MS) } } } },
})

/**
 * Connects the person's bucket after a test. Keys can be replaced at any time; the bucket or the
 * service only while no file lives there, since moving files is a separate, confirmed step. A
 * change first stops new files from choosing the bucket, then looks for files.
 */
export async function saveConnection(
  settings: Settings,
  owner: { teamId: string; userId: string },
  input: ConnectionInput,
  deps: ConnectionDeps = {},
): Promise<StorageConnection> {
  const keys = { accessKeyId: input.accessKeyId, secretAccessKey: input.secretAccessKey }
  const options = bucketOptions(settings, input, keys)
  const clock = deps.now ?? (() => new Date())
  const existing = await findConnection(owner.teamId, owner.userId)
  const moved =
    existing !== null &&
    (existing.service !== input.service ||
      existing.bucket !== input.bucket ||
      existing.region !== options.region ||
      existing.endpoint !== options.endpoint)

  if (existing?.state === 'removing' || existing?.state === 'changing') throw busy()
  const secret = sealer(settings).seal(JSON.stringify(keys))
  const release = async () => {
    if (moved)
      await storageConnections().updateOne(
        { _id: existing._id, state: 'changing' },
        { $set: { state: existing.state } },
      )
  }

  if (moved) {
    const claimed = await storageConnections().findOneAndUpdate(
      { _id: existing._id, updatedAt: existing.updatedAt, state: existing.state, ...free(clock()) },
      { $set: { state: 'changing' } },
    )

    if (!claimed) throw busy()
    if (await filesIn(existing._id)) {
      await release()
      throw inUse()
    }
  }
  try {
    await testBucket((deps.open ?? openBucket)(options))
  } catch (error) {
    await release()
    throw error
  }
  const at = clock()
  const fields = {
    service: input.service,
    bucket: input.bucket,
    region: options.region,
    accessKeyIdTail: input.accessKeyId.slice(-4),
    secret,
    state: 'ok' as const,
    updatedAt: at,
  }

  if (existing) {
    const saved = await storageConnections().findOneAndUpdate(
      moved
        ? { _id: existing._id, state: 'changing' }
        : { _id: existing._id, updatedAt: existing.updatedAt },
      options.endpoint
        ? { $set: { ...fields, endpoint: options.endpoint } }
        : { $set: fields, $unset: { endpoint: '' } },
      { returnDocument: 'after' },
    )

    if (!saved) throw busy()
    cache.delete(saved._id)

    return saved
  }
  const connection: StorageConnection = {
    _id: randomUUID(),
    teamId: owner.teamId,
    userId: owner.userId,
    ...fields,
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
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

function inUse() {
  return new BotStorageError(
    409,
    'storage_connection_in_use',
    'Move the files out of this bucket first',
  )
}

function busy() {
  return new BotStorageError(
    409,
    'storage_connection_busy',
    'This bucket is being changed; try again',
  )
}

/**
 * Disconnects the bucket, only once no file lives there. It stops taking new files first, so one
 * placed meanwhile is seen and the bucket stays.
 */
export async function removeConnection(owner: { teamId: string; userId: string }) {
  const existing = await storageConnections().findOneAndUpdate(
    {
      teamId: owner.teamId,
      userId: owner.userId,
      state: { $in: ['ok', 'reconnect'] },
      ...free(new Date()),
    },
    { $set: { state: 'removing' } },
  )

  if (!existing) {
    if (await findConnection(owner.teamId, owner.userId)) throw busy()

    return
  }
  if (await filesIn(existing._id)) {
    await storageConnections().updateOne(
      { _id: existing._id, state: 'removing' },
      { $set: { state: existing.state } },
    )
    throw inUse()
  }
  await storageConnections().deleteOne({ _id: existing._id })
  cache.delete(existing._id)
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

  // A file only lives in the bucket it was placed in, never in the one the connection points to now.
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

/**
 * Where a new file goes: the payer's bucket in the space's team, or the space's own place. A
 * bucket is held until the file is recorded, so it cannot be changed or removed in between.
 */
export async function placeFile(
  settings: Settings,
  space: StorageSpace,
): Promise<{ location: StorageLocation; release?: () => Promise<void> }> {
  if (!settings.s3) return { location: space.location }
  const hold = { id: randomUUID(), at: new Date() }
  const connection = await storageConnections().findOneAndUpdate(
    { teamId: space.teamId, userId: space.payerUserId, state: 'ok' },
    { $push: { holds: hold } },
  )

  if (!connection) return { location: space.location }

  return {
    location: {
      provider: 's3',
      connectionId: connection._id,
      bucket: connection.bucket,
      region: connection.region,
    },
    release: async () => {
      await storageConnections().updateOne(
        { _id: connection._id },
        { $pull: { holds: { id: hold.id } } },
      )
    },
  }
}
