import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { withBergaFullAccess } from '@/mexerica/berga/full-access-test-support'

import type { UnattendedRun } from '@/lib/claude-code-preview/unattended-permission'

const memory = portabilityDb()

useDb({ db: () => memory })

const { parseToolUpdate } = await import('@/lib/claude-code-preview/preview-agent-update')
const { handlePreviewToolUpdate } = await import('@/routes/agent/chat-preview-tool-update')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { refuseExecution } = await import('@/mexerica/berga/permission')

type ToolLog = Parameters<typeof handlePreviewToolUpdate>[1]
type Payload = Record<string, unknown>
type Call = { updates: Payload[]; permission: Payload }

const MEETING = 'conversation-meeting'
const BERGA = 'conversation-berga'
const PLAIN = 'conversation-plain'

memory.rows('agent_conversations').push(
  {
    _id: MEETING,
    sessionId: MEETING,
    userId: 'owner',
    teamId: 'team',
    meeting: { botId: 'bot' },
  },
  {
    _id: BERGA,
    sessionId: BERGA,
    userId: 'owner',
    teamId: 'team',
    metadata: { source: 'agent.berga' },
  },
  { _id: PLAIN, sessionId: PLAIN, userId: 'owner', teamId: 'team' },
)

// Each runtime's own form of one call, as its adapter sends the call's updates and then
// asks about it.
const runtimes: Record<string, (tool: string, args: Payload) => Call> = {
  'Claude Code': (tool, args) => {
    const call = { title: `mcp__nuphos-tools__${tool}`, rawInput: args }

    return { updates: [{ ...call, status: 'pending' }], permission: call }
  },
  'Codex direct': (tool, args) => ({
    updates: [
      {
        title: `mcp.nuphos-tools.${tool}`,
        status: 'in_progress',
        rawInput: { server: 'nuphos-tools', tool, arguments: args },
      },
    ],
    permission: { title: 'OpenAB tool request' },
  }),
  'Codex dispatcher': (tool, args) => ({
    updates: [
      {
        title: 'mcp.nuphos-tools.nuphos_tool',
        status: 'in_progress',
        rawInput: {
          server: 'nuphos-tools',
          tool: 'nuphos_tool',
          arguments: { tool, arguments: args },
        },
      },
    ],
    permission: { title: 'OpenAB tool request' },
  }),
  'OpenCode direct': (tool, args) => opencode(`nuphos-tools_${tool}`, args),
  'OpenCode dispatcher': (tool, args) =>
    opencode('nuphos-tools_nuphos_tool', { tool, arguments: args }),
  'Antigravity dispatcher': (tool, args) => {
    const call = { title: 'mcp__nuphos-tools__nuphos_tool', rawInput: { tool, arguments: args } }

    return { updates: [{ ...call, status: 'pending' }], permission: call }
  },
  'Antigravity run dispatcher': (tool, args) => {
    const call = { title: 'Run mcp_nuphos-tools_nuphos_tool', rawInput: { tool, arguments: args } }

    return { updates: [{ ...call, status: 'pending' }], permission: call }
  },
}

function opencode(title: string, input: Payload): Call {
  return {
    updates: [
      { title, kind: 'other', status: 'pending', locations: [], rawInput: {} },
      { title, kind: 'other', status: 'in_progress', locations: [], rawInput: input },
    ],
    permission: { title, kind: 'other', status: 'pending', locations: [], rawInput: {} },
  }
}

function toolLog() {
  const recorded: string[] = []
  const log: ToolLog = {
    states: new Map(),
    record: (_id, name) => {
      recorded.push(name)
    },
    attribute: () => {},
    complete: () => {},
    fail: (_id, error) => error,
    list: () => [],
  }

  return { log, recorded }
}

const options = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
]

async function decide(
  call: Call,
  setting: { conversationId: string; fullAccess?: boolean; run?: UnattendedRun },
  updates = call.updates,
  { id = 'call-1', answer }: { id?: string; answer?: string } = {},
) {
  const { log, recorded } = toolLog()
  let card: Payload | undefined

  for (const payload of updates) {
    const update = parseToolUpdate(id, payload)

    if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
  }
  const frames: Payload[] = []
  let asked = false
  const outcome = await handleOpenAbPermissionRequest(
    {
      userId: 'owner',
      conversationId: setting.conversationId,
      request: {
        sessionId: 'session',
        toolCall: { toolCallId: id, ...call.permission } as never,
        options,
      },
      knownTool: log.states.get(id),
      emit: (frame) => frames.push(frame),
      handleTool: () => {},
      ...(setting.run ? { run: setting.run } : {}),
    },
    {
      refuseExecution,
      getSessionBypass: async () => setting.fullAccess === true,
      hasPendingMessages: async () => false,
      registerWait: async (wait) => {
        asked = true
        card = wait.toolCall

        return { ...wait, waitId: 'wait-1', createdAt: 1 }
      },
      awaitDecision: async () =>
        answer === undefined
          ? { timedOut: true as const }
          : {
              timedOut: false as const,
              decision: { payload: { decision: 'approved', selectedOptionId: answer } } as never,
            },
    },
  )
  const layer = frames.find((frame) => frame.type === 'authorization-decision')?.layer

  const shown = frames.find((frame) => frame.type === 'tool-approval-request')?.options

  return {
    decision: asked ? 'asked' : (layer ?? JSON.stringify(outcome)),
    recorded: recorded.at(-1),
    outcome,
    card,
    shown: (shown as { optionId: string }[] | undefined)?.map((option) => option.optionId),
  }
}

const cases = {
  'meeting_join with Full Access': {
    tool: 'meeting_join',
    args: { url: 'https://meet.example/abc' },
    setting: { conversationId: PLAIN, fullAccess: true },
  },
  'a private tool in an active meeting with Full Access': {
    tool: 'memory_get',
    args: { memoryId: 'memory-1' },
    setting: { conversationId: MEETING, fullAccess: true },
  },
  'a non-coordination tool in a Berga conversation': {
    tool: 'local_exec',
    args: { command: 'ls' },
    setting: { conversationId: BERGA },
  },
  'a reply on the channel that started an automatic turn': {
    tool: 'channel_post',
    args: { channelId: 'channel-1', text: 'ok' },
    setting: {
      conversationId: PLAIN,
      run: { deadlineAt: Date.now() + 60_000, channelIds: ['channel-1'] },
    },
  },
}

describe('a call through each runtime and the dispatcher is decided as the tool it runs', () => {
  for (const [name, { tool, args, setting }] of Object.entries(cases)) {
    test(name, async () => {
      const expected = await decide(runtimes['Claude Code']!(tool, args), setting)

      expect(expected.decision).not.toBe('bypass')
      for (const [runtime, form] of Object.entries(runtimes)) {
        const { decision, recorded } = await decide(form(tool, args), setting)

        expect({ runtime, decision, recorded }).toEqual({
          runtime,
          decision: expected.decision,
          recorded: expected.recorded,
        })
      }
    })
  }
})

describe('a dispatcher call whose tool is not known yet takes the strictest rule', () => {
  test('it asks even with Full Access, in or out of a meeting', async () => {
    for (const conversationId of [PLAIN, MEETING]) {
      const call = runtimes['OpenCode dispatcher']!('memory_get', { memoryId: 'memory-1' })
      const result = await decide(
        call,
        { conversationId, fullAccess: true },
        call.updates.slice(0, 1),
      )

      expect(result.decision).toBe('asked')
    }
  })
  test('Berga refuses it as coordinator only, and asks like a Bot with its full access', async () => {
    const call = runtimes['OpenCode dispatcher']!('berga_overview', {})
    const decided = async (on: boolean) =>
      withBergaFullAccess(
        on,
        async () =>
          (await decide(call, { conversationId: BERGA }, call.updates.slice(0, 1))).decision,
      )

    expect(await decided(false)).toBe(
      JSON.stringify({ outcome: { outcome: 'selected', optionId: 'reject' } }),
    )
    expect(await decided(true)).toBe('asked')
  })
  test('an automatic turn does not run it', async () => {
    const run = { deadlineAt: Date.now() + 60_000, channelIds: ['channel-1'] }
    const call = runtimes['OpenCode dispatcher']!('channel_post', { channelId: 'channel-1' })

    for (const updates of [call.updates.slice(0, 1), []]) {
      const result = await decide(call, { conversationId: PLAIN, run }, updates)

      expect(result.decision).not.toBe('unattended')
    }
  })
  test('the same holds for Codex when only the dispatcher is known', async () => {
    const call = runtimes['Codex dispatcher']!('meeting_join', {})
    const lookupOnly = {
      ...call,
      updates: [
        {
          title: 'mcp.nuphos-tools.nuphos_tool',
          status: 'in_progress',
          rawInput: { server: 'nuphos-tools', tool: 'nuphos_tool', arguments: {} },
        },
      ],
    }

    expect((await decide(lookupOnly, { conversationId: PLAIN, fullAccess: true })).decision).toBe(
      'asked',
    )
  })
})

describe('a lookup through the dispatcher stays harmless where its input shows it', () => {
  const run = { deadlineAt: Date.now() + 60_000, channelIds: ['channel-1'] }

  test.each([
    [
      'Antigravity schema read',
      { title: 'mcp__nuphos-tools__nuphos_tool', rawInput: { tool: 'channel_post' } },
    ],
    [
      'Antigravity search',
      { title: 'mcp__nuphos-tools__nuphos_tool', rawInput: { query: 'channel' } },
    ],
  ])('%s', async (_name, call) => {
    const result = await decide(
      { updates: [{ ...call, status: 'pending' }], permission: call },
      {
        conversationId: PLAIN,
        run,
      },
    )

    expect(result.decision).toBe('unattended')
  })
  test('OpenCode schema read, known from its update', async () => {
    const call = opencode('nuphos-tools_nuphos_tool', { tool: 'channel_post' })

    expect((await decide(call, { conversationId: PLAIN, run })).decision).toBe('unattended')
  })
})

describe('the step is recorded as the tool it runs', () => {
  test.each(Object.keys(runtimes))('%s', async (runtime) => {
    const call = runtimes[runtime]!('memory_get', { memoryId: 'memory-1' })
    const { recorded } = await decide(call, { conversationId: PLAIN, fullAccess: true })

    expect(recorded).toBe('memory_get')
  })
})

describe('the call shape', () => {
  test('a Codex dispatcher completion keeps the input of the tool it ran', () => {
    const update = parseToolUpdate('call-1', {
      status: 'completed',
      rawInput: {
        server: 'nuphos-tools',
        tool: 'nuphos_tool',
        arguments: { tool: 'memory_get', arguments: { memoryId: 'memory-1' } },
      },
    })

    expect(update).toMatchObject({ kind: 'tool', rawInput: { memoryId: 'memory-1' } })
  })
  test.each([
    ['a shell card', { title: 'nuphos-tools_local_exec', kind: 'execute', rawInput: {} }],
    [
      'a Claude Code Bash card',
      {
        title: 'nuphos-tools_local_exec',
        rawInput: {},
        _meta: { claudeCode: { toolName: 'Bash' } },
      },
    ],
    ['another server', { title: 'nuphos-tools-other_local_exec', kind: 'other', rawInput: {} }],
  ])('%s is not read as a tool call', (_name, payload) => {
    const update = parseToolUpdate('call-1', payload)

    expect(update.kind === 'tool' ? update.mcpToolId : 'none').toBeUndefined()
  })
})

const dispatchers = Object.keys(runtimes).filter((runtime) => runtime.includes('dispatcher'))
let calls = 0

describe('an approval through the dispatcher counts for that call only', () => {
  test.each(dispatchers)('%s offers no standing approval', async (runtime) => {
    const call = runtimes[runtime]!('memory_get', { memoryId: 'memory-1' })
    const result = await decide(call, { conversationId: PLAIN }, call.updates, {
      id: `dispatched-${String(++calls)}`,
    })

    expect(result.shown).toEqual(['once', 'reject'])
  })
  test.each(dispatchers)('%s takes a standing answer as once', async (runtime) => {
    const call = runtimes[runtime]!('memory_get', { memoryId: 'memory-1' })
    const result = await decide(call, { conversationId: PLAIN }, call.updates, {
      id: `dispatched-${String(++calls)}`,
      answer: 'always',
    })

    expect(result.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'once' } })
  })
  test.each(['OpenCode dispatcher', 'Codex dispatcher'])(
    '%s asks again for the next call with another tool',
    async (runtime) => {
      const first = runtimes[runtime]!('channel_read', { channelId: 'channel-1' })
      const approved = await decide(first, { conversationId: PLAIN }, first.updates, {
        id: `dispatched-${String(++calls)}`,
        answer: 'always',
      })
      const next = runtimes[runtime]!('local_exec', { command: 'ls' })
      const result = await decide(next, { conversationId: PLAIN }, next.updates, {
        id: `dispatched-${String(++calls)}`,
      })

      expect(approved.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'once' } })
      expect(result.decision).toBe('asked')
      expect(result.card).toEqual({
        title: 'mcp__nuphos-tools__local_exec',
        input: { command: 'ls' },
      })
    },
  )
  test('a direct call keeps the options its runtime offered', async () => {
    const call = runtimes['OpenCode direct']!('memory_get', { memoryId: 'memory-1' })
    const result = await decide(call, { conversationId: PLAIN }, call.updates, {
      id: `direct-${String(++calls)}`,
    })

    expect(result.shown).toEqual(['once', 'always', 'reject'])
  })
})

describe('the card shows the call as it was decided', () => {
  test.each(dispatchers)('%s', async (runtime) => {
    const call = runtimes[runtime]!('memory_get', { memoryId: 'memory-1' })
    const result = await decide(call, { conversationId: PLAIN }, call.updates, {
      id: `shown-${String(++calls)}`,
    })

    expect(result.card).toEqual({
      title: 'mcp__nuphos-tools__memory_get',
      input: { memoryId: 'memory-1' },
    })
  })
  test('OpenCode direct shows the input its update carried', async () => {
    const call = runtimes['OpenCode direct']!('memory_get', { memoryId: 'memory-1' })
    const result = await decide(call, { conversationId: PLAIN }, call.updates, {
      id: `shown-${String(++calls)}`,
    })

    expect(result.card).toEqual({
      title: 'nuphos-tools_memory_get',
      input: { memoryId: 'memory-1' },
    })
  })
  test('a request naming another tool than its update is not resolved', async () => {
    const call = runtimes['Antigravity dispatcher']!('memory_get', { memoryId: 'memory-1' })
    const mismatched = {
      ...call,
      permission: {
        title: 'mcp__nuphos-tools__nuphos_tool',
        rawInput: { tool: 'local_exec', arguments: { command: 'ls' } },
      },
    }
    const result = await decide(
      mismatched,
      { conversationId: PLAIN, fullAccess: true },
      call.updates,
      { id: `shown-${String(++calls)}` },
    )

    expect(result.decision).toBe('asked')
    expect(result.shown).toEqual(['once', 'reject'])
    expect(result.card?.title).toBe('mcp__nuphos-tools__nuphos_tool')
  })
})
