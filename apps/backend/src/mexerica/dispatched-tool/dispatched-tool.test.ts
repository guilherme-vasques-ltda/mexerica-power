import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { withBergaFullAccess } from '@/mexerica/berga/full-access-test-support'

import type { KnownTool, UnattendedRun } from '@/lib/claude-code-preview/unattended-permission'

useReservedBoundary(noReservedBots)

const memory = portabilityDb()

useDb({ db: () => memory })

const { parseToolUpdate } = await import('@/lib/claude-code-preview/preview-agent-update')
const { handlePreviewToolUpdate } = await import('@/routes/agent/chat-preview-tool-update')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { refuseExecution } = await import('@/mexerica/berga/permission')
const { settledCall } = await import('./settled-call')
const { turnPermissions } = await import('@/routes/agent/chat-preview-permission')
const { EAGER_TOOLS } = await import('@/mexerica/lean-tools')
const { answerPermissionRequest } = await import('@/lib/claude-code-preview/openab-acp-permission')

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

let calls = 0
const options = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
]

async function decide(
  call: Call,
  setting: { conversationId: string; fullAccess?: boolean; run?: UnattendedRun },
  updates = call.updates,
  {
    id = 'call-1',
    answer,
    knownTool,
  }: { id?: string; answer?: string; knownTool?: KnownTool } = {},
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
      knownTool: knownTool ?? log.states.get(id),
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
  test('Berga as coordinator only refuses a shell by its tool, not by its title', async () => {
    const rawInput = { command: 'ls', description: 'select: files' }
    const call = {
      updates: [],
      permission: { title: rawInput.description, name: 'Bash', kind: 'execute', rawInput },
    }
    const { decision } = await withBergaFullAccess(false, () =>
      decide(call, { conversationId: BERGA }),
    )

    expect(decision).toBe(JSON.stringify({ outcome: { outcome: 'selected', optionId: 'reject' } }))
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

describe('a request the agent sent without a title', () => {
  const setting = { conversationId: PLAIN }
  const permission = { title: 'OpenAB tool request' }
  const called = (server: string, tool: string) => ({
    title: `mcp.${server}.${tool}`,
    status: 'in_progress',
    rawInput: { server, tool, arguments: { product: 'x' } },
  })

  test.each([
    ['a tool of ours', [called('nuphos-tools', 'memory_get')], 'mcp__nuphos-tools__memory_get'],
    ['a connected service', [called('Stock', 'read_stock')], 'mcp__Stock__read_stock'],
    ['one nothing is known of', [], 'OpenAB tool request'],
  ])('its card names %s', async (_what, updates, title) => {
    expect((await decide({ updates, permission }, setting)).card?.title).toBe(title)
  })

  test('its card names the command', async () => {
    const call = { updates: [], permission: { ...permission, rawInput: { command: 'ls -la' } } }

    expect((await decide(call, setting)).card?.title).toBe('ls -la')
  })
})

// OpenCode 1.19.6 over ACP: the call opens empty, the request comes, and only then its input.
describe('OpenCode asks before its update says what the dispatched call runs', () => {
  const run = { deadlineAt: Date.now() + 60_000, channelIds: ['channel-1'] }
  const post = { channelId: 'channel-1', text: 'ok' }

  async function inOrder(
    tool: string,
    args: Payload,
    setting: Parameters<typeof decide>[1],
    arrives = true,
  ) {
    const id = `late-${String(++calls)}`
    const call = runtimes['OpenCode dispatcher']!(tool, args)
    const { log } = toolLog()
    const say = (payload: Payload) => {
      const update = parseToolUpdate(id, payload)

      if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
    }

    say(call.updates[0]!)
    if (arrives) setTimeout(() => say(call.updates[1]!), 5)
    const knownTool = await settledCall(
      { sessionId: 'session', toolCall: { toolCallId: id, ...call.permission } as never, options },
      (toolCallId) => log.states.get(toolCallId),
      100,
    )

    return decide(call, setting, [], { id, knownTool })
  }

  test('a reply runs with Full Access, and in the channel that started an automatic turn', async () => {
    const full = { conversationId: PLAIN, fullAccess: true }

    expect((await inOrder('channel_post', post, full)).decision).toBe('bypass')
    expect((await inOrder('channel_post', post, { conversationId: PLAIN, run })).decision).toBe(
      'unattended',
    )
  })
  test.each([
    ['meeting_join', { url: 'https://meet.example/abc' }],
    ['otto_publish_now', { text: 'x' }],
    ['local_exec', { command: 'rm -rf ~' }],
    ['update_box', { action: 'delete' }],
  ])('%s still asks with Full Access, naming itself', async (tool, args) => {
    const result = await inOrder(tool, args, { conversationId: PLAIN, fullAccess: true })

    expect(result.decision).toBe('asked')
    expect(result.card).toEqual({ title: `mcp__nuphos-tools__${tool}`, input: args })
  })
  test('without Full Access what is not a reply still asks', async () => {
    const result = await inOrder('delete_messages', post, { conversationId: PLAIN })

    expect(result.decision).toBe('asked')
  })
  test('a turn itself waits before it decides', async () => {
    const call = runtimes['OpenCode dispatcher']!('channel_post', post)
    const { log } = toolLog()
    const id = `late-${String(++calls)}`
    const frames: Payload[] = []
    const say = (payload: Payload) => {
      const update = parseToolUpdate(id, payload)

      if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
    }
    const decideTurn = turnPermissions(
      {
        userId: 'owner',
        sessionId: PLAIN,
        messages: [],
        endpoint: { provider: 'opencode' },
        run: { ...run, trace: { route: 'agent.resource' } },
      } as never,
      { emit: (frame: Payload) => frames.push(frame), signal: undefined } as never,
      [],
      'turn',
      log as never,
      { handleTool: () => {} },
    )

    say(call.updates[0]!)
    setTimeout(() => say(call.updates[1]!), 5)
    const outcome = await decideTurn({
      sessionId: 'session',
      toolCall: { toolCallId: id, ...call.permission } as never,
      options,
    })

    expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'once' } })
    expect(frames.find((frame) => frame.type === 'authorization-decision')?.layer).toBe(
      'unattended',
    )
  })
  test('one whose update never comes keeps the strictest rule', async () => {
    const full = { conversationId: PLAIN, fullAccess: true }

    expect((await inOrder('channel_post', post, full, false)).decision).toBe('asked')
    expect(
      (await inOrder('channel_post', post, { conversationId: PLAIN, run }, false)).decision,
    ).not.toBe('unattended')
  })
  test('a request that names its tool, or no tool of ours, does not wait', async () => {
    for (const permission of [
      { title: 'nuphos-tools_memory_get', kind: 'other', rawInput: {} },
      { title: 'team-mail_send_email', kind: 'other', rawInput: {} },
    ]) {
      let reads = 0

      await settledCall(
        { sessionId: 'session', toolCall: { toolCallId: 'direct', ...permission }, options },
        () => {
          reads++

          return undefined
        },
      )
      expect(reads).toBe(1)
    }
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

// codex-acp 1.1.4 names the call in its update, then asks by id alone with its own options
// (CodexElicitationHandler.buildPermissionRequest), as the runtime receives it.
const codexOptions = [
  { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
  { optionId: 'allow_session', name: 'Allow for This Session', kind: 'allow_always' },
  { optionId: 'allow_always', name: "Allow and Don't Ask Again", kind: 'allow_always' },
  { optionId: 'decline', name: 'Decline', kind: 'reject_once' },
]

async function asReceived(toolCallId: string) {
  let received: unknown

  await answerPermissionRequest({
    params: {
      sessionId: 'session',
      toolCall: { toolCallId, kind: 'execute', status: 'pending' },
      _meta: { is_mcp_tool_approval: true },
      options: codexOptions,
    },
    targets: [
      {
        sessionId: 'session',
        onPermissionRequest: async (request) => {
          received = request

          return { outcome: { outcome: 'cancelled' } }
        },
      },
    ],
    send: () => {},
  })

  return received as { toolCall: Payload; options: typeof codexOptions }
}

async function codexDecides(
  lean: boolean,
  tool: string,
  args: Payload,
  setting: Parameters<typeof decide>[1],
  answer?: string,
) {
  const dispatched = lean && !EAGER_TOOLS.has(tool)
  const form = runtimes[dispatched ? 'Codex dispatcher' : 'Codex direct']!(tool, args)
  const id = `codex-${String(lean)}-${String(++calls)}`
  const { toolCall, options: received } = await asReceived(id)
  const { log, recorded } = toolLog()

  for (const payload of form.updates) {
    const update = parseToolUpdate(id, payload)

    if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
  }
  const frames: Payload[] = []
  let asked = false
  const outcome = await handleOpenAbPermissionRequest(
    {
      userId: 'owner',
      conversationId: setting.conversationId,
      request: { sessionId: 'session', toolCall: toolCall as never, options: received },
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
    decision: asked ? 'asked' : ((layer as string | undefined) ?? JSON.stringify(outcome)),
    recorded: recorded.at(-1),
    outcome,
    shown: (shown as { optionId: string }[] | undefined)?.map((option) => option.optionId),
  }
}

describe('Codex, as codex-acp asks, decides each case alike with the lean tools on and off', () => {
  for (const [name, { tool, args, setting }] of Object.entries(cases)) {
    test(name, async () => {
      const on = await codexDecides(true, tool, args, setting)
      const off = await codexDecides(false, tool, args, setting)
      const claudeCode = await decide(runtimes['Claude Code']!(tool, args), setting)

      expect(on.decision).not.toBe('bypass')
      expect({ decision: on.decision, recorded: on.recorded }).toEqual({
        decision: off.decision,
        recorded: off.recorded,
      })
      expect(on.decision.replace('allow_once', 'once').replace('decline', 'reject')).toBe(
        claudeCode.decision as string,
      )
    })
  }
  test.each(['allow_session', 'allow_always'])(
    'through the dispatcher, %s never reaches Codex',
    async (answer) => {
      const result = await codexDecides(
        true,
        'channel_read',
        { channelId: 'channel-1' },
        { conversationId: PLAIN },
        answer,
      )

      expect(result.shown).toEqual(['allow_once', 'decline'])
      expect(result.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow_once' } })
    },
  )
  test('a direct call keeps the options Codex offered', async () => {
    const result = await codexDecides(
      false,
      'channel_read',
      { channelId: 'channel-1' },
      {
        conversationId: PLAIN,
      },
    )

    expect(result.shown).toEqual(['allow_once', 'allow_session', 'allow_always', 'decline'])
  })
})

test('through every runtime, the card keeps a name for the call after it expires', async () => {
  const { askedAction } = await import('@/mexerica/decision-cards/asked')

  for (const [runtime, form] of Object.entries(runtimes)) {
    const { card } = await decide(form('memory_get', { memoryId: 'memory-1' }), {
      conversationId: PLAIN,
    })
    const asked = await askedAction(card as never)

    expect({ runtime, title: asked?.title }).toEqual({
      runtime,
      title: 'mcp__nuphos-tools__memory_get',
    })
    expect(asked?.input).toContain('memory-1')
  }
  expect(await askedAction({ title: 'OpenAB tool request' })).toBeUndefined()
})
