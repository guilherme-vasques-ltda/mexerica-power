import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

test('reading a chat asks the server for the replies that failed, on the probe too', async () => {
  const paths: string[] = []

  mock.module('../agent/http.ts', {
    namedExports: {
      AtlasHttpError: class AtlasHttpError extends Error {},
      callJson: async (_method: string, path: string) => {
        paths.push(path)

        return {}
      },
      teamQuery: () => '',
    },
  })
  const { getConversation } = await import('../agent/conversations.ts')

  await getConversation('chat/1', 'team-a', { tail: 1, messages: 'omit' })
  await getConversation('chat-2')
  assert.deepEqual(paths, [
    '/agent/conversations/chat%2F1?teamId=team-a&tail=1&messages=omit&replyFailures=include',
    '/agent/conversations/chat-2?replyFailures=include',
  ])
})
