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
    discard: (id) => {
      log.states.delete(id)
    },
    list: () => [],
  }

  return { log, recorded }
}

const options = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
]

let calls = 0

async function decide(
  call: Call,
  setting: {
    conversationId: string
    fullAccess?: boolean
    run?: UnattendedRun
    provider?: string
    ownerChat?: boolean
  },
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
      ...(setting.provider ? { provider: setting.provider } : {}),
      emit: (frame) => frames.push(frame),
      handleTool: () => {},
      ...(setting.run ? { run: setting.run } : {}),
    },
    {
      refuseExecution,
      inOwnerBotChat: async () => setting.ownerChat === true,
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

describe('on Pi, what it never asked about opens no card through the dispatcher', () => {
  const run = { deadlineAt: Date.now() + 60_000, channelIds: ['channel-1'] }
  const post = { channelId: 'channel-2', text: 'hi' }
  const through = (tool: string, args: Payload) => runtimes['Antigravity dispatcher']!(tool, args)
  const on = (call: Call, conversationId: string, provider: string, automatic = false) =>
    decide(call, { conversationId, provider, ...(automatic ? { run } : {}) }, call.updates, {
      id: `pi-${String(++calls)}`,
    })

  test('an Agent posts and reads a schema as before, and still asks for the rest', async () => {
    expect((await on(through('channel_post', post), PLAIN, 'pi')).decision).toBe('dispatcher')
    const schema = { title: 'mcp__nuphos-tools__nuphos_tool', rawInput: { tool: 'save_memory' } }
    const read = { updates: [{ ...schema, status: 'pending' }], permission: schema }

    expect((await on(read, PLAIN, 'pi')).decision).toBe('dispatcher')
    expect((await on(read, BERGA, 'pi')).decision).toBe('dispatcher')
    expect((await on(through('save_memory', { text: 'x' }), PLAIN, 'pi')).decision).toBe('asked')
  })

  test('Berga, who always asked, keeps its card, and its refusal when nobody is there', async () => {
    for (const [tool, args] of [
      ['channel_post', post],
      ['channel_read', { channelId: 'channel-2' }],
    ] as const)
      for (const automatic of [false, true]) {
        const pi = await on(through(tool, args), BERGA, 'pi', automatic)
        const other = await on(through(tool, args), BERGA, 'opencode', automatic)

        expect(pi.decision).not.toBe('dispatcher')
        expect(pi.decision).toBe(other.decision as string)
      }
  })

  test('any other runtime asks as it did', async () => {
    for (const provider of ['opencode', 'codex', 'antigravity'])
      expect((await on(through('channel_post', post), PLAIN, provider)).decision).toBe('asked')
  })
})

describe('an automatic turn on Pi uses channels as it does on OpenCode', () => {
  const REFUSED = JSON.stringify({ outcome: { outcome: 'selected', optionId: 'reject' } })
  const elsewhere = { channelId: 'channel-2' }
  const places: [string, Payload, Payload, string][] = [
    ['the channel that woke it', { channelId: 'channel-1' }, {}, 'unattended'],
    ['another channel', elsewhere, {}, REFUSED],
    ['no channel named', {}, {}, REFUSED],
    ['another channel, with Full Access', elsewhere, { fullAccess: true }, 'bypass'],
    ["another channel, from the owner's own chat", elsewhere, { ownerChat: true }, 'asked'],
    ['another channel, in a Task', elsewhere, { route: 'agent.thread' }, 'asked'],
  ]
  const actions = {
    channel_read: {},
    channel_post: { text: 'hi' },
    message_react: { messageId: 'm-1', emoji: '👀', action: 'add' },
  }

  for (const [place, where, { route = 'agent.resource', ...setting }, expected] of places)
    test.each(Object.entries(actions))(`${place}: %s`, async (tool, args) => {
      const run = {
        deadlineAt: Date.now() + 60_000,
        channelIds: ['channel-1'],
        trace: { route: String(route) },
      }
      const decided = async (form: string, provider: string) => {
        const call = runtimes[form]!(tool, { ...where, ...args })

        return (
          await decide(call, { conversationId: PLAIN, run, provider, ...setting }, call.updates, {
            id: `automatic-${String(++calls)}`,
          })
        ).decision
      }

      expect({
        pi: await decided('Antigravity dispatcher', 'pi'),
        opencode: await decided('OpenCode dispatcher', 'opencode'),
      }).toEqual({ pi: expected, opencode: expected })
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

  return received as { toolCall: Payload; options: typeof codexOptions; mcpApproval?: true }
}

async function codexDecides(
  lean: boolean,
  tool: string,
  args: Payload,
  setting: Parameters<typeof decide>[1],
  answer?: string,
  otherCalls?: KnownTool[],
) {
  const dispatched = lean && !EAGER_TOOLS.has(tool)
  const form = runtimes[dispatched ? 'Codex dispatcher' : 'Codex direct']!(tool, args)
  const id = `codex-${String(lean)}-${String(++calls)}`
  const { toolCall, options: received, mcpApproval } = await asReceived(id)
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
      request: {
        sessionId: 'session',
        toolCall: toolCall as never,
        options: received,
        mcpApproval,
      },
      ...(otherCalls ? { otherCalls } : {}),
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

describe('the Bot reading its own package asks nobody', () => {
  const recipe = { name: 'post-curto' }
  const ask = (call: Call) =>
    decide(call, { conversationId: PLAIN }, call.updates, { id: `recipe-${String(++calls)}` })

  test.each(Object.keys(runtimes))('%s', async (runtime) => {
    for (const args of [recipe, { ...recipe, file: 'demo.md' }])
      expect((await ask(runtimes[runtime]!('read_bot_package', args))).decision).toBe('own_package')
  })
  test.each(Object.keys(runtimes))('%s still asks for any other read', async (runtime) => {
    expect((await ask(runtimes[runtime]!('personal_notes_find', recipe))).decision).toBe('asked')
  })
  test('asks when the input carries anything else, or none', async () => {
    for (const args of [{ ...recipe, command: 'ls' }, { path: '/etc/hosts' }, {}])
      expect((await ask(runtimes['OpenCode direct']!('read_bot_package', args))).decision).toBe(
        'asked',
      )
  })
  test('asks for a shell, or another tool, that carries its name', async () => {
    const title = 'mcp__nuphos-tools__read_bot_package'
    const shell = { title, kind: 'execute', rawInput: { command: 'ls', description: title } }
    const known = runtimes['OpenCode direct']!('read_bot_package', recipe).updates

    for (const call of [
      { updates: [{ ...shell, status: 'pending' }], permission: shell },
      { updates: [], permission: { title, kind: 'execute', rawInput: recipe } },
      { updates: known, permission: { title: 'mcp__files__delete', rawInput: recipe } },
      { updates: known, permission: { title: 'Delete the folder', kind: 'other', rawInput: {} } },
    ])
      expect((await ask(call)).decision).not.toBe('own_package')
  })
  test('Codex too, where every call open beside it is the same read', async () => {
    const other = { mcpToolName: 'read_bot_package', input: { name: 'marca' } }

    for (const lean of [true, false])
      for (const beside of [[], [other]])
        expect(
          (
            await codexDecides(
              lean,
              'read_bot_package',
              recipe,
              { conversationId: PLAIN },
              undefined,
              beside,
            )
          ).decision,
        ).toBe('own_package')
  })
  test('Codex asks with another call open, or when nothing says what else is open', async () => {
    for (const lean of [true, false])
      for (const beside of [
        [{ mcpToolName: 'memory_delete', input: { memoryId: '1' } }],
        [{ mcpToolName: 'nuphos_tool', input: {} }],
        undefined,
      ])
        expect(
          (
            await codexDecides(
              lean,
              'read_bot_package',
              recipe,
              { conversationId: PLAIN },
              undefined,
              beside,
            )
          ).decision,
        ).toBe('asked')
  })
  test.each(['edit', 'delete', 'move'])('asks for a request to %s by its id', async (kind) => {
    const { updates } = runtimes['OpenCode direct']!('read_bot_package', recipe)
    const call = { updates, permission: { title: 'OpenAB tool request', kind } }

    expect((await ask(call)).decision).toBe('asked')
  })
})
