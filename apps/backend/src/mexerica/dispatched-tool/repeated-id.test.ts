import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

useReservedBoundary(noReservedBots)

const memory = portabilityDb()

useDb({ db: () => memory })
memory
  .rows('agent_conversations')
  .push({ _id: 'plain', sessionId: 'plain', userId: 'owner', teamId: 'team' })

const { parseToolUpdate } = await import('@/lib/claude-code-preview/preview-agent-update')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { handlePreviewToolUpdate } = await import('@/routes/agent/chat-preview-tool-update')
const { createPreviewToolLog } = await import('@/routes/agent/chat-preview-tool-log')
const { callsById } = await import('./repeated-id')

type Input = Record<string, unknown>

const ID = 'call_0'
const options = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
]
const read = { channelId: 'channel-1' }
const READ = 'nuphos-tools_channel_read'
const POST = 'nuphos-tools_channel_post'

/** One turn with Full Access, where only what the server cannot be sure of asks the person. */
function turn(provider = 'opencode') {
  const log = createPreviewToolLog()
  const calls = callsById(provider)
  const update = (title: string, fields: Input, id = ID) => {
    const parsed = parseToolUpdate(id, {
      sessionUpdate: 'tool_call_update',
      title,
      kind: title === 'bash' ? 'execute' : 'other',
      ...fields,
    })

    if (parsed.kind !== 'tool') throw new Error('not a tool update')
    calls.tool(parsed)
    handlePreviewToolUpdate(() => {}, log, parsed)
  }

  return {
    starts: (title: string, rawInput: Input, id = ID) =>
      update(title, { sessionUpdate: 'tool_call', status: 'pending', rawInput }, id),
    runs: (title: string, rawInput: Input, id = ID) =>
      update(title, { status: 'in_progress', rawInput }, id),
    ends: (title: string, id = ID) => update(title, { status: 'completed', rawOutput: 'ok' }, id),
    async asks(title: string, rawInput: Input, id = ID) {
      let card: { input?: unknown } | undefined
      const toolCall = { toolCallId: id, title, kind: 'other', rawInput }

      await handleOpenAbPermissionRequest(
        {
          userId: 'owner',
          conversationId: 'plain',
          ...calls.asked({
            request: { sessionId: 'session', toolCall, options } as never,
            knownTool: log.states.get(id),
          }),
          emit: () => {},
          handleTool: () => {},
        },
        {
          getSessionBypass: async () => true,
          hasPendingMessages: async () => false,
          registerWait: async (wait) => {
            card = wait.toolCall as typeof card

            return { ...wait, waitId: 'wait-1', createdAt: 1 }
          },
          awaitDecision: async () => ({ timedOut: true as const }),
        },
      )

      return card ? 'card' : 'allowed'
    },
  }
}

describe('a call asked about by an id that named another one', () => {
  test('one call keeps its tool, however often its update repeats', async () => {
    const one = turn()

    one.runs(READ, {})
    one.runs(READ, read)
    one.runs(READ, read)
    expect(await one.asks(READ, read)).toBe('allowed')
    expect(await one.asks(READ, read)).toBe('allowed')
  })
  test('a shell call announced with its folder alone is one call', async () => {
    const shell = turn()
    const command = { command: 'echo oi', cwd: '/work' }

    shell.starts('bash', { cwd: '/work' })
    shell.runs('bash', command)
    expect(await shell.asks('bash', command)).toBe('allowed')
  })
  test('calls with their own ids do not touch each other', async () => {
    const many = turn()

    many.runs(READ, read, 'a')
    many.runs(POST, { ...read, text: 'hi' }, 'b')
    expect(await many.asks(READ, read, 'a')).toBe('allowed')
    expect(await many.asks(POST, { ...read, text: 'hi' }, 'b')).toBe('allowed')
  })
  test('two updates before the first request leave neither call known', async () => {
    const two = turn()

    two.runs(POST, { ...read, text: 'hi' })
    two.runs(READ, read)
    expect(await two.asks(POST, {})).toBe('card')
    expect(await two.asks(READ, read)).toBe('card')
  })
  test('the same tool with another input counts as another call', async () => {
    const two = turn()

    two.runs('bash', { command: 'ls' })
    two.runs('bash', { command: 'pwd' })
    expect(await two.asks('bash', { command: 'ls' })).toBe('card')
  })
  test('a third call stays unknown after the first one ends', async () => {
    const three = turn()

    three.runs(READ, read)
    three.runs(READ, { channelId: 'channel-2' })
    three.ends(READ)
    three.runs(READ, { channelId: 'channel-3' })
    expect(await three.asks(READ, { channelId: 'channel-3' })).toBe('card')
  })
  test('a request that takes the input of the one asked about empty stays unknown', async () => {
    const late = turn()

    await late.asks(READ, {})
    late.runs(READ, read)
    expect(await late.asks(READ, read)).toBe('card')
  })
  test('the unknown call carries no input that could belong to the other one', () => {
    const calls = callsById('opencode')
    const toolCall = { toolCallId: ID, title: 'bash', rawInput: { command: 'ls' } }
    const request = { sessionId: 'session', toolCall, options } as never

    calls.asked({
      request: { sessionId: 'session', toolCall: { ...toolCall, rawInput: {} }, options } as never,
    })
    expect(calls.asked({ request }).request.toolCall.rawInput).toEqual({})
  })
  test('the other runtimes are read as before', async () => {
    const claude = turn('claude-code')

    claude.runs('mcp__nuphos-tools__channel_read', { channelId: 'channel-2' })
    claude.runs('mcp__nuphos-tools__channel_read', read)
    expect(await claude.asks('mcp__nuphos-tools__channel_read', read)).toBe('allowed')
  })
})
