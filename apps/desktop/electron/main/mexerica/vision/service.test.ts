import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { crc32 } from 'node:zlib'

import { MAX_VISION_BYTES, MAX_VISION_INSTRUCTION } from '../../../../src/mexerica/vision/types.ts'
import { writeInstances } from '../../local-runtime/agent-instances.ts'
import { saveCustomProvider } from '../../local-runtime/custom-provider.ts'

import { createVisionService } from './service.ts'

import type { VisionRequest } from '../../../../src/mexerica/vision/types.ts'
import type { KeyStore } from '../compatible-connection.ts'
import type { ImageConnection, ImageConnections } from '../image-connections.ts'
import type { TestContext } from 'node:test'

const key = 'fixture-vision-credential'
const own = {
  apiKey: key,
  type: 'openai-chat',
  name: 'Saved',
  models: ['alpha', 'beta'],
  baseUrl: 'https://saved.example.test:8443/v1',
}
const linked = {
  apiKey: 'fixture-card-credential',
  type: 'anthropic-messages',
  name: 'Card',
  models: ['other'],
  baseUrl: 'https://card.example.test/v1',
}
const ok = () => Response.json({ choices: [{ message: { content: 'Result' } }] })
const unavailable = { ok: false, reason: 'unavailable' }
const jpeg = Buffer.from(
  '/9j/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCLAGVxf//Z',
  'base64',
)
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR42mP8z8DAwMDAxMDAwMDAAAANHQEDaB7T3gAAAABJRU5ErkJggg==',
  'base64',
)
const webp = Buffer.from(
  'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=',
  'base64',
)
const progressiveJpeg = Buffer.from(
  '/9j/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wgARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAVAQEBAAAAAAAAAAAAAAAAAAAFBv/aAAwDAQACEAMQAAABigy4/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=',
  'base64',
)
const animatedWebp = Buffer.from(
  'UklGRoQAAABXRUJQVlA4WAoAAAASAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMDwAAAC8BQAAQBxD9j+IFIqL/AQBBTk1GKAAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMDwAAAC8BQAAQB9D/iHIHIqL/AQA=',
  'base64',
)
const metadata = Buffer.from('fictional-image-metadata')

function jpegSegment(marker: number, label = '') {
  const payload = Buffer.concat([Buffer.from(label), metadata])
  const header = Buffer.from([0xff, marker, 0, 0])

  header.writeUInt16BE(payload.length + 2, 2)

  return Buffer.concat([header, payload])
}

function pngChunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(payload.length + 12)

  chunk.writeUInt32BE(payload.length)
  chunk.write(type, 4)
  payload.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)

  return chunk
}

function webpChunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(8 + payload.length + (payload.length % 2))

  chunk.write(type)
  chunk.writeUInt32LE(payload.length, 4)
  payload.copy(chunk, 8)

  return chunk
}

function webpFile(...chunks: Buffer[]) {
  const file = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), ...chunks])

  file.writeUInt32LE(file.length - 8, 4)

  return file
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

async function fixture(t: TestContext, timeoutMs?: number) {
  const root = mkdtempSync(join(tmpdir(), 'vision-test-'))

  t.after(() => rmSync(root, { force: true, recursive: true }))
  const sessionAbort = new AbortController()
  const owner = {
    userId: 'owner',
    api: 'https://app.example.test',
    epoch: 1,
    signal: sessionAbort.signal,
  }
  const account = join(root, 'users', owner.userId)
  const instanceId = randomUUID()
  const cardDir = join(root, 'instances', instanceId, 'users', owner.userId)
  const links = join(account, 'mexerica-connect-ai.json')
  const store = new Map<string, string>()
  const keys: KeyStore = {
    get: async (id) => store.get(id) ?? null,
    set: async (id, value) => {
      store.set(id, value)
    },
    delete: async (id) => store.delete(id),
  }

  await saveCustomProvider(keys, account, 'opencode', own)
  await saveCustomProvider(keys, cardDir, 'opencode', linked)
  writeInstances(account, [{ provider: 'opencode', instanceId, label: 'Vision', state: 'ready' }])
  writeFileSync(links, JSON.stringify([{ instanceId, card: 'other', runtimeId: 'local-card' }]))
  const calls: { url: string; options: RequestInit }[] = []
  const stub = { respond: async (): Promise<Response> => ok() }
  const connections: ImageConnections = {}
  const service = createVisionService({
    root,
    keys,
    connections,
    timeoutMs,
    session: () => owner,
    send: async (url, options) => {
      assert.ok(options)
      calls.push({ url: String(url), options })

      return stub.respond()
    },
  })
  const providers = await service.providers()

  assert.equal(providers.length, 2)
  const input: VisionRequest = {
    requestId: randomUUID(),
    providerId: providers[0].id,
    model: 'beta',
    image: jpeg,
    mime: 'image/jpeg',
    instruction: 'Identify the shape.',
    confirmed: true,
  }

  return {
    service,
    connections,
    instanceId,
    providers,
    input,
    keys,
    account,
    owner,
    sessionAbort,
    stub,
    calls,
    links,
    store,
  }
}

function imageCard(): ImageConnection {
  return {
    name: 'Image analysis',
    type: 'openai-chat',
    baseUrl: 'https://image.example.test/v1',
    models: ['alpha', 'beta'],
    revision: randomUUID(),
    readKey: async () => 'fixture-image-credential',
  }
}

test('a direct Gemini vision card keeps the existing analysis flow', async (t) => {
  const { service, connections, input, calls } = await fixture(t)
  const card = {
    ...imageCard(),
    baseUrl: 'https://generativelanguage.googleapis.com./v1beta/openai',
  }

  connections.list = () => [card]
  const provider = (await service.providers()).find(({ name }) => name === card.name)

  assert.ok(provider)
  assert.deepEqual(await service.analyze(1, { ...input, providerId: provider.id }), {
    ok: true,
    text: 'Result',
  })
  assert.equal(calls.length, 1)
})

test('a direct vision card cannot pass a Claude sign-in to a compatible API', async (t) => {
  const { service, connections, input, calls } = await fixture(t)
  const card = imageCard()
  let credential = 'fixture-initial-api-key'

  card.readKey = async () => credential
  connections.list = () => [card]
  const provider = (await service.providers()).find(({ name }) => name === card.name)

  assert.ok(provider)
  credential = 'sk-ant-oat01-fixture-not-a-credential'
  assert.deepEqual(await service.analyze(1, { ...input, providerId: provider.id }), unavailable)
  assert.deepEqual(calls, [])
})

test('a direct card can analyze images without an OpenCode profile', async (t) => {
  const { service, account, connections, owner, input, calls } = await fixture(t)
  const card = imageCard()

  rmSync(account, { recursive: true })
  connections.list = (userId, api) => (userId === owner.userId && api === owner.api ? [card] : [])
  const providers = await service.providers()

  assert.equal(providers.length, 1)
  const { id } = providers[0]

  assert.deepEqual(providers, [
    { id, name: card.name, models: card.models, host: 'image.example.test' },
  ])
  const request = { ...input, providerId: id }

  assert.equal((await service.analyze(1, { ...request, confirmed: false })).ok, false)
  assert.deepEqual(await service.analyze(1, { ...request, model: 'unknown' }), unavailable)
  assert.equal(calls.length, 0)
  assert.deepEqual(await service.analyze(1, request), { ok: true, text: 'Result' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, `${card.baseUrl}/chat/completions`)
  assert.equal(JSON.parse(String(calls[0].options.body)).model, input.model)
  assert.equal(
    new Headers(calls[0].options.headers).get('authorization'),
    'Bearer fixture-image-credential',
  )
  connections.list = () => []
  assert.deepEqual(await service.providers(), [])
  assert.deepEqual(await service.analyze(1, request), unavailable)
  assert.equal(calls.length, 1)
})

test('a direct choice expires with its account, session, revision or display metadata', async (t) => {
  const { service, connections, owner, input, calls } = await fixture(t)
  const card = imageCard()

  connections.list = () => [card]
  const selected = (await service.providers()).find(({ name }) => name === card.name)

  assert.ok(selected)
  const request = { ...input, providerId: selected.id }
  const currentOwner = { ...owner }

  for (const change of [{ userId: 'other' }, { api: 'https://api.example.test' }, { epoch: 2 }]) {
    Object.assign(owner, change)
    assert.deepEqual(await service.analyze(1, request), unavailable)
    Object.assign(owner, currentOwner)
  }
  const changes: Partial<ImageConnection>[] = [
    { revision: randomUUID() },
    { sourceInstanceId: randomUUID() },
    { baseUrl: 'https://image.example.test/other' },
    { models: ['beta'] },
    { type: 'anthropic-messages' },
    { name: 'Replacement' },
  ]

  for (const change of changes) {
    connections.list = () => [{ ...card, ...change }]
    assert.deepEqual(await service.analyze(1, request), unavailable)
  }
  assert.equal(calls.length, 0)
})

test('the same paired card is shown once while distinct connections remain selectable', async (t) => {
  const { service, connections, providers, instanceId, input, calls } = await fixture(t)
  const card: ImageConnection = {
    ...imageCard(),
    sourceInstanceId: instanceId,
    type: 'anthropic-messages',
    baseUrl: linked.baseUrl,
    models: linked.models,
  }

  connections.list = () => [card]
  const paired = await service.providers()

  assert.equal(paired.length, 2)
  const direct = paired.find((item) => item.name === card.name)

  assert.ok(direct)
  assert.ok(paired.some((item) => item.id === providers[0].id))
  const changes: Partial<ImageConnection>[] = [
    { sourceInstanceId: randomUUID() },
    { baseUrl: 'https://card.example.test/another' },
    { type: 'openai-chat' },
    { models: ['other', 'another'] },
  ]

  for (const change of changes) {
    connections.list = () => [{ ...card, ...change }]
    assert.equal((await service.providers()).length, 3)
  }
  connections.list = () => []
  assert.deepEqual(await service.providers(), providers)
  assert.deepEqual(
    await service.analyze(1, { ...input, providerId: direct.id, model: 'other' }),
    unavailable,
  )
  assert.equal(calls.length, 0)
})

test('changing a direct card interrupts its pending request and discards late answers', async (t) => {
  const { service, connections, input, calls, stub } = await fixture(t)
  const card = imageCard()
  const saved = await card.readKey()
  let credential = saved

  card.readKey = async () => credential
  connections.list = () => [card]
  const selected = (await service.providers()).find(({ name }) => name === card.name)

  assert.ok(selected)
  const request = { ...input, providerId: selected.id }

  stub.respond = async () => {
    credential = null

    return ok()
  }
  assert.deepEqual(await service.analyze(1, request), unavailable)
  credential = saved
  const started = deferred()

  stub.respond = () => {
    started.resolve()

    return new Promise(() => {
      /* Wait for cancellation. */
    })
  }
  const pending = service.analyze(1, { ...request, requestId: randomUUID() })

  await started.promise
  const revision = randomUUID()

  connections.list = () => [{ ...card, revision }]
  assert.ok(connections.changed)
  connections.changed()
  assert.deepEqual(await pending, { ok: false, reason: 'cancelled' })
  assert.ok(calls.at(-1)?.options.signal?.aborted)
})

test('lists local compatible connections without sending a request or revealing credentials', async (t) => {
  const { providers, service, links, store, calls } = await fixture(t)
  const [direct, card] = providers

  assert.match(direct.id, /^[a-f0-9]{64}$/u)
  assert.deepEqual(direct, {
    id: direct.id,
    name: own.name,
    host: 'saved.example.test:8443',
    models: own.models,
  })
  assert.deepEqual(card, {
    id: card.id,
    name: linked.name,
    host: 'card.example.test',
    models: linked.models,
  })
  writeFileSync(links, '[]')
  assert.deepEqual(await service.providers(), [direct])
  store.clear()
  assert.deepEqual(await service.providers(), [])
  assert.equal(calls.length, 0)
})

test('sends only the selected model, local image and question to the saved endpoint', async (t) => {
  const { service, input, calls } = await fixture(t)
  const supplied = {
    ...input,
    baseUrl: 'https://ignored.example.test',
    path: 'ignored',
    tools: ['ignored'],
  }

  assert.deepEqual(await service.analyze(1, supplied), { ok: true, text: 'Result' })
  assert.equal(calls.length, 1)
  const [{ url, options }] = calls

  assert.equal(url, `${own.baseUrl}/chat/completions`)
  assert.equal(options.redirect, 'error')
  assert.equal(options.method, 'POST')
  assert.equal(new Headers(options.headers).get('authorization'), `Bearer ${key}`)
  assert.deepEqual(JSON.parse(options.body as string), {
    model: 'beta',
    max_tokens: 1024,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` },
          },
          { type: 'text', text: input.instruction },
        ],
      },
    ],
  })
})

test('a direct OpenAI request uses the completion limit once, including on refusal', async (t) => {
  const { keys, account, service, calls, input, stub } = await fixture(t)

  await saveCustomProvider(keys, account, 'opencode', {
    ...own,
    baseUrl: 'https://api.openai.com/v1',
  })
  const [direct] = await service.providers()

  stub.respond = async () => Response.json({ error: {} }, { status: 400 })
  assert.equal((await service.analyze(1, { ...input, providerId: direct.id })).ok, false)
  assert.equal(calls.length, 1)
  const body = JSON.parse(String(calls[0].options.body))

  assert.equal(body.max_completion_tokens, 1024)
  assert.equal(Object.hasOwn(body, 'max_tokens'), false)
})

test('an explicit card uses its own Messages API and only text blocks are returned', async (t) => {
  const { service, input, calls, providers, stub } = await fixture(t)

  stub.respond = async () =>
    Response.json({
      content: [
        { type: 'thinking', text: 'omit' },
        { type: 'text', text: 'circle' },
      ],
    })
  const request = { ...input, providerId: providers[1].id, model: 'other' }

  assert.deepEqual(await service.analyze(1, request), { ok: true, text: 'circle' })
  const [{ url, options }] = calls

  assert.equal(url, `${linked.baseUrl}/messages`)
  assert.equal(new Headers(options.headers).get('x-api-key'), linked.apiKey)
  assert.deepEqual(JSON.parse(options.body as string), {
    model: 'other',
    max_tokens: 1024,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') },
          },
          { type: 'text', text: input.instruction },
        ],
      },
    ],
  })
  stub.respond = async () =>
    Response.json({
      content: [
        { type: 'text', text: linked.apiKey.slice(0, 4) },
        { type: 'text', text: linked.apiKey.slice(4) },
      ],
    })
  assert.deepEqual(await service.analyze(1, { ...request, requestId: randomUUID() }), {
    ok: false,
    reason: 'failed',
  })
})

test('rejects missing consent, unapproved models, wrong image types and excessive sizes before sending', async (t) => {
  const { service, input, calls } = await fixture(t)

  for (const change of [
    { confirmed: false },
    { model: 'other' },
    { image: 'https://example.test/x' },
    { mime: 'image/png' },
    { mime: 'image/gif' },
    { image: new Uint8Array(MAX_VISION_BYTES + 1) },
    { instruction: ' ' },
    { instruction: 'x'.repeat(MAX_VISION_INSTRUCTION + 1) },
  ])
    assert.equal((await service.analyze(1, { ...input, ...change })).ok, false)
  assert.equal(calls.length, 0)
})

test('saved choices expire with the credential, endpoint, user, or card link', async (t) => {
  const { account, keys, service, owner, input, calls, links, providers } = await fixture(t)

  owner.userId = 'other'
  assert.deepEqual(await service.analyze(1, input), unavailable)
  owner.userId = 'owner'
  await saveCustomProvider(keys, account, 'opencode', { ...own, apiKey: 'fixture-replacement' })
  assert.deepEqual(await service.analyze(1, input), unavailable)
  const replacement = (await service.providers())[0]

  await saveCustomProvider(keys, account, 'opencode', {
    ...own,
    baseUrl: 'https://other.example.test/v1',
  })
  assert.deepEqual(await service.analyze(1, { ...input, providerId: replacement.id }), unavailable)
  writeFileSync(links, '[]')
  assert.deepEqual(
    await service.analyze(1, { ...input, providerId: providers[1].id, model: 'other' }),
    unavailable,
  )
  const [before] = await service.providers()

  owner.epoch++
  assert.deepEqual(await service.analyze(1, { ...input, providerId: before.id }), unavailable)
  assert.equal(calls.length, 0)
})

test('a late credential cannot authorize a removed connection or a cancelled request', async (t) => {
  const { service, keys, input, calls, links, providers } = await fixture(t)
  const original = keys.get
  const started = deferred()
  const proceed = deferred()

  keys.get = async (account) => {
    started.resolve()
    await proceed.promise

    return original(account)
  }
  const pending = service.analyze(1, { ...input, providerId: providers[1].id, model: 'other' })

  await started.promise
  writeFileSync(links, '[]')
  const cancelled = service.analyze(2, input)

  service.cancel(2, input.requestId)
  assert.deepEqual(await cancelled, { ok: false, reason: 'cancelled' })
  proceed.resolve()
  assert.deepEqual(await pending, unavailable)
  assert.equal(calls.length, 0)
})

test('provider failures and echoed credentials give no sensitive detail or fallback', async (t) => {
  const { service, stub, input, calls } = await fixture(t)
  const failures = [
    () => new Response(key, { status: 401 }),
    () => Response.redirect('https://other.example.test', 302),
    () =>
      Response.json({ choices: [{ message: { content: Buffer.from(key).toString('base64') } }] }),
    () => Response.json({ choices: [{ message: { content: 'x'.repeat(300_000) } }] }),
    () => {
      throw new Error(key)
    },
  ]

  for (const response of failures) {
    stub.respond = async () => response()
    assert.deepEqual(await service.analyze(1, { ...input, requestId: randomUUID() }), {
      ok: false,
      reason: 'failed',
    })
  }
  assert.equal(calls.length, failures.length)
  assert.ok(calls.every(({ url }) => url === `${own.baseUrl}/chat/completions`))
})

test('cancellation is scoped to the window and request, then the window can analyze again', async (t) => {
  const { service, stub, input, calls } = await fixture(t)
  const started = deferred()

  stub.respond = () => {
    started.resolve()

    return new Promise(() => {
      /* Wait for cancellation. */
    })
  }
  const pending = service.analyze(1, input)

  await started.promise
  service.cancel(2, input.requestId)
  service.cancel(1, randomUUID())
  assert.deepEqual(await service.analyze(1, input), { ok: false, reason: 'busy' })
  service.cancel(1, input.requestId)
  assert.deepEqual(await pending, { ok: false, reason: 'cancelled' })
  assert.ok(calls[0].options.signal?.aborted)
  stub.respond = async () => ok()
  assert.equal((await service.analyze(1, { ...input, requestId: randomUUID() })).ok, true)
})

test('revocation and account switches discard a late answer', async (t) => {
  const { service, input, keys, account, stub, sessionAbort } = await fixture(t)

  stub.respond = async () => {
    await saveCustomProvider(keys, account, 'opencode', null)

    return ok()
  }
  assert.deepEqual(await service.analyze(1, input), unavailable)
  await saveCustomProvider(keys, account, 'opencode', own)
  const [restored] = await service.providers()

  stub.respond = async () => {
    sessionAbort.abort()

    return ok()
  }
  assert.deepEqual(await service.analyze(1, { ...input, providerId: restored.id }), unavailable)
})

test('a silent provider has a deadline', async (t) => {
  const { service, input, stub } = await fixture(t, 100)

  stub.respond = async () => {
    await delay(200)

    return ok()
  }
  assert.deepEqual(await service.analyze(1, input), { ok: false, reason: 'timeout' })
})

for (const protocol of ['openai-chat', 'anthropic-messages'] as const) {
  test(`${protocol} sends only image data and not container metadata`, async (t) => {
    const { service, calls, input, providers, stub } = await fixture(t)
    const anthropic = protocol === 'anthropic-messages'
    const selection = anthropic ? { providerId: providers[1].id, model: 'other' } : {}
    const canvas = Buffer.from([0, 0, 0, 0, 1, 0, 0, 1, 0, 0])
    const extended = Buffer.from(canvas)

    extended[0] = 0x2c
    stub.respond = async () =>
      anthropic ? Response.json({ content: [{ type: 'text', text: 'Result' }] }) : ok()

    for (const [mime, image, clean] of [
      [
        'image/jpeg',
        Buffer.concat([
          jpeg.subarray(0, 2),
          jpegSegment(0xe1, 'Exif\0\0'),
          jpegSegment(0xe1, 'http://ns.adobe.com/xap/1.0/\0'),
          jpegSegment(0xed, 'Photoshop 3.0\0'),
          jpegSegment(0xfe),
          jpeg.subarray(2),
          metadata,
        ]),
        jpeg,
      ],
      [
        'image/png',
        Buffer.concat([
          png.subarray(0, 33),
          pngChunk('eXIf', metadata),
          pngChunk('tEXt', Buffer.concat([Buffer.from('Description\0'), metadata])),
          pngChunk('iTXt', metadata),
          pngChunk('zTXt', metadata),
          pngChunk('vpAg', metadata),
          png.subarray(33),
          metadata,
        ]),
        png,
      ],
      [
        'image/webp',
        webpFile(
          webpChunk('VP8X', extended),
          webpChunk('ICCP', metadata),
          webp.subarray(12),
          webpChunk('EXIF', metadata),
          webpChunk('XMP ', metadata),
          webpChunk('FAKE', metadata),
        ),
        webpFile(webpChunk('VP8X', canvas), webp.subarray(12)),
      ],
    ] as const) {
      assert.deepEqual(
        await service.analyze(1, {
          ...input,
          ...selection,
          requestId: randomUUID(),
          image,
          mime,
        }),
        { ok: true, text: 'Result' },
      )

      const { messages } = JSON.parse(String(calls.at(-1)?.options.body))
      const picture = messages[0].content[0]
      const data = clean.toString('base64')

      assert.deepEqual(
        picture,
        anthropic
          ? { type: 'image', source: { type: 'base64', media_type: mime, data } }
          : { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } },
      )
    }
    assert.equal(calls.length, 3)
  })
}

test('truncated or inconsistent image containers never reach a provider', async (t) => {
  const { service, calls, input } = await fixture(t)
  const corruptPng = Buffer.from(png)

  corruptPng[43] ^= 1
  for (const [mime, image] of [
    ['image/jpeg', jpeg.subarray(0, -1)],
    ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])],
    ['image/png', png.subarray(0, -1)],
    ['image/png', corruptPng],
    ['image/webp', webp.subarray(0, -1)],
    ['image/webp', webpFile(Buffer.from('VP8 \xff\xff\xff\xff', 'latin1'))],
  ]) {
    assert.deepEqual(await service.analyze(1, { ...input, image, mime }), {
      ok: false,
      reason: 'invalid',
    })
  }
  assert.equal(calls.length, 0)
})

test('preserves progressive JPEG scans and animated WebP frames', async (t) => {
  const { service, calls, input } = await fixture(t)
  const nextTable = progressiveJpeg.indexOf(
    Buffer.from([0xff, 0xc4]),
    progressiveJpeg.indexOf(Buffer.from([0xff, 0xda])),
  )
  const webpWithMetadata = webpFile(animatedWebp.subarray(12), webpChunk('XMP ', metadata))

  assert.ok(nextTable > 0)
  webpWithMetadata[20] |= 0x04
  for (const [mime, image, clean] of [
    [
      'image/jpeg',
      Buffer.concat([
        progressiveJpeg.subarray(0, nextTable),
        jpegSegment(0xfe),
        progressiveJpeg.subarray(nextTable),
      ]),
      progressiveJpeg,
    ],
    ['image/webp', webpWithMetadata, animatedWebp],
  ] as const) {
    assert.deepEqual(await service.analyze(1, { ...input, image, mime }), {
      ok: true,
      text: 'Result',
    })
    const { messages } = JSON.parse(String(calls.at(-1)?.options.body))

    assert.equal(
      messages[0].content[0].image_url.url,
      `data:${mime};base64,${clean.toString('base64')}`,
    )
  }
})

test('enforces the input size limit before removing metadata', async (t) => {
  const { service, calls, input } = await fixture(t)
  const text = pngChunk('tEXt', Buffer.alloc(MAX_VISION_BYTES - png.length - 12, 0x61))
  const image = Buffer.concat([png.subarray(0, 33), text, png.subarray(33)])
  const request = { ...input, mime: 'image/png', image }

  assert.equal(image.length, MAX_VISION_BYTES)
  assert.deepEqual(await service.analyze(1, request), { ok: true, text: 'Result' })
  assert.deepEqual(
    await service.analyze(1, { ...request, image: Buffer.concat([image, metadata]) }),
    {
      ok: false,
      reason: 'invalid',
    },
  )
  assert.equal(calls.length, 1)
})

test('an active analysis stops when a saved card is unlinked or the runtime shuts down', async (t) => {
  const { service, calls, input, providers, stub, links } = await fixture(t)

  for (const closing of [false, true]) {
    const started = deferred()

    stub.respond = () => {
      started.resolve()

      return new Promise(() => {
        /* Wait for cancellation. */
      })
    }
    const request = closing ? input : { ...input, providerId: providers[1].id, model: 'other' }
    const pending = service.analyze(1, request)

    await started.promise
    if (closing) service.close()
    else {
      writeFileSync(links, '[]')
      service.refresh()
    }
    assert.deepEqual(await pending, { ok: false, reason: 'cancelled' })
    assert.ok(calls.at(-1)?.options.signal?.aborted)
  }
})
