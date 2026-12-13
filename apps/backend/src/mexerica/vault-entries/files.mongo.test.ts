// Typed Vault files against a real MongoDB (MEP-561). Runs when TEST_MONGODB_URI is set, with
// MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { addVaultDevice } from '@/lib/vault'
import { LocalDiskProvider } from '@/mexerica/bot-storage/providers/local'
import { VAULT_ENTRIES_TEAM_DATA } from '@/mexerica/team-data/vault-entries-data'

import {
  MAX_DROP_ATTEMPTS,
  MAX_FILES,
  MAX_SEALED_FILE_BYTES,
  PENDING_FILE_MS,
  files,
  getVaultFile,
  putVaultFile,
  setupVaultFileIndexes,
  sweepPendingFiles,
  fileStore,
  useFileStore,
} from './files'
import { deleteVaultEntry, putVaultEntry } from './store'

const KEY = Buffer.alloc(32, 1).toString('base64')
// The server's storage folder, as on a server without the operator's bucket.
const ROOT = mkdtempSync(join(tmpdir(), 'vault-files-'))
let place: { dir: string } | { bucket: string } = { dir: ROOT }

useFileStore(() => ({ place, provider: new LocalDiskProvider(ROOT) }))
const onDisk = (_user: string, id: string) =>
  join(ROOT, 'mexerica', 'v1', 'vault', 'files', id, 'sealed')
const bytes = (fill: number, size = 64) => new Uint8Array(size).fill(fill)
const fails = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return error as { status: number; code: string }
  }
  throw new Error('expected a rejection')
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('typed vault files on a real database', () => {
  beforeAll(async () => {
    await connectDb()
    await setupVaultFileIndexes()
  })
  afterAll(async () => {
    await closeDb()
  })

  async function vault() {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const write = (id: string, revision: number | null, listed: string[]) =>
      putVaultEntry(user, id, {
        summary: 's',
        body: 'b',
        keys: [{ deviceId: laptop.id, wrapped: 'w' }],
        revision,
        files: listed,
      })

    return { user, write }
  }
  const entryOf = async (id: string) => (await files().findOne({ _id: id }))?.entryId

  test('a file waits for its entry, which attaches it; a replaced file goes', async () => {
    const { user, write } = await vault()
    const entry = randomUUID()
    const first = randomUUID()
    const second = randomUUID()

    expect(await putVaultFile(user, first, bytes(1))).toEqual({ id: first, size: 64 })
    expect(await entryOf(first)).toBeNull()
    await write(entry, null, [first])
    expect(await entryOf(first)).toBe(entry)
    expect(await getVaultFile(user, first)).toEqual(bytes(1))
    await putVaultFile(user, second, bytes(2))
    await write(entry, 1, [second])
    expect(await files().findOne({ _id: first })).toBeNull()
    expect(await entryOf(second)).toBe(entry)
    // Deleting the entry takes its file.
    await deleteVaultEntry(user, entry, 2)
    expect(await files().findOne({ _id: second })).toBeNull()
  })

  test('the bytes go to the storage folder, never MongoDB, and leave with the file', async () => {
    const { user, write } = await vault()
    const entry = randomUUID()
    const id = randomUUID()

    await putVaultFile(user, id, bytes(9))
    expect(new Uint8Array(readFileSync(onDisk(user, id)))).toEqual(bytes(9))
    expect(new Set(Object.keys((await files().findOne({ _id: id }))!))).toEqual(
      new Set(['_id', 'createdAt', 'entryId', 'place', 'ready', 'size', 'userId']),
    )
    await write(entry, null, [id])
    await deleteVaultEntry(user, entry, 1)
    expect(existsSync(onDisk(user, id))).toBe(false)
  })

  test('a file kept in a bucket the server no longer uses is not read from another place', async () => {
    const { user } = await vault()
    const id = randomUUID()

    place = { bucket: 'old-bucket' }
    await putVaultFile(user, id, bytes(3))
    place = { dir: ROOT }
    expect(await fails(getVaultFile(user, id))).toMatchObject({ status: 503 })
    // Erasing it keeps the record for the sweep instead of failing the deletion.
    await VAULT_ENTRIES_TEAM_DATA.find((e) => e.collection === 'mexerica_vault_files')!
      .eraseAccount!(user)
    expect(await files().findOne({ _id: id })).toMatchObject({ entryId: null })
  })

  test('an entry may not list a file not uploaded, another entry’s, or another person’s', async () => {
    const { user, write } = await vault()
    const other = await vault()
    const taken = randomUUID()
    const theirs = randomUUID()

    await putVaultFile(user, taken, bytes(1))
    await write(randomUUID(), null, [taken])
    await putVaultFile(other.user, theirs, bytes(2))
    for (const listed of [[randomUUID()], [taken], [theirs]])
      expect(await fails(write(randomUUID(), null, listed))).toMatchObject({
        status: 409,
        code: 'vault_file_missing',
      })
    expect(await fails(getVaultFile(user, theirs))).toMatchObject({ status: 404 })
    expect(await entryOf(theirs)).toBeNull()
  })

  test('a failed entry write leaves the file waiting and the entry as it was', async () => {
    const { user, write } = await vault()
    const entry = randomUUID()
    const file = randomUUID()

    await putVaultFile(user, file, bytes(1))
    await write(entry, null, [file])
    const next = randomUUID()

    await putVaultFile(user, next, bytes(2))
    expect(await fails(write(entry, 7, [next]))).toMatchObject({ code: 'vault_entry_changed' })
    expect(await entryOf(file)).toBe(entry)
    expect(await entryOf(next)).toBeNull()
  })

  test('an id is taken once, and a file has a size limit', async () => {
    const { user } = await vault()
    const id = randomUUID()

    await putVaultFile(user, id, bytes(1))
    expect(await fails(putVaultFile(user, id, bytes(2)))).toMatchObject({
      code: 'vault_file_exists',
    })
    expect(await getVaultFile(user, id)).toEqual(bytes(1))
    expect(
      await fails(putVaultFile(user, randomUUID(), bytes(0, MAX_SEALED_FILE_BYTES + 1))),
    ).toMatchObject({ status: 413 })
    expect(await fails(putVaultFile(user, randomUUID(), new Uint8Array()))).toMatchObject({
      status: 413,
    })
  })

  test('a file no entry took within a day goes in the sweep; attached ones stay', async () => {
    const { user, write } = await vault()
    const stale = randomUUID()
    const kept = randomUUID()

    await putVaultFile(user, stale, bytes(1))
    await putVaultFile(user, kept, bytes(2))
    await write(randomUUID(), null, [kept])
    await sweepPendingFiles(new Date(Date.now() + PENDING_FILE_MS + 1000))
    expect(await files().findOne({ _id: stale })).toBeNull()
    expect(await files().findOne({ _id: kept })).not.toBeNull()
  })

  test('without durable storage of its own, the server keeps no document file', () => {
    expect(() => fileStore(null)).toThrow(
      expect.objectContaining({ status: 503, code: 'vault_files_unconfigured' }),
    )
  })

  test('a file in the Vault folder survives the server being made again', async () => {
    const { user } = await vault()
    const id = randomUUID()

    await putVaultFile(user, id, bytes(5))
    // A new process on the same volume: a new store over the same folder.
    useFileStore(() => ({ place: { dir: ROOT }, provider: new LocalDiskProvider(ROOT) }))
    expect(await getVaultFile(user, id)).toEqual(bytes(5))
    expect(fileStore({ dir: ROOT }).place).toEqual({ dir: ROOT })
  })

  test('in a bucket, a file is an opaque object under the Vault prefix', async () => {
    const { user } = await vault()
    const id = randomUUID()
    const written: { key: string; body: Uint8Array }[] = []

    useFileStore(() => ({
      place: { bucket: 'vault-bucket' },
      provider: {
        kind: 'managed',
        write: async (key, body) => {
          written.push({ key, body: new Uint8Array(await new Response(body).arrayBuffer()) })

          return { sha256: '' }
        },
        read: async () => null,
        remove: async () => {},
      },
    }))
    try {
      await putVaultFile(user, id, bytes(7))
    } finally {
      useFileStore(() => ({ place, provider: new LocalDiskProvider(ROOT) }))
    }
    expect(written).toEqual([{ key: `mexerica/v1/vault/files/${id}/sealed`, body: bytes(7) }])
    expect(await files().findOne({ _id: id })).toMatchObject({ place: { bucket: 'vault-bucket' } })
  })

  test('the bucket key names the file only, never its owner', async () => {
    const { user } = await vault()
    const id = randomUUID()

    await putVaultFile(user, id, bytes(4))
    expect(existsSync(onDisk(user, id))).toBe(true)
    expect(onDisk(user, id)).not.toContain(user)
  })

  test('removing bytes it cannot reach is tried a few times, then left with a warning', async () => {
    const { user } = await vault()
    const id = randomUUID()

    place = { bucket: 'old-bucket' }
    await putVaultFile(user, id, bytes(3))
    place = { dir: ROOT }
    for (let i = 0; i < 7; i++) await sweepPendingFiles(new Date(Date.now() + PENDING_FILE_MS * 2))
    expect(await files().findOne({ _id: id })).toMatchObject({ attempts: MAX_DROP_ATTEMPTS })
  })

  test('uploads at once never pass the file limit together', async () => {
    const { user } = await vault()

    await files().insertMany(
      Array.from({ length: MAX_FILES - 1 }, () => ({
        _id: randomUUID(),
        userId: user,
        size: 1,
        place: { dir: ROOT },
        ready: true,
        entryId: null,
        createdAt: new Date(),
      })),
    )
    await Promise.allSettled(
      Array.from({ length: 6 }, () => putVaultFile(user, randomUUID(), bytes(1))),
    )
    expect(await files().countDocuments({ userId: user })).toBe(MAX_FILES)
  })

  test('the sweep takes files an entry no longer lists, or whose entry is gone', async () => {
    const { user, write } = await vault()
    const entry = randomUUID()
    const kept = randomUUID()
    const stale = randomUUID()
    const orphan = randomUUID()

    for (const id of [kept, stale]) await putVaultFile(user, id, bytes(1))
    await write(entry, null, [kept, stale])
    await write(entry, 1, [kept])
    // As if dropping the replaced file had failed after the entry write.
    await files().insertOne({
      _id: stale,
      userId: user,
      size: 1,
      place: { dir: ROOT },
      ready: true,
      entryId: entry,
      createdAt: new Date(0),
    })
    await files().insertOne({
      _id: orphan,
      userId: user,
      size: 1,
      place: { dir: ROOT },
      ready: true,
      entryId: randomUUID(),
      createdAt: new Date(0),
    })
    await files().updateOne({ _id: kept }, { $set: { createdAt: new Date(0) } })
    await sweepPendingFiles()
    expect(await files().findOne({ _id: stale })).toBeNull()
    expect(await files().findOne({ _id: orphan })).toBeNull()
    expect(await files().findOne({ _id: kept })).not.toBeNull()
  })

  test('deleting the account erases its files and no one else’s', async () => {
    const mine = await vault()
    const other = await vault()

    await putVaultFile(mine.user, randomUUID(), bytes(1))
    await putVaultFile(other.user, randomUUID(), bytes(2))
    const entry = VAULT_ENTRIES_TEAM_DATA.find((e) => e.collection === 'mexerica_vault_files')!

    await entry.eraseAccount!(mine.user)
    expect(await files().countDocuments({ userId: mine.user })).toBe(0)
    expect(await files().countDocuments({ userId: other.user })).toBe(1)
  })
})
