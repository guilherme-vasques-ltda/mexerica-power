// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { beforeEach, expect, spyOn, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { LOCAL_AGENT_PROVIDERS } from '@/lib/agent/devices/local-runtime/protocol'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { readPermissions } from '@/mexerica/berga/autonomy-read'

import type { PreviewChatTurnArgs, PreviewRunState } from './chat-preview-run'
import type { LocalAgentProvider } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type {
  OpenAbPermissionHandler,
  OpenAbPermissionOutcome,
} from '@/lib/claude-code-preview/openab-acp-session'

useReservedBoundary(noReservedBots)

const memory = portabilityDb()

useDb({ db: () => memory })
useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useFakeRuntimeRequests()

const { ownerReadTurn, turnPermissions } = await import('./chat-preview-permission')
const { createPreviewToolLog } = await import('./chat-preview-run')
const { handlePreviewToolUpdate } = await import('./chat-preview-tool-update')
const { planStatus } = await import('@/mexerica/plan-status-approval/live')
const { answerPermissionRequest } = await import('@/lib/claude-code-preview/openab-acp-permission')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { registerPreviewWait } = await import('@/lib/claude-code-preview/decision-waiter')

const owner = { teamId: 'team', userId: 'owner', sessionId: 'chat' }
const name = 'mcp__nuphos-tools__berga_overview'
const call = { toolCallId: 'call', kind: 'other', status: 'pending', title: name, name }
const once = { optionId: 'allow-once', kind: 'allow_once', name: 'Yes' }
const always = { optionId: 'allow-with-updates', kind: 'allow_always', name: 'Always' }
const selected = { outcome: { outcome: 'selected', optionId: once.optionId } } as const
const token = await mintPreviewMcpToken({
  ...owner,
  apiOrigin: 'https://test',
  humanTurn: true,
  coordinationOnly: true,
})
const mount = {
  name: 'nuphos-tools',
  type: 'http' as const,
  url: 'https://test/agent-sessions/chat/teams/team/mcp-tools?tools=hash',
  headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
}
const run = {
  userId: 'owner',
  streamId: 'stream',
  channelIds: [] as string[],
  trace: { route: '/agent/chat', requestId: 'http-request' },
}
const state = { current: () => run } as unknown as PreviewRunState
const args = {
  ...owner,
  run,
  signedIn: true,
  humanTurn: true,
  actorUserId: 'owner',
  origin: 'user',
  messages: [{ role: 'user', id: 'message' }],
  endpoint: { provider: 'claude-code' },
} as unknown as PreviewChatTurnArgs & { signedIn: boolean }

function localClaudeEndpoint(
  kind: 'own' | 'computer' | 'Box' = 'own',
  change: Partial<AgentDevice> = {},
  provider: LocalAgentProvider = 'claude-code',
) {
  const shared = kind !== 'own'
  const device: AgentDevice = {
    userId: shared ? 'teammate' : owner.userId,
    deviceId: 'computer',
    label: 'My computer',
    platform: 'darwin',
    allowLocalExec: false,
    listsAgents: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...(shared
      ? {
          access: [
            { teamId: owner.teamId, everyone: false, userIds: [owner.userId], managerIds: [] },
          ],
        }
      : {}),
    ...(kind === 'Box'
      ? { box: { provider: 'instabox', teamId: owner.teamId, createdBy: 'teammate' } }
      : {}),
    ...change,
  }
  const id = localRuntimeId({ ...device, provider })

  return resolveLocalRuntimeEndpoint(owner.teamId, id, owner.userId, 'transport', {
    access: {
      getDevice: async (userId) => (userId === device.userId ? device : null),
      listDevices: async () => [],
      listBoxes: async () => (device.box ? [device] : []),
      listGranted: async () => [],
      findGranted: async () => (kind === 'computer' ? [device] : []),
      role: async () => 'EDITOR',
    },
    isMember: async () => true,
    getPresence: async () => ({
      conn: 'test',
      seenAt: Date.now(),
      status: { agents: { [provider]: { cli: { installed: true, loggedIn: true } } } },
    }),
    signInRefused: async () => new Set(),
  })
}

beforeEach(() => {
  memory.rows('agent_conversations').splice(0, Infinity, {
    ...owner,
    generalAccess: 'none',
    claudeCodePreview: { openabSessionId: 'runtime' },
    claudeCodePreviewContext: {
      activeTurnKey: 'turn',
      activeTurnOrigin: 'user',
      ownerRequestId: 'message',
    },
  })
})

const checked = (clean = true, suspect = false, renames = false, asks = false) => ({
  clean: () => Promise.resolve(clean),
  edits: () => Promise.resolve(clean),
  tasksAsk: () => Promise.resolve(asks),
  suspect: () => Promise.resolve(suspect),
  renames: () => Promise.resolve(renames),
})

function fixture(checks = checked(), endpoint = args.endpoint) {
  const layers: unknown[] = []
  const turn = ownerReadTurn({ ...args, endpoint }, [mount], state, 'turn')
  const waits: PreviewWait[] = []

  const reads = turn && readPermissions(turn, checks)

  async function ask(fields: Record<string, unknown> = {}, mode = '', options = [always, once]) {
    const sent: OpenAbPermissionOutcome[] = []
    const sessionId = 'runtime'
    const onPermissionRequest: OpenAbPermissionHandler = (request) =>
      handleOpenAbPermissionRequest(
        {
          userId: 'owner',
          conversationOwnerUserId: 'owner',
          conversationId: 'chat',
          request,
          reads,
          run: {
            ...run,
            ...(mode === 'headless' ? { deadlineAt: 1 } : {}),
            ...(mode === 'shared' ? { channelIds: ['channel'] } : {}),
          },
          emit: (frame) => {
            if (frame.type === 'authorization-decision') layers.push(frame.layer)
          },
          handleTool: () => null,
        },
        {
          getSessionBypass: () => Promise.resolve(mode === 'bypass'),
          refuseExecution: () => Promise.resolve(mode === 'refused'),
          registerWait: async (input) => {
            const wait = await registerPreviewWait(input)

            waits.push(wait)

            return wait
          },
          hasPendingMessages: () => Promise.resolve(false),
          awaitDecision: () => Promise.resolve({ timedOut: true as const }),
        },
      )

    await answerPermissionRequest({
      params: { sessionId, toolCall: { ...call, rawInput: {}, ...fields }, options },
      targets: [{ sessionId, onPermissionRequest }],
      send: (result) => sent.push(result),
    })

    return sent[0]
  }

  return { ask, layers, waits }
}

const tool = (name: string, rawInput: unknown) => {
  const id = `mcp__nuphos-tools__${name}`

  return { toolCallId: name, name: id, title: id, rawInput }
}

test('only an app turn with the internal mount can use the native Claude request', () => {
  for (const change of [
    { signedIn: false },
    { origin: 'trigger' },
    { resume: {} },
    { actorUserId: 'other' },
    { endpoint: { provider: 'codex' } },
  ]) {
    expect(
      ownerReadTurn({ ...args, ...change } as typeof args, [mount], state, 'turn'),
    ).toBeUndefined()
  }
  expect(ownerReadTurn(args, [], state, 'turn')).toBeUndefined()
  expect(ownerReadTurn(args, [mount, mount], state, 'turn')).toBeUndefined()
  const foreign = { ...mount, url: mount.url.replace('test', 'other') }

  expect(ownerReadTurn(args, [foreign], state, 'turn')).toBeUndefined()
})

test("the owner's Claude Code reads without asking on its computer", async () => {
  const endpoint = await localClaudeEndpoint()

  expect(endpoint).not.toHaveProperty('provider')
  const { ask, layers, waits } = fixture(checked(), endpoint)

  expect(await ask()).toEqual(selected)
  expect(layers).toEqual(['berga_autonomy'])
  expect(waits).toEqual([])
})

test.each(['computer', 'Box'] as const)('owner reads still ask on a shared %s', async (kind) => {
  const endpoint = await localClaudeEndpoint(kind)

  expect(endpoint.local?.userId).toBe('teammate')
  expect(endpoint).not.toHaveProperty('provider')
  const { ask, layers, waits } = fixture(checked(), endpoint)

  expect(await ask()).not.toEqual(selected)
  expect(layers).not.toContain('berga_autonomy')
  expect(waits).toHaveLength(1)
})

const grant = { teamId: owner.teamId, everyone: false, userIds: [], managerIds: [] }
const stock = { provider: 'stock', teamId: owner.teamId, createdBy: owner.userId } as const

const usedByOthers: [string, Partial<AgentDevice>][] = [
  ['their computer, used by a teammate', { access: [{ ...grant, userIds: ['teammate'] }] }],
  ['their computer, managed by a teammate', { access: [{ ...grant, managerIds: ['teammate'] }] }],
  ['their computer, open to another team', { access: [{ ...grant, teamId: 'b', everyone: true }] }],
  ['their cloud computer, with a teammate', { box: stock, access: [{ ...grant, everyone: true }] }],
  [
    'a cloud computer that is now a teammate’s',
    { box: { ...stock, createdBy: 'teammate' }, access: [{ ...grant, userIds: [owner.userId] }] },
  ],
]

test.each(usedByOthers)('owner and plan reads still ask on %s', async (_title, change) => {
  const endpoint = await localClaudeEndpoint('own', change)

  expect(endpoint.local?.userId).toBe(owner.userId)
  const { ask, waits } = fixture(checked(), endpoint)

  expect(await ask()).not.toEqual(selected)
  expect(waits).toHaveLength(1)
  await expectPlanRead(endpoint, false)
})

/** What the server answers this AI about the person's own tasks, asked as Claude and as Codex do. */
async function taskCalls(provider: LocalAgentProvider, change: Partial<AgentDevice>) {
  const endpoint = await localClaudeEndpoint('own', change, provider)
  const answers: string[] = []

  for (const [name, input] of [
    ['personal_tasks_list', {}],
    ['personal_task_create', { title: 'Comprar pão' }],
    ['personal_task_update', { id: '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10', date: '2026-12-29' }],
  ] as const)
    for (const asCodex of [false, true]) {
      const log = createPreviewToolLog()
      const lost = new AbortController()
      let card = false

      if (asCodex) {
        const update = parseToolUpdate(name, {
          sessionUpdate: 'tool_call',
          kind: 'execute',
          status: 'in_progress',
          title: `mcp.nuphos-tools.${name}`,
          rawInput: { server: 'nuphos-tools', tool: name, arguments: input },
        })

        if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
      }
      const outcome = await turnPermissions(
        { ...args, endpoint },
        {
          ...state,
          emit: (frame) => {
            if (frame.type !== 'tool-approval-request') return
            card = true
            lost.abort()
          },
          signal: new AbortController().signal,
        },
        [mount],
        'turn',
        log,
        { lost: lost.signal, asked: (call) => call, handleTool: () => null, onDecision: () => {} },
      )({
        sessionId: 'runtime',
        ...(asCodex
          ? {
              mcpApproval: true,
              options: [{ ...once, optionId: 'allow_once' }],
              toolCall: {
                toolCallId: name,
                kind: 'execute',
                status: 'pending',
                title: 'Tool call',
              },
            }
          : { rootTool: true, options: [once], toolCall: tool(name, input) }),
      })

      answers.push(card ? 'card' : outcome.outcome.outcome)
    }

  return answers
}

test.each(
  LOCAL_AGENT_PROVIDERS.flatMap((provider) =>
    usedByOthers.map(([title, change]) => [provider, title, change] as const),
  ),
)('%s asks before the person’s own tasks on %s', async (provider, _title, change) => {
  expect(await taskCalls(provider, change)).toEqual(Array(6).fill('card'))
})

test('on a computer only they use, Claude Code and Codex list the tasks with no card', async () => {
  const listed = await Promise.all(
    LOCAL_AGENT_PROVIDERS.map(async (provider) =>
      (await taskCalls(provider, {})).slice(0, 2).includes('selected') ? provider : [],
    ),
  )

  expect(listed.flat()).toEqual(['claude-code', 'codex'])
})

test.each<[string, Partial<AgentDevice>]>([
  ['a cloud computer', { box: stock }],
  ['a computer shared with nobody any more', { access: [grant] }],
])('owner reads do not ask on %s only they use', async (_title, change) => {
  const { ask, waits } = fixture(checked(), await localClaudeEndpoint('own', change))

  expect(await ask()).toEqual(selected)
  expect(waits).toEqual([])
})

async function expectPlanRead(endpoint: PreviewChatTurnArgs['endpoint'], reuse: boolean) {
  const ledger = {
    offer: spyOn(planStatus, 'offer').mockResolvedValue({ kind: 'reuse', waitId: 'consent' }),
    reserve: spyOn(planStatus, 'reserve').mockResolvedValue(true),
  }
  const lost = new AbortController()
  const ask = turnPermissions(
    { ...args, endpoint },
    {
      ...state,
      emit: (frame) => {
        if (frame.type === 'tool-approval-request') lost.abort()
      },
      signal: new AbortController().signal,
    },
    [mount],
    'turn',
    createPreviewToolLog(),
    {
      lost: lost.signal,
      asked: (call) => call,
      handleTool: () => null,
      onDecision: () => {},
    },
  )

  try {
    const outcome = await ask({
      sessionId: 'runtime',
      rootTool: true,
      options: [once],
      toolCall: tool('plugin_status', { planId: '10000000-0000-4000-8000-000000000001' }),
    })

    expect(ledger.offer).toHaveBeenCalledTimes(Number(reuse))
    expect(ledger.reserve).toHaveBeenCalledTimes(Number(reuse))
    expect(outcome).toEqual(reuse ? selected : { outcome: { outcome: 'cancelled' } })
    expect(lost.signal.aborted).toBe(!reuse)
  } finally {
    ledger.offer.mockRestore()
    ledger.reserve.mockRestore()
  }
}

test.each(['computer', 'Box'] as const)('plan reads still ask on a shared %s', async (kind) => {
  const endpoint = await localClaudeEndpoint(kind)

  expect(endpoint.local?.userId).toBe('teammate')
  expect(endpoint).not.toHaveProperty('provider')
  await expectPlanRead(endpoint, false)
})

const otherProviders = [
  ...OPENAB_PROVIDERS.filter((provider) => provider !== 'claude-code'),
  'mexerica-engine',
  'unknown-provider',
]

test.each([undefined, 'claude-code', ...otherProviders])(
  'plan read consent stays specific to Claude Code (%s)',
  async (provider) => {
    const local = await localClaudeEndpoint()
    const endpoint =
      provider === undefined
        ? local
        : {
            ...local,
            provider: provider as PreviewChatTurnArgs['endpoint']['provider'],
          }
    const reuse = provider === undefined || provider === 'claude-code'

    await expectPlanRead(endpoint, reuse)
  },
)

test.each(otherProviders)('%s cannot use the native Claude read rule', async (provider) => {
  const endpoint = {
    ...(await localClaudeEndpoint()),
    provider: provider as PreviewChatTurnArgs['endpoint']['provider'],
  }

  expect(ownerReadTurn({ ...args, endpoint }, [mount], state, 'turn')).toBeUndefined()
})

test('a missing provider needs the resolved local Claude identity', async () => {
  const endpoint = await localClaudeEndpoint()

  for (const change of [
    { local: undefined },
    { runtimeId: undefined },
    {
      runtimeId: localRuntimeId({ userId: owner.userId, deviceId: 'computer', provider: 'codex' }),
    },
  ]) {
    expect(
      ownerReadTurn({ ...args, endpoint: { ...endpoint, ...change } }, [mount], state, 'turn'),
    ).toBeUndefined()
  }
})

test('reading the Tower and the person’s own areas never shows a card, with or without a label', async () => {
  const { ask, layers, waits } = fixture()

  for (const fields of [
    {},
    { toolCallId: 'labelled', rawInput: { label: 'Conferir Bots' } },
    tool('berga_directory', { label: 'Bots' }),
    tool('berga_bots', { label: 'Seus Bots' }),
    tool('list_agent_runtimes', { label: 'Agentes' }),
    tool('berga_tower', { label: 'Torre', status: 'attention' }),
    {
      ...tool('berga_tower', { cursor: '2026-12-17T10:00:00.000Z_0123456789abcdef01234567' }),
      toolCallId: 'tower-next',
    },
    tool('personal_tasks_list', { label: 'Tarefas de hoje' }),
    tool('personal_task_create', { title: 'Comprar pão', date: '2026-12-18' }),
    tool('personal_person_create', { name: 'Ana' }),
    tool('personal_note_create', { body: 'Ideia' }),
    tool('personal_person_update', {
      id: '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10',
      addNote: 'Fechou desconto de 10%',
    }),
    tool('personal_note_update', {
      id: '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c11',
      append: 'Entrega em janeiro',
    }),
    tool('memory_get', { label: 'Memória', scope: 'personal', query: 'café' }),
    tool('save_memory', { scope: 'personal', text: 'Gosta de café' }),
  ]) {
    expect(await ask(fields)).toEqual(selected)
  }
  expect(waits).toEqual([])
  expect(new Set(layers)).toEqual(new Set(['berga_autonomy']))
  expect(await ask()).not.toEqual(selected)
})

test('ambiguous calls, nested tools, other tools and unattended runs still ask', async () => {
  for (const fields of [
    { name: undefined },
    { name: 'Bash' },
    { name: 'mcp__nuphos-tools-other__berga_overview' },
    { name: 'mcp__nuphos-tools__nuphos_tool', rawInput: { tool: 'berga_overview', arguments: {} } },
    { kind: 'execute' },
    { rootTool: true, _meta: { claudeCode: { parentToolUseId: 'parent' } } },
    { rawInput: undefined },
    { rawInput: null },
    { rawInput: [] },
    { rawInput: { channelId: 'chat' } },
    { rawInput: { label: 'x', channelId: 'chat' } },
    tool('berga_delegate', { steps: [] }),
    tool('create_thread', { title: 'x' }),
    tool('save_memory', { scope: 'team', text: 'x' }),
    tool('save_memory', { text: 'x' }),
    tool('memory_get', {}),
    tool('memory_get', { query: 'café' }),
    tool('memory_get', { scope: 'team', query: 'café' }),
    tool('memory_get', { scope: 'personal', memoryId: 'm1' }),
    tool('memory_get', { scope: 'personal', query: 'café', memoryId: 'm1' }),
    tool('personal_task_create', { title: '' }),
    tool('personal_task_create', { title: 'x', time: '10:00' }),
    tool('personal_note_create', { body: 'x', owner: 'other' }),
    tool('personal_person_update', { id: 'not-an-id', addNote: 'x' }),
    tool('personal_note_update', { id: '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c11' }),
    tool('rename_conversation', { title: 'Vendas' }),
    tool('berga_tower', { status: 'everything' }),
    tool('berga_tower', { cursor: 'x', channelId: 'chat' }),
  ]) {
    const f = fixture()

    expect(await f.ask(fields)).not.toEqual(selected)
    expect(f.layers).not.toContain('berga_autonomy')
  }
  for (const mode of ['headless', 'shared', 'refused', 'bypass']) {
    const f = fixture()

    await f.ask({}, mode)
    expect(f.layers).not.toContain('berga_autonomy')
  }
  const f = fixture()

  await f.ask({}, '', [always])
  await f.ask({ toolCallId: 'other' }, '', [once, once])
  expect(f.layers).not.toContain('berga_autonomy')
})

test('My tasks reached through the dispatcher skip the card; anything else in it asks', async () => {
  const id = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
  const through = (rawInput: unknown) => tool('nuphos_tool', rawInput)
  const decided = async (fields: Record<string, unknown>, edits = true) => {
    const f = fixture(checked(edits))

    await f.ask(fields)

    return f.layers.includes('berga_autonomy')
  }
  const edit = { id, date: '2026-12-29' }

  for (const call of [
    { tool: 'personal_tasks_list', arguments: {} },
    { tool: 'personal_task_create', arguments: { title: 'Comprar pão' } },
    { tool: 'personal_task_update', arguments: edit },
  ])
    expect(await decided(through(call))).toBe(true)
  expect(await decided(tool('personal_task_update', edit))).toBe(true)
  expect(await decided(tool('personal_task_update', edit), false)).toBe(false)
  expect(await decided(through({ tool: 'personal_task_update', arguments: edit }), false)).toBe(
    false,
  )
  for (const call of [
    { tool: 'personal_task_delete', arguments: { id } },
    { tool: 'personal_task_update', arguments: { title: 'Comprar pão' } },
    { tool: 'personal_task_update', arguments: edit, extra: 1 },
    { tool: 'personal_task_update' },
    { tool: 'personal_note_create', arguments: { body: 'x' } },
    { tool: 'update_task', arguments: { id } },
    { tool: 'create_thread', arguments: { title: 'x' } },
    null,
  ])
    expect(await decided(through(call))).toBe(false)
  expect(
    await decided({
      ...through({ tool: 'personal_tasks_list', arguments: {} }),
      name: 'Bash',
    }),
  ).toBe(false)
})

test('who asked to decide My tasks gets the card back, directly and through the dispatcher', async () => {
  const id = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
  const decided = async (fields: Record<string, unknown>) => {
    const f = fixture(checked(true, false, false, true))

    await f.ask(fields)

    return f.layers.includes('berga_autonomy')
  }

  for (const [name, input] of [
    ['personal_task_create', { title: 'Comprar pão' }],
    ['personal_task_update', { id, date: '2026-12-29' }],
  ] as const) {
    expect(await decided(tool(name, input))).toBe(false)
    expect(await decided(tool('nuphos_tool', { tool: name, arguments: input }))).toBe(false)
  }
  expect(await decided(tool('personal_tasks_list', {}))).toBe(true)
})

test('Berga renames a conversation without a card only where it can be undone', async () => {
  const renamed = async (input: unknown, may: boolean) => {
    const f = fixture(checked(true, false, may))

    await f.ask(tool('rename_conversation', input))

    return f.layers.includes('berga_autonomy')
  }

  expect(await renamed({ title: 'Vendas', session_id: 'task', label: 'Renomear' }, true)).toBe(true)
  expect(await renamed({ title: 'Vendas' }, false)).toBe(false)
  for (const input of [{ title: '' }, { title: 'x', only_if_unnamed: true }, { title: 'x', to: 1 }])
    expect(await renamed(input, true)).toBe(false)
})

test('a turn that read from outside asks before what guides later turns; a suspicious one, before any write', async () => {
  const free = async (fields: Record<string, unknown>, clean: boolean, suspect: boolean) => {
    const f = fixture(checked(clean, suspect))

    await f.ask(fields)

    return f.layers.includes('berga_autonomy')
  }
  const lesson = {
    scope: 'general',
    words: 'Prefiro tópicos curtos',
    meaning: 'Escrever em tópicos',
  }
  const later = [
    tool('save_memory', { scope: 'personal', text: 'Gosta de café' }),
    tool('berga_director_settings', { changes: { role: 'Coordenar o time' } }),
    tool('berga_director_lessons', { action: 'teach', lesson }),
  ]
  const writes = [
    tool('personal_task_create', { title: 'Comprar pão' }),
    tool('personal_person_create', { name: 'Ana' }),
    tool('personal_note_create', { body: 'Ideia' }),
  ]
  const reads = [
    tool('berga_bots', {}),
    tool('personal_tasks_list', {}),
    tool('berga_director_settings', {}),
    tool('berga_director_lessons', { action: 'list' }),
  ]

  for (const fields of later)
    expect([
      await free(fields, true, false),
      await free(fields, false, false),
      await free(fields, false, true),
    ]).toEqual([true, false, false])
  for (const fields of writes)
    expect([await free(fields, false, false), await free(fields, false, true)]).toEqual([
      true,
      false,
    ])
  for (const fields of reads) expect(await free(fields, false, true)).toBe(true)
})

test('a chat that is no longer private, or a newer turn, asks again', async () => {
  for (const change of [
    { generalAccess: 'team' },
    { participantIds: ['mate'] },
    { public: true },
    { claudeCodePreviewContext: { activeTurnKey: 'newer', activeTurnOrigin: 'user' } },
  ]) {
    Object.assign(memory.rows('agent_conversations')[0] as object, change)
    const f = fixture()

    await f.ask(tool('personal_task_create', { title: 'Comprar pão' }))
    expect(f.layers).not.toContain('berga_autonomy')
    expect(f.waits).toHaveLength(1)
  }
})
