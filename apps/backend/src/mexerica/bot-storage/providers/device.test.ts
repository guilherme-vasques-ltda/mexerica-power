import { createHash } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { BotStorageError } from '../errors'
import { StorageSizeError } from '../provider'

import { DEVICE_PIECE_BYTES, DeviceStorageProvider } from './device'

import type { DevicePlace, DeviceStorageSocket } from './device'

type Runtime = (message: Record<string, unknown>, reply: (answer: object) => void) => void
const PLACE: DevicePlace = { teamId: 'team-1', userId: 'ana', deviceId: 'mac' }

/** A computer on the other end of the tunnel; `online: false` closes before it opens. */
function computer(runtime: Runtime, online = true) {
  const opened: DevicePlace[] = []
  const open = (place: DevicePlace): DeviceStorageSocket => {
    const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
    const emit = (type: string, data?: unknown) => {
      for (const listener of listeners.get(type) ?? []) listener({ data })
    }

    opened.push(place)

    return {
      addEventListener: (type, listener) =>
        listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      send: (data) =>
        runtime(JSON.parse(data) as Record<string, unknown>, (answer) =>
          emit('message', JSON.stringify(answer)),
        ),
      close: () => undefined,
      connect: () => queueMicrotask(() => emit(online ? 'open' : 'close')),
    }
  }

  return { open, opened }
}

/** Keeps what it is sent, and answers the way the Desktop does unless told otherwise. */
function disk(lie: { size?: number; sha256?: string } = {}) {
  const files = new Map<string, Buffer>()
  let writing: { key: string; parts: Buffer[] } | undefined
  const runtime: Runtime = (message, reply) => {
    if (message.op === 'write') writing = { key: String(message.key), parts: [] }
    if (message.op === 'piece') writing!.parts.push(Buffer.from(String(message.data), 'base64'))
    if (message.op === 'end') {
      const bytes = Buffer.concat(writing!.parts)

      files.set(writing!.key, bytes)
      reply({ ok: true, size: lie.size ?? bytes.length, sha256: lie.sha256 ?? 'whatever' })
    }
    if (message.op === 'read') {
      const bytes = files.get(String(message.key))

      if (!bytes) return reply({ error: 'missing' })
      reply({ size: lie.size ?? bytes.length })
      reply({ data: bytes.toString('base64') })
      reply({ end: true })
    }
    if (message.op === 'remove')
      reply(files.delete(String(message.key)) ? { ok: true } : { error: 'missing' })
  }

  return { files, runtime }
}

const body = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
const text = async (stream: ReadableStream<Uint8Array>) =>
  Buffer.from(await new Response(stream).arrayBuffer())
const unavailable = (error: unknown) =>
  error instanceof BotStorageError && error.status === 503 && error.code === 'storage_unavailable'

describe("a bot's files on its owner's computer", () => {
  test('writes and reads back through the tunnel, with the sha256 counted here', async () => {
    const { files, runtime } = disk()
    const { open, opened } = computer(runtime)
    const provider = new DeviceStorageProvider(PLACE, open, 10 * DEVICE_PIECE_BYTES, 200)
    const bytes = Buffer.alloc(DEVICE_PIECE_BYTES * 2 + 5, 7)

    const { sha256 } = await provider.write('k', body(bytes), bytes.length)

    expect(sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(files.get('k')?.equals(bytes)).toBe(true)
    const stored = await provider.read('k')

    expect(stored?.size).toBe(bytes.length)
    expect((await text(stored!.body)).equals(bytes)).toBe(true)
    await provider.remove('k')
    await provider.remove('k')
    expect(await provider.read('k')).toBeNull()
    // Only the computer the file was placed on, as its owner.
    expect(new Set(opened.map((place) => JSON.stringify(place)))).toEqual(
      new Set([JSON.stringify(PLACE)]),
    )
  })

  test('a computer that lies about the size is not believed', async () => {
    const provider = new DeviceStorageProvider(
      PLACE,
      computer(disk({ size: 2 }).runtime).open,
      1000,
      200,
    )

    expect(await provider.write('k', body(Buffer.from('abc')), 3).catch(unavailable)).toBe(true)

    const reading = disk({ size: 2 })

    reading.files.set('k', Buffer.from('abc'))
    const stored = await new DeviceStorageProvider(
      PLACE,
      computer(reading.runtime).open,
      1000,
      200,
    ).read('k')

    expect(await text(stored!.body).catch(unavailable)).toBe(true)
  })

  test('sizes are held to on both ways', async () => {
    const big = disk()
    const provider = new DeviceStorageProvider(PLACE, computer(big.runtime).open, 4, 200)

    await expect(provider.write('k', body(Buffer.from('abc')), 2)).rejects.toBeInstanceOf(
      StorageSizeError,
    )
    await expect(provider.write('k', body(Buffer.from('abc')), 4)).rejects.toBeInstanceOf(
      StorageSizeError,
    )
    await expect(provider.write('k', body(Buffer.from('abcdef')), 6)).rejects.toBeInstanceOf(
      StorageSizeError,
    )
    big.files.set('large', Buffer.from('abcdef'))
    expect(await provider.read('large').catch(unavailable)).toBe(true)
    expect(big.files.has('k')).toBe(false)
  })

  test('an offline computer is unavailable, not a missing file', async () => {
    const provider = new DeviceStorageProvider(
      PLACE,
      computer(disk().runtime, false).open,
      1000,
      200,
    )

    expect(await provider.read('k').catch(unavailable)).toBe(true)
    expect(await provider.remove('k').catch(unavailable)).toBe(true)
    expect(await provider.write('k', body(Buffer.from('a')), 1).catch(unavailable)).toBe(true)
  })

  test('a computer that stops answering is unavailable', async () => {
    const provider = new DeviceStorageProvider(PLACE, computer(() => undefined).open, 1000, 50)

    expect(await provider.read('k').catch(unavailable)).toBe(true)
  })
})
