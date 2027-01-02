// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'

import { HandoffContentionError } from '@/mexerica/handoff-admission'
import { StaleHandoffAbortError } from '@/mexerica/handoff-turn-fence'

import { attachOpenAbSession } from './openab-session-attach'
import { localRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'

import type { OpenAbSessionRuntime } from './openab-acp-session'
import type { RuntimeDefaults } from './openab-acp-session'
import type { TeamPreviewClient } from './team-openab-runtime'
import type { ConversationPreviewAttachment } from '@/lib/agent/db/shared'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'

let attachment: ConversationPreviewAttachment | null = null
let defaults: RuntimeDefaults = {}
let topic: string | undefined
let readsFail = false
let workLost: string | null = null
const calls: { method: string; runtime?: OpenAbSessionRuntime }[] = []

useAgentDb({
  restartOnSavedPick: async () => ({ model: 'picked', effort: 'high' }),
  markConversationWorkLost: async (_id, _team, reason) => {
    workLost = reason
  },
  getConversationPreviewAttachment: () =>
    readsFail ? Promise.reject(new Error('Database unavailable')) : Promise.resolve(attachment),
  setConversationPreviewAttachment: (_id, _team, value) => {
    attachment = value

    return Promise.resolve()
  },
})
useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: () =>
        Promise.resolve(
          name === 'agent_conversations'
            ? {
                initialSessionConfig: defaults,
                ...(topic ? { botTopicModel: { modelId: topic } } : {}),
              }
            : null,
        ),
    }),
  }),
})

const noop = () => {}

function client(overrides: Partial<TeamPreviewClient> = {}): TeamPreviewClient {
  return {
    initialize: () => Promise.resolve({}),
    getSessionExecutionState: () => Promise.resolve({ state: 'dormant' }),
    reclaimPrompt: () => Promise.resolve(false),
    detachSession: async () => ({}),
    closeSession: async () => ({}),
    sessionRequests: async () => ({}),
    getRuntimeExecutionState: async () => ({ sessions: [] }),
    runtimeLogin: async () => ({ exitCode: 0 }),
    cancelRuntimeLogin: async () => ({ cancelled: false }),
    runtimeLoginInput: async () => ({ delivered: true }),
    onRuntimeLoginFrame: () => noop,
    createSession: (_cwd, _mcp, _prompt, runtime) => {
      calls.push({ method: 'create', runtime })

      return Promise.resolve({ sessionId: 'new-session' })
    },
    loadSession: (_id, _cwd, _mcp, _prompt, runtime) => {
      calls.push({ method: 'resume', runtime })

      return Promise.resolve({ alive: true })
    },
    getSessionConfigOptions: async () => ({ configOptions: [] }),
    setSessionConfigOption: async () => ({ configOptions: [] }),
    prompt: () => Promise.resolve({}),
    cancel: noop,
    close: noop,
    onClosed: () => noop,
    onRetired: () => noop,
    onSessionUpdate: () => noop,
    onSessionPermission: () => noop,
    ...overrides,
  }
}
const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'test', runtimeId: 'runtime' }
const attach = (connection = client()) =>
  attachOpenAbSession(connection, 'team', 'conversation', endpoint, [], undefined, {
    provider: 'codex',
    env: { NUPHOS_TOKEN: 'scoped' },
  })

beforeEach(() => {
  attachment = null
  defaults = {}
  topic = undefined
  readsFail = false
  workLost = null
  calls.length = 0
})

test('a new session snapshots the conversation’s picks into native session metadata', async () => {
  defaults = { model: 'b', fast: 'off', effort: 'high' }
  expect(await attach()).toEqual({
    openabSessionId: 'new-session',
    fresh: true,
    created: true,
    defaults,
  })
  expect(calls).toEqual([
    { method: 'create', runtime: { provider: 'codex', env: { NUPHOS_TOKEN: 'scoped' }, defaults } },
  ])
  expect(attachment).toEqual({
    openabSessionId: 'new-session',
    runtimeUrl: endpoint.url,
    runtimeDefaults: defaults,
  })
  expect(workLost).toBe('session_lost')
})

test('a later pick never overwrites a started session on resume or session replacement', async () => {
  defaults = { model: 'b' }
  attachment = {
    openabSessionId: 'existing',
    runtimeUrl: endpoint.url,
    runtimeDefaults: { model: 'a' },
  }
  await attach()
  expect(calls[0]?.runtime?.defaults).toEqual({ model: 'a' })
  await expect(
    attach(client({ loadSession: () => Promise.reject(new Error('Runtime session is busy')) })),
  ).rejects.toThrow('Runtime session is busy')
  expect(calls).toHaveLength(1)
  expect(attachment?.openabSessionId).toBe('existing')
  expect(attachment?.runtimeDefaults).toEqual({ model: 'a' })
})

test('legacy sessions never pick up a later pick', async () => {
  defaults = { model: 'b' }
  attachment = { openabSessionId: 'existing', runtimeUrl: endpoint.url }
  await attach()
  expect(calls[0]?.runtime?.defaults).toEqual({})
})

test('a lost session restarts on the saved pick, and a topic’s own model still wins', async () => {
  attachment = {
    openabSessionId: 'gone',
    runtimeUrl: endpoint.url,
    runtimeDefaults: { model: 'fell-back' },
  }
  const lost = () => client({ loadSession: () => Promise.resolve({ alive: false }) })

  expect(await attach(lost())).toMatchObject({
    fresh: true,
    defaults: { model: 'picked', effort: 'high' },
  })
  topic = 'topic-model'
  expect(await attach(lost())).toMatchObject({
    defaults: { model: 'topic-model', effort: 'high' },
  })
})

test('failed placement reads cannot start a fresh session', async () => {
  readsFail = true
  await expect(attach()).rejects.toThrow('Database unavailable')
  expect(calls).toEqual([])
})

test('a teammate’s turn on the owner’s computer resumes the same session', async () => {
  const ref = { userId: 'owner', deviceId: 'mac', provider: 'claude-code' } as const
  const owners = { ...endpoint, url: localRuntimeUrl(ref, 'team') }
  const teammates = { ...endpoint, url: localRuntimeUrl(ref, 'team', 'teammate') }

  attachment = { openabSessionId: 'existing', runtimeUrl: owners.url }
  const attached = await attachOpenAbSession(
    client(),
    'team',
    'conversation',
    teammates,
    [],
    undefined,
    undefined,
  )

  expect(attached.openabSessionId).toBe('existing')
  expect(calls.map((call) => call.method)).toEqual(['resume'])
  // Another computer is still another runtime.
  const elsewhere = {
    ...endpoint,
    url: localRuntimeUrl({ ...ref, deviceId: 'pc' }, 'team', 'teammate'),
  }

  expect(
    (
      await attachOpenAbSession(
        client(),
        'team',
        'conversation',
        elsewhere,
        [],
        undefined,
        undefined,
      )
    ).fresh,
  ).toBe(true)
  // A teammate's turn records the computer itself, so the owner's checks match it too.
  expect(attachment?.runtimeUrl).toBe(localRuntimeUrl({ ...ref, deviceId: 'pc' }, 'team'))
})

test('confirmed model and effort override start defaults on resume and a fresh native replacement', async () => {
  defaults = { model: 'later-default', effort: 'low' }
  attachment = {
    openabSessionId: 'existing',
    runtimeUrl: endpoint.url,
    runtimeDefaults: { model: 'start-model', effort: 'medium' },
    sessionConfig: [
      { id: 'model', name: 'Model', kind: 'model', currentValue: 'chosen-model', options: [] },
      { id: 'effort', name: 'Effort', kind: 'effort', currentValue: 'high', options: [] },
    ],
  }
  await attach()
  expect(calls[0]?.runtime?.defaults).toEqual({ model: 'chosen-model', effort: 'high' })
  await attachOpenAbSession(
    client(),
    'team',
    'conversation',
    { ...endpoint, url: 'wss://replacement.invalid/acp' },
    [],
    undefined,
    { provider: 'codex' },
  )
  expect(calls[1]?.method).toBe('create')
  expect(calls[1]?.runtime?.defaults).toEqual({ model: 'chosen-model', effort: 'high' })
})

test('aborts pre-RPC with 0 loadSession calls if renewal signal aborts while loadFence.verify is suspended', async () => {
  attachment = { openabSessionId: 'existing', runtimeUrl: endpoint.url }
  const controller = new AbortController()
  let verifyEntered!: () => void
  let releaseVerify!: () => void
  const verifyInFlight = new Promise<void>((resolve) => {
    verifyEntered = resolve
  })
  const verifyGate = new Promise<void>((resolve) => {
    releaseVerify = resolve
  })
  let released = 0

  const attaching = attachOpenAbSession(
    client(),
    'team',
    'conversation',
    endpoint,
    [],
    undefined,
    undefined,
    undefined,
    () =>
      Promise.resolve({
        release: () => {
          released++
        },
        generation: 1,
        handoffEpoch: 1,
        signal: controller.signal,
        verify: async () => {
          verifyEntered()
          await verifyGate

          return true
        },
        isSuperseded: () => Promise.resolve(false),
      }),
  )

  await verifyInFlight
  controller.abort()
  releaseVerify()

  await expect(attaching).rejects.toBeInstanceOf(HandoffContentionError)
  expect(calls).toHaveLength(0)
  expect(released).toBe(1)

  // When superseded instead of merely contended, throws StaleHandoffAbortError with 0 loadSession calls.
  const controller2 = new AbortController()

  controller2.abort()
  await expect(
    attachOpenAbSession(
      client(),
      'team',
      'conversation',
      endpoint,
      [],
      undefined,
      undefined,
      undefined,
      () =>
        Promise.resolve({
          release: () => {
            released++
          },
          generation: 1,
          handoffEpoch: 1,
          signal: controller2.signal,
          isSuperseded: () => Promise.resolve(true),
        }),
    ),
  ).rejects.toBeInstanceOf(StaleHandoffAbortError)
  expect(calls).toHaveLength(0)
  expect(released).toBe(2)
})

test('createSession fallback aborts pre-RPC and before persisting binding when loadFence is aborted', async () => {
  // No existing attachment -> fallback to createSession.
  attachment = null
  const aborted = new AbortController()

  aborted.abort()
  await expect(
    attachOpenAbSession(
      client(),
      'team',
      'conversation',
      endpoint,
      [],
      undefined,
      undefined,
      undefined,
      () =>
        Promise.resolve({
          release: () => undefined,
          generation: 1,
          handoffEpoch: 1,
          signal: aborted.signal,
          isSuperseded: () => Promise.resolve(false),
        }),
    ),
  ).rejects.toBeInstanceOf(HandoffContentionError)
  expect(calls).toHaveLength(0)
  expect(attachment).toBeNull()

  // Abort occurring AFTER createSession resolves but BEFORE setConversationPreviewAttachment persists binding.
  const midCreate = new AbortController()
  const baseClient = client()
  const slowCreateClient: TeamPreviewClient = {
    ...baseClient,
    createSession: async (...args) => {
      const res = await baseClient.createSession(...args)

      midCreate.abort()

      return res
    },
  }

  await expect(
    attachOpenAbSession(
      slowCreateClient,
      'team',
      'conversation',
      endpoint,
      [],
      undefined,
      undefined,
      undefined,
      () =>
        Promise.resolve({
          release: () => undefined,
          generation: 1,
          handoffEpoch: 1,
          signal: midCreate.signal,
          isSuperseded: () => Promise.resolve(false),
        }),
    ),
  ).rejects.toBeInstanceOf(HandoffContentionError)
  expect(calls).toHaveLength(1)
  expect(attachment).toBeNull()
})

// Mexerica (MEP-997): a machine above its RAM limit starts no new session; it resumes one.
test('a full machine starts no new session but resumes the one it has', async () => {
  const machine = { ...endpoint, runtimeId: 'local_owner_full-mac' }
  const reading = (usedPercent: number) => ({
    conn: 'c1',
    seenAt: Date.now(),
    status: localRuntimeStatusSchema.parse({ agents: {}, localMetrics: true }),
    metrics: {
      sampledAt: new Date().toISOString(),
      cpuPercent: 10,
      memory: { used: usedPercent, total: 100 },
      disk: { used: 1, total: 2 },
    },
    metricsReceivedAt: Date.now(),
  })

  await runtimePresenceStore().put('owner', 'full-mac', reading(95))
  try {
    await expect(
      attachOpenAbSession(client(), 'team', 'conversation', machine, [], undefined, undefined),
    ).rejects.toMatchObject({
      code: 'runtime_not_accepting_message',
      details: { reason: 'machine_memory_full', percent: 95, limit: 90 },
    })
    expect(calls).toEqual([])
    expect(attachment).toBeNull()

    attachment = { openabSessionId: 'existing', runtimeUrl: machine.url }
    await attachOpenAbSession(client(), 'team', 'conversation', machine, [], undefined, undefined)
    expect(calls.map((call) => call.method)).toEqual(['resume'])

    attachment = null
    await runtimePresenceStore().put('owner', 'full-mac', reading(60))
    await attachOpenAbSession(client(), 'team', 'conversation', machine, [], undefined, undefined)
    expect(calls.map((call) => call.method)).toEqual(['resume', 'create'])
  } finally {
    await runtimePresenceStore().clear('owner', 'full-mac', 'c1')
  }
})
