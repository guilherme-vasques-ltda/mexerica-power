import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const sent: unknown[][] = []

mock.module('./voice-request.ts', {
  namedExports: {
    voiceRequest: async (...args: unknown[]) => {
      sent.push(args)
    },
  },
})

const { botVoiceChannels: voice } = await import('./bot-voice.ts')

test('desktop voice areas use scoped routes, revisions and independent area payloads', async () => {
  await voice['mexerica:botVoiceArea'](undefined, 'team/1', 'bot/1', 'readAloud')
  await voice['mexerica:botVoiceAreaList'](undefined, 'team/1', 'live', ['bot/1', 'bot/2'])
  await voice['mexerica:saveBotVoiceArea'](undefined, 'team/1', 'bot/1', 'live', {
    value: { enabled: false, choice: null },
    ifRevision: 'opaque',
    tools: { transcription: true, translation: false },
  })
  await voice['mexerica:saveBotVoiceAreaBatch'](undefined, 'team/1', 'tools', {
    value: { transcription: true, translation: false },
    bots: [{ botId: 'bot/2', ifRevision: 'new' }],
  })
  await voice['mexerica:saveBotVoiceArea'](undefined, 'team/1', 'bot/2', 'tools', {
    value: null,
    ifRevision: 'after-save',
  })
  assert.deepEqual(sent, [
    ['GET', '/mexerica-voice/bots/bot%2F1/settings/readAloud?teamId=team%2F1', undefined, 200],
    [
      'GET',
      '/mexerica-voice/bots/settings/live?teamId=team%2F1&ids=bot%2F1,bot%2F2',
      undefined,
      200,
    ],
    [
      'PATCH',
      '/mexerica-voice/bots/bot%2F1/settings/live?teamId=team%2F1',
      { value: { enabled: false, choice: null }, ifRevision: 'opaque' },
      200,
    ],
    [
      'POST',
      '/mexerica-voice/bots/settings/tools/batch?teamId=team%2F1',
      {
        value: { transcription: true, translation: false },
        bots: [{ botId: 'bot/2', ifRevision: 'new' }],
      },
      200,
    ],
    [
      'PATCH',
      '/mexerica-voice/bots/bot%2F2/settings/tools?teamId=team%2F1',
      { value: null, ifRevision: 'after-save' },
      200,
    ],
  ])
})
