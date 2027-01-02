// mexerica_cloud_kept: the files of a piece of work whose computer was deleted, as one package that
// does not expire. It counts only once it was read back from where it lasts and matched what the
// computer said it had, since by then no other copy is left. The next computer starts from it.
import { createHash, randomUUID } from 'node:crypto'

import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { S3BucketProvider } from '../bot-storage/providers/s3'

import type { FilesPlace } from '@/config/files-place'
import type { BotStorageProvider } from '../bot-storage/provider'
import type { CloudWorkOwner } from './computer'
import type { Collection } from 'mongodb'

export type KeptWork = CloudWorkOwner & {
  _id: string
  size: number
  sha256: string
  /** The folder or bucket it was written to. */
  place: string
  /** False until it was read back whole; only then is it ever used. */
  ready: boolean
  /** Every Task seen with files there, which its computer no longer tells once it is gone. */
  tasks: string[]
  at: Date
}

export const CLOUD_KEPT = 'mexerica_cloud_kept'

export const keptWork = (): Collection<KeptWork> => db().collection<KeptWork>(CLOUD_KEPT)

let indexed: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    keptWork().createIndex({ workId: 1, at: -1 }),
    keptWork().createIndex({ teamId: 1 }),
    keptWork().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

/** A package still not whole after this long was left by a server that stopped. */
const ABANDONED_MS = 60 * 60_000

const objectKey = ({ _id }: Pick<KeptWork, '_id'>) => `mexerica/v1/cloud-work/kept/${_id}/files`

let opened: { at: FilesPlace; name: string; provider: BotStorageProvider } | undefined

function store() {
  const at = config.mexericaCloudWork.files

  if (!at)
    throw new AppError(503, 'cloud_files_unconfigured', 'This server has nowhere to keep files.')
  if (opened?.at !== at)
    opened =
      'dir' in at
        ? { at, name: at.dir, provider: new LocalDiskProvider(at.dir) }
        : {
            at,
            name: at.bucket,
            provider: new S3BucketProvider({ kind: 'managed', ...at, lookup: 'system' }),
          }

  return opened
}

/** Where `kept` was written; a place changed since is never mistaken for it. */
function storeOf({ place }: KeptWork): BotStorageProvider {
  const { name, provider } = store()

  if (name !== place)
    throw new AppError(503, 'cloud_files_unavailable', 'These files are not reachable now.')

  return provider
}

async function digest(body: ReadableStream<Uint8Array>): Promise<string> {
  const hash = createHash('sha256')

  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) hash.update(chunk)

  return hash.digest('hex')
}

async function drop(rows: KeptWork[]): Promise<void> {
  for (const row of rows) {
    await storeOf(row).remove(objectKey(row))
    await keptWork().deleteOne({ _id: row._id })
  }
}

/** The Tasks seen on the work's earlier computers. */
export const keptTasks = ({ workId, teamId, userId }: CloudWorkOwner): Promise<string[]> =>
  keptWork().distinct('tasks', { workId, teamId, userId })

/** Keeps the package and only then lets go of the one before it. */
export async function keepFiles(
  owner: CloudWorkOwner,
  { size, sha256 }: Pick<KeptWork, 'size' | 'sha256'>,
  body: ReadableStream<Uint8Array>,
  now: Date,
  tasks: string[] = [],
): Promise<void> {
  const { workId, teamId, userId } = owner
  const { name, provider } = store()
  const before = await keptTasks(owner)
  const row: KeptWork = {
    _id: randomUUID(),
    workId,
    teamId,
    userId,
    size,
    sha256,
    place: name,
    ready: false,
    tasks: [...new Set([...before, ...tasks])],
    at: now,
  }

  await ensureIndexes()
  // Recorded first, so what a server that stopped halfway left behind is found and removed.
  await keptWork().insertOne(row)
  try {
    const written = await provider.write(objectKey(row), body, size)
    const back = await provider.read(objectKey(row))

    if (written.sha256 !== sha256 || back?.size !== size || (await digest(back.body)) !== sha256)
      throw new Error('The files kept are not the ones on the computer')
    const { matchedCount } = await keptWork().updateOne({ _id: row._id }, { $set: { ready: true } })

    if (!matchedCount) throw new Error('The files were deleted while they were being kept')
  } catch (error) {
    await drop([row]).catch(() => undefined)
    throw error
  }
  await drop(
    await keptWork()
      .find({
        workId,
        $or: [
          { ready: true, at: { $lt: now } },
          { ready: false, at: { $lt: new Date(now.getTime() - ABANDONED_MS) } },
        ],
      })
      .toArray(),
  )
}

/** Whether this very package is there, whole. */
export const isKept = async ({ workId, teamId, userId }: CloudWorkOwner, sha256: string) =>
  (await keptWork().countDocuments({ workId, teamId, userId, sha256, ready: true })) > 0

/** The work's files as last kept, for this person alone; none when it never had a computer end. */
export async function keptFiles({ workId, teamId, userId }: CloudWorkOwner) {
  const row = await keptWork().findOne(
    { workId, teamId, userId, ready: true },
    { sort: { at: -1 } },
  )

  if (!row) return null

  return {
    size: row.size,
    sha256: row.sha256,
    read: async () => {
      const found = await storeOf(row).read(objectKey(row))

      if (found?.size !== row.size) throw new Error('The files kept are gone')

      return found.body
    },
  }
}

/** Whether this very package can still be read back whole, which is asked before the only other copy
 * goes. Throws while the place does not answer. */
export async function readsBack(
  { workId, teamId, userId }: CloudWorkOwner,
  sha256: string,
): Promise<boolean> {
  const row = await keptWork().findOne({ workId, teamId, userId, sha256, ready: true })

  // One written elsewhere is not reached by the next computer either.
  if (!row || row.place !== store().name) return false
  const found = await storeOf(row).read(objectKey(row))

  return found?.size === row.size && (await digest(found.body)) === sha256
}

export async function addKeptTasks(owner: CloudWorkOwner, tasks: string[]): Promise<void> {
  const { workId, teamId, userId } = owner

  await keptWork().updateMany(
    { workId, teamId, userId },
    { $addToSet: { tasks: { $each: tasks } } },
  )
}

/** Whose files are kept, with the Tasks seen there. */
export const keptOwners = async (): Promise<(CloudWorkOwner & { tasks: string[] })[]> =>
  (
    await keptWork()
      .aggregate<{ _id: CloudWorkOwner; tasks: string[][] }>([
        {
          $group: {
            _id: { workId: '$workId', teamId: '$teamId', userId: '$userId' },
            tasks: { $push: '$tasks' },
          },
        },
      ])
      .toArray()
  ).map(({ _id, tasks }) => ({ ..._id, tasks: tasks.flat() }))

export async function dropKept(
  filter: CloudWorkOwner | { teamId: string } | { userId: string },
): Promise<void> {
  await drop(
    await keptWork()
      .find({ ...filter })
      .toArray(),
  )
}
