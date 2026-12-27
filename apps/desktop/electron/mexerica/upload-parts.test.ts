import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { DeliveryFailure } from './delivery-failure.ts'
import { uploadInParts } from './upload-parts.ts'

import type { PostTransfer, TransferSlot } from '../fileTransfer/types.ts'

const PART = 1000

/** A server and its store: which parts of the one file it holds, and what each request was. */
function fakeStore(size: number, contentType: string | null = null) {
  const held = new Map<number, Buffer>()
  const puts: number[] = []
  const state = { created: 0, gone: false, cut: (_: number) => false }
  const plan = Array.from({ length: Math.ceil(size / PART) }, (_, index) => ({
    number: index + 1,
    offset: index * PART,
    size: Math.min(PART, size - index * PART),
  }))
  const post = (async (_team: string, _session: string | undefined, suffix: string) => {
    if (suffix === '') {
      state.created += 1
      state.gone = false
      held.clear()

      return {
        groupId: `g${String(state.created)}`,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        files: [{ id: 'f1', relPath: 'video.bin' }],
      }
    }
    if (state.gone) throw new DeliveryFailure(404, 'transfer_not_found')
    if (suffix.endsWith('/parts'))
      return {
        contentType,
        parts: plan.map((part) =>
          held.has(part.number) ? part : { ...part, uploadUrl: `https://x.invalid/${part.number}` },
        ),
      }
    const ready = plan.every(({ number }) => held.has(number))

    return {
      groupId: 'g1',
      files: [{ id: 'f1', fileName: 'video.bin', size, status: ready ? 'ready' : 'failed' }],
    }
  }) as PostTransfer
  const send = (async (url: string, init: RequestInit) => {
    const number = Number(url.split('/').pop())

    puts.push(number)
    if (state.cut(number)) throw new TypeError('fetch failed')
    held.set(number, Buffer.from(await new Request('https://x.invalid', init).arrayBuffer()))

    return new Response(null, { status: 200 })
  }) as unknown as typeof fetch

  return { held, post, puts, send, state }
}

async function withFile(size: number, run: (path: string, bytes: Buffer) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'parts-'))
  const bytes = Buffer.from(Array.from({ length: size }, (_, index) => index % 251))
  const path = join(root, 'video.bin')

  try {
    writeFileSync(path, bytes)
    await run(path, bytes)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const entry = (path: string, size: number) => ({
  path,
  size,
  relPath: 'video.bin',
  fileName: 'video.bin',
  contentType: null,
})
const wait = () => Promise.resolve()

test('a file cut halfway goes on later with only the parts the server is missing', async () => {
  await withFile(4500, async (path, bytes) => {
    const store = fakeStore(4500)
    let slot: TransferSlot | undefined
    const options = {
      teamId: 't1',
      post: store.post,
      send: store.send,
      wait,
      save: (next: TransferSlot | undefined) => {
        slot = next
      },
    }

    store.state.cut = (number) => number > 2
    await assert.rejects(
      uploadInParts([entry(path, 4500)], options),
      (error: DeliveryFailure) => error.status === 0 && error.passing,
    )
    assert.deepEqual([...store.held.keys()].sort(), [1, 2])
    assert.equal(slot?.groupId, 'g1')

    store.puts.length = 0
    store.state.cut = () => false
    const percents: number[] = []
    const group = await uploadInParts([entry(path, 4500)], {
      ...options,
      slot,
      progress: (percent) => percents.push(percent),
    })

    assert.deepEqual(store.puts.sort(), [3, 4, 5])
    assert.equal(store.state.created, 1)
    assert.equal(group.files[0]?.status, 'ready')
    assert.ok(percents[0]! >= 44, 'progress starts from what the server already had')
    assert.equal(percents.at(-1), 100)
    assert.deepEqual(Buffer.concat([1, 2, 3, 4, 5].map((number) => store.held.get(number)!)), bytes)
  })
})

test('a part leaves Content-Length to the transport and keeps its content type', async () => {
  await withFile(900, async (path, bytes) => {
    const store = fakeStore(bytes.length, 'image/png')
    const send: typeof fetch = async (url, init) => {
      const headers = new Headers(init?.headers)

      if (headers.has('Content-Length')) throw new TypeError('net::ERR_INVALID_ARGUMENT')
      assert.equal(headers.get('Content-Type'), 'image/png')

      return store.send(url, init)
    }

    const group = await uploadInParts(
      [{ ...entry(path, bytes.length), contentType: 'image/png' }],
      {
        teamId: 't1',
        post: store.post,
        send,
        wait,
      },
    )

    assert.equal(group.files[0]?.status, 'ready')
    assert.deepEqual(store.held.get(1), bytes)
  })
})

test('a transfer the server no longer has starts over once', async () => {
  await withFile(1500, async (path) => {
    const store = fakeStore(1500)

    store.state.gone = true
    const group = await uploadInParts([entry(path, 1500)], {
      teamId: 't1',
      post: store.post,
      send: store.send,
      wait,
      slot: {
        groupId: 'old',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        files: [{ id: 'f0', relPath: 'video.bin' }],
      },
    })

    assert.equal(store.state.created, 1)
    assert.equal(group.files[0]?.status, 'ready')
  })
})

test('a file that shrank since it was picked is refused, not retried', async () => {
  await withFile(3000, async (path) => {
    const store = fakeStore(3000)

    truncateSync(path, 10)
    await assert.rejects(
      uploadInParts([entry(path, 3000)], {
        teamId: 't1',
        post: store.post,
        send: store.send,
        wait,
      }),
      (error: DeliveryFailure) => error.code === 'file_changed' && !error.passing,
    )
  })
})

test('a cancelled upload sends nothing more', async () => {
  await withFile(1500, async (path) => {
    const store = fakeStore(1500)

    await assert.rejects(
      uploadInParts([entry(path, 1500)], {
        teamId: 't1',
        post: store.post,
        send: store.send,
        signal: AbortSignal.abort(),
      }),
      { name: 'AbortError' },
    )
    assert.equal(store.state.created, 0)
    assert.deepEqual(store.puts, [])
  })
})
