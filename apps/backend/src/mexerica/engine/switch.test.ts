import { expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { moveConversationRuntime } from '@/lib/claude-code-preview/conversation-runtime-move'
import { resolveConversationRuntimeId } from '@/lib/claude-code-preview/runtime-routing'

import { assertBotPlacement, chooseEngine } from './choice'
import { pendingWork, whileIdle } from './idle'
import { ENGINE } from './report'
import { switchEngine } from './switch'
import { useEnabledEngine } from './test-enabled'
import {
  owner,
  teamId,
  deviceId,
  installation,
  external,
  embedded,
  sourcePick,
  bot,
  request,
} from './test-installations'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

useEnabledEngine()

test('only the selected Bot switches, retaining its transcript and return configuration after new writes', async () => {
  const first = bot('first')

  first.visualOnlyAvatar = true
  first.instructions = 'Organize the releases.'
  const second = bot('second')
  const other = structuredClone(second)
  const ended: string[] = []
  const store: NonNullable<Parameters<typeof switchEngine>[1]> = {
    read: async ({ sessionId }) => (sessionId === first.sessionId ? first : second),
    catalog: async () => [external, embedded],
    idle: async (_, action) => action(),
    close: (_, sessionId) => ended.push(sessionId),
    write: async (filter, update) => {
      expect(filter).toMatchObject({
        userId: owner,
        teamId,
        sessionId: first.sessionId,
        runtimeId: first.runtimeId,
      })
      expect(update.$unset).toMatchObject({ claudeCodePreview: '', claudeCodePreviewContext: '' })
      expect(update.$set).not.toHaveProperty('messageCount')
      for (const field of ['visualOnlyAvatar', 'instructions']) {
        expect(update.$set).not.toHaveProperty(field)
        expect(update.$unset).not.toHaveProperty(field)
      }
      Object.assign(first, update.$set)
      delete first.claudeCodePreview

      return { matchedCount: 1 }
    },
  }

  expect(await switchEngine(request, store)).toEqual({
    runtimeId: embedded.id,
    runtimeLabel: embedded.label,
    agentRuntime: ENGINE,
  })
  expect(first.mexericaPreviousEngine).toEqual({ runtimeId: external.id, config: sourcePick })
  expect(first.initialSessionConfig).toEqual({ model: 'sample' })
  expect(first.claudeCodePreview).toBeUndefined()
  expect(resolveConversationRuntimeId(first, external.id)).toBe(embedded.id)
  await expect(switchEngine(request, store)).rejects.toThrow()
  first.messageCount++
  first.claudeCodePreview = {
    openabSessionId: 'fresh',
    runtimeUrl: 'new-session',
    runtimeDefaults: { model: 'sample' },
  }
  await switchEngine({ ...request, fromRuntimeId: embedded.id, runtimeId: external.id }, store)
  expect(first).toMatchObject({
    runtimeId: external.id,
    initialSessionConfig: sourcePick,
    messageCount: 4,
  })
  expect(first.claudeCodePreview).toBeUndefined()
  expect(second).toEqual(other)
  expect(ended).toEqual(['first', 'first'])
})

test('old clients, a fallback and a generic tool cannot turn an engine into an external runtime', async () => {
  const conversation = bot('first')

  await expect(moveConversationRuntime(conversation, embedded.id, owner)).rejects.toThrow(
    'Bot settings',
  )
  const bound = { ...conversation, runtimeId: embedded.id, agentRuntime: embedded.provider }

  await expect(moveConversationRuntime(bound, external.id, owner)).rejects.toThrow('Bot settings')
  expect(() => assertBotPlacement('pi', embedded.id, 'new_bot')).toThrow()
  expect(() => assertBotPlacement(ENGINE, external.id, 'new_bot')).toThrow()
  expect(() => assertBotPlacement(ENGINE, embedded.id, 'create_bot')).toThrow()
  expect(() => assertBotPlacement(ENGINE, embedded.id, 'new_bot')).not.toThrow()
})

test('a Bot can switch explicitly between live direct profiles on its own computer', async () => {
  const first = installation(ENGINE)
  const second = installation(ENGINE)
  const instanceId = 'engine-970fb692-ca8e-4755-a924-22f67b477acc'
  const from = {
    ...first,
    local: {
      ...first.local,
      engine: { origin: 'embedded' as const, version: '1', kind: 'card' as const, model: 'first' },
    },
  }
  const to = {
    ...second,
    id: localRuntimeId({ userId: owner, deviceId, provider: ENGINE, instanceId }),
    local: { ...second.local, instanceId, engine: { ...from.local.engine, model: 'second' } },
  }
  const active: AgentConversation = { ...bot('first'), runtimeId: from.id, agentRuntime: ENGINE }

  expect(chooseEngine(active, from, to)).toEqual({
    selection: { runtimeId: to.id, runtimeLabel: to.label, agentRuntime: ENGINE },
    config: { model: 'second' },
  })
  expect(() => chooseEngine(active, from, from)).toThrow()
  for (const change of [
    { online: false },
    { signedIn: false },
    { ownerUserId: 'other' },
    { deviceId: 'other' },
    { engine: { ...to.local.engine, kind: 'managed' as const } },
    { engine: { ...to.local.engine, vps: true as const } },
    { engine: { ...to.local.engine, sourceInstanceId: 'legacy' } },
  ]) {
    expect(() => chooseEngine(active, from, { ...to, local: { ...to.local, ...change } })).toThrow()
  }
  const catalog = async () => [from, to]
  const write = async (_filter: unknown, update: { $set?: Record<string, unknown> }) => {
    expect(update.$set?.runtimeId).toBe(to.id)
    expect(update.$set?.initialSessionConfig).toEqual({ model: 'second' })

    return { matchedCount: 1 }
  }

  await expect(
    switchEngine(
      { ...request, fromRuntimeId: from.id, runtimeId: to.id },
      {
        read: async () => active,
        catalog,
        write,
        idle: async (_, move) => move(),
        close: () => {},
      },
    ),
  ).resolves.toMatchObject({ runtimeId: to.id })
})

test('login, ownership, device, model and card must still match when switching', () => {
  const current = bot('first')

  for (const change of [
    { online: false },
    { signedIn: false },
    { ownerUserId: 'other' },
    { deviceId: 'other' },
    { engine: { ...embedded.local.engine!, model: 'wrong' } },
    { engine: { ...embedded.local.engine!, sourceInstanceId: undefined } },
  ])
    expect(() =>
      chooseEngine(current, external, { ...embedded, local: { ...embedded.local, ...change } }),
    ).toThrow()
  current.claudeCodePreview!.runtimeDefaults = { model: 'other/free' }
  expect(() => chooseEngine(current, external, embedded)).toThrow()
  const managed = installation(ENGINE)

  managed.local.engine!.kind = 'managed'
  current.claudeCodePreview!.runtimeDefaults = { model: 'mexerica-ai/sample' }
  expect(chooseEngine(current, external, managed).config).toEqual({ model: 'sample' })
})

test('the default OpenCode account only moves an explicitly selected managed model and returns to it', () => {
  const ordinary = installation('opencode')

  delete ordinary.local.instanceId
  ordinary.id = localRuntimeId({ userId: owner, deviceId, provider: 'opencode' })
  const managed = installation(ENGINE)

  managed.local.engine!.sourceInstanceId = 'default'
  const first = bot('first')

  first.runtimeId = ordinary.id
  expect(() => chooseEngine(first, ordinary, managed)).toThrow()
  managed.local.engine!.kind = 'managed'
  for (const model of [undefined, 'sample', 'mexerica-ai/other', 'opencode/free']) {
    first.claudeCodePreview!.runtimeDefaults = { model }
    expect(() => chooseEngine(first, ordinary, managed)).toThrow()
  }
  first.claudeCodePreview!.runtimeDefaults = { model: 'mexerica-ai/sample' }
  const move = chooseEngine(first, ordinary, managed)
  const updated = {
    ...first,
    ...move.selection,
    mexericaPreviousEngine: move.previous,
    claudeCodePreview: undefined,
    initialSessionConfig: move.config,
  }

  expect(chooseEngine(updated, managed, ordinary)).toMatchObject({
    selection: { runtimeId: ordinary.id, agentRuntime: 'opencode' },
    config: { model: 'mexerica-ai/sample' },
  })
})

test('a stale write cannot end the old session or change a different owner or team', async () => {
  const first = bot('first')
  let closed = false
  const store: NonNullable<Parameters<typeof switchEngine>[1]> = {
    read: async () => first,
    catalog: async () => [external, embedded],
    idle: async (_, action) => action(),
    write: async () => ({ matchedCount: 0 }),
    close: () => {
      closed = true
    },
  }

  await expect(switchEngine(request, store)).rejects.toThrow('idle')
  await expect(switchEngine({ ...request, userId: 'other' }, store)).rejects.toThrow(
    'Bot not found',
  )
  await expect(switchEngine({ ...request, teamId: 'other' }, store)).rejects.toThrow(
    'Bot not found',
  )
  first.workspace = { kind: 'folder', path: 'sample', runtimeId: external.id }
  await expect(switchEngine(request, store)).rejects.toThrow('not available')
  expect(closed).toBe(false)
})

test('work, approval and scheduled or pending turns prevent the switch and release every claim', async () => {
  const parent = bot('first')
  const child = bot('work')

  expect(
    pendingWork({ ...parent, claudeCodePreviewContext: { activeScheduledTriggerId: 'scheduled' } }),
  ).toBe(true)
  expect(
    pendingWork({
      ...parent,
      inputRequests: [{ status: 'open' }] as AgentConversation['inputRequests'],
    }),
  ).toBe(true)
  for (const reason of ['run', 'approval', 'queue', 'held', 'task', 'none']) {
    let changed = false
    const held = new Set<string>()
    const action = whileIdle(
      parent,
      async () => {
        changed = true
      },
      {
        tasks: async () => [child],
        claim: async (_, id) => {
          if (reason === 'held' && id === 'work') return null
          held.add(id)

          return () => {
            held.delete(id)
          }
        },
        running: async (_, id) =>
          (reason === 'run' && id === 'first') || (reason === 'task' && id === 'work'),
        queued: async () => reason === 'queue',
        approvals: async () => (reason === 'approval' ? [{} as PreviewWait] : []),
      },
    )

    if (reason === 'none') await action
    else await expect(action).rejects.toThrow('idle')
    expect(changed).toBe(reason === 'none')
    expect(held.size).toBe(0)
  }
})
