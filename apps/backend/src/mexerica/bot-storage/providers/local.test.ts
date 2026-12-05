import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, expect, test } from 'bun:test'

import { StorageSizeError } from '../provider'

import { LocalDiskProvider } from './local'

const root = await mkdtemp(join(tmpdir(), 'bot-storage-'))
const disk = new LocalDiskProvider(root)
const key = 'mexerica/v1/team/bot/space/file'
const stream = (text: string) => new Blob([text]).stream()

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

test('stores, reads and removes the exact bytes under the root', async () => {
  const { sha256 } = await disk.write(key, stream('olá'), Buffer.byteLength('olá'))

  expect(sha256).toBe(new Bun.CryptoHasher('sha256').update('olá').digest('hex'))
  expect(await readFile(join(root, key), 'utf8')).toBe('olá')
  const stored = await disk.read(key)

  expect(stored?.size).toBe(4)
  expect(await new Response(stored?.body).text()).toBe('olá')
  await disk.remove(key)
  expect(await disk.read(key)).toBeNull()
  await disk.remove(key)
})

test('keeps nothing when the body is longer or shorter than declared', async () => {
  const other = 'mexerica/v1/team/bot/space/other'

  await expect(disk.write(other, stream('abcdef'), 3)).rejects.toBeInstanceOf(StorageSizeError)
  await expect(disk.write(other, stream('ab'), 3)).rejects.toBeInstanceOf(StorageSizeError)
  expect(await disk.read(other)).toBeNull()
  expect(await readdir(join(root, 'mexerica/v1/team/bot/space'))).toEqual([])
})

test('refuses any key that is not made of ids', async () => {
  for (const bad of ['../x', 'mexerica/v1/a/b/c/../d', 'mexerica/v1/a/b/c', '/etc/passwd'])
    await expect(disk.write(bad, stream('x'), 1)).rejects.toThrow('invalid storage key')
})
