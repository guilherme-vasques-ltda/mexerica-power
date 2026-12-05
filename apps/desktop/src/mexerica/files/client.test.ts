import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import {
  botDownloadLink,
  readStorageCapabilities,
  readStorageQuota,
  runBotStorage,
} from './client.ts'
import { formatSize, NO_STORAGE, usageMeter } from './contract.ts'

import type { StorageRequest } from './client.ts'
import type { AddressInfo } from 'node:net'

type Route = (method: string, url: URL, body: unknown) => { status: number; body?: unknown }

/** A real HTTP server on a free port, answering like the server would (or would not). */
async function fakeServer(route: Route) {
  const seen: string[] = []
  const server = createServer((req, res) => {
    let raw = ''

    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString()
    })
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://fake')

      seen.push(`${req.method} ${url.pathname}${url.search}`)
      const answer = route(req.method ?? 'GET', url, raw ? JSON.parse(raw) : undefined)

      res.writeHead(answer.status, { 'content-type': 'application/json' })
      res.end(answer.body === undefined ? '' : JSON.stringify(answer.body))
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const request: StorageRequest = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

    if (!res.ok) throw new Error(`status ${res.status}`)
    const text = await res.text()

    return text ? JSON.parse(text) : null
  }

  return { request, seen, close: () => new Promise((resolve) => server.close(resolve)) }
}

const FILE = {
  id: 'f1',
  folder: 'recebidos',
  name: 'nota.pdf',
  size: 2048,
  contentType: 'application/pdf',
  state: 'ready',
  origin: 'upload',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

test('an old server without the route shows nothing and never asks for files', async () => {
  const server = await fakeServer(() => ({ status: 404, body: { error: { code: 'not_found' } } }))

  try {
    const capabilities = await readStorageCapabilities(server.request)

    assert.deepEqual(capabilities, NO_STORAGE)
    assert.equal(await readStorageQuota(server.request, capabilities), null)
    assert.deepEqual(server.seen, ['GET /agent/mexerica-storage/capabilities'])
  } finally {
    await server.close()
  }
})

test('a server with the storage off answers {} and the app keeps everything hidden', async () => {
  const server = await fakeServer(() => ({ status: 200, body: {} }))

  try {
    assert.deepEqual(await readStorageCapabilities(server.request), NO_STORAGE)
  } finally {
    await server.close()
  }
})

test('a server that cannot be reached keeps everything hidden', async () => {
  const request: StorageRequest = () => Promise.reject(new Error('offline'))

  assert.deepEqual(await readStorageCapabilities(request), NO_STORAGE)
})

test('the quota is read only when announced; without it only the total shows', async () => {
  const server = await fakeServer((_method, url) =>
    url.pathname === '/agent/mexerica-storage/capabilities'
      ? { status: 200, body: { botStorage: true } }
      : { status: 200, body: { bytes: 1, limitBytes: 2, freeBytes: 1 } },
  )

  try {
    const capabilities = await readStorageCapabilities(server.request)

    assert.deepEqual(capabilities, { botStorage: true, shared: false, quota: false })
    assert.equal(await readStorageQuota(server.request, capabilities), null)
    assert.equal(server.seen.length, 1)
  } finally {
    await server.close()
  }
})

test('a server with the quota answers the bar: 38% used, 380 MB of 1 GB, 620 MB free', async () => {
  const server = await fakeServer((_method, url) =>
    url.pathname === '/agent/mexerica-storage/capabilities'
      ? { status: 200, body: { botStorage: true, botStorageShared: true, botStorageQuota: true } }
      : { status: 200, body: { bytes: 380e6, limitBytes: 1e9, freeBytes: 620e6 } },
  )

  try {
    const capabilities = await readStorageCapabilities(server.request)
    const quota = await readStorageQuota(server.request, capabilities)

    assert.deepEqual(quota, { bytes: 380e6, limitBytes: 1e9, freeBytes: 620e6 })
    assert.deepEqual(usageMeter(quota), { percent: 38, level: 'ok' })
    assert.equal(formatSize(380e6), '380 MB')
    assert.equal(formatSize(1e9), '1 GB')
    assert.equal(formatSize(1.5e9, 'pt-BR'), '1,5 GB')
    assert.deepEqual(usageMeter({ bytes: 950, limitBytes: 1000, freeBytes: 50 }), {
      percent: 95,
      level: 'near',
    })
    assert.deepEqual(usageMeter({ bytes: 1000, limitBytes: 1000, freeBytes: 0 }), {
      percent: 100,
      level: 'full',
    })
    assert.equal(usageMeter({ bytes: 5, limitBytes: null, freeBytes: null }), null)
  } finally {
    await server.close()
  }
})

test('lists, usage, deletions and every change go to the bot routes of the team', async () => {
  const server = await fakeServer((method, url, body) => {
    const path = url.pathname

    if (method === 'GET' && path.endsWith('/files'))
      return url.searchParams.get('trash') === 'true'
        ? { status: 200, body: { files: [], folders: [], canWrite: true } }
        : {
            status: 200,
            body: { files: [FILE, { id: 'broken' }], folders: ['relatorios'], canWrite: true },
          }
    if (method === 'GET' && path.endsWith('/usage'))
      return {
        status: 200,
        body: {
          bytes: 3072,
          folders: { recebidos: { bytes: 2048, files: 1 } },
          trash: { bytes: 1024, files: 1 },
        },
      }
    if (method === 'GET' && path.endsWith('/deletions'))
      return {
        status: 200,
        body: {
          deletions: [
            {
              id: 'd1',
              fileIds: ['f1'],
              bytes: 2048,
              reason: 'Old backup',
              createdAt: FILE.createdAt,
              expiresAt: FILE.createdAt,
            },
          ],
        },
      }
    if (method === 'PATCH') return { status: 200, body: { file: { ...FILE, ...(body as object) } } }

    return { status: 200, body: { ok: true } }
  })
  const run = (op: Parameters<typeof runBotStorage>[3]) =>
    runBotStorage(server.request, 'team1', 'bot1', op)

  try {
    const listing = await run({ kind: 'list', folder: 'recebidos' })

    assert.equal(listing.files.length, 1, 'a malformed file is dropped')
    assert.equal(listing.files[0].name, 'nota.pdf')
    assert.deepEqual(listing.folders, ['relatorios'])
    assert.equal((await run({ kind: 'usage' })).trash.bytes, 1024)
    assert.equal((await run({ kind: 'deletions' }))[0].reason, 'Old backup')
    await run({ kind: 'trashList' })
    await run({ kind: 'move', fileId: 'f1', name: 'novo.pdf' })
    await run({ kind: 'trash', fileId: 'f1' })
    await run({ kind: 'restore', fileId: 'f1' })
    await run({ kind: 'delete', fileId: 'f1' })
    await run({ kind: 'confirmDeletion', requestId: 'd1' })
    await run({ kind: 'dismissDeletion', requestId: 'd1' })
    const base = '/agent/bots/bot1/mexerica-storage'

    assert.deepEqual(server.seen, [
      `GET ${base}/files?folder=recebidos&teamId=team1`,
      `GET ${base}/usage?teamId=team1`,
      `GET ${base}/deletions?teamId=team1`,
      `GET ${base}/files?trash=true&teamId=team1`,
      `PATCH ${base}/files/f1?teamId=team1`,
      `POST ${base}/files/f1/trash?teamId=team1`,
      `POST ${base}/files/f1/restore?teamId=team1`,
      `DELETE ${base}/files/f1?teamId=team1`,
      `POST ${base}/deletions/d1/confirm?teamId=team1`,
      `POST ${base}/deletions/d1/dismiss?teamId=team1`,
    ])
  } finally {
    await server.close()
  }
})

test('an id that is not a plain id never becomes part of a path', async () => {
  const request: StorageRequest = () => Promise.resolve({})

  await assert.rejects(runBotStorage(request, 't', '../teams/x', { kind: 'usage' }))
  await assert.rejects(runBotStorage(request, 't', 'bot', { kind: 'trash', fileId: 'a/b' }))
})

test('a download only follows a web link from the answer', async () => {
  const answers = [{ url: 'https://files.example/o/abc' }, { url: 'file:///etc/passwd' }, {}]
  let next = 0
  const request: StorageRequest = () => Promise.resolve(answers[next++])

  assert.equal(await botDownloadLink(request, 't', 'bot', 'f1'), 'https://files.example/o/abc')
  await assert.rejects(botDownloadLink(request, 't', 'bot', 'f1'))
  await assert.rejects(botDownloadLink(request, 't', 'bot', 'f1'))
})
