import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

class HttpError extends Error {
  readonly status: number
  constructor(status: number) {
    super('refused')
    this.status = status
  }
}
const calls: unknown[][] = []
let refuse: number | undefined

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError: HttpError,
    callJson: async (...args: unknown[]) => {
      calls.push(args)
      if (refuse) throw new HttpError(refuse)

      return { version: 1 }
    },
  },
})
const { chatSummaryAvailable, chatSummaryChannels } = await import('./chat-summary.ts')

test('each call carries only what the server expects', async () => {
  assert.equal(await chatSummaryAvailable(), true)
  await chatSummaryChannels['mexerica:chatSummary'](null, 'team', 'chat', 'pt-BR')
  await chatSummaryChannels['mexerica:chatSummarySources'](null, 'team', 'chat', [
    { messageId: 'a', revision: 'r' },
  ])
  assert.deepEqual(calls, [
    ['GET', '/mexerica-chat-summary'],
    [
      'POST',
      '/mexerica-chat-summary',
      { teamId: 'team', sessionId: 'chat', locale: 'pt-BR' },
      95_000,
    ],
    [
      'POST',
      '/mexerica-chat-summary/sources',
      { teamId: 'team', sessionId: 'chat', sources: [{ messageId: 'a', revision: 'r' }] },
      12_000,
    ],
  ])
})

test('an older server has no summaries; any other refusal is an error', async () => {
  refuse = 404
  assert.equal(await chatSummaryAvailable(), false)
  refuse = 500
  await assert.rejects(chatSummaryAvailable())
})
