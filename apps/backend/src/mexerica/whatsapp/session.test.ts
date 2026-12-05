import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { sessionRequest } from './bridge-session'
import {
  openSessionValue,
  sealSessionValue,
  sessionSealKeys,
  SessionKeyError,
} from './session-crypto'
import {
  memorySealedRows,
  RETIRED_SEQ,
  retireSession,
  sealedSessionVault,
  sessionAccount,
  sessionSeq,
} from './session-vault'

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

    await vault.write('bot_a', { creds: 'C', 'pre-key:1': 'P' }, 1)
    await vault.write('bot_b', { creds: 'other' }, 1)
    await vault.write('bot_a', { 'pre-key:1': null }, 2)
    expect(await vault.read('bot_a', ['creds', 'pre-key:1'])).toEqual({
      creds: 'C',
      'pre-key:1': null,
    })
    expect([...rows.rows.values()].some((row) => JSON.stringify(row).includes('"C"'))).toBe(false)
    await vault.clear('bot_a', 3)
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
    expect(await vault.read('bot_b', ['creds'])).toEqual({ creds: 'other' })
  })

  test('a late older write never replaces a newer one or survives a clear', async () => {
    const rows = memorySealedRows()
    const vault = sealedSessionVault(rows, () => sessionSealKeys(keyA))

    await vault.write('bot_a', { creds: 'new' }, 20)
    await vault.write('bot_a', { creds: 'old' }, 10)
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: 'new' })

    await vault.write('bot_a', { 'pre-key:1': null }, 30)
    await vault.write('bot_a', { 'pre-key:1': 'resurrected' }, 25)
    expect(await vault.read('bot_a', ['pre-key:1'])).toEqual({ 'pre-key:1': null })

    await vault.clear('bot_a', 40)
    await vault.write('bot_a', { creds: 'from the replaced connection' }, 35)
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
    await vault.write('bot_a', { creds: 'paired again' }, 50)
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: 'paired again' })
  })

  test('a late row left behind by a write that stopped halfway is never read', async () => {
    const rows = memorySealedRows()
    const vault = sealedSessionVault(rows, () => sessionSealKeys(keyA))

    await vault.write('bot_a', { creds: 'revoked' }, 10)
    await vault.clear('bot_a', 40)
    await vault.write('bot_a', { creds: 'late' }, 35)
    const late = sealSessionValue(sessionSealKeys(keyA), 'mexerica-whatsapp\nbot_a\ncreds', 'late')

    await rows.put('bot_a', 'creds', late, 35)
    expect(rows.rows.size).toBe(1)
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
  })

  test('sequence numbers keep growing', () => {
    const first = sessionSeq()

    expect(sessionSeq()).toBeGreaterThan(first)
    expect(first).toBeGreaterThanOrEqual(Date.now() * 1000 - 1_000_000)
  })

  test('values sealed with the previous key are re-sealed on read', async () => {
    const rows = memorySealedRows()

    await sealedSessionVault(rows, () => sessionSealKeys(keyA)).write('bot_a', { creds: 'C' }, 1)
    const rotated = sealedSessionVault(rows, () => sessionSealKeys(keyB, keyA))

    expect(await rotated.read('bot_a', ['creds'])).toEqual({ creds: 'C' })
    expect(
      await sealedSessionVault(rows, () => sessionSealKeys(keyB)).read('bot_a', ['creds']),
    ).toEqual({ creds: 'C' })
  })

  describe('session requests by attempt', () => {
    test('each generation reads, writes and clears its own rows', async () => {
      const rows = memorySealedRows()
      const vault = sealedSessionVault(rows, () => sessionSealKeys(keyA))
      const run = async (method: string, params: object) => {
        const request = sessionRequest(vault, method, params)

        if (request instanceof Error) throw request

        return request.run()
      }

      await run('auth.write', {
        account: 'bot_a',
        generation: 3,
        values: { creds: 'three' },
        seq: 5,
      })
      await run('auth.write', {
        account: 'bot_a',
        generation: 4,
        values: { creds: 'four' },
        seq: 6,
      })
      await run('auth.clear', { account: 'bot_a', generation: 3, seq: 7 })
      expect(await run('auth.read', { account: 'bot_a', generation: 4, keys: ['creds'] })).toEqual({
        values: { creds: 'four' },
      })
      expect(await vault.read(sessionAccount('bot_a', 3), ['creds'])).toEqual({ creds: null })
      expect(
        sessionRequest(vault, 'auth.read', { account: 'bot_a', generation: -1, keys: [] }),
      ).toBeInstanceOf(Error)
      expect(sessionAccount('bot_a', 0)).toBe('bot_a')
    })
  })

  test('the retirement mark is reserved: the bridge cannot send it, and nothing writes at it', async () => {
    const vault = sealedSessionVault(memorySealedRows(), () =>
      sessionSealKeys(randomBytes(32).toString('hex')),
    )
    const values = { creds: 'C' }

    for (const method of ['auth.write', 'auth.clear']) {
      expect(
        sessionRequest(vault, method, { account: 'bot_a', values, seq: RETIRED_SEQ }),
      ).toBeInstanceOf(Error)
    }
    await retireSession(vault, 'bot_a', 0)
    await vault.write('bot_a', values, RETIRED_SEQ)
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
  })
})
