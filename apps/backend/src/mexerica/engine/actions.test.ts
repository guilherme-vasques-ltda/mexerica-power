import { expect, test } from 'bun:test'

import { toolResult } from '@/lib/mcp/protocol'

import { engineActions } from './actions'

const channelId = '006adc12-b4ab-4bd0-8a8c-c72bdcdf7f27'
const other = '6b9f1fb4-fa5b-4344-89ba-5bba9083ea47'
const question = { title: 'Choose a color', body: 'For the title', options: ['Red', 'Blue'] }
const instructions = 'Use short sentences.'

function harness(channels = [channelId]) {
  const calls: unknown[] = []
  let allowed = true
  const tools = engineActions(
    { channels, turn: 'turn', runtime: 'runtime' },
    {
      async authorize(id, privateOnly) {
        calls.push([id, privateOnly])

        return allowed
      },
      async read() {
        return [{ index: 1, text: 'message', internal: 'omitted' }]
      },
      async post(id, text) {
        calls.push({ id, text })
        if (text === 'fail') throw new Error('internal failure')
      },
      async ask(args) {
        calls.push(args)

        return toolResult({ asked: true })
      },
      async propose(value) {
        calls.push(value)

        return toolResult({ proposed: true })
      },
    },
  )

  return {
    tools,
    calls,
    revoke: () => {
      allowed = false
    },
  }
}

test('the engine only has four text actions and rechecks access for each call', async () => {
  const { tools, calls, revoke } = harness()

  expect(Object.keys(tools).sort((a, b) => a.localeCompare(b))).toEqual([
    'channel_post',
    'channel_read',
    'request_user_decision',
    'update_self',
  ])
  const read = await tools.channel_read!({ channelId })

  expect(read.structuredContent).toEqual({ messages: [{ index: 1, text: 'message' }] })
  expect((await tools.channel_post!({ channelId, text: ' hello ' })).structuredContent).toEqual({
    posted: true,
  })
  await tools.request_user_decision!(question)
  await tools.update_self!({ instructions })
  expect(calls).toEqual([
    [channelId, false],
    [channelId, false],
    { id: channelId, text: 'hello' },
    [channelId, true],
    question,
    [channelId, true],
    instructions,
  ])
  revoke()
  expect((await tools.update_self!({ instructions })).isError).toBe(true)
  expect(calls.at(-1)).toEqual([channelId, true])
})

test('no forwarding arbitrary settings, approvals, files or requests into another chat', async () => {
  const { tools, calls } = harness()

  for (const [action, input] of [
    ['channel_read', { channelId: other }],
    ['channel_post', { channelId, text: 'ok', files: [] }],
    ['channel_post', { channelId, text: ' ' }],
    ['request_user_decision', { ...question, category: 'approval' }],
    ['request_user_decision', { ...question, mexericaSettings: { proposalId: 'other' } }],
    ['request_user_decision', { ...question, options: ['yes'] }],
    ['update_self', { instructions, setting: 'other' }],
    ['update_self', { instructions: 'x'.repeat(501) }],
  ] as const) {
    expect((await tools[action]!(input)).isError).toBe(true)
  }
  expect(calls).toEqual([])
  const failure = await tools.channel_post!({ channelId, text: 'fail' })

  expect(failure.isError).toBe(true)
  expect(JSON.stringify(failure)).not.toContain('internal failure')
})

test('private actions require one unambiguous channel', async () => {
  for (const channels of [[], [other, channelId]]) {
    const { tools, calls } = harness(channels)

    expect((await tools.request_user_decision!(question)).isError).toBe(true)
    expect((await tools.update_self!({ instructions })).isError).toBe(true)
    expect(calls).toEqual([])
  }
})

test('read_document rechecks channel authorization before delegating', async () => {
  let allowed = true
  const tools = engineActions(
    { channels: [channelId], turn: 'turn', runtime: 'runtime' },
    {
      authorize: async () => allowed,
      read: async () => [{ index: 1, text: 'hi', documents: [{ docId: 'd1' }] }],
      post: async () => {},
      ask: async () => toolResult({ asked: true }),
      propose: async () => toolResult({ proposed: true }),
      readDocument: async (raw) => toolResult({ ok: true, raw }),
    },
  )

  expect(tools.read_document).toBeDefined()
  expect((await tools.read_document!({ ref: 'd1' })).structuredContent).toEqual({
    ok: true,
    raw: { ref: 'd1' },
  })
  expect((await tools.channel_read!({ channelId })).structuredContent).toEqual({
    messages: [{ index: 1, text: 'hi', documents: [{ docId: 'd1' }] }],
  })
  allowed = false
  expect((await tools.read_document!({ ref: 'd1' })).isError).toBe(true)
})
