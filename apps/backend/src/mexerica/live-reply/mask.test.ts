import { describe, expect, test } from 'bun:test'

import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { redactTokenShapes } from '@/lib/secrets/scan'

import { maskedSoFar } from './mask'

// Every key below is made up and put together here, so no scanner takes one for a real one.
const MIXED = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2W3x4Y5z6A7b8C9d0E1f2G3h4I5j6K7l8M9n0P1q2'
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ'
const HEX = '0123456789abcdef'.repeat(4)
const HIDDEN = '\u200b'
const block = (kind: string, lines: string[]) =>
  [`-----BEGIN ${kind}PRIVATE KEY-----`, ...lines, `-----END ${kind}PRIVATE KEY-----`].join('\n')
const part = (text: string) => Buffer.from(text).toString('base64url')
const JWT = [part('{"alg":"HS256","typ":"JWT"}'), part('{"sub":"1234567890"}'), MIXED].join('.')

const KEYS: Record<string, string> = {
  github: `ghp_${MIXED.slice(0, 36)}`,
  'github app': `ghs_12345_${JWT}`,
  'aws id': `AKIA0123456789ABCDEF`,
  'aws secret by its name': `aws_secret_access_key = ${MIXED.slice(0, 40)}`,
  'aws secret on the next line': `aws_secret_access_key:\n  '${MIXED.slice(0, 40)}'`,
  'another cloud by the same name': `R2_SECRET_ACCESS_KEY="${MIXED.slice(0, 40)}"`,
  'session token': `"SessionToken": "${MIXED}"`,
  jwt: JWT,
  'server session': `nus_${MIXED.slice(0, 44)}`,
  'skills token': `nuphos-runtime-skills-v1.${JWT}`,
  slack: `xoxb-123456789012-1234567890123-${MIXED.slice(0, 24)}`,
  'slack address': `https://hooks.slack.com/services/T01234567/B01234567/${MIXED.slice(0, 24)}`,
  telegram: `1234567890:AA${MIXED.slice(0, 33)}`,
  'telegram address': `https://api.telegram.org/bot1234567890%3AAA${MIXED.slice(0, 33)}/getMe`,
  sendgrid: `SG.${MIXED.slice(0, 22)}.${MIXED.slice(0, 43)}`,
  openai: `sk-${MIXED.slice(0, 48)}`,
  anthropic: `sk-ant-api03-${MIXED}`,
  npm: `npm_${MIXED.slice(0, 36)}`,
  stripe: `sk_live_${MIXED.slice(0, 24)}`,
  huggingface: `hf_${LETTERS.slice(0, 34)}`,
  databricks: `dapi${HEX.slice(0, 32)}-2`,
  google: `AIza${MIXED.slice(0, 35)}`,
  bearer: `Bearer\n\t${MIXED.slice(0, 36)}`,
  'key block': block('', [MIXED.slice(0, 64), MIXED.slice(3, 67)]),
  'key block of short lines': block(
    '',
    Array.from({ length: 12 }, (_, n) => MIXED.slice(n, n + 12)),
  ),
  'key block with words': block('RSA ', ['Proc-Type: 4,ENCRYPTED', 'a b c d e f g h i j', MIXED]),
  'long key block': block(
    'RSA ',
    Array.from({ length: 140 }, (_, n) => MIXED.slice(n % 20, (n % 20) + 64)),
  ),
  'key block in JSON': JSON.stringify({ key: block('', [MIXED.slice(0, 64)]) }),
}
const TEXTS: Record<string, (key: string) => string> = {
  'on its own line': (key) => `Aqui está:\n${key}\ne mais nada.`,
  'before a full stop': (key) => `A chave é ${key}. Depois, siga.`,
  'in quotes': (key) => `use \`${key}\` ou "${key}", certo?`,
  'in JSON': (key) => JSON.stringify({ a: key, b: 2 }),
  'after a written escape': (key) => `diz \\n${key}\\tfim`,
  'in an address': (key) => `veja https://x.y/?q=${encodeURIComponent(key)}&z=1 e pronto`,
  'with hidden characters': (key) =>
    `Aqui ${key.slice(0, 2)}${HIDDEN}${key.slice(2, 9)}${HIDDEN}${key.slice(9)} e mais`,
  'in text without spaces': (key) => `密钥是${key}，请保存。`,
  'at the end': (key) => `Fim: ${key}`,
}

describe('at every cut, a draft is the start of the text that is stored', () => {
  for (const [kind, key] of Object.entries(KEYS))
    test.each(Object.entries(TEXTS))(`${kind} %s`, async (_, textWith) => {
      const post = textWith(key)
      const stored = await redactTokenShapes(redactSignedTokens(post))

      // Long texts are cut at every 37th place: each cut masks the whole text again.
      for (let end = 1; end <= post.length; end += post.length > 2_000 ? 37 : 1) {
        const shown = await maskedSoFar(post.slice(0, end))

        expect([end, stored.startsWith(shown.trimEnd()) || shown]).toEqual([end, true])
      }
      expect(await maskedSoFar(post, true)).toBe(stored)
    })

  test('the keys above are ones the stored post hides', async () => {
    for (const [kind, key] of Object.entries(KEYS)) {
      const stored = await redactTokenShapes(redactSignedTokens(`Aqui:\n${key}\nfim`))

      expect([kind, /REDACTED|redacted/.test(stored)]).toEqual([kind, true])
    }
  })
})

test('ordinary text, a list and a public certificate keep growing', async () => {
  expect(await maskedSoFar('Olá, tudo bem? Vou ')).toBe('Olá, tudo bem? Vou ')
  expect(await maskedSoFar('- um\n- dois\n- tr')).toBe('- um\n- dois\n- ')
  expect(await maskedSoFar('-----BEGIN CERTIFICATE-----\nMIIB\nfim ')).toContain('MIIB')
})
