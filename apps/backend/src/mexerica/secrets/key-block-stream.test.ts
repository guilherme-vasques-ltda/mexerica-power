import { expect, test } from 'bun:test'

import { redactStreamedUpdates } from '@/lib/claude-code-preview/streamed-token-redaction'
import { redactSecrets, redactTokenShapesSync } from '@/lib/secrets/scan'

const LINE = 'aB1+cD2/eF3g'.repeat(5) + 'hI4j'
const DASHES = '-----'

function keyBlock(headers: string[], lines: number, name = 'PGP PRIVATE KEY BLOCK') {
  return [
    `${DASHES}BEGIN ${name}${DASHES}`,
    ...headers,
    '',
    ...Array<string>(lines).fill(LINE),
    'kL5mN6==',
    '=njUN',
    `${DASHES}END ${name}${DASHES}`,
  ].join('\n')
}

function streamed(text: string, size: number): string {
  const seen: string[] = []
  const live = redactStreamedUpdates((update) => {
    if (update.kind === 'text') seen.push(update.text)
  })

  for (let at = 0; at < text.length; at += size)
    live.deliver({ kind: 'text', text: text.slice(at, at + size) })
  live.flush()

  return seen.join('')
}

const BLOCKS: [string, string][] = [
  ['a comment of many words', keyBlock(['Comment: This is my own key for the mail'], 40)],
  [
    'a version and a comment',
    keyBlock(
      ['Version: GnuPG v2', 'Comment: Using GnuPG with Thunderbird - https://enigmail.net/'],
      40,
    ),
  ],
  [
    'a fingerprint in groups',
    keyBlock(['Comment: 8A32 F9D4 5C0E 11B7 22AC  90D1 4E5F 66B0 7C21 3D4E'], 40),
  ],
  [
    'an RSA block with a comment',
    keyBlock(['Comment: This is my own key for the mail'], 40, 'RSA PRIVATE KEY'),
  ],
  ['several subkeys', keyBlock(['Version: GnuPG v2'], 215)],
  ['a photo', keyBlock(['Version: GnuPG v2'], 580)],
]

for (const [name, block] of BLOCKS)
  test(`hides a key block with ${name}, whole and streamed`, async () => {
    const text = `output:\n${block}\nend`
    const outputs = [
      redactTokenShapesSync(text),
      (await redactSecrets(text)).redacted,
      ...[7, 40, 400].map((size) => streamed(text, size)),
    ]

    for (const output of outputs) {
      expect(output).not.toContain('aB1+')
      expect(output).toEndWith('\nend')
    }
  }, 60_000)

test('lets go of a PGP block that never closes', () => {
  const text = keyBlock([], 700).split(`${DASHES}END`)[0] ?? ''

  expect(streamed(text, 400).length).toBeGreaterThan(40_000)
}, 60_000)
