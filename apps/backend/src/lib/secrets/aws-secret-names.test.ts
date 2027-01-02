import { describe, expect, test } from 'bun:test'

import { redacted } from '@/lib/agent/db/transcript-message-writes'
import { redactStreamedUpdates } from '@/lib/claude-code-preview/streamed-token-redaction'

import { redactTokenShapesSync } from './scan'

import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-updates'

const VALUE = 'Ab1/'.repeat(11)
const MARK = '[REDACTED:aws-secret]'
const INDENT = ' '.repeat(8)

const TEXTS: [string, (value: string) => string][] = [
  ...[
    'aws_secret_access_key',
    'secret_access_key',
    'aws-secret-access-key',
    'awsSecretAccessKey',
    'session_token',
    'aws-session-token',
    'awsSessionToken',
    'R2_SECRET_ACCESS_KEY',
    'MY_SESSION_TOKEN',
  ].map((name): [string, (value: string) => string] => [name, (value) => `${name}=${value}`]),
  ['a JSON pair', (value) => `{"name":"AWS_SECRET_ACCESS_KEY","value":"${value}"}`],
  [
    'JSON encoded again',
    (value) => String.raw`{\"name\":\"session_token\",\"value\":\"${value}\"}`,
  ],
  ['YAML', (value) => `- name: AWS_SECRET_ACCESS_KEY\n${INDENT}value: ${value}`],
  ['a flag', (value) => `deploy --secret-access-key ${value}`],
  ['a space', (value) => `aws configure set aws_secret_access_key ${value}`],
]

/** What the chat shows of `text` arriving `size` characters at a time. */
function streamed(text: string, size: number) {
  const seen: string[] = []
  const live = redactStreamedUpdates((update) => {
    if (update.kind === 'text') seen.push(update.text)
  })

  for (let at = 0; at < text.length; at += size)
    live.deliver({ kind: 'text', text: text.slice(at, at + size) })
  live.flush()

  return seen.join('')
}

describe('an AWS value is read with the name in front of it', () => {
  test.each(TEXTS)('%s', (_name, holding) => {
    expect(redactTokenShapesSync(`${holding(VALUE)} done`)).toBe(`${holding(MARK)} done`)
    for (const size of [1, 2, 3, 7, 11, 64])
      expect(streamed(`${holding(VALUE)} done`, size)).toBe(`${holding(MARK)} done`)
  })

  test('in the fields of a tool call, live and stored', async () => {
    const seen: OpenAbSessionUpdate[] = []
    const live = redactStreamedUpdates((update) => seen.push(update))
    const input = {
      env: [{ name: 'AWS_SECRET_ACCESS_KEY', value: VALUE }],
      R2_SECRET_ACCESS_KEY: VALUE,
      'aws-session-token': VALUE,
    }

    live.deliver({ kind: 'agent', update: { kind: 'tool', input } } as never)
    live.flush()

    expect(seen).toHaveLength(1)
    expect(JSON.stringify(seen)).not.toContain(VALUE)
    expect(JSON.stringify(await redacted([input]))).not.toContain(VALUE)
  })

  test.each([
    'the sessionToken is read from the environment before every request is signed',
    'sessionToken: string\n  value: number',
    '{"name":"AWS_SECRET_ACCESS_KEY","valueFrom":{"secretKeyRef":{"name":"aws"}}}',
  ])('and text without one stays: %s', (text) => {
    expect(redactTokenShapesSync(text)).toBe(text)
    for (const size of [1, 7]) expect(streamed(text, size)).toBe(text)
  })
})
