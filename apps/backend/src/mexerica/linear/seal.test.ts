import { afterEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { openKey, sealAvailable, sealKey } from './seal'

const saved = { ...config.byos.linear }

afterEach(() => {
  Object.assign(config.byos.linear, saved)
})

describe('Linear key sealing', () => {
  test('seals AES-256-GCM bound to the record and field, and opens only there', () => {
    config.byos.linear.encryptionKey = 'a'.repeat(64)
    config.byos.linear.encryptionKeyId = 'default'
    const key = 'lin_api_SINTETICO_BANCO_1234567890'
    const envelope = sealKey(key, 'linear-key:abc:token')

    expect(envelope).toMatchObject({ v: 1, alg: 'A256GCM', keyId: 'default' })
    expect(JSON.stringify(envelope)).not.toContain(key)
    expect(openKey(envelope, 'linear-key:abc:token')).toBe(key)
    expect(() => openKey(envelope, 'linear-key:def:token')).toThrow('Connect this Linear account')
    expect(() =>
      openKey(
        { ...envelope, authTag: Buffer.alloc(16, 7).toString('base64') },
        'linear-key:abc:token',
      ),
    ).toThrow('Connect this Linear account')
    expect(sealAvailable()).toBe(true)
  })

  test('without a usable cipher key, sealing is unavailable (503) and keys capability is off', () => {
    config.byos.linear.encryptionKey = undefined
    config.byos.linear.encryptionKeyId = 'default'

    expect(sealAvailable()).toBe(false)
    expect(() => sealKey('lin_api_SINTETICO_X_1234567890', 'linear-key:abc:token')).toThrow(
      'Linear is not configured',
    )
    try {
      sealKey('lin_api_SINTETICO_X_1234567890', 'linear-key:abc:token')
    } catch (error) {
      expect(error).toMatchObject({ status: 503, code: 'linear_unavailable' })
    }
    config.byos.linear.encryptionKey = 'not-a-key'
    expect(sealAvailable()).toBe(false)
  })
})
