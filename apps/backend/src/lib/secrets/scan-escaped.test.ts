import { describe, expect, test } from 'bun:test'

import { redactSecrets, redactSecretsSync, redactTokenShapes, redactTokenShapesSync } from './scan'

describe('a token right after a percent escape', () => {
  const tokens = {
    aws: `AKIA${'A1B2'.repeat(4)}`,
    github: `ghp_${'a1B2'.repeat(9)}`,
    jwt: `eyJ${'a1B2'.repeat(6)}.eyJ${'c3D4'.repeat(9)}.${'e5F6'.repeat(10)}`,
  }

  test.each(Object.entries(tokens))('%s is redacted by every scan', async (_kind, token) => {
    const text = `https://example.com/?next=a%3D${token}%26b%3D1`

    for (const out of [
      redactSecretsSync(text),
      redactTokenShapesSync(text),
      await redactTokenShapes(text),
      (await redactSecrets(text)).redacted,
    ]) {
      expect(out).not.toContain(token)
      expect(out).toContain('https://example.com/?next=a%3D')
    }
  })

  test('an ordinary escaped address stays as it is', () => {
    const text = 'https://example.com/?next=%2Fdocs%2Fstart%3Fpage%3D2'

    expect(redactSecretsSync(text)).toBe(text)
  })
})
