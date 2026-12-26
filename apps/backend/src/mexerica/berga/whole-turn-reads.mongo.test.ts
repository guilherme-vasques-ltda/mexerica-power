// Through a whole chat turn against a real MongoDB, with only the runtime made up: a read of the
// person's own data is allowed under the key the turn itself saved (MEP-1982),
// and so are their own My tasks (MEP-1983).
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
// The barrel first, so the routes/agent cycle initializes in production order.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { systemSender } from '@/lib/agent/message-system-sender'
import { reminders } from '@/lib/agent/reminders'
import { loops } from '../loops/store'
import { scheduleLoop } from '../loops/service'
import { advanceLoops } from '../loops/advance'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import * as runStore from '@/lib/agent/run-store'
import { answerPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { closeDb, connectDb, db } from '@/lib/db'
import { useRuntimeRequestStore } from '@/lib/test/doubles/runtime-request-store'
import { teams, users } from '@/lib/identity/shared'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'

import { saveAloneSettings } from '../act-alone/store'
import { markSuspectTurn } from '../outside-check/suspect-turn'
import { todoistSyncs } from '../todoist/store'

import type { AgentConversation } from '@/lib/agent/db'
import type { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { OpenAbPermissionOutcome } from '@/lib/claude-code-preview/openab-acp-session'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

type Prompt = Parameters<typeof runClaudeCodePreviewPrompt>[0]

const owner = new ObjectId()
const team = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const sessionId = randomUUID()
const url = 'wss://runtime.invalid/acp'
const RUNTIME = 'runtime'
let during: (prompt: Prompt) => Promise<void>

useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (prompt) => {
    await during(prompt)
    prompt.onTextDelta('Pronto.')

    return { stopReason: 'end_turn' }
  },
  cancelPreviewConversationSession: () => true,
})
useChatPreviewFinish({
  finishPreviewTurn: () => Promise.resolve(),
  persistInterruptedPreviewTurn: () => Promise.resolve(),
})

// The test runtime declines every card. A missing runtime or a cancelled call is not a card.
const cards = new Map<unknown, unknown>()

useRuntimeRequestStore({
  runtimeRequestStore: (_session, { operation, wait, waitId }) => {
    if (operation === 'register') {
      cards.set(waitId, wait)

      return { wait }
    }
    if (operation === 'read')
      return {
        wait: cards.get(waitId),
        decision: { payload: { decision: 'rejected' }, resolvedAt: Date.now() },
      }

    return { waits: [] }
  },
})

const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { agentRuns, createAgentRun } = await import('@/routes/agent/run-registry')

/** The call as each runtime announces it, then the permission it asks for. */
const RUNTIMES = {
  codex: (tool: string, input: object) => ({
    update: {
      sessionUpdate: 'tool_call',
      kind: 'execute',
      status: 'in_progress',
      title: `mcp.nuphos-tools.${tool}`,
      rawInput: { server: 'nuphos-tools', tool, arguments: input },
    },
    params: {
      toolCall: { toolCallId: 'call', kind: 'execute', status: 'pending' },
      _meta: { is_mcp_tool_approval: true },
      options: [{ optionId: 'allow_once', name: 'Allow', kind: 'allow_once' }],
    },
  }),
  'claude-code': (tool: string, input: object) => {
    const name = `mcp__nuphos-tools__${tool}`
    const call = { kind: 'other', status: 'pending', title: name, rawInput: input }

    return {
      update: { sessionUpdate: 'tool_call', ...call, _meta: { claudeCode: { toolName: name } } },
      params: {
        toolCall: { toolCallId: 'call', ...call, name },
        options: [{ optionId: 'allow-once', name: 'Yes', kind: 'allow_once' }],
      },
    }
  },
}

/** A command that printed something and has not ended, as Codex reports it: it never says a tool name. */
const COMMAND = {
  sessionUpdate: 'tool_call',
  kind: 'execute',
  status: 'in_progress',
  title: 'curl https://pagina.invalid',
  rawInput: { command: 'curl https://pagina.invalid', cwd: '/work' },
}

/** The option the turn picked by itself; undefined when it left the call to the person. */
async function answered(
  provider: keyof typeof RUNTIMES,
  tool: string,
  input: object = {},
  before: (prompt: Prompt) => unknown = () => undefined,
  taskUndo = true,
  alarm?: string,
) {
  const id = alarm ? 'reminder-task-' + alarm : randomUUID()
  const sent: OpenAbPermissionOutcome[] = []

  cards.clear()

  const run = createAgentRun(scope.userId, sessionId, `stream-${id}`, {
    requestId: `request-${id}`,
    userId: scope.userId,
    sessionId,
    streamId: `stream-${id}`,
    route: alarm ? 'agent.resource' : '/agent/chat',
    method: 'POST',
  })

  if (alarm) run.deadlineAt = Date.now() + 60000
  agentRuns.set(run.key, run)
  during = async (prompt) => {
    const { update, params } = RUNTIMES[provider](tool, input)

    await before(prompt)
    await Bun.sleep(50)
    prompt.onAgentUpdate?.(parseToolUpdate('call', update))
    await answerPermissionRequest({
      params: { sessionId: RUNTIME, ...params },
      targets: [{ sessionId: RUNTIME, onPermissionRequest: prompt.onPermissionRequest }],
      send: (result) => sent.push(result),
    })
  }
  await runClaudeCodePreviewChatTurn({
    run,
    sessionId,
    ...scope,
    actorUserId: scope.userId,
    origin: alarm ? 'trigger' : 'user',
    humanTurn: !alarm,
    signedIn: true,
    actionUndo: true,
    taskUndo,
    messages: [
      {
        id,
        role: 'user',
        metadata: alarm
          ? systemSender('scheduled-work:' + alarm, 'Scheduled work')
          : await createMessageMetadata(scope.userId, 'nuphos'),
        parts: [{ type: 'text', text: 'Quais Bots eu tenho?' }],
      },
    ],
    firstMessage: 'Quais Bots eu tenho?',
    locale: 'pt-BR',
    endpoint: { url, authKey: 'k', provider, backendUrl: 'https://backend.invalid' },
  } as PreviewChatTurnArgs)
  agentRuns.delete(run.key)
  const outcome = sent[0]?.outcome
  const selected = outcome?.outcome === 'selected' ? outcome.optionId : undefined

  expect(cards.size).toBe(selected || alarm ? 0 : 1)

  return selected
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a whole turn over own data', () => {
  const savedDb = config.mongoDb
  let channels: { mockRestore: () => void }

  beforeAll(async () => {
    channels = spyOn(runStore, 'knownRunChannels').mockResolvedValue([])
    if (config.mongoUri !== process.env.TEST_MONGODB_URI)
      throw new Error('Use an isolated test database')
    await closeDb()
    Object.assign(config, { mongoDb: `nuphos_test_turn_reads_${team.toHexString()}` })
    await connectDb()
    const now = new Date()

    await users().insertOne({
      _id: owner,
      email: `${owner.toHexString()}@exemplo.invalid`,
      createdAt: now,
    } as never)
    await teams().insertOne({
      _id: team,
      name: 'Equipe fictícia',
      ownerID: owner,
      createdAt: now,
      members: [{ userId: owner, role: 'MEMBER', joinedAt: now }],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      ...scope,
      title: 'Berga',
      avatar: 'base',
      generalAccess: 'none',
      claudeCodePreview: { runtimeUrl: url, openabSessionId: RUNTIME },
      createdAt: now,
      lastActiveAt: now,
    } as unknown as AgentConversation)
  })
  afterAll(async () => {
    channels.mockRestore()
    await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  for (const [text, delay, onClose] of [
    ['Me avisa quando subir o merge', 15, true],
    ['Confira em 20 minutos se o merge terminou', 20, false],
    [
      'Confira daqui a 20 minutos se a revisão da loja terminou e me conte o resultado.',
      20,
      undefined,
    ],
  ] as const)
    test('saves a private check before answering without a model or card: ' + text, async () => {
      const link = {
        id: 'linked',
        provider: 'github',
        url: 'https://github.com/demo/site/pull/42',
        number: 42,
        state: 'open',
      }

      await agentConversations().updateOne(
        { sessionId },
        { $set: { linkedResources: [link as never] } },
      )
      const id = randomUUID()
      const streamId = 'stream-' + id
      const run = createAgentRun(scope.userId, sessionId, streamId, {
        ...scope,
        sessionId,
        streamId,
        route: '/agent/chat',
        method: 'POST',
        requestId: id,
      })

      agentRuns.set(run.key, run)
      during = async () => {
        throw new Error('Unexpected model call')
      }
      cards.clear()
      try {
        await runClaudeCodePreviewChatTurn({
          run,
          sessionId,
          ...scope,
          actorUserId: scope.userId,
          origin: 'user',
          humanTurn: true,
          signedIn: true,
          actionUndo: true,
          messages: [
            {
              id,
              role: 'user',
              metadata: await createMessageMetadata(scope.userId, 'nuphos'),
              parts: [{ type: 'text', text }],
            },
          ],
          firstMessage: text,
          locale: 'pt-BR',
          endpoint: { url, authKey: 'k', provider: 'codex', backendUrl: 'https://backend.invalid' },
        } as PreviewChatTurnArgs)
        const saved = await loops().findOne({
          ...scope,
          sessionId,
          ...(onClose === undefined
            ? { reason: 'a revisão da loja terminou' }
            : { 'merge.id': 'linked', 'merge.onClose': onClose }),
        })

        expect(saved?.status).toBe('active')
        expect(saved?.reminderId).toBeDefined()
        expect(saved?.maxChecks).toBe(delay === 15 ? 8 : 1)
        expect(saved!.nextCheckAt!.getTime() - saved!.createdAt.getTime()).toBe(delay * 60_000)
        if (onClose === undefined) expect(saved?.merge).toBeUndefined()
        expect(cards.size).toBe(0)
      } finally {
        agentRuns.delete(run.key)
        await agentConversations().updateOne({ sessionId }, { $unset: { linkedResources: '' } })
      }
    })

  for (const [provider, once] of [
    ['codex', 'allow_once'],
    ['claude-code', 'allow-once'],
  ] as const) {
    test(`${provider}: the Bots and the Tower are read with no card, and a write is never allowed on its own`, async () => {
      expect(await answered(provider, 'berga_bots')).toBe(once)
      expect(await answered(provider, 'berga_tower', { status: 'working' })).toBe(once)
      expect(await answered(provider, 'berga_tower', { status: 'working', cursor: '' })).toBe(once)
      expect(
        await answered(provider, 'berga_tower', { status: 'working', cursor: 'invalid' }),
      ).toBeUndefined()
      expect(await answered(provider, 'berga_delegate', { steps: [] })).toBeUndefined()
      expect(await answered(provider, 'berga_stop', { requestId: 'r' })).toBeUndefined()
    })

    test(`${provider}: only the last alarm can finish its own check`, async () => {
      const loop = await scheduleLoop({
        ...scope,
        requestedBy: scope.userId,
        agentCaller: true,
        sessionId,
        request: { reason: randomUUID(), check: 'Check the review', maxChecks: 1 },
      })
      const loopId = loop._id.toHexString()
      const alarm = loop.reminderId!

      await reminders().updateOne(
        { _id: new ObjectId(alarm) },
        { $set: { status: 'delivered', dispatchedAt: new Date() } },
      )
      await advanceLoops()
      const settle = (input: object) =>
        answered(provider, 'loop_resolve', input, undefined, true, alarm)

      expect(await settle({ loopId })).toBe(once)
      expect(
        await answered(
          provider,
          'nuphos_tool',
          { tool: 'loop_resolve', arguments: { loopId } },
          undefined,
          true,
          alarm,
        ),
      ).toBe(once)
      expect(await settle({ loopId: new ObjectId().toHexString() })).toBeUndefined()
      expect(await settle({ loopId, outcome: 'cancelled' })).toBeUndefined()
    })
    test(`${provider}: a private follow-up schedules and lists its checks without another decision`, async () => {
      const check = {
        reason: 'PR 42',
        check: 'Check if PR 42 merged and report here.',
        inMinutes: 15,
      }

      for (const [tool, input] of [
        ['loop_schedule', check],
        ['loop_list', {}],
      ] as const) {
        expect(await answered(provider, tool, input)).toBe(once)
        expect(await answered(provider, 'nuphos_tool', { tool, arguments: input })).toBe(once)
      }
      for (const bad of [
        { ...check, maxChecks: 20 },
        { ...check, scheduledGate: {} },
        { ...check, teamId: 'other' },
        { ...check, inMinutes: 2 },
      ]) {
        expect(await answered(provider, 'loop_schedule', bad)).toBeUndefined()
      }
      expect(await answered(provider, 'loop_resolve', { loopId: 'other' })).toBeUndefined()
    })

    test(`${provider}: private reads need no card, directly and through the dispatcher`, async () => {
      for (const [tool, input] of [
        ['berga_tower', { status: 'working' }],
        ['personal_notes_find', { query: 'projeto' }],
        ['personal_people_find', { query: 'Ana' }],
        ['mexerica_docs', { doc: 'personal-areas' }],
      ] as const) {
        expect(await answered(provider, tool, input)).toBe(once)
        expect(await answered(provider, 'nuphos_tool', { tool, arguments: input })).toBe(once)
      }
    })

    test(`${provider}: a live page, a different owner or a write through the dispatcher still asks`, async () => {
      for (const [tool, input] of [
        ['mexerica_docs', { siteIndex: true }],
        ['mexerica_docs', { doc: 'list', sitePath: 'en/bots/berga' }],
        ['mexerica_docs', { doc: 'unlisted' }],
        ['personal_notes_find', { userId: 'other' }],
        ['personal_people_find', { teamId: 'other' }],
      ] as const) {
        expect(await answered(provider, tool, input)).toBeUndefined()
        expect(await answered(provider, 'nuphos_tool', { tool, arguments: input })).toBeUndefined()
      }
      expect(
        await answered(provider, 'nuphos_tool', {
          tool: 'personal_note_create',
          arguments: { body: 'x' },
        }),
      ).toBeUndefined()
    })

    test(`${provider}: My tasks are listed, added to and edited with no card, but not deleted or edited beside a running command`, async () => {
      const edit = { id: randomUUID(), title: 'Ligar para a Ana' }
      const running = (prompt: Prompt) =>
        prompt.onAgentUpdate?.(parseToolUpdate('command', COMMAND))

      expect(await answered(provider, 'personal_tasks_list')).toBe(once)
      expect(await answered(provider, 'personal_task_create', { title: 'Comprar pão' })).toBe(once)
      expect(await answered(provider, 'personal_task_update', edit)).toBe(once)
      expect(await answered(provider, 'personal_task_update', edit, running)).toBeUndefined()
      expect(await answered(provider, 'personal_task_delete', { id: edit.id })).toBeUndefined()
    })
  }

  test('with "Always ask first" on My tasks, or everything off, creating and editing ask on both', async () => {
    const edit = { id: randomUUID(), title: 'Ligar para a Ana' }

    for (const [on, back] of [
      [
        { kind: 'task', ask: true },
        { kind: 'task', ask: false },
      ],
      [{ off: true }, { off: false }],
    ] as const) {
      await saveAloneSettings(scope, on)
      for (const provider of ['codex', 'claude-code'] as const) {
        expect(await answered(provider, 'personal_task_update', edit)).toBeUndefined()
        expect(await answered(provider, 'personal_task_create', { title: 'Pão' })).toBeUndefined()
      }
      expect(await answered('claude-code', 'personal_tasks_list')).toBe('allow-once')
      await saveAloneSettings(scope, back)
    }
    expect(await answered('claude-code', 'personal_task_update', edit)).toBe('allow-once')
  }, 30_000)

  test('My tasks in sync with Todoist, paused or not: creating and editing ask on both, even with Full Access', async () => {
    const writes = [
      ['personal_task_create', { title: 'Pão' }],
      ['personal_task_update', { id: randomUUID(), title: 'Ligar para a Ana' }],
    ] as const
    const both = [
      ['codex', 'allow_once'],
      ['claude-code', 'allow-once'],
    ] as const

    for (const bypass of [false, true]) {
      await setSessionBypass(sessionId, scope.userId, bypass)
      for (const state of ['active', 'paused'] as const) {
        await todoistSyncs().insertOne({ ...scope, state } as never)
        for (const [provider, once] of both) {
          for (const [tool, input] of writes) {
            expect(await answered(provider, tool, input)).toBeUndefined()
            const viaDispatcher = { tool, arguments: input }

            expect(await answered(provider, 'nuphos_tool', viaDispatcher)).toBeUndefined()
          }
          expect(await answered(provider, 'personal_tasks_list')).toBe(once)
        }
        await todoistSyncs().deleteMany(scope)
      }
      await todoistSyncs().insertOne({ ...scope, userId: 'mate', state: 'active' } as never)
      for (const [provider, once] of both)
        for (const [tool, input] of writes) expect(await answered(provider, tool, input)).toBe(once)
      await todoistSyncs().deleteMany({})
    }
    await setSessionBypass(sessionId, scope.userId, false)
  }, 60_000)

  test('codex: with Full Access and "Always ask first", a list asked about beside an open edit asks too', async () => {
    const list = (tool?: string) =>
      answered('codex', 'personal_tasks_list', {}, (prompt) => {
        if (!tool) return
        const { update } = RUNTIMES.codex(tool, { id: randomUUID(), title: 'Ligar para a Ana' })

        prompt.onAgentUpdate?.(parseToolUpdate('beside', update))
      })

    await setSessionBypass(sessionId, scope.userId, true)
    expect(await list('personal_task_update')).toBe('allow_once')
    await saveAloneSettings(scope, { kind: 'task', ask: true })
    expect(await list('personal_task_update')).toBeUndefined()
    expect(await list('personal_task_create')).toBeUndefined()
    expect(await list('berga_bots')).toBe('allow_once')
    expect(await list()).toBe('allow_once')
    await saveAloneSettings(scope, { kind: 'task', ask: false })
    await setSessionBypass(sessionId, scope.userId, false)
  }, 30_000)

  test('an app that cannot undo an edit in My tasks still shows its card, and adds with none', async () => {
    const edit = { id: randomUUID(), title: 'Ligar para a Ana' }
    const older = (tool: string, input: object) =>
      answered('claude-code', tool, input, undefined, false)

    expect(await older('personal_task_update', edit)).toBeUndefined()
    expect(await older('personal_task_create', { title: 'Pão' })).toBe('allow-once')
  })

  test('after a page a memory asks, and after a suspicious result so does a new note', async () => {
    const page = (prompt: Prompt) =>
      prompt.onAgentUpdate?.(
        parseToolUpdate('page', {
          sessionUpdate: 'tool_call',
          status: 'pending',
          title: 'WebFetch',
          _meta: { claudeCode: { toolName: 'WebFetch' } },
        }),
      )
    const memory = ['save_memory', { scope: 'personal', text: 'Gosta de café' }] as const
    const note = ['personal_note_create', { body: 'Ideia' }] as const
    const suspicious = () => markSuspectTurn(sessionId)

    expect(await answered('claude-code', ...memory)).toBe('allow-once')
    expect(await answered('claude-code', ...memory, page)).toBeUndefined()
    expect(await answered('claude-code', ...note, page)).toBe('allow-once')
    expect(await answered('claude-code', ...note, suspicious)).toBeUndefined()
    expect(await answered('claude-code', 'berga_bots', {}, suspicious)).toBe('allow-once')
  })
})
