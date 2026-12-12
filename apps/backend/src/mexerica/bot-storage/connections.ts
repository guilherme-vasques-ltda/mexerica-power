import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { createSealer } from '@/lib/byos/secrets/shared'
import { withTransaction } from '@/lib/db'

import { testBucket } from './bucket-test'
import { connectionTarget } from './connection-target'
import { devicePlace } from './device'
import { BotStorageError } from './files'
import { S3BucketProvider } from './providers/s3'
import { ensureBotStorageIndexes, storageConnectionHeads, storageConnections } from './store'

import type { ConnectionInput } from './connection-target'
import type { DeviceDeps } from './device'
import type { BotStorageProvider } from './provider'
import type { S3BucketOptions } from './providers/s3'
import type { StorageConnection, StorageLocation, StorageSpace } from './types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { ClientSession } from 'mongodb'

type Settings = Pick<
  MexericaBotStorageSettings,
  's3' | 's3Endpoints' | 'encryptionKeyId' | 'managed'
> & { device?: boolean }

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
  device?: DeviceDeps
}

const openBucket = (options: S3BucketOptions) => new S3BucketProvider(options)

const busy = () =>
  new BotStorageError(409, 'storage_connection_busy', 'This bucket is being changed; try again')

/** The pointer to the one connection a person's new files go to in a team; moved in one write. */
export const headId = (teamId: string, userId: string) => `${teamId}:${userId}`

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
 * pointer. The keys and the pointer change in one transaction, against what was read before the
 * test, so a save either lands whole or answers 409 and leaves nothing behind.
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
  const connection: StorageConnection = {
    _id: prior?._id ?? randomUUID(),
    ...target,
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
    accessKeyIdTail: input.accessKeyId.slice(-4),
    secret: sealer(settings).seal(JSON.stringify(keys)),
    state: 'ok',
    createdAt: prior?.createdAt ?? at,
    updatedAt: at,
    idleSince: at,
  }

  await withTransaction(async (session) => {
    if (prior) {
      const saved = await storageConnections().replaceOne(
        { _id: prior._id, updatedAt: prior.updatedAt },
        connection,
        { session },
      )

      if (saved.modifiedCount !== 1) throw busy()
    } else await insertOrBusy(() => storageConnections().insertOne(connection, { session }))
    if (head) {
      const moved = await storageConnectionHeads().updateOne(
        { _id: head._id, connectionId: head.connectionId, updatedAt: head.updatedAt },
        { $set: { connectionId: connection._id, updatedAt: at } },
        { session },
      )

      if (moved.modifiedCount !== 1) throw busy()
    } else
      await insertOrBusy(() =>
        storageConnectionHeads().insertOne(
          {
            _id: headId(owner.teamId, owner.userId),
            ...owner,
            connectionId: connection._id,
            updatedAt: at,
          },
          { session },
        ),
      )
    if (head && head.connectionId !== connection._id)
      await storageConnections().updateOne(
        { _id: head.connectionId },
        { $set: { state: 'retired', idleSince: at } },
        { session },
      )
  })
  cache.delete(connection._id)

  return connection
}

async function insertOrBusy(insert: () => Promise<unknown>) {
  try {
    await insert()
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) throw busy()
    throw error
  }
}

/** Disconnects the bucket: new files go back to the server's own storage. */
export async function removeConnection(owner: { teamId: string; userId: string }) {
  await ensureBotStorageIndexes()
  const head = await storageConnectionHeads().findOne({ _id: headId(owner.teamId, owner.userId) })

  if (!head) return
  const at = new Date()

  // The pointer goes and the connection is marked left together, so its grace always starts.
  await withTransaction(async (session) => {
    const removed = await storageConnectionHeads().deleteOne(
      { _id: head._id, connectionId: head.connectionId, updatedAt: head.updatedAt },
      { session },
    )

    if (removed.deletedCount !== 1) throw busy()
    await storageConnections().updateOne(
      { _id: head.connectionId },
      { $set: { state: 'retired', idleSince: at } },
      { session },
    )
  })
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

/** The payer's own bucket in the space's team, when one is connected and working. */
export async function payerBucket(
  settings: Settings,
  space: StorageSpace,
  session?: ClientSession,
): Promise<StorageLocation | null> {
  if (!settings.s3) return null
  const head = await storageConnectionHeads().findOne(
    { _id: headId(space.teamId, space.payerUserId) },
    { session },
  )
  // Written, not only read, inside the caller's transaction: a disconnect waits for the new file,
  // or wins first and leaves no connection to choose.
  const connection =
    head &&
    (await storageConnections().findOneAndUpdate(
      { _id: head.connectionId, state: 'ok' },
      { $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ))

  if (!connection) return null

  return {
    provider: 's3',
    connectionId: connection._id,
    bucket: connection.bucket,
    region: connection.region,
  }
}

/** The operator's bucket as a place. */
export const managedPlace = (bucket: NonNullable<Settings['managed']>): StorageLocation => ({
  provider: 'managed',
  bucket: bucket.bucket,
  region: bucket.region,
  endpoint: bucket.endpoint,
})

/**
 * Where a new file goes: the payer's bucket in the space's team, else the operator's bucket when
 * there is one, else a bot's own computer when the operator allows it, else the space's own place.
 */
export async function placeFile(
  settings: Settings,
  space: StorageSpace,
  session?: ClientSession,
  device: DeviceDeps = {},
): Promise<StorageLocation> {
  return (
    (await payerBucket(settings, space, session)) ??
    (settings.managed
      ? managedPlace(settings.managed)
      : (settings.device && (await devicePlace(space, device))) || space.location)
  )
}
