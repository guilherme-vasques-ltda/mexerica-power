import { createCipheriv, randomBytes } from 'node:crypto'

import { afterEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { BINDING_SEALERS, findEnvelopes, planRewrap, transcriptionKeySealer } from './rewrap'
import {
  decryptLinearSecret,
  decryptCustomMcpSecret,
  decryptGrafanaSecret,
  decryptWebhookSecret,
  encryptCustomMcpSecret,
  encryptGrafanaSecret,
  encryptWebhookSecret,
} from './secrets'

import type { EncryptedSecret } from './secrets'

const OLD = 'bb'.repeat(32)

function sealWith(hexKey: string, plaintext: string): EncryptedSecret {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hexKey, 'hex'), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

  return {
    v: 1,
    alg: 'A256GCM',
    keyId: 'default',
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }
}

afterEach(() => {
  delete process.env.GRAFANA_BYOK_ENCRYPTION_KEY_PREVIOUS
  delete process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY
  delete process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY_PREVIOUS
  delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
  delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS
  delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
  delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY_PREVIOUS
})

describe('findEnvelopes', () => {
  test('walks arrays and nested objects but not BSON values', () => {
    const envelope = sealWith(OLD, 'x')

    expect(
      findEnvelopes(
        [
          {
            id: new ObjectId(),
            oauth: { encryptedAccessToken: envelope, refresh: null },
            at: new Date(),
          },
        ],
        'cloudflareAccounts',
      ),
    ).toEqual([{ path: 'cloudflareAccounts.0.oauth.encryptedAccessToken', envelope }])
  })
})

describe('planRewrap', () => {
  test('moves only envelopes the previous key opens, by the owning field', () => {
    process.env.GRAFANA_BYOK_ENCRYPTION_KEY_PREVIOUS = OLD
    const old = sealWith(OLD, 'glsa_old')
    const current = encryptGrafanaSecret('glsa_current')
    const doc = {
      _id: new ObjectId(),
      grafanaInstances: [
        { id: new ObjectId(), encryptedSaToken: old },
        { id: new ObjectId(), encryptedSaToken: current },
        { id: new ObjectId(), encryptedSaToken: sealWith('cc'.repeat(32), 'lost') },
      ],
      awsRoles: [{ legacy: old }],
      updatedAt: new Date(),
    }

    const { counts, updates } = planRewrap(doc, (field) => BINDING_SEALERS[field])

    expect(counts).toEqual({ current: 1, rewrapped: 0, failed: 1, unmapped: 1, raced: 0 })
    expect(updates.map((u) => u.path)).toEqual(['grafanaInstances.0.encryptedSaToken'])
    expect(updates[0]!.from).toBe(old)

    delete process.env.GRAFANA_BYOK_ENCRYPTION_KEY_PREVIOUS
    expect(decryptGrafanaSecret(updates[0]!.to)).toBe('glsa_old')
  })

  test('rewraps team_mcp_servers headers sealed with CUSTOM_MCP_BYOK_ENCRYPTION_KEY_PREVIOUS', () => {
    process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = 'aa'.repeat(32)
    process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY_PREVIOUS = OLD
    const oldHeader = sealWith(OLD, 'Bearer old-mcp-secret')
    const currentHeader = encryptCustomMcpSecret('Bearer current-mcp-secret')
    const doc = {
      _id: new ObjectId(),
      teamId: 'team-1',
      name: 'homelab',
      url: 'https://mcp.example.com/mcp',
      headers: [
        { name: 'Authorization', value: oldHeader },
        { name: 'X-Current', value: currentHeader },
      ],
    }

    const { counts, updates } = planRewrap(doc, (field) =>
      field === 'headers' ? 'customMcp' : undefined,
    )

    expect(counts).toEqual({ current: 1, rewrapped: 0, failed: 0, unmapped: 0, raced: 0 })
    expect(updates.map((u) => u.path)).toEqual(['headers.0.value'])

    delete process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY_PREVIOUS
    expect(decryptCustomMcpSecret(updates[0]!.to)).toBe('Bearer old-mcp-secret')
  })
})

test('a transcription key and the candidate waiting to replace it are both rewrapped', () => {
  process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
  process.env.LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS = OLD
  const doc = {
    _id: new ObjectId(),
    userId: new ObjectId(),
    provider: 'mamute',
    secret: sealWith(OLD, 'saved-key'),
    revision: 'r1',
    candidate: { secret: sealWith(OLD, 'candidate-key'), revision: 'r2', expiresAt: new Date() },
  }

  const { updates } = planRewrap(doc, transcriptionKeySealer())

  expect(updates.map((u) => u.path).sort((a, b) => a.localeCompare(b))).toEqual([
    'candidate.secret',
    'secret',
  ])
  delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY_PREVIOUS
  expect(updates.map((u) => decryptLinearSecret(u.to)).sort((a, b) => a.localeCompare(b))).toEqual([
    'candidate-key',
    'saved-key',
  ])
})

test('team_webhooks headers, signingSecret, and previousSigningSecret are all rewrapped', () => {
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'aa'.repeat(32)
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY_PREVIOUS = OLD
  const doc = {
    _id: new ObjectId(),
    teamId: 'team-1',
    headers: [{ name: 'Authorization', value: sealWith(OLD, 'Bearer old') }],
    signingSecret: sealWith(OLD, 'whsec_current'),
    previousSigningSecret: { value: sealWith(OLD, 'whsec_prev'), expiresAt: new Date() },
    currentHeader: encryptWebhookSecret('Bearer fresh'),
  }
  const fields = new Set(['headers', 'signingSecret', 'previousSigningSecret'])
  const { updates } = planRewrap(doc, (field) => (fields.has(field) ? 'webhooks' : undefined))

  expect(updates.map((u) => u.path).sort((a, b) => a.localeCompare(b))).toEqual([
    'headers.0.value',
    'previousSigningSecret.value',
    'signingSecret',
  ])
  delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY_PREVIOUS
  expect(updates.map((u) => decryptWebhookSecret(u.to)).sort((a, b) => a.localeCompare(b))).toEqual(
    ['Bearer old', 'whsec_current', 'whsec_prev'],
  )
})
