import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createMetaImageConnection } from './meta-image-connection.ts'
import { createChatImageService } from './service.ts'
import { createChatImageStore } from './store.ts'

const model = 'muse-image-2.0'
const apiKey = 'LLM_000001_synthetic_image_credential'
const image =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='

test('an authorized local image credential is team-scoped, priced, revocable and never sent to the app server', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'meta-image-fixture-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const values = new Map<string, string>()
  const calls: { path: string; method: string; auth: boolean }[] = []
  let secure = true
  let publicList = false
  let imageEnabled = true
  const send: typeof fetch = (input, init) => {
    const url = new URL(String(input))
    const auth = new Headers(init?.headers).get('authorization')

    assert.equal(url.origin, 'https://api.meta.ai')
    assert.equal(init?.redirect, 'error')
    assert.ok(!auth || auth === `Bearer ${apiKey}`)
    calls.push({ path: url.pathname, method: init?.method ?? 'GET', auth: Boolean(auth) })
    if (url.pathname === '/v1/models') {
      assert.equal(init?.body, undefined)

      return Promise.resolve(
        !auth && !publicList
          ? new Response(null, { status: 401 })
          : Response.json({ data: imageEnabled ? [{ id: model }] : [{ id: 'muse-spark-1.3' }] }),
      )
    }
    assert.equal(auth, `Bearer ${apiKey}`)
    assert.ok(['/v1/images/generations', '/v1/images/edits'].includes(url.pathname))
    assert.equal(init?.method, 'POST')
    const payload = JSON.parse(String(init?.body))

    assert.equal(payload.model, model)
    assert.equal(payload.n, 1)
    assert.deepEqual(
      payload.images,
      url.pathname.endsWith('/edits')
        ? [{ image_url: `data:image/png;base64,${image}` }]
        : undefined,
    )

    return Promise.resolve(Response.json({ data: [{ b64_json: image }] }))
  }
  const meta = createMetaImageConnection({
    available: () => secure,
    store: {
      get: (item) => Promise.resolve(values.get(item) ?? null),
      set: (item, value) => {
        values.set(item, value)

        return Promise.resolve()
      },
    },
    changed: (id) => service.invalidateProvider(id),
    send,
  })
  const owner = {
    api: 'https://fixture.invalid',
    userId: 'owner-one',
    token: 'fixture-session',
    signal: t.signal,
    epoch: 1,
  }
  const scope = { teamId: 'team-one', sessionId: 'conversation-one' }
  const context = {
    server: owner.api,
    owner: owner.userId,
    teamId: scope.teamId,
    signal: t.signal,
    guard: () => t.signal.throwIfAborted(),
  }
  const service = createChatImageService({
    session: () => owner,
    cards: () => [],
    authorize: () => Promise.resolve('allowed'),
    discover: () => Promise.reject(new Error('chat discovery is out of scope')),
    metaImageConnection: meta,
    store: createChatImageStore(root, {
      available: () => true,
      seal: (value) => Buffer.from(value),
      open: (value) => value.toString('utf8'),
    }),
    send,
  })

  assert.deepEqual(await service.listDirect(scope), [])
  const empty = await meta.read(context)

  assert.equal(empty.status, 'missing')
  const request = {
    revision: empty.revision,
    apiKey,
    payerLabel: 'Studio billing',
    confirmedOwnAccount: true,
  }

  assert.equal(
    (await meta.connect(context, { ...request, confirmedOwnAccount: false })).status,
    'invalid',
  )
  secure = false
  assert.equal((await meta.connect(context, request)).status, 'unavailable')
  assert.equal(calls.length, 0)
  secure = true
  publicList = true
  assert.equal((await meta.connect(context, request)).status, 'invalid')
  assert.equal(values.size, 0)
  publicList = false
  const connected = await meta.connect(context, request)

  assert.equal(connected.status, 'ready')
  assert.ok(!JSON.stringify(connected).includes(apiKey))
  assert.equal((await meta.read({ ...context, owner: 'other-owner' })).status, 'missing')
  assert.deepEqual(await service.listDirect({ ...scope, teamId: 'other-team' }), [])
  imageEnabled = false
  assert.deepEqual(await service.listDirect(scope), [])
  imageEnabled = true
  const offers = await service.listDirect(scope)
  const [offer] = offers

  assert(offer)
  assert.notEqual(empty.revision, offer.providerId)
  assert.deepEqual(
    offers.map(({ operation }) => operation),
    ['create', 'edit'],
  )
  const draft = { providerId: offer.providerId, model, prompt: 'A kite above the sea' }
  const prepared = await service.prepareDirect(1, scope, draft)

  assert.equal(prepared.ok, true)
  assert.equal(prepared.quote.usdMicros, 10_000)
  assert.equal(prepared.quote.payerLabel, 'Studio billing')
  assert.equal(calls.filter(({ method }) => method === 'POST').length, 0)
  const made = await service.run(1, prepared.approvalId)

  assert.equal(made.ok, true)
  assert.deepEqual(made.attachment.origin, { provider: 'meta', model, operation: 'create' })
  const edit = await service.prepareDirect(1, scope, { ...draft, sourceId: made.attachment.id })

  assert.equal(edit.ok, true)
  assert.equal(edit.quote.usdMicros, 10_000)
  assert.equal(calls.filter(({ method }) => method === 'POST').length, 1)
  const edited = await service.run(1, edit.approvalId)

  assert.equal(edited.ok, true)
  assert.deepEqual(edited.attachment.origin, { provider: 'meta', model, operation: 'edit' })
  const next = await service.prepareDirect(1, scope, draft)

  assert.equal(next.ok, true)
  assert.equal((await meta.revoke(context, { revision: connected.revision })).status, 'missing')
  assert.ok(![...values.values()].join('').includes(apiKey))
  assert.equal((await meta.connect(context, request)).status, 'outdated')
  assert.deepEqual(await service.listDirect(scope), [])
  assert.deepEqual(await service.run(1, next.approvalId), { ok: false, reason: 'expired' })
  assert.equal(calls.filter(({ method }) => method === 'POST').length, 2)
})
