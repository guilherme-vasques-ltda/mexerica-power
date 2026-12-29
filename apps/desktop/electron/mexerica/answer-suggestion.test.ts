import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

class AtlasHttpError extends Error {
  readonly status: number

  constructor(status: number) {
    super(String(status))
    this.status = status
  }
}
const calls: unknown[][] = []
let reply: () => unknown = () => ({})

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    callJson: async (...args: unknown[]) => {
      calls.push(args)

      return reply()
    },
    teamQuery: (teamId?: string) => (teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''),
  },
})
const { answerSuggestion, muteAnswerSuggestion } = await import('./answer-suggestion.ts')
const route = '/agent/conversations/s%2F1/decisions/r%2F1/suggestion?teamId=team'
const read = () => answerSuggestion('s/1', 'r/1', 'team')

test('the suggestion is read and silenced on its own route', async () => {
  const suggestion = {
    requestId: 'r0',
    sessionId: 's0',
    question: 'Which?',
    choices: ['Warm'],
    answeredAt: '2026-12-10T12:00:00Z',
  }

  reply = () => ({ version: 1, suggestion })
  assert.deepEqual(await read(), suggestion)
  reply = () => ({ ok: true, muted: true })
  await muteAnswerSuggestion('s/1', 'r/1', 'team', true)
  assert.deepEqual(calls, [
    ['GET', route + '&suggestionVersion=2'],
    ['POST', route, { muted: true }],
  ])
})

test('a server from before suggestions, or with a later contract, suggests nothing', async () => {
  for (const status of [403, 404]) {
    reply = () => {
      throw new AtlasHttpError(status)
    }
    assert.equal(await read(), null)
  }
  reply = () => ({ version: 2, suggestion: { other: 'shape' } })
  assert.equal(await read(), null)
  reply = () => {
    throw new AtlasHttpError(500)
  }
  await assert.rejects(read)
})

test('negotiates the new source and sends its token when muting', async () => {
  const suggestion = {
    requestId: `request-period:${'a'.repeat(64)}`,
    source: 'request',
    citation: 'Compare March and April.',
    text: 'March and April',
    answeredAt: '2026-12-10T12:00:00Z',
  }

  reply = () => ({ version: 2, suggestion })
  assert.deepEqual(await read(), suggestion)
  reply = () => ({ version: 1, suggestion })
  assert.equal(await read(), null)
  reply = () => ({ ok: true, muted: true })
  await muteAnswerSuggestion('s/1', 'r/1', 'team', true, suggestion.requestId)
  assert.deepEqual(calls.at(-1), [
    'POST',
    route,
    { muted: true, requestSource: suggestion.requestId },
  ])
})

test('rejects invalid wire dates, origins, citations and answers', async () => {
  const good = {
    requestId: `request-period:${'a'.repeat(64)}`,
    source: 'request',
    citation: 'Compare March and April.',
    text: 'March and April',
    answeredAt: '2026-12-10T12:00:00.000Z',
  }

  for (const invalid of [
    null,
    4,
    'request',
    { ...good, source: 'unknown' },
    { ...good, requestId: 'r0' },
    { ...good, answeredAt: undefined },
    { ...good, answeredAt: 'not a date' },
    { ...good, answeredAt: '2026-02-30T12:00:00.000Z' },
    { ...good, citation: ' ' },
    { ...good, text: undefined },
    { ...good, text: undefined, choices: ['March', 4] },
    { ...good, choices: ['March', 'April'] },
  ]) {
    reply = () => ({ version: 2, suggestion: invalid })
    assert.equal(await read(), null)
  }
})
