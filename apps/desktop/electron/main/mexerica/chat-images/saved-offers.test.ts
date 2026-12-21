import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { setup } from '../engine/test-host.ts'

import { createChatImageService } from './service.ts'
import { createChatImageStore, imageConversation } from './store.ts'

import type { ImageConnections } from '../image-connections.ts'

const { selectionCatalog } = await import('../engine/catalog.ts')
const key = 'fixture-grok-image-key'
const model = 'grok-imagine-image-2.0'
const chat = 'grok-4.7'
const baseUrl = 'https://api.grok.com/v1'
const payer = 'e1764f14-bd2c-4ea2-a5c0-9c68191f8bc6'
const scope = { teamId: 'fixture-team', sessionId: 'fixture-conversation' }
const image =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='

test('a saved direct Grok card uses real account and catalogue evidence before quoting and generating', async (t) => {
  const fixtures = setup(t)
  const { root, identity } = fixtures
  const connections: ImageConnections = {}
  const catalog = selectionCatalog({
    ...fixtures,
    connections,
    identity: () => identity,
    notify: () => {},
  })

  await catalog.connect(
    {
      card: 'xai',
      label: 'Studio account',
      value: { models: [chat], apiKey: key, baseUrl, type: 'openai-chat' },
    },
    chat,
  )
  const owner = {
    api: identity.server,
    userId: identity.owner,
    epoch: 1,
    token: 'fixture-session',
    signal: t.signal,
  }
  const paths: string[] = []
  let acls = ['api-key:endpoint:image', `api-key:model:${model}`]
  let team = payer
  let advertised = true
  let inputs: string[] | undefined
  const storeRoot = path.join(root, 'images')
  const cipher = {
    available: () => true,
    seal: (value: string) => Buffer.from(value),
    open: (value: Buffer) => value.toString('utf8'),
  }
  const store = createChatImageStore(storeRoot, cipher)
  const service = createChatImageService({
    session: () => owner,
    cards: () => [],
    authorize: () => Promise.resolve('allowed'),
    discover: () => Promise.reject(new Error('OpenAI discovery should not run')),
    connections,
    store,
    send: (target, init) => {
      const url = new URL(String(target))

      paths.push(url.pathname)
      assert.equal(url.origin, 'https://api.grok.com')
      assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${key}`)
      assert.equal(init?.redirect, 'error')
      if (url.pathname === '/v1/api-key') {
        assert.equal(init?.body, undefined)

        return Promise.resolve(
          Response.json({
            team_id: team,
            acls,
            api_key_blocked: false,
            api_key_disabled: false,
            team_blocked: false,
          }),
        )
      }
      if (url.pathname === '/v1/image-generation-models') {
        assert.equal(init?.body, undefined)

        return Promise.resolve(
          Response.json({ models: advertised ? [{ id: model, input_modalities: inputs }] : [] }),
        )
      }
      assert.equal(init?.method, 'POST')
      if (url.pathname === '/v1/images/edits') {
        const { images } = JSON.parse(String(init.body)) as { images?: { url?: string }[] }

        assert.equal(images?.[0]?.url, `data:image/png;base64,${image}`)
      } else assert.equal(url.pathname, '/v1/images/generations')

      return Promise.resolve(Response.json({ data: [{ b64_json: image }] }))
    },
  })
  const offered = await service.listDirect(scope)

  assert.deepEqual(
    offered.map((item) => item.operation),
    ['create', 'edit'],
  )
  assert.ok(!JSON.stringify(offered).includes(payer))
  const [available] = offered

  assert(available)
  const draft = { providerId: available.providerId, model, prompt: 'A paper kite' }
  const selected = await service.prepareDirect(3, scope, draft)

  assert.equal(selected.ok, true)
  assert.equal(selected.quote.payerLabel, 'Studio account')
  assert.equal(selected.quote.usdMicros, 40_000)
  assert.ok(!paths.some((entry) => entry.startsWith('/v1/images/')))
  team = '1f8de60e-a57e-48f7-a2a6-d68fd26b6158'
  assert.deepEqual(await service.run(3, selected.approvalId), { ok: false, reason: 'unavailable' })
  team = payer
  const confirmed = await service.prepareDirect(3, scope, draft)

  assert.equal(confirmed.ok, true)
  const result = await service.run(3, confirmed.approvalId)

  assert.equal(result.ok, true)
  assert.equal(paths.filter((entry) => entry === '/v1/images/generations').length, 1)
  assert.deepEqual(
    await service.read(scope, result.attachment.id),
    Uint8Array.from(Buffer.from(image, 'base64')),
  )
  const conversation = imageConversation(owner, scope)
  const origin = { provider: 'grok', model, operation: 'create' }
  const { id } = result.attachment
  const reopened = createChatImageStore(storeRoot, cipher)
  const stored = readFileSync(path.join(storeRoot, conversation, `${id}.sealed`), 'utf8')

  assert.deepEqual(result.attachment.origin, origin)
  assert.deepEqual(reopened.readOrigin(conversation, id), origin)
  assert.deepEqual(
    Buffer.from(stored.slice(`${conversation}:${id}:`.length), 'base64'),
    Buffer.from(image, 'base64'),
  )
  assert.ok(!stored.includes(payer))
  inputs = ['text']
  assert.deepEqual(
    (await service.listDirect(scope)).map((item) => item.operation),
    ['create'],
  )
  inputs = ['text', 'image']
  const edit = await service.prepareDirect(3, scope, { ...draft, sourceId: id })

  assert.equal(edit.ok, true)
  assert.equal(edit.quote.usdMicros, 50_000)
  const editResult = await service.run(3, edit.approvalId)

  assert.equal(editResult.ok, true)
  assert.deepEqual(editResult.attachment.origin, { ...origin, operation: 'edit' })
  assert.equal(paths.filter((entry) => entry === '/v1/images/edits').length, 1)
  assert.equal(await service.remove(scope, id), true)
  assert.equal(reopened.readOrigin(conversation, id), null)
  acls = ['api-key:endpoint:chat', `api-key:model:${model}`]
  assert.deepEqual(await service.listDirect(scope), [])
  acls = ['api-key:endpoint:*', 'api-key:model:*']
  advertised = false
  assert.deepEqual(await service.listDirect(scope), [])
})
