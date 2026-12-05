import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown }[] = []
let reply: unknown = {}

mock.module('../agent/http.ts', {
  namedExports: {
    callJson: async (method: string, route: string, body?: unknown) => {
      calls.push({ method, route, body })
      if (reply instanceof Error) throw reply

      return reply
    },
  },
})

const { chatSettingsChannels, readChatSettingsCapabilities } = await import('./chat-settings.ts')

const ID = '6b140ad20bb2753991bd2a6e'
const card = { sessionId: 'chat', requestId: 'req-1' }
const decide = chatSettingsChannels['mexerica:decideSettingProposal']

test('a decision is only approve or refuse; anything else never reaches the server', () => {
  calls.length = 0

  assert.throws(() => decide(null, ID, 'delete' as 'approve', card), /Unknown decision/)
  assert.throws(() => decide(null, ID, undefined as unknown as 'refuse', card))
  assert.equal(calls.length, 0)
})

test('the decision posts only the card it answers', async () => {
  calls.length = 0
  reply = {
    id: ID,
    sessionId: 'chat',
    setting: 'bot.name',
    label: 'Bot name',
    target: 'Writer',
    before: 'Writer',
    after: 'Editor',
    status: 'refused',
    expiresAt: '2026-12-05T13:10:00.000Z',
  }

  await decide(null, ID, 'refuse', { ...card, extra: 'x' } as typeof card)
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: `/mexerica-settings/proposals/${ID}/refuse`,
      body: { sessionId: 'chat', requestId: 'req-1' },
    },
  ])
})

test("the app's language goes along as a query, and only when it looks like a language", async () => {
  calls.length = 0
  await decide(null, ID, 'refuse', card, 'pt-BR')
  await decide(null, ID, 'refuse', card, 'x&admin=1')
  assert.deepEqual(
    calls.map((call) => call.route),
    [
      `/mexerica-settings/proposals/${ID}/refuse?locale=pt-BR`,
      `/mexerica-settings/proposals/${ID}/refuse`,
    ],
  )
})

test('an old server, or the flag off, turns the card off', async () => {
  reply = new Error('route_not_found')

  assert.deepEqual(await readChatSettingsCapabilities(), { chatSettings: 0 })
})
