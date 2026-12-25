import { describe, expect, test } from 'bun:test'

import {
  findEmbeddedSecret,
  redactSecrets,
  redactSecretsSync,
  redactTokenShapes,
  redactTokenShapesSync,
} from './scan'

describe('a token right after a percent escape', () => {
  const tokens = {
    aws: `AKIA${'A1B2'.repeat(4)}`,
    github: `ghp_${'a1B2'.repeat(9)}`,
    jwt: `eyJ${'a1B2'.repeat(6)}.eyJ${'c3D4'.repeat(9)}.${'e5F6'.repeat(10)}`,
  }

  test.each(Object.entries(tokens))('%s is redacted by every scan', async (_kind, token) => {
    for (const [before, after] of [
      ['https://example.com/?next=a%3D', '%26b%3D1'],
      ['https://example.com/?next=a%253D', '%2526b%253D1'],
    ] as const) {
      const text = `${before}${token}${after}`

      for (const out of [
        redactSecretsSync(text),
        redactTokenShapesSync(text),
        await redactTokenShapes(text),
        (await redactSecrets(text)).redacted,
      ]) {
        expect(out).not.toContain(token)
        expect(out).toContain(before)
      }
    }
  })

  const presetTokens = {
    npm: ['npm_', 'a1B2'.repeat(9)].join(''),
    githubPat: ['github_pat_', 'a1B2c3D4e5F6g7H8i9J0k1', '_', 'a1B2'.repeat(14), 'c3D'].join(''),
    gitlab: ['glpat-', 'a1B2'.repeat(5)].join(''),
    linear: ['lin_api_', 'a1B2'.repeat(10)].join(''),
    stripe: ['sk_live_', 'a1B2'.repeat(6)].join(''),
    shopify: ['shpat_', 'a1b2'.repeat(8)].join(''),
    huggingface: ['hf_', 'aBcD'.repeat(8), 'eF'].join(''),
    groq: ['gsk_', 'a1B2'.repeat(13)].join(''),
    figma: ['figd_', 'a1B2'.repeat(10)].join(''),
  }

  test.each(Object.entries(presetTokens))('%s is redacted too', async (_kind, token) => {
    for (const before of [
      'value ',
      'https://example.com/?next=a%3D',
      'a%2f',
      'x%20',
      'a%253D',
      'a%252f',
    ]) {
      const text = `${before}${token}%26b%3D1`

      expect([before, await redactTokenShapes(text)]).not.toEqual([before, text])
      expect(await redactTokenShapes(text)).not.toContain(token)
      expect((await redactSecrets(text)).redacted).not.toContain(token)
      expect(redactTokenShapesSync(text)).not.toContain(token)
      expect(redactSecretsSync(text)).not.toContain(token)
      expect(await findEmbeddedSecret(text)).not.toBeNull()
    }
  })

  test('in a long text, on either side of where it is cut to be read', async () => {
    const token = presetTokens.npm

    for (const at of [31_900, 31_990, 31_999, 32_010, 40_000]) {
      const text = `${'a%20'.repeat(at / 4)}%3D${token}%26${'b%20'.repeat(2_000)}`

      expect(await redactTokenShapes(text)).not.toContain(token)
    }
  })

  test('an ordinary escaped address stays as it is', async () => {
    const text = 'https://example.com/?next=%2Fdocs%2Fstart%3Fpage%3D2'

    expect(redactSecretsSync(text)).toBe(text)
    expect((await redactSecrets(text)).redacted).toBe(text)
  })
})
