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

      return { channels: [], nextCursor: null }
    },
  },
})
const { teamChannels } = await import('./channels.ts')

test('each call carries only what the server expects', async () => {
  await teamChannels['mexerica:openChannels'](null, 'team', 'vendas & feira', 'next')
  await teamChannels['mexerica:createChannel'](null, 'team', 'vendas', 'reply')
  await teamChannels['mexerica:setBotRole'](null, 'team', 'a/b', 'Contas')
  assert.deepEqual(calls, [
    ['GET', '/agent/channels/open?teamId=team&search=vendas+%26+feira&cursor=next'],
    [
      'POST',
      '/agent/channels',
      { teamId: 'team', group: true, title: 'vendas', generalAccess: 'reply' },
    ],
    ['PATCH', '/agent/conversations/a%2Fb/role', { teamId: 'team', role: 'Contas' }],
  ])
})

test('an older server offers no channel to find, and any other refusal is told', async () => {
  refuse = 404
  assert.equal(await teamChannels['mexerica:openChannels'](null, 'team'), null)
  refuse = 500
  await assert.rejects(teamChannels['mexerica:openChannels'](null, 'team'))
})
