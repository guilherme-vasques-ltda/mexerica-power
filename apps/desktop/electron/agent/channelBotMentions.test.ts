import assert from 'node:assert/strict'
import { before, test } from 'node:test'

// What the channel post sends: Bot chips travel only when there are some, and only as the
// server reads them (MEP-792); a post without them keeps the request it always had.
const calls: { method: string; path: string; body: unknown }[] = []
let postChannelMessage: typeof import('./channels.ts').postChannelMessage

before(async () => {
  const { mock } = await import('node:test')

  mock.module('./http.ts', {
    namedExports: {
      agentAccount: () => Promise.resolve({ api: 'https://api.test', token: 'token' }),
      teamQuery: (teamId: string) => `?teamId=${teamId}`,
      callJson: (method: string, path: string, body: unknown) => {
        calls.push({ method, path, body })

        return Promise.resolve({ id: 'm1' })
      },
    },
  })
  ;({ postChannelMessage } = await import('./channels.ts'))
})

test('a post without Bot chips sends the request it always did', async () => {
  calls.length = 0
  await postChannelMessage('c', 't', 'hi @Berga', 'm1', undefined, ['u1'])

  assert.deepEqual(calls[0]?.body, { text: 'hi @Berga', id: 'm1', mentions: ['u1'] })
  await postChannelMessage('c', 't', 'hi', 'm2', undefined, [], undefined, [])
  assert.deepEqual(calls[1]?.body, { text: 'hi', id: 'm2' })
})

test('Bot chips go as id, range and mode, never a name the server would have to trust', async () => {
  calls.length = 0
  await postChannelMessage('c', 't', '@Berga, see @Pesquisa', 'm1', undefined, [], 'r1', [
    { id: 'berga', start: 0, end: 6, mode: 'wake' },
    {
      id: 'pesquisa',
      start: 12,
      end: 21,
      mode: 'reference',
      displayName: 'Impostor',
    } as never,
  ])

  assert.equal(calls[0]?.path, '/agent/conversations/c/channel-messages?teamId=t')
  assert.deepEqual(calls[0]?.body, {
    text: '@Berga, see @Pesquisa',
    id: 'm1',
    replyTo: 'r1',
    botMentions: [
      { id: 'berga', start: 0, end: 6, mode: 'wake' },
      { id: 'pesquisa', start: 12, end: 21, mode: 'reference' },
    ],
  })
})
