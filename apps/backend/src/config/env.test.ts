// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, describe, expect, test } from 'bun:test'

import { bool, legacyKey, optional, optionalList } from './env'

const KEYS = [
  'MEXERICA_JWT_SECRET',
  'MEXERICA_EMAIL_FROM',
  'MEXERICA_LOCAL_STACK',
  'MEXERICA_FILE_TRANSFER_S3_BUCKET',
  'MEXERICA_INTERNAL_TOKEN_PREVIOUS_PUBLIC_KEYS_BASE64',
]

const saved = new Map<string, string | undefined>()

function setEnv(values: Record<string, string>) {
  for (const key of KEYS) {
    if (!saved.has(key)) saved.set(key, process.env[key])
    delete process.env[key]
    const legacy = legacyKey(key)

    if (!saved.has(legacy)) saved.set(legacy, process.env[legacy])
    delete process.env[legacy]
  }
  Object.assign(process.env, values)
}

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  saved.clear()
})

describe('legacy NUPHOS_* env aliases', () => {
  test('the MEXERICA_* twin is derived mechanically', () => {
    expect(legacyKey('MEXERICA_JWT_SECRET')).toBe('NUPHOS_JWT_SECRET')
    expect(legacyKey('JWT_SECRET_KEY')).toBe('JWT_SECRET_KEY')
    expect(legacyKey('ATLAS_BACKEND_URL')).toBe('ATLAS_BACKEND_URL')
  })

  test('the new name wins when both are set', () => {
    setEnv({ MEXERICA_JWT_SECRET: 'new', NUPHOS_JWT_SECRET: 'old' })

    expect(optional('MEXERICA_JWT_SECRET')).toBe('new')
  })

  test('the legacy name is read when the new one is absent or empty', () => {
    setEnv({ NUPHOS_EMAIL_FROM: 'legacy@example.com' })

    expect(optional('MEXERICA_EMAIL_FROM')).toBe('legacy@example.com')

    setEnv({ MEXERICA_EMAIL_FROM: '', NUPHOS_EMAIL_FROM: 'legacy@example.com' })

    expect(optional('MEXERICA_EMAIL_FROM')).toBe('legacy@example.com')
  })

  test('bool and optionalList fall back the same way', () => {
    setEnv({ NUPHOS_LOCAL_STACK: 'true', NUPHOS_INTERNAL_TOKEN_PREVIOUS_PUBLIC_KEYS_BASE64: 'a,b' })

    expect(bool('MEXERICA_LOCAL_STACK', false)).toBe(true)
    expect(optionalList('MEXERICA_INTERNAL_TOKEN_PREVIOUS_PUBLIC_KEYS_BASE64')).toEqual(['a', 'b'])
  })

  test('a non-brand key is unaffected by the alias', () => {
    setEnv({})

    expect(optional('JWT_SECRET_KEY')).toBeUndefined()
    process.env.JWT_SECRET_KEY = 'kept'
    expect(optional('JWT_SECRET_KEY')).toBe('kept')
    delete process.env.JWT_SECRET_KEY
  })
})
