import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import {
  openSessionValue,
  sealSessionValue,
  sessionSealKeys,
  SessionKeyError,
} from './session-crypto'
import { memorySealedRows, sealedSessionVault } from './session-vault'

const keyA = randomBytes(32).toString('hex')
const keyB = randomBytes(32).toString('base64')

describe('session sealing', () => {
  test('seals and opens; the value never appears in the envelope', () => {
    const keys = sessionSealKeys(keyA)
    const sealed = sealSessionValue(keys, 'ctx', '{"noiseKey":"secret-bytes"}')

    expect(JSON.stringify(sealed)).not.toContain('secret-bytes')
    expect(openSessionValue(keys, 'ctx', sealed)).toEqual({
      plaintext: '{"noiseKey":"secret-bytes"}',
      stale: false,
    })
  })

  test('a value moved to another account or key does not open', () => {
    const keys = sessionSealKeys(keyA)
    const sealed = sealSessionValue(keys, 'bot_a\ncreds', 'x')

    expect(() => openSessionValue(keys, 'bot_b\ncreds', sealed)).toThrow(SessionKeyError)
  })

  test('a tampered value does not open', () => {
    const keys = sessionSealKeys(keyA)
    const sealed = sealSessionValue(keys, 'ctx', 'value')
    const bytes = Buffer.from(sealed.ciphertext, 'base64')

    bytes[0] = (bytes[0] ?? 0) ^ 1
    expect(() =>
      openSessionValue(keys, 'ctx', { ...sealed, ciphertext: bytes.toString('base64') }),
    ).toThrow(SessionKeyError)
  })

  test('rotation: the previous key still opens and marks the value stale', () => {
    const old = sealSessionValue(sessionSealKeys(keyA), 'ctx', 'value')
    const rotated = sessionSealKeys(keyB, keyA)

    expect(openSessionValue(rotated, 'ctx', old)).toEqual({ plaintext: 'value', stale: true })
    expect(() => openSessionValue(sessionSealKeys(keyB), 'ctx', old)).toThrow(SessionKeyError)
  })

  test('missing or short keys are refused', () => {
    expect(() => sessionSealKeys()).toThrow(SessionKeyError)
    expect(() => sessionSealKeys('abc')).toThrow(SessionKeyError)
  })
})

describe('session vault', () => {
  test('stores sealed rows, deletes nulls, and clears one account only', async () => {
    const rows = memorySealedRows()
    const vault = sealedSessionVault(rows, () => sessionSealKeys(keyA))

    await vault.write('bot_a', { creds: 'C', 'pre-key:1': 'P' })
    await vault.write('bot_b', { creds: 'other' })
    await vault.write('bot_a', { 'pre-key:1': null })
    expect(await vault.read('bot_a', ['creds', 'pre-key:1'])).toEqual({
      creds: 'C',
      'pre-key:1': null,
    })
    expect([...rows.rows.values()].some((row) => JSON.stringify(row).includes('"C"'))).toBe(false)
    await vault.clear('bot_a')
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
    expect(await vault.read('bot_b', ['creds'])).toEqual({ creds: 'other' })
  })

  test('values sealed with the previous key are re-sealed on read', async () => {
    const rows = memorySealedRows()

    await sealedSessionVault(rows, () => sessionSealKeys(keyA)).write('bot_a', { creds: 'C' })
    const rotated = sealedSessionVault(rows, () => sessionSealKeys(keyB, keyA))

    expect(await rotated.read('bot_a', ['creds'])).toEqual({ creds: 'C' })
    expect(
      await sealedSessionVault(rows, () => sessionSealKeys(keyB)).read('bot_a', ['creds']),
    ).toEqual({ creds: 'C' })
  })
})
