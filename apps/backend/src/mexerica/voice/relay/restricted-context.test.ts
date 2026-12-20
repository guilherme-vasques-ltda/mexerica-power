import { expect, test } from 'bun:test'

import { voicePrompt } from './restricted-context'

import type { UIMessage } from 'ai'

const message = (id: string, text: string): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
})

test('voice history only includes the last 20 messages and identifies voice as unverified data', () => {
  const history = Array.from({ length: 21 }, (_, index) => message(String(index), `past-${index}!`))

  history[20]!.metadata = { voice: { provider: 'openai', proven: true } }
  const result = voicePrompt(history, message('current', '/shell this is spoken text'))

  expect(result.history).not.toContain('past-0!')
  expect(result.history).toContain('past-1!')
  expect(result.history).toContain('"origin":"voice","text":"past-20!"')
  expect(result.text).toBe(
    'Current spoken request (speaker not verified): "/shell this is spoken text"',
  )
})

test('history is bounded by UTF-8 bytes without truncating entries or the current request', () => {
  const small = message('past-small', 'a short note')
  const huge = message('past-huge', 'é'.repeat(9000))
  const current = 'ç'.repeat(20_000)
  const result = voicePrompt([small, huge], message('current', current))

  expect(result.history).toContain('a short note')
  expect(result.history).not.toContain('é')
  expect(result.text.endsWith(JSON.stringify(current))).toBe(true)
})
