import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import { test } from 'node:test'

import { writeInstances } from '../../local-runtime/agent-instances.ts'
import { saveCustomProvider } from '../../local-runtime/custom-provider.ts'
import { refreshBorrowed } from '../engine/announcement.ts'
import { engineCards, readEngineCardLinks } from '../engine/card.ts'
import { setup } from '../engine/test-host.ts'

import { createVisionService } from './service.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'
import type { VisionProvider, VisionRequest } from '../../../../src/mexerica/vision/types.ts'
import type { EngineCards } from '../engine/card.ts'
import type { ImageConnections } from '../image-connections.ts'
import type { IncomingHttpHeaders } from 'node:http'
import type { TestContext } from 'node:test'

const { selectionCatalog } = await import('../engine/catalog.ts')
const unavailable = { ok: false, reason: 'unavailable' }
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64',
)
const instruction = 'Describe the test image.'

function integration(t: TestContext) {
  const fixture = setup(t, {
    cards: {
      bind: (...args) => cards.bind(...args),
      resolve: (...args) => cards.resolve(...args),
    },
  })
  const { identity, root, keys } = fixture

  const cards: EngineCards = engineCards(root, keys, (owner) => readEngineCardLinks(root, owner))
  const connections: ImageConnections = {}
  let epoch = 0
  let signal = new AbortController()
  const catalog = selectionCatalog({
    ...fixture,
    identity: () => identity,
    connections,
    notify: t.mock.fn(),
  })
  const vision = createVisionService({
    connections,
    root,
    keys,
    session: () => ({ userId: identity.owner, api: identity.server, epoch, signal: signal.signal }),
    timeoutMs: 8_000,
  })

  t.after(() => vision.close())

  return {
    fixture,
    catalog,
    vision,
    revokeSession: () => signal.abort(),
    switchAccount(owner: string) {
      signal.abort()
      catalog.reset()
      identity.owner = owner
      epoch++
      signal = new AbortController()
    },
  }
}

function request(provider: VisionProvider, model = provider.models[0]): VisionRequest {
  return {
    providerId: provider.id,
    model,
    requestId: randomUUID(),
    image,
    mime: 'image/png',
    instruction,
    confirmed: true,
  }
}

type Call = {
  path: string | undefined
  method: string | undefined
  headers: IncomingHttpHeaders
  body: unknown
}

async function startProvider(t: TestContext, protocol: CompatibleProtocol) {
  const anthropic = protocol === 'anthropic-messages'
  const calls: Call[] = []
  const route = anthropic ? '/messages' : '/chat/completions'
  let requests = 0
  let onHold: ((closed: Promise<void>) => void) | undefined
  const server = createServer(async (incoming, response) => {
    requests++
    try {
      if (incoming.url !== `/v1${route}` || incoming.method !== 'POST') {
        response.writeHead(404).end()

        return
      }
      const body = await json(incoming)

      calls.push({
        path: incoming.url,
        method: incoming.method,
        headers: incoming.headers,
        body,
      })
      if (onHold) {
        onHold(new Promise<void>((resolve) => response.once('close', resolve)))
        onHold = undefined

        return
      }
      const reply = anthropic
        ? { content: [{ type: 'text', text: 'Messages result' }] }
        : { choices: [{ message: { content: 'Chat Completions result' } }] }

      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply))
    } catch {
      response.destroy()
    }
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()

  assert.ok(address && typeof address === 'object')

  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    result: { ok: true, text: anthropic ? 'Messages result' : 'Chat Completions result' },
    calls,
    requestCount: () => requests,
    hold: () =>
      new Promise<{ closed: Promise<void> }>((resolve) => {
        onHold = (closed) => resolve({ closed })
      }),
    assertRequest(call: Call, key: string, model: string) {
      const encoded = image.toString('base64')
      const picture = anthropic
        ? { type: 'image', source: { type: 'base64', media_type: 'image/png', data: encoded } }
        : { type: 'image_url', image_url: { url: `data:image/png;base64,${encoded}` } }

      assert.equal(call.path, `/v1${route}`)
      assert.equal(call.method, 'POST')
      assert.equal(call.headers['content-type'], 'application/json')
      assert.ok(
        anthropic
          ? call.headers['x-api-key'] === key &&
              call.headers['anthropic-version'] === '2023-06-01' &&
              call.headers.authorization === undefined
          : call.headers.authorization === `Bearer ${key}` &&
              call.headers['x-api-key'] === undefined,
        'Only the selected connection credential is used in its protocol header',
      )
      assert.deepEqual(call.body, {
        model,
        max_tokens: 1024,
        messages: [{ role: 'user', content: [picture, { type: 'text', text: instruction }] }],
      })
    },
  }
}

for (const protocol of ['openai-chat', 'anthropic-messages'] as const) {
  test(
    `${protocol}: Engine exposes a direct card and Vision invalidates it on rotation, revocation and removal`,
    { timeout: 15_000 },
    async (t) => {
      const { fixture, catalog, vision } = integration(t)
      const api = await startProvider(t, protocol)
      const key = () => `fixture-${randomUUID()}`
      const firstKey = key()
      const nextKey = key()
      const connect = (apiKey: string, instanceId?: string) =>
        catalog.connect(
          {
            card: 'other',
            label: 'Engine card',
            instanceId,
            value: {
              baseUrl: api.baseUrl,
              type: protocol,
              models: ['bot-model', 'image-model'],
              apiKey,
            },
          },
          'bot-model',
        )

      assert.deepEqual(await vision.providers(), [])
      const profile = await connect(firstKey)
      const [first, ...others] = await vision.providers()

      assert.equal(profile.ready, true)
      assert.ok(first)
      assert.deepEqual(others, [])
      assert.deepEqual(first, {
        id: first.id,
        name: 'Engine card',
        models: ['bot-model', 'image-model'],
        host: new URL(api.baseUrl).host,
      })
      const selected = request(first, 'image-model')

      assert.deepEqual(await vision.analyze(1, { ...selected, confirmed: false }), {
        ok: false,
        reason: 'invalid',
      })
      assert.equal(api.requestCount(), 0)
      assert.deepEqual(await vision.analyze(1, selected), api.result)
      api.assertRequest(api.calls[0], firstKey, 'image-model')
      const received = api.hold()
      const pending = vision.analyze(1, { ...selected, requestId: randomUUID() })
      const { closed } = await received
      const rotated = await connect(nextKey, profile.instanceId)

      assert.equal(rotated.instanceId, profile.instanceId)
      assert.equal(rotated.model, 'bot-model')
      assert.deepEqual(await pending, { ok: false, reason: 'cancelled' })
      await closed
      const [current] = await vision.providers()

      assert.ok(current)
      assert.notEqual(current.id, first.id)
      assert.deepEqual(current.models, first.models)
      assert.deepEqual(await vision.analyze(1, selected), unavailable)
      assert.equal(api.requestCount(), 2)
      const afterRotation = request(current, 'image-model')

      assert.deepEqual(await vision.analyze(1, afterRotation), api.result)
      api.assertRequest(api.calls[2], nextKey, 'image-model')

      await fixture.host.signOut(profile.instanceId)
      await catalog.refresh()
      assert.equal(catalog.current()?.profiles[0].ready, false)
      assert.deepEqual(await vision.providers(), [])
      assert.deepEqual(await vision.analyze(1, afterRotation), unavailable)
      await connect(key(), profile.instanceId)
      const [restored] = await vision.providers()

      assert.ok(restored)
      await catalog.remove(profile.instanceId)
      assert.deepEqual(catalog.current()?.profiles, [])
      assert.deepEqual(await vision.providers(), [])
      assert.deepEqual(await vision.analyze(1, request(restored)), unavailable)
      assert.equal(api.requestCount(), 3)
    },
  )

  test(
    `${protocol}: Engine borrows an external card and Vision follows its rotation and removal without OpenCode`,
    { timeout: 15_000 },
    async (t) => {
      const { fixture, catalog, vision } = integration(t)
      const api = await startProvider(t, protocol)
      const instanceId = randomUUID()
      const { root, identity, keys } = fixture
      const account = join(root, 'users', identity.owner)
      const external = join(root, 'instances', instanceId, 'users', identity.owner)
      const save = (apiKey: string) =>
        saveCustomProvider(keys, external, 'opencode', {
          apiKey,
          type: protocol,
          name: 'External card',
          baseUrl: api.baseUrl,
          models: ['external-model'],
        })
      const borrow = () =>
        catalog.connect(
          { card: 'other', label: 'Borrowed by Engine' },
          'external-model',
          instanceId,
        )
      const firstKey = `fixture-${randomUUID()}`
      const nextKey = `fixture-${randomUUID()}`

      await catalog.refresh()
      await save(firstKey)
      writeInstances(account, [
        { provider: 'opencode', instanceId, label: 'External', state: 'ready' },
      ])
      writeFileSync(
        join(account, 'mexerica-connect-ai.json'),
        JSON.stringify([{ instanceId, card: 'other', runtimeId: 'local-external-fixture' }]),
      )
      const borrowed = await borrow()
      const [first, ...others] = await vision.providers()

      assert.equal(borrowed.ready, true)
      assert.equal(borrowed.sourceInstanceId, instanceId)
      assert.ok(first)
      assert.deepEqual(others, [])
      assert.equal(first.name, 'External card')
      assert.deepEqual(first.models, ['external-model'])
      const selected = request(first)

      assert.deepEqual(await vision.analyze(1, selected), api.result)
      api.assertRequest(api.calls[0], firstKey, 'external-model')
      await save(nextKey)
      await refreshBorrowed(catalog, instanceId)
      vision.refresh()
      const [rotated] = await vision.providers()

      assert.equal(catalog.current()?.profiles[0].ready, false)
      assert.ok(rotated)
      assert.notEqual(rotated.id, first.id)
      assert.deepEqual(await vision.analyze(1, selected), unavailable)
      assert.equal((await borrow()).instanceId, borrowed.instanceId)
      assert.deepEqual(await vision.providers(), [rotated])
      assert.deepEqual(await vision.analyze(1, request(rotated)), api.result)
      api.assertRequest(api.calls[1], nextKey, 'external-model')

      const received = api.hold()
      const pending = vision.analyze(1, request(rotated))
      const { closed } = await received

      await saveCustomProvider(keys, external, 'opencode', null)
      await refreshBorrowed(catalog, instanceId)
      vision.refresh()
      assert.deepEqual(await pending, { ok: false, reason: 'cancelled' })
      await closed
      assert.equal(catalog.current()?.profiles[0].ready, false)
      assert.deepEqual(await vision.providers(), [])
      assert.deepEqual(await vision.analyze(1, request(rotated)), unavailable)
      assert.equal(api.requestCount(), 3)
    },
  )
}

test(
  'Vision drops an in-flight answer on session revocation and isolates account selections',
  { timeout: 15_000 },
  async (t) => {
    const { catalog, vision, revokeSession, switchAccount } = integration(t)
    const api = await startProvider(t, 'openai-chat')
    const connect = (label: string, model: string) =>
      catalog.connect(
        {
          card: 'other',
          label,
          value: {
            apiKey: `fixture-${randomUUID()}`,
            type: 'openai-chat',
            baseUrl: api.baseUrl,
            models: [model],
          },
        },
        model,
      )

    await connect('First account', 'first-model')
    const [first] = await vision.providers()

    assert.ok(first)
    const stale = request(first)
    const received = api.hold()
    const pending = vision.analyze(1, stale)
    const { closed } = await received

    revokeSession()
    assert.deepEqual(await pending, unavailable)
    await closed
    assert.deepEqual(await vision.providers(), [])
    switchAccount('second')
    assert.deepEqual((await catalog.refresh()).profiles, [])
    assert.deepEqual(await vision.providers(), [])
    await connect('Second account', 'second-model')
    const [second, ...others] = await vision.providers()

    assert.ok(second)
    assert.deepEqual(others, [])
    assert.equal(second.name, 'Second account')
    assert.deepEqual(second.models, ['second-model'])
    assert.deepEqual(await vision.analyze(1, stale), unavailable)
    assert.deepEqual(await vision.analyze(1, request(second)), api.result)

    switchAccount('owner')
    await catalog.refresh()
    const [restored, ...rest] = await vision.providers()

    assert.ok(restored)
    assert.deepEqual(rest, [])
    assert.equal(restored.name, 'First account')
    assert.deepEqual(restored.models, ['first-model'])
    assert.notEqual(restored.id, first.id)
    assert.deepEqual(await vision.analyze(1, stale), unavailable)
    assert.deepEqual(await vision.analyze(1, request(second)), unavailable)
    assert.deepEqual(await vision.analyze(1, request(restored)), api.result)
    assert.equal(api.requestCount(), 3)
  },
)
