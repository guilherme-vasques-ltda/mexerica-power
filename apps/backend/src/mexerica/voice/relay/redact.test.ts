import { describe, expect, test } from 'bun:test'

import { LONG_CODE_TEXT, REDACTED_MAX, forProvider } from './redact'

const SECRETS = {
  openai: ['sk-proj', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0'].join('-'),
  github: ['ghp', 'Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Jh1Gf0EdCbA'].join('_'),
  pem: [
    '-----BEGIN RSA PRIVATE KEY-----',
    'MIIEowIBAAKCAQEA1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5',
    '-----END RSA PRIVATE KEY-----',
  ].join('\n'),
  url: ['https://admin', 'hunter2Pass@db.example.test/app'].join(':'),
  env: ['DATABASE_PASSWORD', 'pR0d-S3cr3t-V4lu3-x9y8z7'].join('='),
  code: '9f8e7d6c5b4a39281706f5e4d3c2b1a098f7e6d5',
}

describe('the one way text reaches a provider', () => {
  test.each(Object.entries(SECRETS))(
    'a planted %s never reaches the provider',
    async (_kind, secret) => {
      for (const kind of ['update', 'message', 'card', 'request'] as const) {
        const out = await forProvider(`The Bot says: here it is ${secret} and that is all.`, kind)

        expect(out).not.toContain(secret)
        expect(out).toContain('The Bot says')
      }
    },
  )

  test('long random codes are hidden, plain long words are kept', async () => {
    expect(
      await forProvider('commit a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0', 'update'),
    ).toContain(LONG_CODE_TEXT)
    expect(String(await forProvider('internationalization_configuration_value', 'update'))).toBe(
      'internationalization_configuration_value',
    )
  })

  test('text is cut after redacting, so no secret is left half cut', async () => {
    const out = await forProvider(`${'a '.repeat(140)}${SECRETS.github}`, 'card')

    expect(out.length).toBeLessThanOrEqual(REDACTED_MAX.card)
    expect(out).not.toContain(SECRETS.github.slice(0, 12))
    expect(out.endsWith('(the rest is in the chat)')).toBe(true)
  })
})
