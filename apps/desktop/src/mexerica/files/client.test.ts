import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import {
  botDownloadLink,
  botPageLink,
  fetchDownload,
  readStorageCapabilities,
  readStorageQuota,
  runBotStorage,
} from './client.ts'
import { formatSize, NO_STORAGE, parseDeletions, parseQuota, usageMeter } from './contract.ts'
import { downloadUrl } from '../../../shared/mexerica/download-url.ts'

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
  const answers = [
    { url: 'https://app.example/mexerica-storage/objects/abc' },
    { url: 'file:///etc/passwd' },
    {},
  ]
  let next = 0
  const request: StorageRequest = () => Promise.resolve(answers[next++])
  const server = 'https://app.example'

  assert.equal(
    await botDownloadLink(request, server, 't', 'bot', 'f1'),
    'https://app.example/mexerica-storage/objects/abc',
  )
  await assert.rejects(botDownloadLink(request, server, 't', 'bot', 'f1'))
  await assert.rejects(botDownloadLink(request, server, 't', 'bot', 'f1'))
})

test('a page opens only through the app server, by its plain id and version', async () => {
  const asked: string[] = []
  const request: StorageRequest = (method, path) => {
    asked.push(`${method} ${path}`)

    return Promise.resolve({ url: 'https://app.example/mexerica-storage/objects/abc' })
  }

  assert.equal(
    await botPageLink(request, 'https://app.example', 't', 'bot', 'painel', 2),
    'https://app.example/mexerica-storage/objects/abc',
  )
  assert.deepEqual(asked, [
    'GET /agent/bots/bot/mexerica-storage/prototypes/painel/versions/2/link?teamId=t',
  ])
  await botPageLink(request, 'https://app.example', 't', 'bot', 'painel', 2, 'exact-file')
  assert.equal(
    asked[1],
    'GET /agent/bots/bot/mexerica-storage/prototypes/painel/versions/2/link?teamId=t&fileId=exact-file',
  )
  await assert.rejects(botPageLink(request, 'https://other.example', 't', 'bot', 'painel', 2))
  await assert.rejects(botPageLink(request, 'https://app.example', 't', 'bot', '../x', 2))
})

test('the versions of a page keep only what can be read', async () => {
  const request: StorageRequest = () =>
    Promise.resolve({ versions: [{ version: 1, sha256: 'a', fileId: 'f' }, { version: 'x' }] })

  assert.deepEqual(
    await runBotStorage(request, 't', 'bot', { kind: 'pageVersions', artifactId: 'painel' }),
    [{ version: 1, sha256: 'a', fileId: 'f', canComment: false }],
  )
})

test('a page handed to another Bot names where it is now', async () => {
  const asked: unknown[] = []
  const answering =
    (answer: unknown): StorageRequest =>
    (...args) => {
      asked.push(args)

      return Promise.resolve(answer)
    }
  const op = { kind: 'handPage', artifactId: 'painel', botId: 'other' } as const

  assert.deepEqual(
    await runBotStorage(answering({ artifactId: 'painel-2', fileId: 'f1' }), 't', 'bot', op),
    { artifactId: 'painel-2', fileId: 'f1' },
  )
  assert.deepEqual(asked, [
    [
      'POST',
      '/agent/bots/bot/mexerica-storage/prototypes/painel/hand?teamId=t',
      { botId: 'other' },
    ],
  ])
  await assert.rejects(runBotStorage(answering({}), 't', 'bot', op))
})

test('a download comes only from the app server ticket route, never from another host', () => {
  const server = 'http://127.0.0.1:4000/api/'
  const link = (url: string) => downloadUrl({ url }, server)

  assert.equal(
    link('http://127.0.0.1:4000/api/mexerica-storage/objects/eyJv.c2ln_-'),
    'http://127.0.0.1:4000/api/mexerica-storage/objects/eyJv.c2ln_-',
  )
  for (const refused of [
    'https://bucket.example/space/f1?X-Amz-Signature=abc',
    'https://files.example/mexerica-storage/objects/abc',
    'http://127.0.0.1:4000/api/mexerica-storage/objects/abc#x',
    'http://127.0.0.1:4000/api/mexerica-storage/objects/',
    'http://127.0.0.1:4000/api/agent/bots',
    'http://127.0.0.1:4000/mexerica-storage/objects/abc',
    'http://127.0.0.1:4000/api/mexerica-storage/objects/abc?x=1',
    'http://127.0.0.1:4001/api/mexerica-storage/objects/abc',
    'http://bucket.example/space/f1',
    'https://127.0.0.1/f1',
    'https://10.1.2.3/f1',
    'https://172.20.0.1/f1',
    'https://192.168.0.9/f1',
    'https://169.254.169.254/latest/meta-data',
    'https://0x7f.1/f1',
    'https://[::1]/f1',
    'https://[fe80::1]/f1',
    'https://[fd00::1]/f1',
    'https://[::ffff:10.0.0.1]/f1',
    'https://localhost/f1',
    'https://printer.local/f1',
    'https://intranet/f1',
    'https://user:pass@bucket.example/f1',
  ])
    assert.equal(link(refused), null, refused)
})

test('a download never follows a redirect to another place', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/bytes') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      res.end('ok')
    } else {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' })
      res.end()
    }
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  try {
    assert.equal(await (await fetchDownload(`${base}/bytes`)).text(), 'ok')
    await assert.rejects(fetchDownload(`${base}/moved`))
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('a zero limit is a real limit with no space; null means no limit', () => {
  const zero = parseQuota({ bytes: 0, limitBytes: 0, freeBytes: 0 })

  assert.deepEqual(zero, { bytes: 0, limitBytes: 0, freeBytes: 0 })
  assert.deepEqual(usageMeter(zero), { percent: 100, level: 'full' })
  assert.deepEqual(parseQuota({ bytes: 10, limitBytes: 0 }), {
    bytes: 10,
    limitBytes: 0,
    freeBytes: 0,
  })
  assert.deepEqual(parseQuota({ bytes: 10, limitBytes: null, freeBytes: null }), {
    bytes: 10,
    limitBytes: null,
    freeBytes: null,
  })
  assert.equal(usageMeter(parseQuota({ bytes: 10, limitBytes: null })), null)
})

test('a request already confirmed keeps confirmed; the others come as not confirmed', () => {
  const base = { fileIds: ['f1'], bytes: 1, reason: '', createdAt: 'a', expiresAt: 'b' }
  const parsed = parseDeletions({
    deletions: [
      { ...base, id: 'd1', confirmed: true },
      { ...base, id: 'd2' },
      { ...base, id: 'd3', confirmed: 'yes' },
    ],
  })

  assert.deepEqual(
    parsed.map((request) => [request.id, request.confirmed]),
    [
      ['d1', true],
      ['d2', false],
      ['d3', false],
    ],
  )
})

test('a removal of WhatsApp media goes to the bot media route in turns of at most 200 ids', async () => {
  const seen: { method: string; path: string; body: unknown }[] = []
  const request: StorageRequest = (method, path, body) => {
    seen.push({ method, path, body })

    return Promise.resolve({ removed: ['a1'], failed: ['b2', 7], freedBytes: 2048 })
  }
  const answer = await runBotStorage(request, 't 1', 'bot', {
    kind: 'removeWhatsappMedia',
    fileIds: ['a1', 'b2'],
  })

  assert.deepEqual(answer, { removed: ['a1'], failed: ['b2'], freedBytes: 2048 })
  assert.deepEqual(seen, [
    {
      method: 'POST',
      path: '/agent/bots/bot/whatsapp/media/remove?teamId=t+1',
      body: { fileIds: ['a1', 'b2'] },
    },
  ])
  const many = Array.from({ length: 201 }, (_, i) => `f${String(i)}`)

  await assert.rejects(
    runBotStorage(request, 't', 'bot', { kind: 'removeWhatsappMedia', fileIds: [] }),
  )
  await assert.rejects(
    runBotStorage(request, 't', 'bot', { kind: 'removeWhatsappMedia', fileIds: many }),
  )
  await assert.rejects(
    runBotStorage(request, 't', 'bot', { kind: 'removeWhatsappMedia', fileIds: ['../x'] }),
  )
  assert.equal(seen.length, 1)
})

test('a WhatsApp file carries its message, contact and arrival; any other file does not', async () => {
  const request: StorageRequest = () =>
    Promise.resolve({
      files: [
        FILE,
        {
          ...FILE,
          id: 'w1',
          folder: 'whatsapp',
          origin: 'whatsapp',
          whatsapp: { messageId: 'm1', contactId: 'c1', at: '2026-12-02T10:00:00.000Z', extra: 1 },
        },
        { ...FILE, id: 'w2', origin: 'whatsapp', whatsapp: { messageId: 3 } },
      ],
    })
  const { files } = await runBotStorage(request, 't', 'bot', { kind: 'list', folder: 'whatsapp' })

  assert.equal(files[0]?.whatsapp, undefined)
  assert.deepEqual(files[1]?.whatsapp, {
    messageId: 'm1',
    contactId: 'c1',
    at: '2026-12-02T10:00:00.000Z',
  })
  assert.deepEqual(files[2]?.whatsapp, {})
})
