import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  piAgentRoot,
  saveConnection,
} from '../../../../../runtime/image/mexerica/pi-connections.mjs'
import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'
import { piGoogleAccess } from '../pi-google-access.ts'
import { withPiImages } from '../pi-image-connections.ts'

import { GEMINI_IMAGE_MODEL_URL, GEMINI_SAVED_BASE, geminiImageSpec } from './gemini-image.ts'
import { createChatImageService } from './service.ts'
import { createChatImageStore } from './store.ts'

import type { ImageConnections } from '../image-connections.ts'

const image =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='
const scope = { teamId: 'studio-team', sessionId: 'studio-chat' }
const { model } = geminiImageSpec

test('a Gemini key connected on Pi makes images for the team it was declared for, until it changes', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'pi-gemini-images-'))

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dir = piAgentRoot(home)
  const connection = { models: ['gemini-4-neon'], key: 'fixture-gemini-first' }
  const id = saveConnection(dir, {
    ...connection,
    name: 'Google studio',
    protocol: 'openai-chat',
    baseUrl: GEMINI_SAVED_BASE,
  })
  const connections: ImageConnections = {}

  withPiImages(connections, () => home)
  const sent: string[] = []
  const service = createChatImageService({
    session: () => ({ api: 'api', userId: 'me', epoch: 1, token: 'session', signal: t.signal }),
    cards: () => [],
    authorize: () => Promise.resolve('allowed'),
    discover: () => Promise.reject(new Error('chat discovery should not run')),
    connections,
    store: createChatImageStore(path.join(home, 'images'), {
      available: () => true,
      seal: (value) => Buffer.from(value),
      open: (value) => value.toString('utf8'),
    }),
    send: (url, init) => {
      sent.push([init?.method ?? 'GET', String(url)].join(' '))
      assert.equal(new Headers(init?.headers).get('x-goog-api-key'), connection.key)

      return Promise.resolve(
        Response.json(
          init?.method === 'GET'
            ? {
                name: `models/${model}`,
                supportedGenerationMethods: ['generateContent'],
                inputTokenLimit: 131_072,
                outputTokenLimit: 65_536,
              }
            : {
                candidates: [
                  {
                    finishReason: 'STOP',
                    content: { parts: [{ inlineData: { data: image, mimeType: 'image/png' } }] },
                  },
                ],
              },
        ),
      )
    },
  })
  const access = piGoogleAccess(dir, id, scope.teamId)
  const account = { owner: 'me', server: 'api', teamId: scope.teamId, guard: () => {} }
  const made = () =>
    sent.filter((line) => line === `POST ${GEMINI_IMAGE_MODEL_URL}:generateContent`)

  assert.deepEqual(await service.listDirect(scope), [])
  assert.deepEqual(sent, [])
  await access.declare(account, id, {
    revision: (await access.read(account, id)).revision ?? '',
    termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
    projectId: 'fixture-project',
    countryCode: 'BR',
    professional: true,
    adult: true,
    regionEligible: true,
    billingActive: true,
  })
  assert.deepEqual(await service.listDirect({ ...scope, teamId: 'other-team' }), [])
  const [offer] = await service.listDirect(scope)

  assert(offer)
  const draft = { providerId: offer.providerId, model, prompt: 'Sketch a flying kite' }
  const ready = await service.prepareDirect(3, scope, draft)

  assert(ready.ok)
  assert.equal(ready.quote.payerLabel, 'Google studio')
  const drawn = await service.run(3, ready.approvalId)

  assert(drawn.ok)
  assert.deepEqual(drawn.attachment.origin, { provider: 'gemini', model, operation: 'create' })
  assert.equal(made().length, 1)
  assert.equal(JSON.stringify([offer, ready, drawn]).includes(connection.key), false)
  const later = await service.prepareDirect(3, scope, draft)

  assert(later.ok)
  saveConnection(dir, { id, models: connection.models, key: 'fixture-gemini-second' })
  assert.deepEqual(await service.run(3, later.approvalId), { ok: false, reason: 'unavailable' })
  assert.deepEqual(await service.listDirect(scope), [])
  assert.equal(made().length, 1)
})
