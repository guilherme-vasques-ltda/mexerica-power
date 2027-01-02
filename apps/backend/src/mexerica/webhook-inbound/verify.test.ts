import { createHmac } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { encryptWebhookSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { timingSafeStringEqual } from './crypto'
import { buildWebhookFilterView } from './filter-view'
import { authenticateWebhookRequest } from './verify'

import {
  MAX_WEBHOOK_BODY_BYTES,
  WEBHOOK_AUTH_MODES,
  parseWebhookAuthMode,
  parseWebhookSigningSecret,
} from './index'

import type { WebhookTriggerAuthTarget } from './verify'

const KEY_ENVS = [
  'LINODE_BYOK_ENCRYPTION_KEY',
  'CLOUDFLARE_BYOK_ENCRYPTION_KEY',
  'MEXERICA_WEBHOOK_ENCRYPTION_KEY',
] as const
const savedEnv = Object.fromEntries(KEY_ENVS.map((name) => [name, process.env[name]]))

beforeAll(() => {
  for (const name of KEY_ENVS) delete process.env[name]
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'e'.repeat(64)
})

afterAll(() => {
  for (const name of KEY_ENVS) {
    if (savedEnv[name] === undefined) delete process.env[name]
    else process.env[name] = savedEnv[name]
  }
})

const SECRET = 'a'.repeat(64)
const NOW_MS = 1_780_000_000_000
const NOW_SEC = Math.floor(NOW_MS / 1000)

function hmacHex(secret: string, data: Uint8Array | string): string {
  return createHmac('sha256', secret).update(data).digest('hex')
}

function hmacBase64(key: Uint8Array | string, data: Uint8Array | string): string {
  return createHmac('sha256', key).update(data).digest('base64')
}

function makeApp(trigger: WebhookTriggerAuthTarget, nowMs = NOW_MS) {
  const app = new Hono().onError(errorHandler)

  app.post('/hook', async (c) => {
    const verified = await authenticateWebhookRequest(c, trigger, { nowMs })

    return c.json({
      meta: verified.meta,
      replayKey: verified.replayKey,
      payload: verified.payload,
      rawLength: verified.rawBody.byteLength,
    })
  })

  return app
}

describe('parseWebhookAuthMode', () => {
  test('accepts every supported mode for webhook triggers', () => {
    for (const mode of WEBHOOK_AUTH_MODES) {
      expect(parseWebhookAuthMode('webhook', mode)).toBe(mode)
    }
  })

  test('rejects non-webhook triggers and unknown modes', () => {
    expect(() => parseWebhookAuthMode('cron', 'github')).toThrow('only valid for webhook triggers')
    expect(() => parseWebhookAuthMode('composio', 'auto')).toThrow(
      'only valid for webhook triggers',
    )
    expect(() => parseWebhookAuthMode('webhook', 'oauth')).toThrow('webhookAuthMode must be one of')
    expect(() => parseWebhookAuthMode('webhook', 123)).toThrow('webhookAuthMode must be one of')
  })
})

describe('parseWebhookSigningSecret', () => {
  test('accepts signing secrets only for provider HMAC modes', () => {
    for (const mode of ['stripe', 'linear', 'sentry', 'standard-webhooks', 'hmac'] as const) {
      expect(parseWebhookSigningSecret('webhook', mode, '  whsec_test  ')).toBe('whsec_test')
    }
    expect(parseWebhookSigningSecret('webhook', 'stripe', null)).toBeNull()
    expect(() => parseWebhookSigningSecret('cron', 'stripe', 'x')).toThrow(
      'only valid for webhook triggers',
    )
    expect(() => parseWebhookSigningSecret('webhook', 'auto', 'x')).toThrow(
      'only valid when webhookAuthMode is',
    )
    expect(() => parseWebhookSigningSecret('webhook', 'github', 'x')).toThrow(
      'only valid when webhookAuthMode is',
    )
    expect(() => parseWebhookSigningSecret('webhook', 'stripe', '   ')).toThrow(
      'must be a non-empty string',
    )
  })
})

describe('timingSafeStringEqual', () => {
  test('compares strings of equal and differing lengths accurately', () => {
    expect(timingSafeStringEqual('secret-value', 'secret-value')).toBe(true)
    expect(timingSafeStringEqual('secret-value', 'secret-valuf')).toBe(false)
    expect(timingSafeStringEqual('short', 'much-longer-secret')).toBe(false)
    expect(timingSafeStringEqual('', '')).toBe(true)
    expect(timingSafeStringEqual('', 'non-empty')).toBe(false)
  })
})

describe('authenticateWebhookRequest providers', () => {
  test('fails closed when trigger has no webhookSecret', async () => {
    const app = makeApp({})
    const res = await app.request('/hook', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': SECRET },
      body: '{}',
    })

    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_secret' } })
  })

  test('authenticates GitHub X-Hub-Signature-256 on raw bytes and extracts metadata', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const raw = '{"action": "opened", "emoji": "café 🚀"}'
    const sig = `sha256=${hmacHex(SECRET, raw)}`

    const okRes = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Event': 'pull_request',
        'X-GitHub-Delivery': 'gh-deliv-1',
      },
      body: raw,
    })

    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toMatchObject({
      meta: { source: 'github', event: 'pull_request', deliveryId: 'gh-deliv-1' },
      payload: { action: 'opened', emoji: 'café 🚀' },
    })

    const tamperedWhitespace = '{"action":"opened", "emoji": "café 🚀"}'
    const badRes = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
      },
      body: tamperedWhitespace,
    })

    expect(badRes.status).toBe(401)
    expect(await badRes.json()).toMatchObject({ error: { code: 'invalid_signature' } })

    const missingPrefix = await app.request('/hook', {
      method: 'POST',
      headers: { 'X-Hub-Signature-256': hmacHex(SECRET, raw) },
      body: raw,
    })

    expect(missingPrefix.status).toBe(401)
  })

  test('authenticates Stripe-Signature with rotation, ignores v0, and enforces candidate cap', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const raw = JSON.stringify({ id: 'evt_123', type: 'invoice.paid' })
    const validSig = hmacHex(SECRET, `${String(NOW_SEC)}.${raw}`)

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Stripe-Signature': `v0=${'f'.repeat(64)},t=${String(NOW_SEC)},v1=${'0'.repeat(64)},v1=${validSig}`,
      },
      body: raw,
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      meta: { source: 'stripe', event: 'invoice.paid', deliveryId: 'evt_123' },
    })

    const tooMany = Array.from({ length: 11 }, () => `v1=${'0'.repeat(64)}`).join(',')
    const capRes = await app.request('/hook', {
      method: 'POST',
      headers: { 'Stripe-Signature': `t=${String(NOW_SEC)},${tooMany}` },
      body: raw,
    })

    expect(capRes.status).toBe(401)
    expect(await capRes.json()).toMatchObject({ error: { code: 'invalid_signature' } })

    const missingTs = await app.request('/hook', {
      method: 'POST',
      headers: { 'Stripe-Signature': `v1=${validSig}` },
      body: raw,
    })

    expect(missingTs.status).toBe(401)
    expect(await missingTs.json()).toMatchObject({ error: { code: 'stale_webhook' } })
  })

  test('authenticates Linear-Signature and validates webhookTimestamp', async () => {
    const raw = JSON.stringify({ type: 'Issue', webhookTimestamp: NOW_MS - 10_000 })
    const sig = hmacHex(SECRET, raw)

    const autoRes = await makeApp({ webhookSecret: SECRET }).request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Linear-Signature': sig,
        'Linear-Event': 'Issue',
        'Linear-Delivery': 'lin-1',
      },
      body: raw,
    })

    expect(autoRes.status).toBe(200)
    expect(await autoRes.json()).toMatchObject({
      meta: { source: 'linear', event: 'Issue', deliveryId: 'lin-1' },
    })

    const noTsRaw = JSON.stringify({ type: 'Issue' })
    const noTsSig = hmacHex(SECRET, noTsRaw)

    expect(
      (
        await makeApp({ webhookSecret: SECRET }).request('/hook', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'Linear-Signature': noTsSig },
          body: noTsRaw,
        })
      ).status,
    ).toBe(200)

    const pinnedMissingTs = await makeApp({
      webhookSecret: SECRET,
      webhookAuthMode: 'linear',
    }).request('/hook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Linear-Signature': noTsSig },
      body: noTsRaw,
    })

    expect(pinnedMissingTs.status).toBe(401)
    expect(await pinnedMissingTs.json()).toMatchObject({ error: { code: 'stale_webhook' } })

    const staleRaw = JSON.stringify({ type: 'Issue', webhookTimestamp: NOW_MS - 301_000 })
    const staleRes = await makeApp({ webhookSecret: SECRET }).request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Linear-Signature': hmacHex(SECRET, staleRaw),
      },
      body: staleRaw,
    })

    expect(staleRes.status).toBe(401)
    expect(await staleRes.json()).toMatchObject({ error: { code: 'stale_webhook' } })
  })

  test('authenticates Sentry-Hook-Signature with optional Sentry-Hook-Timestamp', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const raw = JSON.stringify({ action: 'created' })
    const sig = hmacHex(SECRET, raw)

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Sentry-Hook-Signature': sig,
        'Sentry-Hook-Resource': 'issue',
        'Sentry-Hook-Timestamp': String(NOW_SEC),
        'Request-ID': 'sentry-req-1',
      },
      body: raw,
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      meta: { source: 'sentry', event: 'issue', deliveryId: 'sentry-req-1' },
    })

    const stale = await app.request('/hook', {
      method: 'POST',
      headers: {
        'Sentry-Hook-Signature': sig,
        'Sentry-Hook-Timestamp': String(NOW_SEC - 301),
      },
      body: raw,
    })

    expect(stale.status).toBe(401)
    expect(await stale.json()).toMatchObject({ error: { code: 'stale_webhook' } })
  })

  test('authenticates GitLab X-Gitlab-Token', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Gitlab-Token': SECRET,
        'X-Gitlab-Event': 'Push Hook',
        'X-Gitlab-Event-UUID': 'gl-uuid-1',
      },
      body: '{"object_kind":"push"}',
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      meta: { source: 'gitlab', event: 'Push Hook', deliveryId: 'gl-uuid-1' },
    })

    const bad = await app.request('/hook', {
      method: 'POST',
      headers: { 'X-Gitlab-Token': 'wrong' },
      body: '{}',
    })

    expect(bad.status).toBe(401)
    expect(await bad.json()).toMatchObject({ error: { code: 'invalid_signature' } })
  })

  test('authenticates Standard Webhooks with whsec_ base64, raw UTF-8, and multiple signatures', async () => {
    const whsecBytes = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8')
    const whsec = `whsec_${whsecBytes.toString('base64')}`
    const raw = JSON.stringify({ type: 'order.created' })
    const id = 'msg_123'
    const ts = String(NOW_SEC)
    const signed = `${id}.${ts}.${raw}`

    const badSig = hmacBase64(Buffer.alloc(32, 1), 'bad')
    const goodSig = hmacBase64(whsecBytes, signed)

    const resB64 = await makeApp({ webhookSecret: whsec }).request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'webhook-id': id,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${badSig} v1,${goodSig}`,
      },
      body: raw,
    })

    expect(resB64.status).toBe(200)
    expect(await resB64.json()).toMatchObject({
      meta: { source: 'standard-webhooks', event: 'order.created', deliveryId: 'msg_123' },
    })

    const resUtf8 = await makeApp({ webhookSecret: SECRET }).request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'webhook-id': id,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${hmacBase64(SECRET, signed)}`,
      },
      body: raw,
    })

    expect(resUtf8.status).toBe(200)
  })

  test('authenticates generic HMAC formats (t=,v1=, sha256=hex, hex, base64)', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const raw = JSON.stringify({ event: 'deploy.done' })
    const rawBytes = Buffer.from(raw, 'utf8')
    const hex = hmacHex(SECRET, rawBytes)
    const b64 = hmacBase64(SECRET, rawBytes)
    const tV1Digest = hmacHex(SECRET, `${String(NOW_SEC)}.${raw}`)
    const tV1 = `t=${String(NOW_SEC)},v1=${tV1Digest}`

    for (const [headerName, headerValue] of [
      ['X-Signature-256', `sha256=${hex}`],
      ['X-Webhook-Signature', hex],
      ['X-Signature', b64],
      ['X-Webhook-Signature', tV1],
    ] as const) {
      const res = await app.request('/hook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [headerName]: headerValue,
          'X-Delivery-Id': 'gen-1',
        },
        body: raw,
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({
        meta: { source: 'hmac', event: 'deploy.done', deliveryId: 'gen-1' },
      })
    }
  })

  test('authenticates Bearer and legacy secret header/query', async () => {
    const app = makeApp({ webhookSecret: SECRET })

    expect(
      (
        await app.request('/hook', {
          method: 'POST',
          headers: { Authorization: `bearer ${SECRET}`, 'X-Webhook-Event': 'ping' },
          body: '{}',
        })
      ).status,
    ).toBe(200)

    expect(
      (
        await app.request(`/hook?secret=${SECRET}`, {
          method: 'POST',
          body: '{}',
        })
      ).status,
    ).toBe(200)
  })
})

describe('raw-byte verification, timestamp boundaries, pinning, and size limits', () => {
  test('rejects malformed JSON with invalid signature as 401 before JSON.parse', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': `sha256=${'0'.repeat(64)}`,
      },
      body: '{not-valid-json',
    })

    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_signature' } })
  })

  test('accepts non-JSON text/plain with valid signature as { raw }', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const body = 'plain-text-payload'
    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        'X-Hub-Signature-256': `sha256=${hmacHex(SECRET, body)}`,
      },
      body,
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ payload: { raw: 'plain-text-payload' } })
  })

  test('enforces exact ±300s timestamp window and rejects ±301s or malformed', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const raw = '{}'

    for (const offset of [300, -300]) {
      const ts = String(NOW_SEC + offset)
      const sig = hmacHex(SECRET, `${ts}.${raw}`)
      const res = await app.request('/hook', {
        method: 'POST',
        headers: {
          'Stripe-Signature': `t=${ts},v1=${sig}`,
        },
        body: raw,
      })

      expect(res.status).toBe(200)
    }

    for (const tsValue of [String(NOW_SEC + 301), String(NOW_SEC - 301), 'not-a-number']) {
      const sig = hmacHex(SECRET, `${tsValue}.${raw}`)
      const res = await app.request('/hook', {
        method: 'POST',
        headers: {
          'Stripe-Signature': `t=${tsValue},v1=${sig}`,
        },
        body: raw,
      })

      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ error: { code: 'stale_webhook' } })
    }
  })

  test('pinning prevents downgrade to static secret or Bearer, and auto mode prevents fallback', async () => {
    const pinned = makeApp({ webhookSecret: SECRET, webhookAuthMode: 'stripe' })

    const zeroHex = '0'.repeat(64)
    const staticHeaderCases: Record<string, string>[] = [
      { 'X-Webhook-Secret': SECRET },
      { Authorization: `Bearer ${SECRET}` },
    ]

    for (const headers of staticHeaderCases) {
      const res = await pinned.request('/hook', { method: 'POST', headers, body: '{}' })

      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ error: { code: 'invalid_signature' } })
    }

    expect(
      (await pinned.request(`/hook?secret=${SECRET}`, { method: 'POST', body: '{}' })).status,
    ).toBe(401)

    const autoApp = makeApp({ webhookSecret: SECRET })
    const antiDowngrade = await autoApp.request('/hook', {
      method: 'POST',
      headers: {
        'X-Hub-Signature-256': `sha256=${zeroHex}`,
        Authorization: `Bearer ${SECRET}`,
      },
      body: '{}',
    })

    expect(antiDowngrade.status).toBe(401)
    expect(await antiDowngrade.json()).toMatchObject({ error: { code: 'invalid_signature' } })
  })

  test('enforces 1 MiB body limit via Content-Length and chunked stream', async () => {
    const app = makeApp({ webhookSecret: SECRET })

    const overByHeader = await app.request('/hook', {
      method: 'POST',
      headers: {
        'X-Webhook-Secret': SECRET,
        'Content-Length': String(MAX_WEBHOOK_BODY_BYTES + 1),
      },
      body: 'a',
    })

    expect(overByHeader.status).toBe(413)
    expect(await overByHeader.json()).toMatchObject({ error: { code: 'payload_too_large' } })

    const hugeStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_WEBHOOK_BODY_BYTES))
        controller.enqueue(new Uint8Array([1]))
        controller.close()
      },
    })
    const overByStream = await app.request('/hook', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': SECRET },
      body: hugeStream,
    })

    expect(overByStream.status).toBe(413)
    expect(await overByStream.json()).toMatchObject({ error: { code: 'payload_too_large' } })
  })
})

describe('buildWebhookFilterView', () => {
  test('injects metadata without mutating payload or letting payload spoof webhook.*', () => {
    const original = {
      source: 'custom-app',
      status: 'firing',
      webhook: { source: 'spoofed-source', extra: 'kept' },
    }
    const view = buildWebhookFilterView(original, {
      source: 'github',
      event: 'push',
      deliveryId: 'del-1',
    }) as Record<string, unknown>

    expect(original.webhook.source).toBe('spoofed-source')
    expect(view).toEqual({
      source: 'custom-app',
      event: 'push',
      deliveryId: 'del-1',
      status: 'firing',
      webhook: { source: 'github', event: 'push', deliveryId: 'del-1', extra: 'kept' },
    })
  })
})

describe('webhookSigningSecret, pre-body validation, and signed replayKey', () => {
  test('verifies HMAC using sealed webhookSigningSecret without falling back to webhookSecret', async () => {
    const signingSecret = 'whsec_provider_issued_secret'
    const app = makeApp({
      webhookSecret: SECRET,
      webhookSigningSecret: encryptWebhookSecret(signingSecret),
      webhookAuthMode: 'stripe',
    })
    const raw = JSON.stringify({ id: 'evt_sealed_1', type: 'payment_intent.succeeded' })
    const validSig = hmacHex(signingSecret, `${String(NOW_SEC)}.${raw}`)
    const wrongSig = hmacHex(SECRET, `${String(NOW_SEC)}.${raw}`)

    const okRes = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Stripe-Signature': `t=${String(NOW_SEC)},v1=${validSig}`,
      },
      body: raw,
    })

    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toMatchObject({
      replayKey: 'evt_sealed_1',
      meta: { source: 'stripe', event: 'payment_intent.succeeded', deliveryId: 'evt_sealed_1' },
    })

    const fallbackRes = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Stripe-Signature': `t=${String(NOW_SEC)},v1=${wrongSig}`,
      },
      body: raw,
    })

    expect(fallbackRes.status).toBe(401)
  })

  test('rejects malformed signature headers and stale header timestamps before reading body', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    let bodyRead = false
    const poisonStream = () =>
      new ReadableStream<Uint8Array>(
        {
          pull() {
            bodyRead = true
            throw new Error('body should not have been read')
          },
        },
        { highWaterMark: 0 },
      )

    const badHexRes = await app.request('/hook', {
      method: 'POST',
      headers: { 'X-Hub-Signature-256': 'sha256=not-hex' },
      body: poisonStream(),
    })

    expect(badHexRes.status).toBe(401)
    expect(bodyRead).toBe(false)

    const staleStripeRes = await app.request('/hook', {
      method: 'POST',
      headers: { 'Stripe-Signature': `t=${String(NOW_SEC - 301)},v1=${'a'.repeat(64)}` },
      body: poisonStream(),
    })

    expect(staleStripeRes.status).toBe(401)
    expect(await staleStripeRes.json()).toMatchObject({ error: { code: 'stale_webhook' } })
    expect(bodyRead).toBe(false)
  })

  test('derives replayKey from signed body hash when delivery header is unsigned', async () => {
    const app = makeApp({ webhookSecret: SECRET })
    const raw = JSON.stringify({ action: 'opened' })
    const expectedReplayKey = `body:${sha256Hex(raw)}`
    const sig = `sha256=${hmacHex(SECRET, raw)}`

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Delivery': 'attacker-swapped-id',
      },
      body: raw,
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      replayKey: expectedReplayKey,
      meta: { source: 'github', deliveryId: 'attacker-swapped-id' },
    })

    const stripeNoIdRaw = JSON.stringify({ type: 'ping' })
    const stripeNoIdSig = hmacHex(SECRET, `${String(NOW_SEC)}.${stripeNoIdRaw}`)
    const stripeRes = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Stripe-Signature': `t=${String(NOW_SEC)},v1=${stripeNoIdSig}`,
        'Idempotency-Key': 'unsigned-header-id',
      },
      body: stripeNoIdRaw,
    })

    expect(stripeRes.status).toBe(200)
    expect(await stripeRes.json()).toMatchObject({
      replayKey: `sig:${String(NOW_SEC)}:${sha256Hex(stripeNoIdRaw)}`,
      meta: { deliveryId: 'unsigned-header-id' },
    })

    const hmacTimestampedRaw = JSON.stringify({ event: 'heartbeat' })
    const hmacTs = String(NOW_SEC - 60)
    const hmacSig = hmacHex(SECRET, `${hmacTs}.${hmacTimestampedRaw}`)
    const hmacRes = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Webhook-Signature': `t=${hmacTs},v1=${hmacSig}`,
      },
      body: hmacTimestampedRaw,
    })

    expect(hmacRes.status).toBe(200)
    expect(await hmacRes.json()).toMatchObject({
      replayKey: `sig:${hmacTs}:${sha256Hex(hmacTimestampedRaw)}`,
      meta: { source: 'hmac', event: 'heartbeat' },
    })
  })

  test('maps missing encryption key on webhookSigningSecret decrypt to 503 without leaking env names', async () => {
    const signingSecret = ['whsec', 'missing', 'key', 'test'].join('_')
    const sealed = encryptWebhookSecret(signingSecret)
    const app = makeApp({
      webhookSecret: SECRET,
      webhookSigningSecret: sealed,
      webhookAuthMode: 'stripe',
    })
    const raw = JSON.stringify({ id: 'evt_missing_key', type: 'invoice.paid' })
    const sig = hmacHex(signingSecret, `${String(NOW_SEC)}.${raw}`)
    const prevKey = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY

    Reflect.deleteProperty(process.env, 'MEXERICA_WEBHOOK_ENCRYPTION_KEY')
    try {
      const res = await app.request('/hook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Stripe-Signature': `t=${String(NOW_SEC)},v1=${sig}`,
        },
        body: raw,
      })

      expect(res.status).toBe(503)
      const bodyText = JSON.stringify(await res.json())

      expect(bodyText).toContain('webhook_signing_unavailable')
      expect(bodyText).not.toContain('ENCRYPTION_KEY')
    } finally {
      if (prevKey !== undefined) process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = prevKey
    }
  })

  test('extracts Stripe replayKey and deliveryId regardless of Content-Type and caps metadata length', async () => {
    const app = makeApp({ webhookSecret: SECRET, webhookAuthMode: 'stripe' })
    const raw = JSON.stringify({ id: 'evt_ct_bypass_1', type: 'invoice.paid' })
    const sig = hmacHex(SECRET, `${String(NOW_SEC)}.${raw}`)

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        'Stripe-Signature': `t=${String(NOW_SEC)},v1=${sig}`,
      },
      body: raw,
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      replayKey: 'evt_ct_bypass_1',
      meta: { source: 'stripe', deliveryId: 'evt_ct_bypass_1' },
    })

    const ghApp = makeApp({ webhookSecret: SECRET })
    const ghRes = await ghApp.request('/hook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': `sha256=${hmacHex(SECRET, raw)}`,
        'X-GitHub-Event': 'e'.repeat(250),
        'X-GitHub-Delivery': 'd'.repeat(250),
      },
      body: raw,
    })

    expect(ghRes.status).toBe(200)
    const ghBody = (await ghRes.json()) as { meta: { event?: string; deliveryId?: string } }

    expect(ghBody.meta.event).toHaveLength(200)
    expect(ghBody.meta.deliveryId).toHaveLength(200)
  })
})
