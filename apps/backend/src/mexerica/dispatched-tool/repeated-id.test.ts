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
const { UNNAMED } = await import('./permission-name')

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
  const calls = callsById(provider, log.states)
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
    known: (id = ID) => log.states.get(id),
    starts: (title: string, rawInput?: Input, fields: Input = {}) =>
      update(title, { sessionUpdate: 'tool_call', status: 'pending', rawInput, ...fields }),
    runs: (title: string, rawInput: Input, id = ID) =>
      update(title, { status: 'in_progress', rawInput }, id),
    ends: (title: string, id = ID) => update(title, { status: 'completed', rawOutput: 'ok' }, id),
    async asks(title: string | undefined, rawInput?: Input, id = ID, fields: Input = {}) {
      let card: { input?: unknown } | undefined
      const toolCall = {
        toolCallId: id,
        title: title ?? UNNAMED,
        kind: 'other',
        rawInput,
        ...fields,
      }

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
    const calls = callsById('opencode', new Map())
    const toolCall = { toolCallId: ID, title: 'bash', rawInput: { command: 'ls' } }
    const request = { sessionId: 'session', toolCall, options } as never

    calls.asked({
      request: { sessionId: 'session', toolCall: { ...toolCall, rawInput: {} }, options } as never,
    })
    expect(calls.asked({ request }).request.toolCall.rawInput).toEqual({})
  })
  test('a provider that numbers each reply from zero is asked about nothing', async () => {
    const kimi = turn()

    for (const text of ['one', 'two', 'three']) {
      kimi.starts(POST, {})
      kimi.runs(POST, { ...read, text })
      expect(await kimi.asks(POST, { ...read, text })).toBe('allowed')
      kimi.ends(POST)
    }
  })
  test('nor when the request arrives before the notice of its call', async () => {
    const kimi = turn()

    kimi.starts(POST, {})
    kimi.runs(POST, { ...read, text: 'one' })
    kimi.ends(POST)
    expect(await kimi.asks(POST, { ...read, text: 'two' })).toBe('allowed')
    kimi.starts(POST, {})
    kimi.runs(POST, { ...read, text: 'two' })
    kimi.ends(POST)
    expect(await kimi.asks(READ, read)).toBe('allowed')
  })
  test('an empty request after its id ended is not read as the ended call', async () => {
    const late = turn()

    late.starts(READ, {})
    late.runs(READ, read)
    late.ends(READ)
    expect(await late.asks(READ, {})).toBe('card')
  })
  test('calls of one reply under one id stay unknown, as OpenCode 1.x sends them', async () => {
    const same = turn()

    same.starts(READ, {})
    same.runs(READ, read)
    expect(await same.asks(READ, read)).toBe('allowed')
    same.runs(READ, { channelId: 'channel-2' })
    same.runs(READ, { channelId: 'channel-3' })
    same.ends(READ)
    expect(await same.asks(READ, {})).toBe('card')
    expect(await same.asks(READ, {})).toBe('card')
  })
  test('a call announced with its input was already running and is not a new one', async () => {
    const beside = turn()

    beside.starts(READ, {})
    beside.runs(READ, read)
    beside.ends(READ)
    beside.starts(READ, { channelId: 'channel-2' })
    beside.runs(READ, { channelId: 'channel-2' })
    expect(await beside.asks(READ, { channelId: 'channel-2' })).toBe('card')
  })
  test('a call inherits nothing from the ended one under its id', async () => {
    const next = turn()
    const push = { command: 'git push --force', cwd: '/work' }

    next.starts(READ, {})
    next.runs(READ, read)
    expect(await next.asks(READ, read)).toBe('allowed')
    next.ends(READ)
    next.starts('bash', { cwd: '/work' })
    next.runs('bash', push)
    expect(await next.asks('bash', push)).toBe('card')
    expect(next.known()?.mcpToolName).toBeUndefined()
  })
  test('a call announced while another runs under its id leaves both unknown', async () => {
    const both = turn()

    both.starts(READ, {})
    both.starts(READ, {})
    both.runs(READ, read)
    expect(await both.asks(READ, read)).toBe('card')
  })
  test('the other runtimes are read as before', async () => {
    const claude = turn('claude-code')

    claude.runs('mcp__nuphos-tools__channel_read', { channelId: 'channel-2' })
    claude.runs('mcp__nuphos-tools__channel_read', read)
    expect(await claude.asks('mcp__nuphos-tools__channel_read', read)).toBe('allowed')
  })
})

describe('Codex, which asks by the id alone', () => {
  const mcp = (tool: string, args: Input) =>
    [`mcp.nuphos-tools.${tool}`, { server: 'nuphos-tools', tool, arguments: args }] as const

  test('is asked nothing when each call has its id, or ids start over once a call ends', async () => {
    const codex = turn('codex')

    codex.starts(...mcp('channel_read', read))
    expect(await codex.asks(undefined)).toBe('allowed')
    codex.ends(mcp('channel_read', read)[0])
    codex.starts(...mcp('memory_get', { memoryId: 'm' }))
    expect(await codex.asks(undefined)).toBe('allowed')
  })
  test('is asked when the request arrives before the notice of its call', async () => {
    const codex = turn('codex')

    codex.starts(...mcp('channel_read', read))
    codex.ends(mcp('channel_read', read)[0])
    expect(await codex.asks(undefined)).toBe('card')
  })
  test('is asked when two calls run at once under one id', async () => {
    const codex = turn('codex')

    codex.starts(...mcp('channel_read', read))
    codex.starts(...mcp('memory_get', { memoryId: 'm' }))
    expect(await codex.asks(undefined)).toBe('card')
  })
  test('reads a command under the id of an ended call as the command it is', async () => {
    const codex = turn('codex')
    const push = { command: 'git push --force', cwd: '/work' }

    codex.starts(...mcp('channel_read', read))
    codex.ends(mcp('channel_read', read)[0])
    codex.starts('git push --force', push, { kind: 'execute' })
    expect(await codex.asks(undefined, push, ID, { kind: 'execute' })).toBe('card')
  })
  test('is asked nothing about one file change after another call, and asked about two at once', async () => {
    const edit = { kind: 'edit', content: [{ type: 'diff', path: 'a.txt', newText: 'a' }] }
    const one = turn('codex')

    one.starts(...mcp('channel_read', read))
    one.ends(mcp('channel_read', read)[0])
    one.starts('Editing files', undefined, edit)
    expect(await one.asks(undefined, undefined, ID, { kind: 'edit' })).toBe('allowed')
    const two = turn('codex')

    two.starts('Editing files', undefined, edit)
    two.starts('Editing files', undefined, edit)
    expect(await two.asks(undefined, undefined, ID, { kind: 'edit' })).toBe('card')
  })
})
