// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Berga on Codex (MEP-1982): codex-acp names an MCP call in its own update, then asks by id alone
// (buildPermissionRequest in codex-acp 1.1.4). The updates and requests here have that exact shape.
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { beforeEach, expect, test } from 'bun:test'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { readPermissions } from '@/mexerica/berga/autonomy-read'

import type { PreviewChatTurnArgs, PreviewRunState } from './chat-preview-run'
import type { OpenAbPermissionOutcome } from '@/lib/claude-code-preview/openab-acp-session'

useReservedBoundary(noReservedBots)

const memory = portabilityDb()

useDb({ db: () => memory })
useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useFakeRuntimeRequests()

const { ownerReadTurn } = await import('./chat-preview-permission')
const { createPreviewToolLog } = await import('./chat-preview-tool-log')
const { handlePreviewToolUpdate } = await import('./chat-preview-tool-update')
const { answerPermissionRequest } = await import('@/lib/claude-code-preview/openab-acp-permission')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')

type Payload = Record<string, unknown>

const owner = { teamId: 'team', userId: 'owner', sessionId: 'chat' }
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
const args = {
  ...owner,
  run,
  signedIn: true,
  humanTurn: true,
  actorUserId: 'owner',
  origin: 'user',
  messages: [{ role: 'user', id: 'message' }],
  endpoint: { provider: 'codex' },
} as unknown as PreviewChatTurnArgs
const state = { current: () => run } as unknown as PreviewRunState
const options = [
  { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
  { optionId: 'allow_session', name: 'Allow for This Session', kind: 'allow_always' },
  { optionId: 'allow_always', name: "Allow and Don't Ask Again", kind: 'allow_always' },
  { optionId: 'decline', name: 'Decline', kind: 'reject_once' },
]

const reset = () => {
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
}

beforeEach(reset)

const mcp = (tool: string, input: unknown = {}, server = 'nuphos-tools'): Payload => ({
  sessionUpdate: 'tool_call',
  kind: 'execute',
  status: 'in_progress',
  title: `mcp.${server}.${tool}`,
  rawInput: { server, tool, arguments: input },
})

function codex({ edits = true, suspect = false, asksTasks = false, key = 'turn' } = {}) {
  const log = createPreviewToolLog()
  const turn = ownerReadTurn(args, [mount], state, key, log)

  if (!turn) throw new Error('Missing turn')
  const reads = readPermissions(turn, {
    clean: () => Promise.resolve(edits),
    edits: () => Promise.resolve(edits),
    tasksAsk: () => Promise.resolve(asksTasks),
    suspect: () => Promise.resolve(suspect),
    renames: () => Promise.resolve(false),
  })

  function started(id: string, payload: Payload) {
    const update = parseToolUpdate(id, payload)

    if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
  }

  async function asks(
    id: string,
    {
      call = {},
      params = {},
      more = {},
    }: { call?: Payload; params?: Payload; more?: Payload } = {},
  ) {
    const sent: OpenAbPermissionOutcome[] = []
    let card = false

    await answerPermissionRequest({
      params: {
        sessionId: 'runtime',
        toolCall: { toolCallId: id, kind: 'execute', status: 'pending', ...call },
        _meta: { is_mcp_tool_approval: true },
        options,
        ...params,
      },
      targets: [
        {
          sessionId: 'runtime',
          onPermissionRequest: (request) =>
            handleOpenAbPermissionRequest(
              {
                userId: 'owner',
                conversationOwnerUserId: 'owner',
                conversationId: 'chat',
                request,
                knownTool: log.states.get(id),
                reads,
                run,
                emit: () => {},
                handleTool: () => {},
                ...more,
              },
              {
                getSessionBypass: () => Promise.resolve(false),
                refuseExecution: () => Promise.resolve(false),
                registerWait: (wait) => {
                  card = true

                  return Promise.resolve({ ...wait, waitId: 'wait', createdAt: 1 } as never)
                },
                hasPendingMessages: () => Promise.resolve(false),
                awaitDecision: () => Promise.resolve({ timedOut: true as const }),
              },
            ),
        },
      ],
      send: (result) => sent.push(result),
    })

    return { card, outcome: sent[0] }
  }

  return { started, asks }
}

const allowed = {
  card: false,
  outcome: { outcome: { outcome: 'selected', optionId: 'allow_once' } },
}

test('“which Bots do I have” and “what is running in the Tower” each read their own source with no card', async () => {
  for (const [tool, input] of [
    ['berga_bots', { label: 'Ver seus Bots' }],
    ['berga_tower', { label: 'Ver trabalhos em andamento', status: 'working' }],
    ['berga_overview', {}],
    ['list_agent_runtimes', {}],
  ] as const) {
    const { started, asks } = codex()

    started('one', mcp(tool, input))
    expect(await asks('one')).toEqual(allowed as never)
  }
})

test('writes, other areas, other servers and arguments outside the read still ask', async () => {
  for (const payload of [
    mcp('berga_delegate', { steps: [] }),
    mcp('berga_stop', { requestId: 'r' }),
    mcp('berga_propose_bot', { name: 'x', role: 'y' }),
    mcp('personal_note_create', { body: 'x' }),
    mcp('rename_conversation', { title: 'x' }),
    mcp('berga_bots', { teamId: 'other' }),
    mcp('berga_tower', { userId: 'mate' }),
    mcp('berga_tower', { status: 'everything' }),
    mcp('berga_bots', {}, 'other'),
    mcp('berga_bots', {}, 'nuphos-tools-other'),
  ]) {
    const { started, asks } = codex()

    started('one', payload)
    expect((await asks('one')).card).toBe(true)
  }
})

test('a shell, a request with its own text or an unknown id never passes as a read', async () => {
  for (const title of ['mcp.nuphos-tools.berga_bots', 'mcp__nuphos-tools__berga_bots']) {
    const { started, asks } = codex()
    const rawInput = { command: title, cwd: '/work' }

    started('sh', { sessionUpdate: 'tool_call', kind: 'execute', title, rawInput })
    expect((await asks('sh')).card).toBe(true)
    expect((await asks('sh', { params: { _meta: undefined }, call: { rawInput } })).card).toBe(true)
  }
  for (const change of [
    { call: { title: 'mcp__nuphos-tools__berga_bots' } },
    { call: { rawInput: { command: 'ls' } } },
    { call: { kind: 'other' } },
    { params: { _meta: undefined } },
    { params: { options: options.slice(1) } },
    { params: { options: [...options, options[0]] } },
  ]) {
    const { started, asks } = codex()

    started('one', mcp('berga_bots'))
    expect((await asks('one', change)).card).toBe(true)
  }
  expect((await codex().asks('elicitation-nuphos-tools')).card).toBe(true)

  const { started, asks } = codex()

  started('done', mcp('berga_bots'))
  started('done', { sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: {} })
  expect((await asks('done')).card).toBe(true)
})

test('with a write still open the id may be the wrong one, so the person is asked', async () => {
  const { started, asks } = codex()

  started('write', mcp('berga_delegate', { steps: [] }))
  started('read', mcp('berga_bots'))
  expect((await asks('read')).card).toBe(true)

  const settled = codex()

  settled.started('write', mcp('berga_delegate', { steps: [] }))
  settled.started('write', { sessionUpdate: 'tool_call_update', status: 'failed' })
  settled.started('other', mcp('berga_tower'))
  settled.started('read', mcp('berga_bots'))
  expect(await settled.asks('read')).toEqual(allowed as never)
})

const ID = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
const dispatched = (tool: string, input: unknown) => mcp('nuphos_tool', { tool, arguments: input })

test('My tasks: listing, creating and editing skip the card, straight or through the dispatcher', async () => {
  for (const [tool, input] of [
    ['personal_tasks_list', { query: 'contador' }],
    ['personal_task_create', { title: 'Ligar para o contador', date: '2026-12-28' }],
    ['personal_task_update', { id: ID, date: '2026-12-29' }],
  ] as const)
    for (const payload of [mcp(tool, input), dispatched(tool, input)]) {
      const { started, asks } = codex()

      started(`task-${tool}`, payload)
      expect(await asks(`task-${tool}`)).toEqual(allowed as never)
    }
})

test('My tasks: deleting, an unclear target, another owner and other tools still ask', async () => {
  for (const [tool, input] of [
    ['personal_task_delete', { id: ID }],
    ['personal_task_update', { title: 'Ligar para o contador' }],
    ['personal_task_update', { id: 'Ligar para o contador', date: '2026-12-29' }],
    ['personal_task_update', { id: ID, date: '2026-12-29', ownerId: 'mate' }],
    ['personal_task_update', { id: ID, kind: 'item.delete' }],
    ['personal_tasks_list', { userId: 'mate' }],
    ['update_task', { id: ID, title: 'x' }],
    ['personal_note_update', { id: ID, append: 'x' }],
  ] as const)
    for (const payload of [mcp(tool, input), dispatched(tool, input)]) {
      const { started, asks } = codex()

      started('ask', payload)
      expect((await asks('ask')).card).toBe(true)
    }
  const lookup = codex()

  lookup.started('look', mcp('nuphos_tool', { tool: 'personal_task_update' }))
  expect((await lookup.asks('look')).card).toBe(true)
})

test('My tasks: an edit asks in a turn that read something from outside, and so does a call beside it', async () => {
  const edit = mcp('personal_task_update', { id: ID, title: 'x' })
  const outside = codex({ edits: false })

  outside.started('edit', edit)
  expect((await outside.asks('edit')).card).toBe(true)
  outside.started('list', mcp('personal_tasks_list'))
  expect((await outside.asks('list')).card).toBe(true)

  const suspicious = codex({ suspect: true })

  suspicious.started('create', mcp('personal_task_create', { title: 'x' }))
  expect((await suspicious.asks('create')).card).toBe(true)
  suspicious.started('read', mcp('berga_bots'))
  expect((await suspicious.asks('read')).card).toBe(true)

  const reads = codex({ suspect: true })

  reads.started('read', mcp('personal_tasks_list'))
  expect((await reads.asks('read')).card).toBe(false)
})

test('My tasks: who asked to decide gets the card back, and still reads the list without one', async () => {
  for (const [name, input] of [
    ['personal_task_create', { title: 'x' }],
    ['personal_task_update', { id: ID, title: 'x' }],
  ] as const)
    for (const payload of [mcp(name, input), dispatched(name, input)]) {
      const { started, asks } = codex({ asksTasks: true })

      started('ask', payload)
      expect((await asks('ask')).card).toBe(true)
    }
  const reads = codex({ asksTasks: true })

  reads.started('read', mcp('personal_tasks_list'))
  expect((await reads.asks('read')).card).toBe(false)
})

test('a shared chat, a newer turn, a group run or another person’s turn still asks', async () => {
  for (const change of [
    { generalAccess: 'team' },
    { participantIds: ['mate'] },
    { public: true },
    { claudeCodePreviewContext: { activeTurnKey: 'newer', activeTurnOrigin: 'user' } },
  ]) {
    reset()
    const { started, asks } = codex()

    Object.assign(memory.rows('agent_conversations')[0] as object, change)
    started('one', mcp('berga_bots'))
    expect((await asks('one')).card).toBe(true)
  }
  reset()
  for (const more of [
    { run: { ...run, channelIds: ['group'] } },
    { userId: 'mate' },
    { conversationOwnerUserId: 'mate' },
    { conversationId: 'other' },
  ]) {
    const { started, asks } = codex()

    started('one', mcp('berga_bots'))
    expect((await asks('one', { more })).card).toBe(true)
  }
  expect(
    ownerReadTurn({ ...args, origin: 'trigger' }, [mount], state, 'turn', createPreviewToolLog()),
  ).toBeUndefined()
  expect(ownerReadTurn(args, [mount], state, 'turn')).toBeUndefined()
})

test('the turn is known by the execution id it saved, never by the id of the HTTP request', async () => {
  const { started, asks } = codex({ key: 'http-request' })

  started('one', mcp('berga_bots'))
  expect((await asks('one')).card).toBe(true)
})
