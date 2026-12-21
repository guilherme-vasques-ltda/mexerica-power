import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'

import { CHAT_IMAGE_MODELS } from '../../../../shared/mexerica/chat-images.ts'

import { createChatImageService } from './service.ts'
import { createChatImageStore, imageConversation } from './store.ts'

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

function pngFixture() {
  const chunk = (kind: string, data: Buffer) => {
    const content = Buffer.concat([Buffer.from(kind), data])
    const length = Buffer.alloc(4)
    const checksum = Buffer.alloc(4)

    length.writeUInt32BE(data.length)
    checksum.writeUInt32BE(crc32(content))

    return Buffer.concat([length, content, checksum])
  }
  const header = Buffer.alloc(13)

  header.writeUInt32BE(1024, 0)
  header.writeUInt32BE(1024, 4)
  header[8] = 8

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(1025 * 1024))),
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
  assert.equal((await service.run(1, prepare(askEdit))).ok, true)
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
  assert.deepEqual((await service.list(scope))?.providers, [
    { id: providerId, name: 'OpenAI', models: [flare, sunburst] },
  ])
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
