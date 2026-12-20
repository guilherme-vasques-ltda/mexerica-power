import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { encryptWebhookSecret } from '@/lib/byos/secrets'

import {
  buildSignatureHeader,
  generateWebhookSigningSecret,
  sealNewWebhookSigningSecret,
  signWebhookPayload,
  verifyWebhookSignature,
} from './signing'

const savedKey = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
const savedLinode = process.env.LINODE_BYOK_ENCRYPTION_KEY
const savedCf = process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY

beforeAll(() => {
  delete process.env.LINODE_BYOK_ENCRYPTION_KEY
  delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'e'.repeat(64)
})

afterAll(() => {
  if (savedKey === undefined) delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
  else process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = savedKey
  if (savedLinode === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
  else process.env.LINODE_BYOK_ENCRYPTION_KEY = savedLinode
  if (savedCf === undefined) delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
  else process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY = savedCf
})

describe('webhook HMAC signing', () => {
  test('generates whsec_<48 hex> secrets', () => {
    const first = generateWebhookSigningSecret()
    const second = generateWebhookSigningSecret()

    expect(first).toMatch(/^whsec_[0-9a-f]{48}$/)
    expect(second).toMatch(/^whsec_[0-9a-f]{48}$/)
    expect(first).not.toBe(second)
  })

  test('signs and verifies payloads in constant time within tolerance', () => {
    const secret = generateWebhookSigningSecret()
    const body = JSON.stringify({ id: 'evt_1', type: 'session.turn.completed' })
    const now = new Date('2026-06-01T12:00:00Z')
    const nowSeconds = Math.floor(now.getTime() / 1000)
    const header = buildSignatureHeader({
      body,
      now,
      signingSecret: encryptWebhookSecret(secret),
    })

    expect(header).toMatch(new RegExp(`^t=${String(nowSeconds)},v1=[0-9a-f]{64}$`))
    expect(verifyWebhookSignature({ header, body, secret, nowSeconds })).toBe(true)
    expect(verifyWebhookSignature({ header, body: `${body} `, secret, nowSeconds })).toBe(false)
    expect(
      verifyWebhookSignature({
        header,
        body,
        secret: generateWebhookSigningSecret(),
        nowSeconds,
      }),
    ).toBe(false)
    expect(verifyWebhookSignature({ header, body, secret, nowSeconds: nowSeconds + 301 })).toBe(
      false,
    )
    expect(verifyWebhookSignature({ header, body, secret, nowSeconds: nowSeconds - 301 })).toBe(
      false,
    )
    expect(verifyWebhookSignature({ header: 'v1=abc', body, secret, nowSeconds })).toBe(false)
    expect(verifyWebhookSignature({ header: 't=1,t=2,v1=abc', body, secret, nowSeconds })).toBe(
      false,
    )
    expect(verifyWebhookSignature({ header: null, body, secret, nowSeconds })).toBe(false)
  })

  test('emits both current and previous signatures during rotation grace window', () => {
    const current = generateWebhookSigningSecret()
    const previous = generateWebhookSigningSecret()
    const body = '{"ok":true}'
    const now = new Date('2026-06-01T12:00:00Z')
    const nowSeconds = Math.floor(now.getTime() / 1000)
    const activeGraceHeader = buildSignatureHeader({
      body,
      now,
      signingSecret: encryptWebhookSecret(current),
      previousSigningSecret: {
        value: encryptWebhookSecret(previous),
        expiresAt: new Date(now.getTime() + 60_000),
      },
    })

    expect(activeGraceHeader).toBe(
      `t=${String(nowSeconds)},v1=${signWebhookPayload(current, nowSeconds, body)},v1=${signWebhookPayload(previous, nowSeconds, body)}`,
    )
    expect(
      verifyWebhookSignature({ header: activeGraceHeader, body, secret: current, nowSeconds }),
    ).toBe(true)
    expect(
      verifyWebhookSignature({ header: activeGraceHeader, body, secret: previous, nowSeconds }),
    ).toBe(true)

    const expiredGraceHeader = buildSignatureHeader({
      body,
      now,
      signingSecret: encryptWebhookSecret(current),
      previousSigningSecret: {
        value: encryptWebhookSecret(previous),
        expiresAt: now,
      },
    })

    expect(
      verifyWebhookSignature({ header: expiredGraceHeader, body, secret: current, nowSeconds }),
    ).toBe(true)
    expect(
      verifyWebhookSignature({ header: expiredGraceHeader, body, secret: previous, nowSeconds }),
    ).toBe(false)
  })

  test('returns null from sealNewWebhookSigningSecret when no encryption key is configured', () => {
    const currentKey = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY

    delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
    try {
      expect(sealNewWebhookSigningSecret()).toBeNull()
    } finally {
      process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = currentKey
    }
  })
})
