// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { drainPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { requeueTurnQueue, waitingOutRefusal } from '@/lib/agent/session-released'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useConversationRuntimeMove } from '@/lib/test/doubles/conversation-runtime-move'
import { useDb } from '@/lib/test/doubles/db'
import { useModels } from '@/lib/test/doubles/models'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { continuationOf } from '@/mexerica/limit-continuation/note'
import { cloudDeviceId, cloudWorkRuntime } from '@/mexerica/cloud-work/device'

import type { moveConversationRuntime } from './conversation-runtime-move'
import type { RuntimeInstance } from './runtime-instances'
import type { RuntimeQuota } from './runtime-quota'
import type { AgentConversation } from '@/lib/agent/db'
import type { FallbackSettings } from '@/mexerica/ai-fallback/store'

type MoveOptions = NonNullable<Parameters<typeof moveConversationRuntime>[3]>

const TEAM_ID = '69e989027ab63e8d6a0ffcb6'
const HOUR = 60 * 60_000

let list: string[]
let fallbackSource: string
let conversation: AgentConversation
let usedPercent: Record<string, number>
let offline: boolean
let offlineCode: string
let refusals: Record<string, string>
let moves: ({ to: string } & MoveOptions)[]
let updates: Record<string, unknown>[]
let instances: RuntimeInstance[]
let listedFor: (string | undefined)[]
let continued: { actor?: string; sender?: string; source: string }[]
let equivalent: FallbackSettings | null

const instance = (id: string, extra: Partial<RuntimeInstance> = {}): RuntimeInstance => ({
  id,
  provider: 'claude-code',
  label: `Agent ${id}`,
  status: 'active',
  kind: 'development',
  createdAt: '',
  ...extra,
})
const computer = (id: string, extra: Partial<NonNullable<RuntimeInstance['local']>> = {}) =>
  instance(id, {
    kind: 'local',
    local: { ...({} as NonNullable<RuntimeInstance['local']>), ...extra },
  })
const quota = (runtimeId: string, used: number, resetsAt: string | null = null): RuntimeQuota => ({
  runtimeId,
  provider: 'claude-code',
  fetchedAt: '',
  available: true,
  windows: [{ id: 'five_hour', label: '5-hour', usedPercent: used, resetsAt }],
})

// Each listed agent is the fallback of the one before it, starting from the conversation's.
useModels({
  teamRuntimeFallbacks: () => ({
    find: () => ({
      toArray: async () =>
        list.map((fallbackRuntimeId, index) => ({
          runtimeId: index ? list[index - 1] : fallbackSource,
          fallbackRuntimeId,
        })),
    }),
  }),
})
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useAgentDb({
  getConversationBySessionId: async () => conversation,
  agentMessages: () => ({ findOne: async () => null, find: () => ({ toArray: async () => [] }) }),
  agentConversations: () => ({
    updateOne: async (_filter: unknown, update: Record<string, unknown>) => {
      updates.push(update)
    },
  }),
})
useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: ({ _id }: { _id: string }) =>
        Promise.resolve(
          name === 'mexerica_ai_fallback_settings' && _id === TEAM_ID ? equivalent : null,
        ),
    }),
  }),
})
useRuntimeCatalog({
  listRuntimeInstances: async (_teamId: string, userId?: string) => {
    listedFor.push(userId)

    return instances
  },
  listRuntimeQuotas: async (instances: RuntimeInstance[]) =>
    instances.map((entry) => quota(entry.id, usedPercent[entry.id] ?? 0)),
})
useConversationChatRoute({
  resolveConversationChatRuntime: async () => {
    if (offline) throw new AppError(503, offlineCode, 'Offline')

    return {}
  },
})
useConversationRuntimeMove({
  moveConversationRuntime: async (
    _conversation: AgentConversation,
    to: string,
    _userId: string,
    options: MoveOptions = {},
  ) => {
    if (refusals[to]) throw new AppError(409, refusals[to], `${to} refused`)
    moves.push({ to, ...options })
    conversation = { ...conversation, runtimeId: to }

    return {}
  },
})

const { fallBackAfterFailure, fallBackBeforeTurn, lowOnUsage, runtimeFailed } =
  await import('./runtime-fallback')
const { OpenAbRpcError } = await import('./openab-acp-errors')
const { markTurnActed } = await import('./runtime-refusal')
const installDeviceStore = useAgentDeviceStore({})

beforeEach(() => {
  list = ['b', 'c']
  fallbackSource = 'a'
  usedPercent = {}
  offline = false
  offlineCode = 'runtime_offline'
  instances = ['a', 'b', 'c'].map((id) => instance(id))
  refusals = {}
  listedFor = []
  moves = []
  updates = []
  continued = []
  equivalent = null
  installTurnRunner({
    claimAgentRunOrEnqueue: async ({ message }) => {
      continued.push({
        actor: message.actorUserId,
        sender: message.metadata?.sender.id,
        source: message.source,
      })

      return { mode: 'queued' }
    },
  })
  conversation = {
    sessionId: 'session',
    userId: 'owner',
    teamId: TEAM_ID,
    runtimeId: 'a',
  } as AgentConversation
})

test('an offline Mexerica Cloud work stays on its explicitly selected computer', async () => {
  const cloud = cloudWorkRuntime({
    teamId: TEAM_ID,
    userId: conversation.userId,
    workId: conversation.sessionId,
  })

  fallbackSource = cloud
  conversation = { ...conversation, runtimeId: cloud, agentRuntime: 'pi' }
  offline = true
  expect(await fallBackBeforeTurn(conversation, conversation.userId)).toBe(conversation)
  expect(moves).toEqual([])
  expect(listedFor).toEqual([])
})

test('a fallback cannot use a computer reserved for another Mexerica Cloud work', async () => {
  const owner = { teamId: TEAM_ID, userId: conversation.userId, workId: 'cloud-work' }
  const cloud = cloudWorkRuntime(owner)
  const deviceId = cloudDeviceId(owner)
  const createdAt = new Date()

  installDeviceStore({
    getAgentDevice: () =>
      Promise.resolve({
        deviceId,
        userId: owner.userId,
        label: 'Mexerica Cloud',
        platform: 'linux',
        allowLocalExec: true,
        createdAt,
        updatedAt: createdAt,
        cloudWork: { workId: owner.workId, teamId: TEAM_ID },
      }),
  })
  list = [cloud, 'c']
  instances = [instance('a'), computer(cloud), instance('c')]
  offline = true
  expect((await fallBackBeforeTurn(conversation, conversation.userId))?.runtimeId).toBe('c')
  expect(moves.map(({ to }) => to)).toEqual(['c'])
})

afterEach(resetTurnRunner)

const sessionLimit = () =>
  new OpenAbRpcError(
    '**Internal Error** (code: -32603)\nInternal error: You’ve hit your session limit · resets 8am (UTC)',
    -32603,
  )

const stops = () =>
  updates.flatMap((update) => {
    const push = update.$push as { timelineEvents?: { $each: unknown[] } } | undefined

    return push?.timelineEvents?.$each ?? []
  })

test('a window under 10% counts as low unless it resets within 30 minutes', () => {
  const now = Date.parse('2026-10-29T00:00:00Z')

  expect(lowOnUsage(quota('a', 95, '2026-10-29T03:00:00Z'), now)).toBe(true)
  expect(lowOnUsage(quota('a', 95, '2026-10-29T00:10:00Z'), now)).toBe(false)
  expect(lowOnUsage(quota('a', 85), now)).toBe(false)
  expect(lowOnUsage({ ...quota('a', 100), available: false }, now)).toBe(false)
})

test('a weekly or monthly window is low only under 5%, whatever the short one has left', () => {
  const windows = (...list: [label: string, usedPercent: number][]) => ({
    ...quota('a', 0),
    windows: list.map(([label, usedPercent]) => ({
      id: label,
      label,
      usedPercent,
      resetsAt: null,
    })),
  })

  for (const label of ['Weekly', 'Weekly · Opus', 'Monthly', 'Billing cycle']) {
    expect(lowOnUsage(windows([label, 93]))).toBe(false)
    expect(lowOnUsage(windows([label, 96]))).toBe(true)
  }
  expect(lowOnUsage(windows(['5-hour', 93], ['Weekly', 40]))).toBe(true)
  expect(lowOnUsage(windows(['5-hour', 40], ['Weekly', 93]))).toBe(false)
})

test('without a fallback list nothing is checked or moved', async () => {
  list = []
  offline = true

  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  expect(moves).toEqual([])
})

test('a routed BERGA Task never changes machines via the team fallback list', async () => {
  conversation.delegation = {
    requestId: 'berga:0123456789abcdef:0123456789abcdef01234567:0',
    promptHash: 'hash',
  }
  offline = true
  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')
  expect(moves).toEqual([])
  expect(continued).toEqual([])
})

test('a healthy agent with usage left keeps the conversation', async () => {
  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  expect(moves).toEqual([])
})

test('an agent low on usage moves to the first listed agent that is not', async () => {
  usedPercent = { a: 95, b: 99 }

  const moved = await fallBackBeforeTurn(conversation, 'owner', true)

  expect(moved?.runtimeId).toBe('c')
  expect(moves).toEqual([{ to: 'c', reason: 'quota', claimed: true }])
  expect(stops()).toEqual([])
})

test('an unreachable agent moves, passing over agents the move refuses', async () => {
  offline = true
  refusals = { b: 'runtime_offline' }

  expect((await fallBackBeforeTurn(conversation, 'owner'))?.runtimeId).toBe('c')
  expect(moves).toEqual([{ to: 'c', reason: 'offline', claimed: false }])
})

test('a busy conversation stays put without a stop notice', async () => {
  offline = true
  refusals = { b: 'conversation_busy' }

  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  expect(moves).toEqual([])
  expect(stops()).toEqual([])
})

test('a failed turn records its agent and moves on down the list', async () => {
  await fallBackAfterFailure(
    'session',
    new AppError(503, 'claude_code_runtime_unavailable', ''),
    'owner',
  )

  expect(moves).toEqual([{ to: 'b', reason: 'failure', claimed: true }])
  expect(updates[0]).toMatchObject({ $set: { runtimeFallback: { failed: ['a'] } } })
})

test('the owner’s failed turn goes on by itself on the agent it moved to', async () => {
  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')

  await Bun.sleep(10)
  expect(moves.map((move) => move.to)).toEqual(['b'])
  expect(continued).toEqual([{ actor: 'owner', sender: 'nuphos', source: 'agent.resource' }])
})

test('a failed turn that had acted moves, and waits to be asked to go on', async () => {
  const error = new AppError(503, 'runtime_offline', '')

  markTurnActed(error)
  await fallBackAfterFailure('session', error, 'owner')

  await Bun.sleep(10)
  expect(moves.map((move) => move.to)).toEqual(['b'])
  expect(continued).toEqual([])
})

test('a cut turn that waits for the limit goes on with the new agent, and only once', async () => {
  const cut = { id: 'm1', renderedText: 'send both', source: 'app', receivedAt: '2026-12-31' }
  const note = continuationOf(cut, 'The usage limit renewed.', 'send_email x1')

  await requeueTurnQueue('owner', 'session', [], note, {
    usage: { until: new Date(Date.now() + HOUR).toISOString() },
  })
  await fallBackAfterFailure('session', sessionLimit(), 'owner')

  await Bun.sleep(10)
  const waiting = await listPendingUserMessages('owner', 'session')

  await drainPendingUserMessages('owner', 'session')
  expect(continued).toEqual([])
  expect(waiting).toHaveLength(1)
  expect(waiting[0]!.usageHold).toBeUndefined()
  expect(waitingOutRefusal(waiting[0], false)).toBe(false)
  expect(waiting[0]!.renderedText).toStartWith('The Agent moved to another AI')
  expect(waiting[0]!.renderedText).toContain('so it moved to you')
  expect(waiting[0]!.renderedText).toContain('Steps already run: send_email x1')
})

test('a cut turn keeps waiting for the limit when no agent could take it', async () => {
  const cut = { id: 'm2', renderedText: 'send both', source: 'app', receivedAt: '2026-12-31' }
  const until = new Date(Date.now() + HOUR).toISOString()

  list = []
  await requeueTurnQueue('owner', 'session', [], continuationOf(cut, 'Renewed.', ''), {
    usage: { until },
  })
  await fallBackAfterFailure('session', sessionLimit(), 'owner')

  const waiting = await drainPendingUserMessages('owner', 'session')

  expect(waiting[0]!.usageHold).toEqual({ until })
})

test('a teammate’s failed turn moves but waits for them to send again', async () => {
  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'teammate')

  await Bun.sleep(10)
  expect(moves.map((move) => move.to)).toEqual(['b'])
  expect(continued).toEqual([])
})

test('nothing goes on when no agent could take the conversation', async () => {
  list = []

  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')

  await Bun.sleep(10)
  expect(continued).toEqual([])
})

test('agents that failed within the hour are skipped, and the stop says why', async () => {
  conversation = { ...conversation, runtimeFallback: { failed: ['b'], at: new Date() } }
  usedPercent = { c: 99 }

  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')

  expect(moves).toEqual([])
  expect(stops()).toMatchObject([
    {
      kind: 'runtime_fallback_stopped',
      skipped: [
        { label: 'Agent b', reason: 'failed recently' },
        { label: 'Agent c', reason: 'low on usage' },
      ],
    },
  ])
})

test('a failure older than an hour no longer blocks that agent', async () => {
  conversation = {
    ...conversation,
    runtimeFallback: { failed: ['b'], at: new Date(Date.now() - 2 * HOUR) },
  }

  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')

  expect(moves.map((move) => move.to)).toEqual(['b'])
})

test('a failure that is not the agent’s does not move the conversation', async () => {
  await fallBackAfterFailure('session', new Error('The model refused'), 'owner')

  expect(moves).toEqual([])
  expect(updates).toEqual([])
})

test('a model its endpoint does not serve moves the conversation on down the list', async () => {
  await fallBackAfterFailure(
    'session',
    new Error('Error code: 404 - model_not_found: The model `gpt-9` does not exist'),
    'owner',
  )

  expect(moves).toEqual([{ to: 'b', reason: 'failure', claimed: true }])
})

test('a teammate’s turn falls back to a Box or team agent they may use, never a computer', async () => {
  usedPercent = { a: 95 }
  instances = [
    instance('a', { kind: 'development' }),
    computer('b'),
    computer('c', { shared: { level: 'full' } }),
    computer('d', { box: { provider: 'instabox' } as never }),
  ]
  list = ['b', 'c', 'd']

  expect((await fallBackBeforeTurn(conversation, 'teammate'))?.runtimeId).toBe('d')
  expect(moves.map((move) => move.to)).toEqual(['d'])
  // The agents the teammate may use, not the owner's.
  expect(listedFor).toContain('teammate')
})

test('a teammate’s turn falls back to a team runtime when theirs is out of usage', async () => {
  usedPercent = { a: 95 }
  instances = [instance('a', { kind: 'development' }), instance('b', { kind: 'development' })]
  list = ['b']

  expect((await fallBackBeforeTurn(conversation, 'teammate'))?.runtimeId).toBe('b')
})

test('the owner falls back to their own computer, but not to a teammate’s shared one', async () => {
  offline = true
  instances = [instance('a'), computer('b', { shared: { level: 'full' } }), computer('c')]

  expect((await fallBackBeforeTurn(conversation, 'owner'))?.runtimeId).toBe('c')
})

test('an asleep Box is woken by the turn rather than left behind', async () => {
  offline = true
  instances = [computer('a', { box: { provider: 'instabox' } as never }), instance('b')]

  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')
  expect(moves).toEqual([])
})

test('an agent that is still starting is waited for, not moved away from', async () => {
  offline = true
  offlineCode = 'claude_code_runtime_starting'

  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  expect(moves).toEqual([])
})

test('two agents that are each other’s fallback hand the conversation back and forth', async () => {
  offline = true
  list = ['b', 'a']

  const moved = await fallBackBeforeTurn(conversation, 'owner')

  expect(moved?.runtimeId).toBe('b')
  expect((await fallBackBeforeTurn(moved, 'owner'))?.runtimeId).toBe('a')
  expect(moves.map((move) => move.to)).toEqual(['b', 'a'])
})

test('a Codex usage limit counts as the agent failing, so the turn can fall back', () => {
  expect(
    runtimeFailed(
      new OpenAbRpcError(
        '**Internal Error** (code: -32603)\nInternal error\n> You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at 5:12 PM.',
        -32603,
        { code: -32603, message: 'Internal error' },
      ),
    ),
  ).toBe(true)
})

test('leaving a grouped model skips unrelated choices and preserves chain order', async () => {
  list = ['b', 'c', 'd', 'e']
  instances = ['a', ...list].map((id) => instance(id))
  conversation.initialSessionConfig = { model: 'primary' }
  usedPercent = { a: 95 }
  equivalent = {
    enabled: true,
    models: [
      { runtimeId: 'a', model: 'primary' },
      { runtimeId: 'e', model: 'last' },
      { runtimeId: 'd', model: 'backup' },
      { runtimeId: 'c', model: 'removed-model' },
    ],
  }
  refusals = { c: 'model_not_offered' }

  expect((await fallBackBeforeTurn(conversation, 'owner')).runtimeId).toBe('d')
  expect(moves).toEqual([
    {
      to: 'd',
      reason: 'quota',
      claimed: false,
      equivalentModel: { from: 'primary', to: 'backup' },
    },
  ])
})

test('a failed grouped model does not fall out of the group or onto a shared computer', async () => {
  instances = [instance('a'), instance('b'), computer('c', { shared: { level: 'full' } })]
  conversation.initialSessionConfig = { model: 'primary' }
  equivalent = {
    enabled: true,
    models: [
      { runtimeId: 'a', model: 'primary' },
      { runtimeId: 'c', model: 'backup' },
    ],
  }

  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')

  expect(moves).toEqual([])
  expect(continued).toEqual([])
})

test.each([
  null,
  {
    enabled: false,
    models: [
      { runtimeId: 'a', model: 'primary' },
      { runtimeId: 'c', model: 'backup' },
    ],
  },
  {
    enabled: true,
    models: [
      { runtimeId: 'a', model: 'another-model' },
      { runtimeId: 'c', model: 'backup' },
    ],
  },
])('no matching enabled group keeps the legacy automatic choice (%o)', async (settings) => {
  equivalent = settings === null ? null : { ...settings, models: [...settings.models] }
  conversation.initialSessionConfig = { model: 'primary' }
  usedPercent = { a: 95 }

  expect((await fallBackBeforeTurn(conversation, 'owner')).runtimeId).toBe('b')
  expect(moves).toEqual([{ to: 'b', reason: 'quota', claimed: false }])
})

test('Claude Code on a model its endpoint does not serve counts as the agent failing', () => {
  const message =
    "Internal error: There's an issue with the selected model (claude-e2e-retired). It may not exist or you may not have access to it."

  expect(
    runtimeFailed(
      new OpenAbRpcError(
        `**Internal Error** (code: -32603)\n${message}\n> {"errorKind":"model_not_found"}`,
        -32603,
        { code: -32603, message },
      ),
    ),
  ).toBe(true)
})

test('an Agent that came from the embedded engine never changes connection by itself on Pi', async () => {
  conversation.agentRuntime = 'pi'
  conversation.mexericaPiMove = { runtimeId: 'engine' }
  offline = true
  usedPercent = { a: 99 }
  expect(await fallBackBeforeTurn(conversation, 'owner')).toBe(conversation)
  await fallBackAfterFailure('session', new AppError(503, 'runtime_offline', ''), 'owner')
  expect(moves).toEqual([])
  expect(continued).toEqual([])

  delete conversation.mexericaPiMove
  expect((await fallBackBeforeTurn(conversation, 'owner'))?.runtimeId).toBe('b')
})
