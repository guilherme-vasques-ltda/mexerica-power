import assert from 'node:assert/strict'
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'

import { CHAT_IMAGE_MODELS } from '../../../../shared/mexerica/chat-images.ts'

import { createChatImageService } from './service.ts'
import { createChatImageStore, imageConversation } from './store.ts'

import type { ChatImageProgressEvent } from '../../../../shared/mexerica/chat-image-advanced.ts'
import type { ChatImageDraft } from '../../../../shared/mexerica/chat-images.ts'
import type { DirectImageOffer } from './direct-offers.ts'
import type { ChatImageDiscovery, ChatImageDiscoveryInput } from './models.ts'
import type { TestContext } from 'node:test'

const [flare, sunburst] = CHAT_IMAGE_MODELS
const endpoint = 'https://api.openai.com/v1'
const fixtureKey = 'fixture-key-for-local-tests'
const providerId = 'a'.repeat(64)
const scope = { teamId: 'team-fixture', sessionId: 'conversation-a' }
const otherScope = { ...scope, sessionId: 'conversation-b' }
const draft = { providerId, model: flare, prompt: 'A drawing of a yellow kite' }

function pngFixture(width = 1024, height = 1024, pixel = 0) {
  const chunk = (kind: string, data: Buffer) => {
    const content = Buffer.concat([Buffer.from(kind), data])
    const length = Buffer.alloc(4)
    const checksum = Buffer.alloc(4)

    length.writeUInt32BE(data.length)
    checksum.writeUInt32BE(crc32(content))

    return Buffer.concat([length, content, checksum])
  }
  const header = Buffer.alloc(13)

  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  const pixels = Buffer.alloc((width + 1) * height)

  pixels[1] = pixel

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const png = pngFixture()
const picture = { b64_json: png.toString('base64') }

function fixture(t: TestContext, timeoutMs?: number) {
  const root = mkdtempSync(path.join(tmpdir(), 'chat-images-test-'))
  const signal = new AbortController()
  const owner = {
    api: 'https://fixture.invalid',
    userId: 'owner-a',
    epoch: 1,
    token: 'fixture-session',
    signal: signal.signal,
  }
  const state = {
    owner,
    permitted: true,
    reachable: true,
    enabled: true,
    key: fixtureKey as string | null,
    baseUrl: endpoint,
    savedModels: ['some-text-model'],
    listed: [flare, 'some-text-model'],
    direct: [] as DirectImageOffer[],
    cards: true,
    now: 10,
    readKeys: 0,
    listModels: (): ReturnType<ChatImageDiscovery> =>
      Promise.resolve({ status: 'ok', completeness: 'complete', models: state.listed }),
    respond: () => Promise.resolve(Response.json({ data: [picture] })),
  }
  const requests: { url: string; init?: RequestInit }[] = []
  const lookups: { input: ChatImageDiscoveryInput; signal: AbortSignal }[] = []
  const store = () =>
    createChatImageStore(root, {
      available: () => state.enabled,
      seal: (value) => Buffer.from(value),
      open: (bytes) => bytes.toString('utf8'),
    })
  const make = () =>
    createChatImageService({
      session: () => state.owner,
      authorize: () => {
        if (!state.reachable) return Promise.resolve('unreachable')

        return Promise.resolve(state.permitted ? 'allowed' : 'denied')
      },
      discover: (input, discoverySignal) => {
        lookups.push({ input, signal: discoverySignal })

        return state.listModels()
      },
      directOffers: () => Promise.resolve(state.direct),
      cards: () =>
        state.cards
          ? [
              {
                type: 'openai-chat',
                provider: {
                  id: providerId,
                  name: 'OpenAI',
                  host: 'fixture.invalid',
                  models: state.savedModels,
                },
                baseUrl: state.baseUrl,
                readKey: () => {
                  state.readKeys++

                  return Promise.resolve(state.key)
                },
              },
            ]
          : [],
      store: store(),
      now: () => state.now,
      send: (url, init) => {
        requests.push({ url: String(url), init })

        return state.respond()
      },
      timeoutMs,
    })
  const service = make()
  const prepare = (selection: ChatImageDraft = draft, location = scope) => {
    const result = service.prepare(1, location, selection)

    assert.equal(result.ok, true)

    return result.approvalId
  }

  t.after(() => rmSync(root, { recursive: true, force: true }))

  return { root, owner, signal, store, make, service, prepare, state, requests, lookups }
}

const mediaModel = 'grok-imagine-image-2.0'
const offer: DirectImageOffer = {
  providerId,
  name: 'Grok fixture',
  key: fixtureKey,
  access: { provider: 'grok', credential: 'grok-api-key', model: mediaModel, operation: 'create' },
  payer: { id: 'payer-a', label: 'API account A' },
  quote: { revision: 'price-1', usdMicros: 40_000 },
}

test('direct selection quotes from main and an approval sends once without switching accounts', async (t) => {
  const { service, state, requests } = fixture(t)
  const request = { ...draft, model: mediaModel }

  assert.deepEqual(await service.listDirect(scope), [])
  state.direct = [offer]
  assert.deepEqual(await service.listDirect(scope), [
    {
      providerId,
      provider: 'grok',
      name: offer.name,
      model: mediaModel,
      operation: 'create',
    },
  ])
  assert.deepEqual(service.prepare(1, scope, request), { ok: false, reason: 'invalid' })
  const prepared = await service.prepareDirect(1, scope, {
    ...request,
    payerLabel: 'Renderer supplied',
    usdMicros: 1,
    evidence: { unrestricted: true },
  })

  assert.equal(prepared.ok, true)
  assert.equal(prepared.quote.payerLabel, offer.payer.label)
  assert.equal(prepared.quote.usdMicros, offer.quote.usdMicros)
  assert.equal(requests.length, 0)

  const result = await service.run(1, prepared.approvalId)

  assert.equal(result.ok, true)
  assert.deepEqual(await service.read(scope, result.attachment.id), Uint8Array.from(png))
  assert.deepEqual(await service.run(1, prepared.approvalId), { ok: false, reason: 'expired' })
  assert.equal(requests.length, 1)
  assert.equal(requests[0]?.url, 'https://api.grok.com/v1/images/generations')
})

test('direct execution fails closed if access, payer, key or quote changes after confirmation', async (t) => {
  const { service, state, requests } = fixture(t)

  for (const next of [
    { ...offer, key: 'rotated-test-key' },
    { ...offer, access: { ...offer.access, credential: 'voice' } },
    { ...offer, payer: { id: 'payer-b', label: 'Other account' } },
    { ...offer, quote: { ...offer.quote, usdMicros: 41_000 } },
  ]) {
    state.direct = [offer]
    const prepared = await service.prepareDirect(1, scope, { ...draft, model: mediaModel })

    assert.equal(prepared.ok, true)
    state.direct = [next]

    assert.deepEqual(await service.run(1, prepared.approvalId), {
      ok: false,
      reason: 'unavailable',
    })
  }
  assert.equal(requests.length, 0)
})

test('direct edit requires the original in this conversation and does not retry an uncertain send', async (t) => {
  const { service, store, owner, state, requests } = fixture(t)
  const source = store().save(imageConversation(owner, scope), png)
  const edit = { ...draft, model: mediaModel, sourceId: source.id }

  state.direct = [{ ...offer, access: { ...offer.access, operation: 'edit' } }]
  assert.deepEqual(await service.prepareDirect(7, otherScope, edit), {
    ok: false,
    reason: 'invalid',
  })
  const prepared = await service.prepareDirect(7, scope, edit)

  assert.equal(prepared.ok, true)
  assert.equal(prepared.quote.operation, 'edit')
  state.respond = () => Promise.reject(new Error('test connection dropped during dispatch'))
  assert.deepEqual(await service.run(7, prepared.approvalId), { ok: false, reason: 'failed' })
  assert.deepEqual(await service.run(7, prepared.approvalId), { ok: false, reason: 'expired' })
  assert.equal(requests.length, 1)
  assert.equal(requests[0]?.url, 'https://api.grok.com/v1/images/edits')
  assert.deepEqual(await service.read(scope, source.id), Uint8Array.from(png))
  assert.equal(await service.remove(scope, source.id), true)
  assert.equal(await service.read(scope, source.id), null)
})

test('requires a single confirmation, generates one PNG, reopens it, edits only that file and deletes it', async (t) => {
  const { service, make, prepare, requests, lookups, state } = fixture(t)
  const approvalId = prepare()

  assert.equal(state.readKeys, 0)
  assert.equal(requests.length, 0)
  assert.equal(lookups.length, 0)
  assert.deepEqual(await service.run(2, approvalId), { ok: false, reason: 'expired' })
  const result = await service.run(1, approvalId)

  assert.equal(result.ok, true)
  assert.deepEqual(await service.run(1, approvalId), { ok: false, reason: 'expired' })
  assert.equal(requests.length, 1)
  const initial = requests[0]

  assert.ok(initial)
  assert.equal(initial.url, `${endpoint}/images/generations`)
  assert.equal(initial.init?.redirect, 'error')
  assert.equal(new Headers(initial.init?.headers).get('authorization'), `Bearer ${fixtureKey}`)
  assert.deepEqual(JSON.parse(String(initial.init?.body)), {
    model: flare,
    prompt: draft.prompt,
    n: 1,
    size: '1024x1024',
    quality: 'low',
    complexity: 'low',
    output_format: 'png',
  })

  const reopened = make()
  const { id } = result.attachment

  assert.deepEqual((await reopened.list(scope))?.attachments, [result.attachment])
  assert.deepEqual(await reopened.read(scope, id), Uint8Array.from(png))
  assert.equal(await reopened.read(otherScope, id), null)
  assert.deepEqual((await reopened.list(otherScope))?.attachments, [])
  state.listed.push(sunburst)
  const askEdit = { ...draft, model: sunburst, prompt: 'Make the kite mint', sourceId: id }

  assert.deepEqual(await service.run(1, prepare(askEdit, otherScope)), {
    ok: false,
    reason: 'invalid',
  })
  assert.equal(requests.length, 1)
  const edited = await service.run(1, prepare(askEdit))

  assert.ok(edited.ok)
  assert.equal(edited.comparisonSourceId, id)
  assert.ok(!(await reopened.list(scope))?.attachments.some((item) => 'comparisonSourceId' in item))
  assert.equal(requests[1]?.url, `${endpoint}/images/edits`)
  assert.deepEqual(JSON.parse(String(requests[1]?.init?.body)), {
    model: sunburst,
    prompt: askEdit.prompt,
    n: 1,
    size: '1024x1024',
    quality: 'low',
    complexity: 'low',
    output_format: 'png',
    images: [{ image_url: `data:image/png;base64,${picture.b64_json}` }],
  })
  assert.equal(await reopened.remove(scope, id), true)
  assert.equal(await make().read(scope, id), null)
  assert.equal((await reopened.list(scope))?.attachments.length, 1)
})

test('login, incompatible destinations, unavailable model, locked storage and permission refusal do not dispatch', async (t) => {
  const { service, prepare, state, requests, lookups } = fixture(t)

  state.cards = false
  assert.deepEqual(await service.list(scope), { providers: [], attachments: [] })
  assert.deepEqual(service.prepare(1, scope, draft), { ok: false, reason: 'unavailable' })
  state.cards = true
  state.baseUrl = 'https://compatible.invalid/v1'
  assert.deepEqual(await service.list(scope), { providers: [], attachments: [] })
  assert.deepEqual(service.prepare(1, scope, draft), { ok: false, reason: 'unavailable' })
  state.baseUrl = endpoint
  state.permitted = false
  assert.equal(await service.list(scope), null)
  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'unavailable' })
  assert.equal(state.readKeys, 0)
  assert.equal(lookups.length, 0)
  state.permitted = true
  state.enabled = false
  assert.equal(await service.list(scope), null)
  assert.deepEqual(service.prepare(1, scope, draft), { ok: false, reason: 'unavailable' })
  state.enabled = true
  state.key = null
  assert.deepEqual(await service.list(scope), { providers: [], attachments: [] })
  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'unavailable' })
  assert.equal(requests.length, 0)
})

test('discovers image models beyond the saved chat limit without reconnecting or generating', async (t) => {
  const { service, prepare, state, requests, lookups } = fixture(t)
  const chatModels = Array.from({ length: 95 }, (_, index) => `chat-model-${index + 1}`)

  chatModels[48] = sunburst
  chatModels[57] = flare
  state.savedModels = chatModels.slice(0, 50)
  state.listed = chatModels
  assert.equal(state.savedModels.includes(flare), false)
  const providers = (await service.list(scope))?.providers

  assert.deepEqual(
    providers?.map(({ id, name, models }) => ({ id, name, models })),
    [{ id: providerId, name: 'OpenAI', models: [flare, sunburst] }],
  )
  for (const model of [flare, sunburst])
    assert.deepEqual(
      providers?.[0].capabilities?.[model]?.map(({ operation, maxReferences }) => [
        operation,
        maxReferences,
      ]),
      [
        ['create', 0],
        ['edit', 16],
      ],
    )
  assert.equal(requests.length, 0)
  assert.deepEqual(lookups[0]?.input, {
    baseUrl: endpoint,
    apiKey: fixtureKey,
    protocol: 'openai-chat',
  })
  assert.equal((await service.run(1, prepare())).ok, true)
  assert.equal(requests.length, 1)
})

test('actual model permission is separate from the saved list and is checked before generating', async (t) => {
  const { service, prepare, state, requests } = fixture(t)

  state.savedModels = [flare, sunburst]
  state.listed = ['a-chat-model']
  assert.deepEqual(await service.list(scope), {
    providers: [],
    attachments: [],
    modelAccess: 'no_models',
  })
  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'model_unavailable' })
  state.listModels = () => Promise.resolve({ status: 'key', completeness: 'denied' })
  assert.equal((await service.list(scope))?.modelAccess, 'denied')
  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'model_unavailable' })
  state.listModels = () => Promise.reject(new Error('fixture discovery interruption'))
  assert.equal((await service.list(scope))?.modelAccess, 'check_failed')
  assert.equal(requests.length, 0)
})

test('an omitted model in partial or unknown discovery is not treated as an access denial', async (t) => {
  const { service, prepare, state, requests } = fixture(t)

  const incomplete: Awaited<ReturnType<ChatImageDiscovery>>[] = [
    { status: 'ok', completeness: 'partial', models: [sunburst] },
    { status: 'ok', completeness: 'unknown', models: [] },
    { status: 'ok', completeness: 'complete' },
  ]

  for (const result of incomplete) {
    state.listModels = () => Promise.resolve(result)
    assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'discovery_unknown' })
  }
  assert.equal((await service.list(scope))?.modelAccess, 'check_failed')
  assert.equal(requests.length, 0)
  state.listModels = () =>
    Promise.resolve({ status: 'ok', completeness: 'partial', models: [flare] })
  assert.deepEqual((await service.list(scope))?.providers[0]?.models, [flare])
  assert.equal((await service.run(1, prepare())).ok, true)
  assert.equal(requests.length, 1)
})

test('window cancellation aborts discovery and stopping confirmation never dispatches', async (t) => {
  const { service, prepare, state, requests, lookups } = fixture(t)

  state.listModels = () =>
    new Promise(() => {
      /* A provider catalog that does not return. */
    })
  const browsing = service.list(scope, 1)

  await new Promise((resolve) => setImmediate(resolve))
  service.cancel(1)
  assert.equal(await browsing, null)
  assert.equal(lookups[0]?.signal.aborted, true)
  const approval = prepare()
  const confirmed = service.run(1, approval)

  await new Promise((resolve) => setImmediate(resolve))
  service.cancel(1, approval)
  assert.deepEqual(await confirmed, { ok: false, reason: 'cancelled' })
  assert.equal(lookups[1]?.signal.aborted, true)
  assert.equal(requests.length, 0)
})

test('cancel, stale approval, credential removal and invalid scope cannot send a request', async (t) => {
  const { service, prepare, requests, state } = fixture(t)
  const approval = prepare()

  service.cancel(1, approval)
  assert.deepEqual(await service.run(1, approval), { ok: false, reason: 'expired' })
  const stale = prepare()

  state.now += 120_001
  assert.deepEqual(await service.run(1, stale), { ok: false, reason: 'expired' })
  const removed = prepare()

  state.cards = false
  assert.deepEqual(await service.run(1, removed), { ok: false, reason: 'unavailable' })
  assert.deepEqual(service.prepare(1, { ...scope, sessionId: '../other' }, draft), {
    ok: false,
    reason: 'invalid',
  })
  assert.equal(requests.length, 0)
})

test('refusal, usage limits and malformed responses are sanitized, are not retried and save nothing', async (t) => {
  const { service, prepare, requests, state } = fixture(t)
  const cases = [
    [
      Response.json(
        { error: { code: 'moderation_blocked', message: fixtureKey } },
        { status: 400 },
      ),
      'refused',
    ],
    [Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 }), 'quota'],
    [Response.json({ error: {} }, { status: 429 }), 'rate_limit'],
    [Response.json({ error: {} }, { status: 403 }), 'model_unavailable'],
    [Response.json({ data: [picture, picture] }), 'failed'],
    [Response.json({ data: [{ b64_json: 'not-a-png' }] }), 'failed'],
    [Response.redirect('https://different.invalid', 302), 'failed'],
  ] as const

  for (const [reply, reason] of cases) {
    state.respond = () => Promise.resolve(reply)
    assert.deepEqual(await service.run(1, prepare()), { ok: false, reason })
  }
  assert.equal(requests.length, cases.length)
  assert.deepEqual((await service.list(scope))?.attachments, [])
})

test('switching account after dispatch drops the response and cannot reveal the previous account images', async (t) => {
  const { service, prepare, requests, state, signal, root } = fixture(t)
  let reply!: (value: Response) => void

  state.respond = () =>
    new Promise((resolve) => {
      reply = resolve
    })
  const work = service.run(1, prepare())

  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requests.length, 1)
  signal.abort()
  state.owner = {
    ...state.owner,
    userId: 'owner-b',
    epoch: 2,
    signal: new AbortController().signal,
  }
  reply(Response.json({ data: [picture] }))
  assert.deepEqual(await work, { ok: false, reason: 'unavailable' })
  assert.equal(requests[0]?.init?.signal?.aborted, true)
  assert.deepEqual((await service.list(scope))?.attachments, [])
  assert.equal(readdirSync(root).flatMap((dir) => readdirSync(path.join(root, dir))).length, 0)
})

test('deleting a conversation removes only its files and aborts a request for it', async (t) => {
  const { service, prepare, requests, state, owner, store } = fixture(t)
  const keep = store().save(imageConversation(owner, otherScope), png)
  const result = await service.run(1, prepare())

  assert.equal(result.ok, true)
  state.respond = () =>
    new Promise(() => {
      /* A provider that does not finish. */
    })
  const pending = service.run(1, prepare())

  await new Promise((resolve) => setImmediate(resolve))
  service.clear(owner, scope)
  assert.deepEqual(await pending, { ok: false, reason: 'cancelled' })
  assert.equal(requests[1]?.init?.signal?.aborted, true)
  assert.deepEqual((await service.list(scope))?.attachments, [])
  assert.deepEqual((await service.list(otherScope))?.attachments, [keep])
})

test('the local attachment cap is applied before calling the provider', async (t) => {
  const { owner, service, prepare, store, requests } = fixture(t)
  const storage = store()

  for (let i = 0; i < 16; i++) storage.save(imageConversation(owner, scope), png)
  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'storage_limit' })
  assert.equal(requests.length, 0)
})

test('a permission change after dispatch prevents storing or returning the image', async (t) => {
  const { service, prepare, state, requests } = fixture(t)

  state.respond = () => {
    state.permitted = false

    return Promise.resolve(Response.json({ data: [picture] }))
  }

  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'unavailable' })
  assert.equal(requests.length, 1)
  state.permitted = true
  assert.deepEqual((await service.list(scope))?.attachments, [])
})

test('a temporary ownership check failure keeps the paid image sealed until access is confirmed', async (t) => {
  const { service, prepare, state, owner, store, requests } = fixture(t)

  state.respond = () => {
    state.reachable = false

    return Promise.resolve(Response.json({ data: [picture] }))
  }

  assert.deepEqual(await service.run(1, prepare()), { ok: false, reason: 'saved_pending_access' })
  assert.equal(requests.length, 1)
  const [saved] = store().list(imageConversation(owner, scope))

  assert.ok(saved)
  assert.equal(await service.list(scope), null)
  assert.equal(await service.read(scope, saved.id), null)
  assert.equal(await service.remove(scope, saved.id), false)
  state.reachable = true
  assert.deepEqual((await service.list(scope))?.attachments, [saved])
  assert.deepEqual(await service.read(scope, saved.id), Uint8Array.from(png))
})

test('renderer input cannot request a batch or bypass the explicit confirmation', async (t) => {
  const { service, requests } = fixture(t)
  const prepared = service.prepare(1, scope, { ...draft, n: 5, confirmed: true })

  assert.equal(prepared.ok, true)
  assert.equal(requests.length, 0)
  assert.equal((await service.run(1, prepared.approvalId)).ok, true)
  assert.equal(JSON.parse(String(requests[0]?.init?.body)).n, 1)
})

test('saved bytes remain tied to their original conversation and attachment ID', async (t) => {
  const { owner, root, service, store } = fixture(t)
  const original = imageConversation(owner, scope)
  const different = imageConversation(owner, otherScope)
  const db = store()
  const a = db.save(original, png)
  const b = db.save(original, png)

  db.reserve(different)
  copyFileSync(
    path.join(root, original, `${a.id}.sealed`),
    path.join(root, different, `${a.id}.sealed`),
  )
  copyFileSync(
    path.join(root, original, `${a.id}.sealed`),
    path.join(root, original, `${b.id}.sealed`),
  )
  assert.equal(await service.read(otherScope, a.id), null)
  assert.equal(await service.read(scope, b.id), null)
  assert.deepEqual(await service.read(scope, a.id), Uint8Array.from(png))
})

const square = { aspectRatio: '1:1', resolution: '1K', preview: false }

test('an advanced edit reports only the sole saved image actually used', async (t) => {
  const { owner, state, store, service, root } = fixture(t)
  const conversation = imageConversation(owner, scope)
  const first = store().save(conversation, pngFixture(64, 64, 15))
  const second = store().save(conversation, pngFixture(64, 64, 80))

  state.respond = async () => Response.json({ data: [picture] })
  const work = { ...draft, output: square }
  const prepared = await service.prepareAdvanced(1, scope, {
    ...work,
    references: [{ kind: 'gallery', id: second.id }],
  })

  assert.ok(prepared.ok)
  const result = await service.run(1, prepared.approvalId)

  assert.ok(result.ok)
  assert.equal(result.comparisonSourceId, second.id)
  assert.notEqual(result.comparisonSourceId, first.id)

  const file = path.join(root, 'reference.png')

  writeFileSync(file, pngFixture(64, 64, 128))
  const chosen = await service.pickReferences(1, scope, 1, async () => [file])

  assert.ok(chosen.ok)
  const fileEdit = await service.prepareAdvanced(1, scope, {
    ...work,
    references: [{ kind: 'file', id: chosen.files[0].id }],
  })

  assert.ok(fileEdit.ok)
  const fromFile = await service.run(1, fileEdit.approvalId)

  assert.ok(fromFile.ok)
  assert.equal(fromFile.comparisonSourceId, undefined)
})

test('advanced approval binds 16 mixed images in order, output dimensions and a single send', async (t) => {
  const { owner, root, state, store, service, requests } = fixture(t)
  const { id } = store().save(imageConversation(owner, scope), pngFixture(64, 64, 151))
  const paths = Array.from({ length: 15 }, (_, index) => {
    const file = path.join(root, `reference-${index}.png`)

    writeFileSync(file, pngFixture(64, 64, index))

    return file
  })
  const picked = await service.pickReferences(1, scope, 15, async () => paths)

  assert.ok(picked.ok)
  assert.equal(picked.files.length, 15)
  assert.deepEqual(Object.keys(picked.files[0]).sort(), ['id', 'name'])
  const [first, ...others] = picked.files.map(({ id }) => ({ kind: 'file', id }))
  const references = [first, { kind: 'gallery', id }, ...others]
  const output = { aspectRatio: '16:9', resolution: '4K', preview: false, quality: 'high' }
  const selection = { ...draft, references, output }

  assert.equal(await service.referencePreview(2, scope, first), null)
  assert.equal(await service.referencePreview(1, otherScope, first), null)
  assert.ok(await service.referencePreview(1, scope, first))
  assert.deepEqual(await service.prepareAdvanced(1, scope, { ...selection, sourceId: id }), {
    ok: false,
    reason: 'invalid',
  })
  assert.deepEqual(service.prepare(1, scope, selection), { ok: false, reason: 'invalid' })
  assert.deepEqual(
    await service.prepareAdvanced(1, scope, {
      ...selection,
      references: [...references, { kind: 'gallery', id }],
    }),
    { ok: false, reason: 'invalid' },
  )
  assert.deepEqual(
    await service.prepareAdvanced(1, scope, {
      ...selection,
      output: { ...output, aspectRatio: '1:1' },
    }),
    { ok: false, reason: 'invalid' },
  )
  const approval = await service.prepareAdvanced(1, scope, selection)

  assert.ok(approval.ok)
  assert.deepEqual(approval.quote, {
    ...output,
    width: 3840,
    height: 2160,
    operation: 'edit',
    referenceCount: 16,
    model: flare,
    providerId,
    contentFilter: 'less-restrictive',
  })
  assert.equal(requests.length, 0)
  const events: ChatImageProgressEvent[] = []
  const generated = pngFixture(3840, 2160)

  state.respond = async () => Response.json({ data: [{ b64_json: generated.toString('base64') }] })
  assert.deepEqual(await service.run(2, approval.approvalId, (event) => events.push(event)), {
    ok: false,
    reason: 'expired',
  })
  assert.equal(events.length, 0)
  const result = await service.run(1, approval.approvalId, (event) => events.push(event))

  assert.ok(result.ok)
  assert.equal(result.comparisonSourceId, undefined)
  assert.deepEqual(await service.read(scope, result.attachment.id), Uint8Array.from(generated))
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, `${endpoint}/images/edits`)
  assert.deepEqual(JSON.parse(String(requests[0].init?.body)), {
    model: flare,
    prompt: draft.prompt,
    n: 1,
    size: '3840x2160',
    quality: 'high',
    complexity: 'low',
    output_format: 'png',
    moderation: 'low',
    images: [0, 151, ...Array.from({ length: 14 }, (_, index) => index + 1)].map((pixel) => ({
      image_url: `data:image/png;base64,${pngFixture(64, 64, pixel).toString('base64')}`,
    })),
  })
  assert.deepEqual(
    events.map(({ stage }) => stage),
    ['preparing_references', 'uploading', 'generating', 'saving'],
  )
  assert.ok(
    events.every(
      ({ approvalId, percent, elapsedMs }) =>
        approvalId === approval.approvalId && percent === undefined && elapsedMs >= 0,
    ),
  )
  assert.deepEqual(await service.run(1, approval.approvalId), { ok: false, reason: 'expired' })
})

test('file selection rejects invalid type, symlinks and excess bytes without sending, then fails on changed bytes or account', async (t) => {
  const { root, state, service, requests } = fixture(t)
  const file = path.join(root, 'safe.png')
  const link = path.join(root, 'link.png')
  const bogus = path.join(root, 'plain.png')
  const large = path.join(root, 'large.png')

  writeFileSync(file, png)
  symlinkSync(file, link)
  writeFileSync(bogus, 'not an image')
  writeFileSync(large, '')
  truncateSync(large, 20 * 1024 * 1024 + 1)
  for (const rejected of [link, bogus, large])
    assert.deepEqual(await service.pickReferences(1, scope, 2, async () => [file, rejected]), {
      ok: false,
      reason: 'invalid',
    })
  const picked = await service.pickReferences(1, scope, 1, async () => [file])

  assert.ok(picked.ok)
  const selection = {
    ...draft,
    references: [{ kind: 'file', id: picked.files[0].id }],
    output: square,
  }
  const approval = await service.prepareAdvanced(1, scope, selection)

  assert.ok(approval.ok)
  writeFileSync(file, pngFixture(1024, 1024, 12))
  assert.deepEqual(await service.run(1, approval.approvalId), { ok: false, reason: 'invalid' })
  const create = await service.prepareAdvanced(1, scope, { ...selection, references: [] })

  assert.ok(create.ok)
  state.key = 'a-different-fixture-key'
  assert.deepEqual(await service.run(1, create.approvalId), { ok: false, reason: 'unavailable' })
  assert.deepEqual(requests, [])
})

test('cancelling preparation and the provider stream discards replies without saving or retrying', async (t) => {
  const { state, requests, service, owner, store } = fixture(t)
  let finishPicker!: (paths: readonly string[]) => void
  let showPicker!: () => void
  const opened = new Promise<void>((resolve) => {
    showPicker = resolve
  })
  const choosing = service.pickReferences(1, scope, 1, () => {
    showPicker()

    return new Promise((resolve) => {
      finishPicker = resolve
    })
  })

  await opened
  service.abandon(1, scope)
  assert.deepEqual(await choosing, { ok: false, reason: 'cancelled' })
  finishPicker([])
  const output = { ...square, preview: true }
  const first = await service.prepareAdvanced(1, scope, { ...draft, references: [], output })

  assert.ok(first.ok)
  const events: ChatImageProgressEvent[] = []
  let cancelReader!: () => void
  const cancelledReader = new Promise<void>((resolve) => {
    cancelReader = resolve
  })
  const partial = `event: image_generation.partial_image\r\ndata: ${JSON.stringify({
    type: 'image_generation.partial_image',
    b64_json: pngFixture(128, 128).toString('base64'),
  })}\r\n\r\n`

  state.respond = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder()

          controller.enqueue(encoder.encode(partial.slice(0, -1)))
          controller.enqueue(encoder.encode(partial.slice(-1)))
        },
        cancel() {
          cancelReader()
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  const result = await service.run(1, first.approvalId, (event) => {
    events.push(event)
    if (event.stage === 'rendering_preview') service.cancel(1, first.approvalId)
  })

  await cancelledReader
  assert.deepEqual(result, { ok: false, reason: 'cancelled' })
  assert.equal(requests[0].init?.signal?.aborted, true)
  const sent = JSON.parse(String(requests[0].init?.body))

  assert.equal(sent.partial_images, 1)
  assert.equal(sent.quality, 'low')
  assert.equal(sent.moderation, 'low')
  assert.deepEqual(
    events.map(({ stage }) => stage),
    ['preparing_references', 'uploading', 'generating', 'rendering_preview'],
  )
  assert.deepEqual(store().list(imageConversation(owner, scope)), [])
  assert.equal(requests.length, 1)
})

test('stream accepts validated 2K final output, rejects a wrong size or a leaked key, and never saves a preview', async (t) => {
  const { service, state, requests } = fixture(t)
  const output = { aspectRatio: '1:1', resolution: '2K', preview: true }
  const selection = { ...draft, output, references: [] }
  const frame = (type: string, bytes: Buffer) =>
    `data: ${JSON.stringify({ type, b64_json: bytes.toString('base64') })}\n\n`
  const headers = { 'content-type': 'text/event-stream; charset=utf-8' }
  const partial = frame('image_generation.partial_image', pngFixture(128, 128))

  state.respond = async () =>
    new Response(partial + frame('image_generation.completed', png), { headers })
  const invalid = await service.prepareAdvanced(1, scope, selection)

  assert.ok(invalid.ok)
  assert.deepEqual(await service.run(1, invalid.approvalId), { ok: false, reason: 'failed' })
  assert.deepEqual((await service.list(scope))?.attachments, [])
  const secret = await service.prepareAdvanced(1, scope, { ...selection, prompt: fixtureKey })

  assert.ok(secret.ok)
  assert.deepEqual(await service.run(1, secret.approvalId), { ok: false, reason: 'invalid' })
  assert.equal(requests.length, 1)
  const accepted = await service.prepareAdvanced(1, scope, selection)

  assert.ok(accepted.ok)
  state.respond = async () =>
    new Response(partial.repeat(2) + frame('image_generation.completed', pngFixture(2048, 2048)), {
      headers,
    })
  const events: string[] = []

  assert.ok((await service.run(1, accepted.approvalId, (event) => events.push(event.stage))).ok)
  assert.deepEqual(events, [
    'preparing_references',
    'uploading',
    'generating',
    'rendering_preview',
    'saving',
  ])
  assert.equal((await service.list(scope))?.attachments.length, 1)
})
