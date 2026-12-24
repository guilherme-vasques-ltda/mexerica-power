import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const ID = '6b140ad20bb2753991bd2a6e'
const CLIENT_ID = '0b9b7a52-6f0e-4b63-9a51-0f4a3b1c2d3e'
const TICKET = {
  id: ID,
  title: 'The chat froze',
  status: 'new',
  updatedAt: '2026-12-24T12:00:00.000Z',
  unread: false,
  messages: [{ id: ID, from: 'person', text: 'The chat froze', at: '2026-12-24T12:00:00.000Z' }],
  truncated: false,
}
const calls: { method: string; route: string; body: unknown }[] = []
let answer: () => unknown = () => TICKET

mock.module('../agent/http.ts', {
  namedExports: {
    callJson: async (method: string, route: string, body?: unknown) => {
      calls.push({ method, route, body })

      return answer()
    },
  },
})

const { supportChatChannels: channels } = await import('./support-chat.ts')

const reset = (next: () => unknown = () => TICKET) => {
  calls.length = 0
  answer = next
}

test('a server that does not announce the support chat shows none; a failure to ask is not a no', async () => {
  for (const [capabilities, ready] of [
    [{ supportTickets: 3, supportChat: 1 }, true],
    [{ supportChat: 2 }, true],
    [{ supportTickets: 3 }, false],
    [{ supportChat: '1' }, false],
    [null, false],
  ] as const) {
    reset(() => capabilities)
    assert.equal(await channels['mexerica:supportChatReady'](), ready)
  }
  reset(() => {
    throw Object.assign(new Error('Not found'), { status: 404 })
  })
  assert.equal(await channels['mexerica:supportChatReady'](), false)
  reset(() => {
    throw new Error('offline')
  })
  await assert.rejects(channels['mexerica:supportChatReady']())
})

test('only the message and its own id leave, trimmed', async () => {
  const draft = { clientId: CLIENT_ID, text: ' It froze ', userId: 'someone-else' }

  reset()
  await channels['mexerica:supportTicketWrite'](null, ID, draft)
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: `/agent/mexerica-support/tickets/${ID}/messages`,
      body: { clientId: CLIENT_ID, text: 'It froze' },
    },
  ])
  reset()
  await channels['mexerica:supportTicketOpen'](null, draft)
  assert.deepEqual(Object.keys(calls[0]?.body as object).sort(), ['clientId', 'platform', 'text'])
})

test('a conversation id or message the app does not know never leaves', async () => {
  reset()
  for (const id of ['../reports', '', null, `${ID}/seen`]) {
    await assert.rejects(channels['mexerica:supportTicket'](null, id))
    await assert.rejects(channels['mexerica:supportTicketSeen'](null, id))
  }
  for (const draft of [
    null,
    { clientId: 'x', text: 'a' },
    { clientId: CLIENT_ID, text: '  ' },
    { clientId: CLIENT_ID, text: 'a'.repeat(4_001) },
  ])
    await assert.rejects(channels['mexerica:supportTicketOpen'](null, draft))
  assert.equal(calls.length, 0)
})

test('a newer server: an unknown state, writer or field breaks nothing', async () => {
  reset(() => ({
    ...TICKET,
    status: 'on_hold',
    operatorId: 'op-1',
    messages: [...TICKET.messages, { ...TICKET.messages[0], from: 'system' }],
  }))
  const ticket = await channels['mexerica:supportTicket'](null, ID)

  assert.equal(ticket.status, 'in_review')
  assert.equal(ticket.messages.length, 1)
  assert.ok(!('operatorId' in ticket))
  reset(() => ({ tickets: [TICKET, { id: 'x' }] }))
  assert.equal((await channels['mexerica:supportTickets']()).length, 1)
  reset(() => ({}))
  await assert.rejects(channels['mexerica:supportTickets']())
})
