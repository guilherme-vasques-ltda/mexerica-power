import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'
import { setup } from '../engine/test-host.ts'
import { createGoogleAccess } from '../google-access.ts'

import { createChatImageService } from './service.ts'
import { createChatImageStore } from './store.ts'

import type { ImageConnections } from '../image-connections.ts'

const { selectionCatalog } = await import('../engine/catalog.ts')
const { directGoogleAccess } = await import('../engine/google-access-binding.ts')
const key = 'fixture-gemini-images'
const image =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='
const model = 'gemini-nano-banana-3'
const chat = 'gemini-4-neon'
const scope = { teamId: 'studio-team', sessionId: 'studio-chat' }
const projectId = 'fixture-project'

test('a saved Google connection needs U3, the image model and a complete estimate before it can generate', async (t) => {
  const fixtures = setup(t)
  const { root, identity, keys } = fixtures
  const connections: ImageConnections = {}
  const active = () => identity
  const catalog = selectionCatalog({
    ...fixtures,
    connections,
    identity: active,
    notify: t.mock.fn(),
  })
  const selected = await catalog.connect(
    {
      card: 'google',
      label: 'Google studio',
      value: {
        apiKey: key,
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        models: [chat],
        type: 'openai-chat',
      },
    },
    chat,
  )
  const u3 = createGoogleAccess({
    store: keys,
    currentConnection: directGoogleAccess({
      root,
      keys,
      identity: active,
      catalog: catalog.current,
    }),
  })
  const account = {
    owner: identity.owner,
    server: identity.server,
    teamId: scope.teamId,
    guard: () => t.signal.throwIfAborted(),
  }
  const owner = {
    api: identity.server,
    userId: identity.owner,
    epoch: 1,
    token: 'fixture-session',
    signal: t.signal,
  }
  let writes = 0
  let reads = 0
  let listedModel = model
  let outputLimit: number | undefined = 65_536
  const service = createChatImageService({
    session: () => owner,
    cards: () => [],
    authorize: () => Promise.resolve('allowed'),
    discover: () => Promise.reject(new Error('chat discovery should not run')),
    connections,
    googleAuthority: u3.authority,
    store: createChatImageStore(path.join(root, 'images'), {
      available: () => true,
      seal: (value) => Buffer.from(value),
      open: (value) => value.toString('utf8'),
    }),
    send: (url, init) => {
      assert.equal(new Headers(init?.headers).get('x-goog-api-key'), key)
      assert.equal(init?.redirect, 'error')
      const resource = `https://generativelanguage.googleapis.com/v1beta/models/${model}`

      if (init.method === 'GET') {
        reads++
        assert.equal(String(url), resource)
        assert.equal(init.body, undefined)

        return Promise.resolve(
          Response.json({
            name: `models/${listedModel}`,
            supportedGenerationMethods: ['generateContent'],
            inputTokenLimit: 131_072,
            outputTokenLimit: outputLimit,
          }),
        )
      }
      writes++
      assert.equal(String(url), `${resource}:generateContent`)

      return Promise.resolve(
        Response.json({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ inlineData: { data: image, mimeType: 'image/png' } }] },
            },
          ],
        }),
      )
    },
  })

  assert.deepEqual(await service.listDirect(scope), [])
  assert.equal(reads, 0)
  const status = await u3.read(account, selected.instanceId)

  assert(status.revision)
  const declared = await u3.declare(account, selected.instanceId, {
    revision: status.revision,
    termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
    professional: true,
    adult: true,
    regionEligible: true,
    billingActive: true,
    countryCode: 'BR',
    projectId,
  })

  assert(declared.revision)
  assert.deepEqual(await service.listDirect({ ...scope, teamId: 'other-team' }), [])
  listedModel = chat
  assert.deepEqual(await service.listDirect(scope), [])
  listedModel = model
  outputLimit = undefined
  assert.deepEqual(await service.listDirect(scope), [])
  outputLimit = 65_536
  const [chosen] = await service.listDirect(scope)

  assert(chosen)
  const draft = { providerId: chosen.providerId, model, prompt: 'Sketch a flying kite' }
  const pending = await service.prepareDirect(3, scope, draft)

  assert.equal(pending.ok, true)
  assert.equal(pending.quote.usdMicros, 2_162_688)
  assert.equal(pending.quote.basis, 'conservative')
  assert.equal(pending.quote.payerLabel, 'Google studio')
  assert.ok(!JSON.stringify(pending).includes(projectId))
  assert.equal(writes, 0)
  const made = await service.run(3, pending.approvalId)

  assert.equal(made.ok, true)
  assert.deepEqual(made.attachment.origin, { provider: 'gemini', model, operation: 'create' })
  const next = await service.prepareDirect(3, scope, draft)

  assert.equal(next.ok, true)
  await u3.revoke(account, selected.instanceId, { revision: declared.revision })
  assert.deepEqual(await service.run(3, next.approvalId), { ok: false, reason: 'unavailable' })
  assert.equal(writes, 1)
})
