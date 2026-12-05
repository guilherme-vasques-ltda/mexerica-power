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

test('removing a file also removes the bytes a writer that died left on their way in', async () => {
  let entered = () => {}
  const writing = new Promise<void>((resolve) => {
    entered = resolve
  })
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('meio'))
      entered()
    },
  })
  const crashed = 'mexerica/v1/team/bot/space/caiu'

  void disk.write(crashed, body, 10).catch(() => {})
  await writing
  await Bun.sleep(20)
  expect(await readdir(join(root, 'mexerica/v1/team/bot/space'))).toContain('.caiu.partial')
  await disk.remove(crashed)
  expect(await readdir(join(root, 'mexerica/v1/team/bot/space'))).not.toContain('.caiu.partial')
})

test('a write stopped by its signal publishes nothing, even with every byte in hand', async () => {
  const stopped = 'mexerica/v1/team/bot/space/parado'
  const signal = AbortSignal.abort(new Error('lost'))

  await expect(disk.write(stopped, stream('cinco'), 5, signal)).rejects.toThrow()
  expect(await disk.read(stopped)).toBeNull()
  expect(await readdir(join(root, 'mexerica/v1/team/bot/space'))).not.toContain('.parado.partial')
})

test('refuses any key that is not made of ids', async () => {
  for (const bad of ['../x', 'mexerica/v1/a/b/c/../d', 'mexerica/v1/a/b/c', '/etc/passwd'])
    await expect(disk.write(bad, stream('x'), 1)).rejects.toThrow('invalid storage key')
})
