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

      return { version: 1, enabled: true }
    },
  },
})
const { readReplySwitch, replySuggestionChannels } = await import('./reply-suggestions.ts')

test('each call carries only what the server expects', async () => {
  const preferences = { selection: null, personalize: false, prompt: 'Use short sentences' }

  await readReplySwitch('team/1')
  await replySuggestionChannels['mexerica:setReplySwitch'](null, true)
  await replySuggestionChannels['mexerica:setReplyPreferences'](null, 'team/1', preferences)
  await replySuggestionChannels['mexerica:replySuggestions'](null, 'chat', 'm1')
  assert.deepEqual(calls, [
    ['GET', '/mexerica-reply-suggestions?teamId=team%2F1'],
    ['PUT', '/mexerica-reply-suggestions', { enabled: true }, 12_000],
    ['PUT', '/mexerica-reply-suggestions', { teamId: 'team/1', preferences }, 12_000],
    ['POST', '/mexerica-reply-suggestions', { channelId: 'chat', messageId: 'm1' }, 30_000],
  ])
})

test('an older server has no switch; any other refusal is an error', async () => {
  refuse = 404
  assert.equal(await readReplySwitch('team'), null)
  refuse = 500
  await assert.rejects(readReplySwitch('team'))
})
