// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The replica that adopts a handed-off session carries the rest of the turn:
// its output streams on a run clients can attach to and lands in the transcript.
import '@/routes/agent'

import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'

import { claimAgentRunForSession, getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { localRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { replicaId } from '@/lib/redis'
import { useRedis } from '@/lib/test/doubles/redis'
import { resetSessionResumeGenerations } from '@/mexerica/handoff-admission'
import { autonomous } from '@/routes/agent/chat-preview-autonomous-runs'
import { appendAgentRunPhase, drainInFlightAgentRuns } from '@/routes/agent/run-frames'
import { createAgentRun, registerAgentRun } from '@/routes/agent/run-registry'

import { registry, sessionsByConversation } from './agent-chat-registry'
import { setClaudeCodeAutonomousUpdateHandler } from './agent-chat-runtime'
import { verifyPreviewMcpToken } from './mcp-token'
import {
  adoptRuntimeHandoff,
  adoptRuntimeHandoffs,
  publishRuntimeHandoffs,
} from './runtime-handoff'
import { detachRunningTurns } from '@/mexerica/calm-shutdown/detach'
import { publishLostSessionHandoff, sessionHandoff } from './runtime-handoff-store'
import {
  HANDOFF_CLAIM_LEASE_MS,
  HANDOFF_MAX_AGE_MS,
  HANDOFF_SETTLE_MS,
  claimRuntimeHandoffs,
} from './runtime-handoff-claim'

import type { OpenAbSessionUpdate } from './openab-acp-client'
import type { RuntimeHandoff } from './runtime-handoff'
import type { TeamPreviewClient, TeamSession } from './team-openab-runtime'
import type { BackgroundWorkLoss } from '@/lib/agent/db/shared'

const endpoint = {
  url: 'wss://runtime.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
}
const attachment = { openabSessionId: 'sess_live', runtimeUrl: endpoint.url }
const noop = () => {}
const stored = new Map<string, string>()
const loads: { session: string; servers: unknown }[] = []
const persisted: { sessionId: string; userId: string; parts: unknown[] }[] = []
const workLost: { sessionId: string; reason: BackgroundWorkLoss }[] = []
let replay: OpenAbSessionUpdate[] = []
let hasAttachment = true
let attachedRuntimeUrl = endpoint.url
let activeStream: string | null = null
let forceRedisReservation = false
let failRedisVerify = false
let failRedisRequeue = false
const reservationKeys = new Map<string, string>()
let conversationGeneration: number | undefined
let activePreviewContext:
  | {
      activeTurnKey?: string
      activeTurnOrigin?: 'user' | 'trigger'
      handedOffTurnKey?: string
      handoffAdoptionId?: string
      handoffAdoptionExpiresAt?: Date
      handoffEpoch?: number
    }
  | undefined
let onResolveRuntime: (() => Promise<void>) | undefined
let onAppendTurn: (() => Promise<void>) | undefined
let onClearHandedOffTurn: (() => Promise<void>) | undefined
let onConfirmAdoption: (() => Promise<void>) | undefined
let forceClaimFail = false
let restoredOwner = false
let agentState: object = { state: 'active' }
const told: string[] = []
/** What each resume told the computer it already had. */
const askedAfter: unknown[] = []
const holders = new Map<string, string>()
let emit: (update: OpenAbSessionUpdate) => void = noop
let acquire: ReturnType<typeof spyOn>

const client = {
  loadSession: async (session: string, _cwd: string, servers: unknown, ...rest: unknown[]) => {
    loads.push({ session, servers })
    askedAfter.push(rest[3])
    for (const update of replay) emit(update)

    return { alive: true }
  },
  getSessionExecutionState: async () => agentState,
  cancel: noop,
  onSessionUpdate: (_session: string, handler: (update: OpenAbSessionUpdate) => void) => {
    emit = handler

    return noop
  },
  onSessionPermission: () => noop,
  onClosed: () => noop,
  onRetired: () => noop,
} as unknown as TeamPreviewClient

/** Turns this server wrote down as carried, and whether the handoff was still there then. */
const carried: { turn: string; stillHandedOff: boolean }[] = []

useRedis({
  redisEnabled: () => activeStream !== null || forceRedisReservation,
  withRedis: (op) =>
    op({
      hgetall: async () => Object.fromEntries(stored),
      hmget: async () => [activeStream, '0', 'actor'],
      get: async (key: string) =>
        holders.get(key) ?? (activeStream || restoredOwner ? 'live-replica' : null),
      set: async (key: string, value: string, ...args: unknown[]) => {
        if (args.includes('NX')) {
          if (reservationKeys.has(key)) return null
          reservationKeys.set(key, value)
        }

        return 'OK'
      },
      eval: async (
        script: string,
        _count: number,
        key: string,
        arg1: string,
        arg2: string,
        arg3?: string,
      ) => {
        if (script.includes("'DEL'")) {
          return reservationKeys.get(key) === arg1 && reservationKeys.delete(key) ? 1 : 0
        }
        if (script.includes("'EXPIRE'")) {
          if (failRedisVerify) return null

          return reservationKeys.get(key) === arg1 ? 1 : 0
        }
        if (script.includes("'HSET'")) {
          if (failRedisRequeue && !arg3?.includes('claimToken')) return null
          if (stored.get(arg1) !== arg2) return 0
          stored.set(arg1, arg3!)

          return 1
        }

        return stored.get(arg1) === arg2 && stored.delete(arg1) ? 1 : 0
      },
      hset: async (_key: string, fields: string | Record<string, string>) => {
        if (typeof fields === 'string') {
          carried.push({ turn: fields, stillHandedOff: stored.has(fields) })

          return 1
        }
        for (const [field, value] of Object.entries(fields)) stored.set(field, value)

        return Object.keys(fields).length
      },
      hsetnx: async (_key: string, field: string, value: string) => {
        if (stored.has(field)) return 0
        stored.set(field, value)

        return 1
      },
    } as never),
})
useDb({
  db: () => ({ collection: () => ({ findOne: async () => null, updateOne: async () => ({}) }) }),
})
useAgentDb({
  getConversationBySessionId: async (sessionId: string) => ({
    sessionId,
    teamId: 'team',
    userId: 'owner',
    claudeCodePreview: hasAttachment
      ? { ...attachment, runtimeUrl: attachedRuntimeUrl }
      : undefined,
    ...(conversationGeneration !== undefined
      ? { claudeCodePreviewGeneration: conversationGeneration }
      : {}),
    ...(activePreviewContext ? { claudeCodePreviewContext: activePreviewContext } : {}),
  }),
  getConversationPreviewAttachment: async () => attachment,
  appendAutonomousConversationTurn: async (data: {
    sessionId: string
    userId: string
    message: { parts: unknown[] }
  }) => {
    await onAppendTurn?.()
    persisted.push({ sessionId: data.sessionId, userId: data.userId, parts: data.message.parts })
  },
  appendConversationMessages: async ({ messages }: { messages: { id: string }[] }) => {
    told.push(...messages.map(({ id }) => id))
  },
  markConversationWorkLost: async (
    sessionId: string,
    _teamId: string,
    reason: BackgroundWorkLoss,
  ) => {
    workLost.push({ sessionId, reason })
  },
  acquireConversationHandoffAdoption: async (input: {
    adoptionId: string
    mode: 'active' | 'handedOff' | 'untagged'
    turnKey?: string
    turnOrigin?: 'user' | 'trigger'
    previousAdoptionId?: string
    expectedGeneration?: number
    now?: Date
    leaseMs?: number
  }) => {
    if (forceClaimFail) return false
    const now = input.now ?? new Date(Date.now())
    const ctx = activePreviewContext
    const genMatches =
      input.expectedGeneration === undefined ||
      (conversationGeneration ?? 0) === input.expectedGeneration
    const turnMatches =
      input.mode === 'active'
        ? ctx?.activeTurnKey === input.turnKey &&
          (!input.turnOrigin || ctx?.activeTurnOrigin === input.turnOrigin)
        : input.mode === 'handedOff'
          ? !ctx?.activeTurnKey && ctx?.handedOffTurnKey === input.turnKey
          : !ctx?.activeTurnKey
    const unownedOrExpired =
      !ctx?.handoffAdoptionId ||
      (ctx.handoffAdoptionExpiresAt !== undefined && ctx.handoffAdoptionExpiresAt <= now) ||
      (input.previousAdoptionId !== undefined && ctx.handoffAdoptionId === input.previousAdoptionId)

    if (!genMatches || !turnMatches || !unownedOrExpired) return false
    activePreviewContext ??= {}
    activePreviewContext.handoffAdoptionId = input.adoptionId
    activePreviewContext.handoffAdoptionExpiresAt = new Date(
      now.getTime() + (input.leaseMs ?? 45_000),
    )
    activePreviewContext.handoffEpoch = (activePreviewContext.handoffEpoch ?? 0) + 1

    return true
  },
  confirmConversationHandoffAdoption: async (input: {
    adoptionId: string
    mode: 'active' | 'handedOff' | 'untagged'
    turnKey?: string
    turnOrigin?: 'user' | 'trigger'
    expectedGeneration?: number
    now?: Date
    leaseMs?: number
  }) => {
    if (forceClaimFail) return false
    const now = input.now ?? new Date(Date.now())
    const ctx = activePreviewContext
    const genMatches =
      input.expectedGeneration === undefined ||
      (conversationGeneration ?? 0) === input.expectedGeneration
    const turnMatches =
      input.mode === 'active'
        ? ctx?.activeTurnKey === input.turnKey &&
          (!input.turnOrigin || ctx?.activeTurnOrigin === input.turnOrigin)
        : input.mode === 'handedOff'
          ? !ctx?.activeTurnKey && ctx?.handedOffTurnKey === input.turnKey
          : !ctx?.activeTurnKey
    const ownsLease =
      ctx?.handoffAdoptionId === input.adoptionId &&
      ctx.handoffAdoptionExpiresAt !== undefined &&
      ctx.handoffAdoptionExpiresAt > now

    if (!genMatches || !turnMatches || !ownsLease) return false
    ctx.handoffAdoptionExpiresAt = new Date(now.getTime() + (input.leaseMs ?? 45_000))
    await onConfirmAdoption?.()

    return true
  },
  releaseConversationHandoffAdoption: async (
    _sessionId: string,
    _teamId: string,
    adoptionId: string,
  ) => {
    if (activePreviewContext?.handoffAdoptionId === adoptionId) {
      delete activePreviewContext.handoffAdoptionId
      delete activePreviewContext.handoffAdoptionExpiresAt
    }
  },
  clearConversationHandedOffTurn: async (
    _sessionId: string,
    _teamId: string,
    turnKey: string,
    adoptionId?: string,
  ) => {
    await onClearHandedOffTurn?.()
    if (
      activePreviewContext &&
      !activePreviewContext.activeTurnKey &&
      activePreviewContext.handedOffTurnKey === turnKey &&
      (!adoptionId ||
        !activePreviewContext.handoffAdoptionId ||
        activePreviewContext.handoffAdoptionId === adoptionId)
    ) {
      delete activePreviewContext.handedOffTurnKey
      delete activePreviewContext.handoffAdoptionId
      delete activePreviewContext.handoffAdoptionExpiresAt
    }
  },
})
useConversationChatRoute({
  resolveConversationChatRuntime: async () => {
    await onResolveRuntime?.()

    return { endpoint }
  },
})

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++) await Bun.sleep(5)
}

const handoff = (at: number): RuntimeHandoff => ({
  teamId: 'team',
  conversationId: 'conv',
  ownerUserId: 'owner',
  actorUserId: 'actor',
  locale: 'en-US',
  at,
})

beforeEach(() => {
  stored.clear()
  replay = []
  hasAttachment = true
  attachedRuntimeUrl = endpoint.url
  activeStream = null
  forceRedisReservation = false
  failRedisVerify = false
  failRedisRequeue = false
  reservationKeys.clear()
  conversationGeneration = undefined
  resetSessionResumeGenerations()
  activePreviewContext = undefined
  onResolveRuntime = undefined
  onAppendTurn = undefined
  onClearHandedOffTurn = undefined
  onConfirmAdoption = undefined
  forceClaimFail = false
  restoredOwner = false
  agentState = { state: 'active' }
  told.length = 0
  loads.length = 0
  askedAfter.length = 0
  holders.clear()
  persisted.length = 0
  workLost.length = 0
  emit = noop
  setClaudeCodeAutonomousUpdateHandler(autonomous.update)
  acquire = spyOn(registry, 'acquire').mockResolvedValue(client)
})
afterEach(() => {
  acquire.mockRestore()
  sessionsByConversation.get('team:conv')?.stopObserving?.()
  sessionsByConversation.clear()
})

let detach = (): Promise<Record<string, unknown>> =>
  Promise.reject(new Error('Method not found: _openab/session/detach'))

/** A session this replica holds while no turn of it runs here. */
function hold(conversationId: string, state: Promise<Record<string, unknown>>) {
  const closed: string[] = []

  sessionsByConversation.set(`team:${conversationId}`, {
    teamId: 'team',
    conversationId,
    userId: 'actor',
    conversationOwnerUserId: 'owner',
    locale: 'en-US',
    openabSessionId: `sess_${conversationId}`,
    endpoint,
    client: {
      getSessionExecutionState: () => state,
      detachSession: () => detach(),
      close: () => closed.push(conversationId),
    } as unknown as TeamPreviewClient,
  } as TeamSession)

  return closed
}

const snapshot = {
  schemaVersion: 2,
  epoch: 'e',
  revision: 0,
  label: '',
  tools: [],
  actions: { send: false, cancel: false, steer: false },
}

const published = () => [...stored.keys()].sort((a, b) => a.localeCompare(b))

test('exactly one replica claims a handoff, and only once the old connection had time to go', async () => {
  const now = Date.now()

  stored.set('team:conv', JSON.stringify(handoff(now)))
  expect(await claimRuntimeHandoffs(now)).toEqual([])

  const later = now + HANDOFF_SETTLE_MS
  const [first, second] = await Promise.all([
    claimRuntimeHandoffs(later),
    claimRuntimeHandoffs(later),
  ])

  expect([...first, ...second]).toEqual([handoff(now)])
})

test('each claimed handoff is adopted once', async () => {
  const adopted: string[] = []

  stored.set('team:conv', JSON.stringify(handoff(Date.now() - HANDOFF_SETTLE_MS)))
  await adoptRuntimeHandoffs(async (claimed) => {
    adopted.push(claimed.conversationId)
  })
  await adoptRuntimeHandoffs(async (claimed) => {
    adopted.push(claimed.conversationId)
  })

  expect(adopted).toEqual(['conv'])
})

test('a handoff inside the window is still adopted, and its turn resumes', async () => {
  stored.set('team:conv', JSON.stringify(handoff(Date.now() - 60_000)))

  await adoptRuntimeHandoffs()

  expect(loads).toEqual([{ session: 'sess_live', servers: expect.any(Array) }])
  expect(workLost).toEqual([])
})

test('a turn taken over is written down as carried before its handoff goes', async () => {
  carried.length = 0
  stored.set('team:conv', JSON.stringify(handoff(Date.now() - HANDOFF_SETTLE_MS)))

  await adoptRuntimeHandoffs()

  expect(carried).toEqual([{ turn: 'team:conv', stillHandedOff: true }])
  expect(stored.size).toBe(0)
})

test('a failed adoption is retried a bounded number of times, never dropped silently', async () => {
  let tries = 0

  stored.set('team:conv', JSON.stringify(handoff(Date.now() - HANDOFF_SETTLE_MS)))
  for (let round = 0; round < 7; round++) {
    await adoptRuntimeHandoffs(async () => {
      tries++
      throw new Error('runtime lookup failed')
    })
  }

  expect(tries).toBe(5)
  expect(stored.size).toBe(0)
})

test('a handoff for an offline computer waits for it inside the window, and is adopted once it is back', async () => {
  // Each 2 s tick used to spend an attempt on a computer that could not answer,
  // so a computer offline at deploy time lost its session for good. It is still
  // waited for, but only while the handed-off turn is still current.
  const computer = { userId: 'owner', deviceId: 'laptop', provider: 'claude-code' as const }
  const tries: string[] = []
  const adopt = async (claimed: RuntimeHandoff) => {
    tries.push(claimed.conversationId)
  }

  attachedRuntimeUrl = localRuntimeUrl(computer, 'team')
  stored.set(
    'team:conv',
    JSON.stringify({
      ...handoff(Date.now() - HANDOFF_MAX_AGE_MS + 60_000),
      runtimeUrl: localRuntimeUrl(computer, 'team'),
    }),
  )
  for (let round = 0; round < 7; round++) await adoptRuntimeHandoffs(adopt)

  expect(tries).toEqual([])
  expect(stored.has('team:conv')).toBe(true)

  await runtimePresenceStore().claim(computer.userId, computer.deviceId, 'tunnel')
  await runtimePresenceStore().put(computer.userId, computer.deviceId, {
    conn: 'tunnel',
    seenAt: Date.now(),
  })
  try {
    await adoptRuntimeHandoffs(adopt)
  } finally {
    await runtimePresenceStore().clear(computer.userId, computer.deviceId, 'tunnel')
  }

  expect(tries).toEqual(['conv'])
  expect(stored.size).toBe(0)
})

test('a handoff older than the window is refused when its computer comes back, and the turn is not run', async () => {
  // The issue's scenario: a deploy hands off a teammate's turn while their
  // computer is offline, and it comes back hours later. Resuming it then would
  // run that turn again unattended, as the teammate, with nobody watching.
  const computer = { userId: 'owner', deviceId: 'laptop', provider: 'claude-code' as const }

  attachedRuntimeUrl = localRuntimeUrl(computer, 'team')
  stored.set(
    'team:conv',
    JSON.stringify({
      ...handoff(Date.now() - HANDOFF_MAX_AGE_MS - 60 * 60_000),
      runtimeUrl: localRuntimeUrl(computer, 'team'),
    }),
  )
  await adoptRuntimeHandoffs()

  // Removed at the first sweep, not kept waiting for the computer.
  expect(stored.size).toBe(0)

  await runtimePresenceStore().claim(computer.userId, computer.deviceId, 'tunnel')
  await runtimePresenceStore().put(computer.userId, computer.deviceId, {
    conn: 'tunnel',
    seenAt: Date.now(),
  })
  try {
    await adoptRuntimeHandoffs()
  } finally {
    await runtimePresenceStore().clear(computer.userId, computer.deviceId, 'tunnel')
  }

  expect(loads).toEqual([])
  expect(workLost).toEqual([{ sessionId: 'conv', reason: 'unreachable' }])
})

test('claims a handoff up to the window and refuses it at the window', async () => {
  const now = Date.now()
  const inside = handoff(now - HANDOFF_MAX_AGE_MS + 1)

  stored.set('team:conv', JSON.stringify(inside))
  expect(await claimRuntimeHandoffs(now)).toEqual([inside])
  expect(workLost).toEqual([])

  stored.set('team:conv', JSON.stringify(handoff(now - HANDOFF_MAX_AGE_MS)))
  expect(await claimRuntimeHandoffs(now)).toEqual([])
  expect(workLost).toEqual([{ sessionId: 'conv', reason: 'unreachable' }])
})

test('a stale handoff is refused once, even when two replicas sweep it together', async () => {
  const now = Date.now()

  stored.set('team:conv', JSON.stringify(handoff(now - HANDOFF_MAX_AGE_MS)))

  const [first, second] = await Promise.all([claimRuntimeHandoffs(now), claimRuntimeHandoffs(now)])

  expect([...first, ...second]).toEqual([])
  expect(workLost).toEqual([{ sessionId: 'conv', reason: 'unreachable' }])
})

test('a handoff for an offline computer is dropped once the conversation has moved off it', async () => {
  // Keyed on a computer the conversation no longer uses, it would otherwise
  // wait for that computer forever.
  const computer = { userId: 'owner', deviceId: 'laptop', provider: 'claude-code' as const }
  const tries: string[] = []

  stored.set(
    'team:conv',
    JSON.stringify({
      ...handoff(Date.now() - HANDOFF_SETTLE_MS),
      runtimeUrl: localRuntimeUrl(computer, 'team'),
    }),
  )
  await adoptRuntimeHandoffs(async (claimed) => {
    tries.push(claimed.conversationId)
  })

  expect(tries).toEqual([])
  expect(stored.size).toBe(0)
})

test('the adopting replica streams and saves the rest of the turn', async () => {
  await adoptRuntimeHandoff(handoff(Date.now()))

  expect(loads).toEqual([{ session: 'sess_live', servers: expect.any(Array) }])
  emit({
    kind: 'agent',
    update: {
      kind: 'runtime-state',
      snapshot: { schemaVersion: 2, state: 'active', phase: 'working' },
    },
  })
  emit({ kind: 'text', text: 'Project created.' })
  await until(() => getLocalActiveAgentRun('owner', 'conv') !== null)

  expect(getLocalActiveAgentRun('owner', 'conv')).not.toBeNull()

  emit({
    kind: 'agent',
    update: { kind: 'runtime-state', snapshot: { schemaVersion: 2, state: 'idle', phase: 'idle' } },
  })
  await until(() => persisted.length > 0)

  expect(getLocalActiveAgentRun('owner', 'conv')).toBeNull()
  expect(persisted).toEqual([
    { sessionId: 'conv', userId: 'owner', parts: [{ type: 'text', text: 'Project created.' }] },
  ])
})

test('crash adoption saves output replayed inside session/resume, under the durable owner', async () => {
  replay = [
    {
      kind: 'agent',
      update: {
        kind: 'runtime-state',
        snapshot: {
          schemaVersion: 2,
          state: 'active',
          phase: 'working',
        },
      },
    },
    { kind: 'text', text: 'Recovered final result.' },
    {
      kind: 'agent',
      update: {
        kind: 'runtime-state',
        snapshot: {
          schemaVersion: 2,
          state: 'idle',
          phase: 'idle',
        },
      },
    },
  ]
  await adoptRuntimeHandoff({
    ...handoff(Date.now()),
    abandonedStreamId: 'dead-stream',
    humanTurn: true,
  })
  await until(() => persisted.length > 0)
  expect(persisted).toEqual([
    {
      sessionId: 'conv',
      userId: 'owner',
      parts: [{ type: 'text', text: 'Recovered final result.' }],
    },
  ])
  expect(getLocalActiveAgentRun('owner', 'conv')).toBeNull()
})

test.each([
  [true, { 'ai.mexerica/outputReceived': { run: 'run', n: 7 } }],
  [undefined, undefined],
])(
  'a turn is asked for from its last save on only when its server died: %p',
  async (carrierDied, asked) => {
    forceRedisReservation = true
    holders.set('mexerica:agent:output-saved:sess_live', JSON.stringify({ run: 'run', n: 7 }))
    await adoptRuntimeHandoff({ ...handoff(Date.now()), carrierDied })
    expect(askedAfter).toEqual([asked])
  },
)

test.each([
  ['its server died', { abandonedStreamId: 'dead-stream', humanTurn: true }, 1],
  ['the server that carried it died', { carrierDied: true }, 1],
  ['its server left in order', {}, 0],
])('an Agent back in its chat without the turn: %s', async (_case, left, times) => {
  activePreviewContext = { handedOffTurnKey: 'turn' }
  agentState = { state: 'idle' }
  await adoptRuntimeHandoff({ ...handoff(Date.now()), ...left, turnKey: 'turn' })
  expect(told).toEqual(Array(times).fill('local-turn-disconnect:turn'))
})

test('crash adoption skips a conversation moved away from its attachment', async () => {
  hasAttachment = false
  await adoptRuntimeHandoff({
    ...handoff(Date.now()),
    abandonedStreamId: 'dead-stream',
    humanTurn: true,
  })
  expect(loads).toEqual([])
})

test('crash adoption never takes output from a newer live run', async () => {
  activeStream = 'new-stream'
  await adoptRuntimeHandoff({
    ...handoff(Date.now()),
    abandonedStreamId: 'dead-stream',
    humanTurn: true,
  })
  expect(loads).toEqual([])
})

test('crash adoption skips an owner restored after failover without its active guard', async () => {
  restoredOwner = true
  await adoptRuntimeHandoff({
    ...handoff(Date.now()),
    abandonedStreamId: 'dead-stream',
    humanTurn: true,
  })
  expect(loads).toEqual([])
  expect(acquire).not.toHaveBeenCalled()
})

test('shutdown hands on a session whose runtime still owns work, and leaves idle ones and user turns', async () => {
  hold(
    'parked',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'resume_disconnected',
    }),
  )
  hold(
    'continuing',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'resuming',
    }),
  )
  hold(
    'waiting',
    Promise.resolve({
      ...snapshot,
      state: 'idle',
      phase: 'background_tools',
    }),
  )
  hold('idle', Promise.resolve({ ...snapshot, state: 'idle', phase: 'idle' }))
  hold(
    'dormant',
    Promise.resolve({
      ...snapshot,
      state: 'dormant',
      phase: 'dormant',
    }),
  )
  hold(
    'turn-elsewhere',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'working',
    }),
  )
  hold('gone', Promise.reject(new Error('connection closed')))

  expect(await publishRuntimeHandoffs()).toBe(3)
  expect(published()).toEqual(['team:continuing', 'team:parked', 'team:waiting'])
  expect(JSON.parse(stored.get('team:parked')!)).toMatchObject({
    ownerUserId: 'owner',
    actorUserId: 'actor',
    locale: 'en-US',
    runtimeUrl: endpoint.url,
  })
})

test('shutdown hands on a runtime-started turn this replica carries, even mid-turn', async () => {
  // A wakeup or background-task continuation is still running (here waiting on
  // a deploy) when the drain ends. It has no turn route to hand it on, so the
  // open transcript is what says this replica owns its output.
  hold(
    'carried',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'running_tools',
    }),
  )
  sessionsByConversation.get('team:carried')!.autonomousTranscriptOpen = true
  hold(
    'turn-elsewhere',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'running_tools',
    }),
  )

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(published()).toEqual(['team:carried'])
})

test('shutdown saves what a turn without a prompt here has said so far', async () => {
  // The runtime sends each piece of an answer once: the next server gets only what comes after.
  hold('conv', Promise.resolve({ ...snapshot, state: 'active', phase: 'working' }))
  Object.assign(sessionsByConversation.get('team:conv')!, {
    openabSessionId: 'sess_live',
    autonomousTranscriptOpen: true,
  })
  await autonomous.update({
    teamId: 'team',
    conversationId: 'conv',
    userId: 'actor',
    conversationOwnerUserId: 'owner',
    locale: 'en-US',
    update: { kind: 'text', text: 'The answer.' },
  })

  expect(await publishRuntimeHandoffs()).toBe(1)
  await until(() => persisted.length > 0)
  expect(JSON.stringify(persisted)).toContain('The answer.')
})

test('shutdown hands on an adopted turn that has shown no output yet', async () => {
  // Two deploys in a row: this replica took the turn from another one and leaves before it speaks.
  hold('adopted', Promise.resolve({ ...snapshot, state: 'active', phase: 'working' }))
  Object.assign(sessionsByConversation.get('team:adopted')!, {
    turnKey: 'turn',
    handoffAdoptionId: 'adoption-1',
  })

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(JSON.parse(stored.get('team:adopted')!)).toMatchObject({
    turnKey: 'turn',
    previousAdoptionId: 'adoption-1',
  })
})

test('shutdown leaves alone an adopted turn another server took while this one was frozen', async () => {
  const holder = (id: string) => `agent:openab-session-holder:sess_${id}`

  holders.set(holder('mine'), replicaId).set(holder('taken'), 'another-replica')
  for (const id of ['mine', 'taken']) {
    hold(id, Promise.resolve({ ...snapshot, state: 'active', phase: 'working' }))
    Object.assign(sessionsByConversation.get(`team:${id}`)!, {
      turnKey: 'turn',
      handoffAdoptionId: `adoption-${id}`,
      autonomousTranscriptOpen: true,
    })
  }

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(published()).toEqual(['team:mine'])
  holders.clear()
})

test('shutdown hands on a silent turn reattached here, not one another replica took', async () => {
  // The prompt's connection moved with its computer: the turn it started is still running and
  // reports to whoever reattached the session last.
  const holder = (id: string) => `agent:openab-session-holder:sess_${id}`

  holders.set(holder('mine'), replicaId).set(holder('theirs'), 'another-replica')
  hold('mine', Promise.resolve({ ...snapshot, state: 'active', phase: 'working' }))
  hold('theirs', Promise.resolve({ ...snapshot, state: 'active', phase: 'working' }))

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(published()).toEqual(['team:mine'])
  holders.clear()
})

test('shutdown hands on a force-paused turn still running here, and closes its connection', async () => {
  // The drain let go of the turn, but the runtime keeps running it and sends
  // its output to this replica's connection until that connection closes.
  const closed = hold(
    'force-paused',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'running_tools',
    }),
  )

  sessionsByConversation.get('team:force-paused')!.activeTurn = { cancelled: false }
  hold('stopped', Promise.resolve({ ...snapshot, state: 'active', phase: 'cancelling' }))
  sessionsByConversation.get('team:stopped')!.activeTurn = { cancelled: true }

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(published()).toEqual(['team:force-paused'])
  expect(closed).toEqual(['force-paused'])
  expect(JSON.parse(stored.get('team:force-paused')!)).toMatchObject({
    ownerUserId: 'owner',
    actorUserId: 'actor',
  })
})

test('shutdown hands on a turn that ended after its computer began keeping the answer', async () => {
  // The answer waits on the computer, and only a server that takes the session gets it.
  detach = () => Promise.resolve({})
  hold('ended', Promise.resolve({ ...snapshot, state: 'idle', phase: 'idle' }))
  const session = sessionsByConversation.get('team:ended')!

  session.activeTurn = { cancelled: false }
  await detachRunningTurns()
  session.activeTurn = undefined

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(published()).toEqual(['team:ended'])
})

test('shutdown lets go of a starting turn only once its Agent has the message', async () => {
  const order: string[] = []

  detach = () => Promise.resolve(order.push('detached') && {})
  hold('starting', Promise.resolve({ ...snapshot, state: 'active' }))
  const run = createAgentRun('owner', 'starting', 'stream-starting')

  registerAgentRun(run)
  appendAgentRunPhase(run, 'connecting-model')
  const leaving = drainInFlightAgentRuns(0)

  await Bun.sleep(80)
  order.push('message received')
  sessionsByConversation.get('team:starting')!.activeTurn = {
    cancelled: false,
    acceptedAt: Date.now() - 950,
  }
  expect(run.done).toBe(false)
  await leaving

  expect(run.done).toBe(true)
  expect(order).toEqual(['message received', 'detached'])
})

test('shutdown does not wait forever for a turn that never reaches its Agent', async () => {
  const run = { currentPhase: 'connecting-model', sessionId: 'stuck' }
  const at = Date.now()

  await detachRunningTurns(() => [run], 100)
  expect(Date.now() - at).toBeLessThan(1_000)
})

test('shutdown closes a connection only after the computer confirms it keeps the rest', async () => {
  const order: string[] = []
  const closed = hold('working', Promise.resolve({ ...snapshot, state: 'active' }))

  sessionsByConversation.get('team:working')!.autonomousTranscriptOpen = true
  detach = async () => {
    await Bun.sleep(5)
    order.push(`confirmed, ${String(closed.length)} closed`)

    return {}
  }

  expect(await publishRuntimeHandoffs()).toBe(1)
  expect(order).toEqual(['confirmed, 0 closed'])
  expect(closed).toEqual(['working'])
})

test('shutdown lets go of an idle session too, so a transport it loses later reaches no observer', async () => {
  // Nothing hands an idle session on. Were it still observed, a computer that
  // leaves another draining replica after storage closed would run its reattach
  // against a closed database (#4866).
  const closed = hold('idle', Promise.resolve({ ...snapshot, state: 'idle', phase: 'idle' }))
  const stopObserving = mock(() => {})

  sessionsByConversation.get('team:idle')!.stopObserving = stopObserving

  expect(await publishRuntimeHandoffs()).toBe(0)
  expect(stopObserving).toHaveBeenCalledTimes(1)
  expect(closed).toEqual(['idle'])
})

test('a runtime that never answers does not hold up shutdown', async () => {
  hold('hung', new Promise(() => {}))
  const started = Date.now()

  expect(await publishRuntimeHandoffs()).toBe(0)
  expect(Date.now() - started).toBeLessThan(2_000)
})

test('concurrent resumes of a handed-off session load it once', async () => {
  await Promise.all([
    adoptRuntimeHandoff(handoff(Date.now())),
    adoptRuntimeHandoff(handoff(Date.now())),
  ])

  expect(loads).toEqual([{ session: 'sess_live', servers: expect.any(Array) }])
})

test('an adopter that held the session before resumes it instead of reusing the stale entry', async () => {
  hold(
    'conv',
    Promise.resolve({
      ...snapshot,
      state: 'active',
      phase: 'resume_disconnected',
    }),
  )
  await adoptRuntimeHandoff(handoff(Date.now()))

  expect(loads).toEqual([{ session: 'sess_live', servers: expect.any(Array) }])
})

test('a transient offline failure does not exhaust a local handoff before its age limit', async () => {
  const { AppError } = await import('@/lib/errors')
  const computer = { userId: 'owner', deviceId: 'laptop', provider: 'claude-code' as const }
  let now = Date.now()
  const clock = spyOn(Date, 'now').mockImplementation(() => now)

  attachedRuntimeUrl = localRuntimeUrl(computer, 'team')
  stored.set(
    'team:conv',
    JSON.stringify({ ...handoff(now - HANDOFF_SETTLE_MS), runtimeUrl: attachedRuntimeUrl }),
  )
  await runtimePresenceStore().claim(computer.userId, computer.deviceId, 'tunnel')
  await runtimePresenceStore().put(computer.userId, computer.deviceId, {
    conn: 'tunnel',
    seenAt: Date.now(),
  })
  try {
    let tries = 0

    for (let i = 0; i < 6; i++) {
      await runtimePresenceStore().put(computer.userId, computer.deviceId, {
        conn: 'tunnel',
        seenAt: now,
      })
      await adoptRuntimeHandoffs(async () => {
        tries++
        throw new AppError(409, 'runtime_offline', 'offline')
      })
      await adoptRuntimeHandoffs(async () => {
        tries++
      })
      expect(tries).toBe(i + 1)
      now += 10_000
    }
    await runtimePresenceStore().put(computer.userId, computer.deviceId, {
      conn: 'tunnel',
      seenAt: now,
    })
    expect(stored.has('team:conv')).toBe(true)
    expect(tries).toBeGreaterThan(0)
    const adopted: string[] = []

    await adoptRuntimeHandoffs(async (claimed) => {
      adopted.push(claimed.conversationId)
    })
    expect(adopted).toEqual(['conv'])
  } finally {
    clock.mockRestore()
    await runtimePresenceStore().clear(computer.userId, computer.deviceId, 'tunnel')
  }
})

test('a handoff retained after an offline failure is refused at the age limit', async () => {
  const { AppError } = await import('@/lib/errors')
  const now = Date.now()

  stored.set('team:conv', JSON.stringify(handoff(now - HANDOFF_SETTLE_MS)))
  await adoptRuntimeHandoffs(async () => {
    throw new AppError(409, 'runtime_offline', 'offline')
  })
  expect(stored.has('team:conv')).toBe(true)
  const claimed = await claimRuntimeHandoffs(now + HANDOFF_MAX_AGE_MS)

  expect(claimed).toEqual([])
  expect(stored.has('team:conv')).toBe(false)
  expect(workLost).toEqual([{ sessionId: 'conv', reason: 'unreachable' }])
})

test('an offline adoption failure logs which offline condition refused it', async () => {
  const { AppError } = await import('@/lib/errors')
  const logged = spyOn(console, 'error')

  try {
    for (const cause of ['no_presence', 'agent_unreported']) {
      stored.set('team:conv', JSON.stringify(handoff(Date.now() - HANDOFF_SETTLE_MS)))
      logged.mockClear()
      await adoptRuntimeHandoffs(async () => {
        throw new AppError(409, 'runtime_offline', 'offline', { cause })
      })
      const failure = logged.mock.calls
        .map(([line]) => JSON.parse(String(line)))
        .find((entry) => entry.event === 'agent.runtime_handoff.adopt_failed')

      expect(failure).toMatchObject({ offline_cause: cause, retry: true })
      stored.delete('team:conv')
    }
  } finally {
    logged.mockRestore()
  }
})

test('sessionHandoff records active turnKey and turnOrigin on the handoff payload', () => {
  const session = {
    teamId: 'team',
    conversationId: 'conv',
    userId: 'actor-1',
    conversationOwnerUserId: 'owner',
    locale: 'en-US',
    endpoint,
    activeTurn: { cancelled: false, turnKey: 'turn-42', turnOrigin: 'trigger' as const },
  } as unknown as TeamSession

  expect(sessionHandoff(session)).toMatchObject({
    actorUserId: 'actor-1',
    ownerUserId: 'owner',
    turnKey: 'turn-42',
    turnOrigin: 'trigger',
  })
})

test('delayed handoff without abandonedStreamId is refused once a newer turn owns the session', async () => {
  const prevBackendUrl = (endpoint as { backendUrl?: string }).backendUrl

  ;(endpoint as { backendUrl?: string }).backendUrl = 'https://backend.test'
  try {
    activePreviewContext = { activeTurnKey: 'turn-2', activeTurnOrigin: 'user' }

    // Stale handoff from turn 1 carrying the previous turn's actor must NOT adopt or mint a token for turn 2.
    await adoptRuntimeHandoff({
      ...handoff(Date.now() - HANDOFF_SETTLE_MS),
      actorUserId: 'actor-turn-1',
      turnKey: 'turn-1',
      turnOrigin: 'user',
    })
    expect(loads).toHaveLength(0)

    // Untagged handoff (no turnKey, no abandonedStreamId) must also refuse when a newer turn is active.
    await adoptRuntimeHandoff({
      ...handoff(Date.now() - HANDOFF_SETTLE_MS),
      actorUserId: 'actor-turn-1',
    })
    expect(loads).toHaveLength(0)

    // Matching handoff adopts and mints MCP bearer claims strictly from the validated handoff record.
    activePreviewContext = { activeTurnKey: 'turn-1', activeTurnOrigin: 'trigger' }
    await adoptRuntimeHandoff({
      ...handoff(Date.now() - HANDOFF_SETTLE_MS),
      actorUserId: 'actor-turn-1',
      turnKey: 'turn-1',
      turnOrigin: 'trigger',
    })
    expect(loads).toHaveLength(1)
    const servers = loads[0]!.servers as {
      name: string
      headers?: { name: string; value: string }[]
    }[]
    const toolsServer = servers.find((server) => server.name === 'nuphos-tools')
    const auth =
      toolsServer?.headers?.find((header) => header.name === 'Authorization')?.value ?? ''
    const claims = verifyPreviewMcpToken(auth.replace(/^Bearer /u, ''))

    expect(claims).toMatchObject({
      sub: 'actor-turn-1',
      own: 'owner',
      tky: 'turn-1',
      tor: 'trigger',
    })

    // Forced-pause / shutdown clears activeTurnKey/activeTurnOrigin and records handedOffTurnKey:
    // adoption resumes the attachment (calls loadSession) WITHOUT leaking active-turn tky/tor claims.
    loads.length = 0
    activePreviewContext = { handedOffTurnKey: 'turn-1' }
    await adoptRuntimeHandoff({
      ...handoff(Date.now() - HANDOFF_SETTLE_MS),
      actorUserId: 'actor-turn-1',
      turnKey: 'turn-1',
      turnOrigin: 'user',
    })
    expect(loads).toHaveLength(1)
    const resumedServers = loads[0]!.servers as {
      name: string
      headers?: { name: string; value: string }[]
    }[]
    const resumedAuth =
      resumedServers
        .find((server) => server.name === 'nuphos-tools')
        ?.headers?.find((header) => header.name === 'Authorization')?.value ?? ''
    const resumedClaims = verifyPreviewMcpToken(resumedAuth.replace(/^Bearer /u, ''))

    expect(resumedClaims).toMatchObject({ sub: 'actor-turn-1', own: 'owner' })
    expect(resumedClaims?.tky).toBeUndefined()
    expect(resumedClaims?.tor).toBeUndefined()

    // Once a normal turn ends (no activeTurnKey, no handedOffTurnKey), stale handoff is refused.
    loads.length = 0
    activePreviewContext = {}
    await adoptRuntimeHandoff({
      ...handoff(Date.now() - HANDOFF_SETTLE_MS),
      actorUserId: 'actor-turn-1',
      turnKey: 'turn-1',
      turnOrigin: 'user',
    })
    expect(loads).toHaveLength(0)
  } finally {
    if (prevBackendUrl === undefined) delete (endpoint as { backendUrl?: string }).backendUrl
    else (endpoint as { backendUrl?: string }).backendUrl = prevBackendUrl
  }
})

test('terminal finishTurn clears handedOffTurnKey so a second adoption of the same handoff is refused', async () => {
  activePreviewContext = { handedOffTurnKey: 'turn-resumed-1' }

  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-resumed-1',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)

  // Resumed turn emits output and completes terminally -> finishTurn clears handedOffTurnKey.
  emit({ kind: 'status', status: 'active' })
  emit({ kind: 'text', text: 'Completed after forced pause.' })
  emit({ kind: 'status', status: 'idle' })
  await until(() => persisted.length === 1 && activePreviewContext?.handedOffTurnKey === undefined)
  expect(activePreviewContext.handedOffTurnKey).toBeUndefined()

  // A second adoption attempt for the same completed handoff record must be refused (0 extra loadSession calls).
  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-resumed-1',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)
})

test('stale adoption aborts before loadSession when a newer turn takes over during async runtime resolution', async () => {
  activePreviewContext = { handedOffTurnKey: 'turn-1' }
  let releaseResolve!: () => void
  let resolveEntered!: () => void
  const entered = new Promise<void>((resolve) => {
    resolveEntered = resolve
  })
  const gate = new Promise<void>((resolve) => {
    releaseResolve = resolve
  })

  onResolveRuntime = async () => {
    resolveEntered()
    await gate
  }

  const adoption = adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-1',
    turnOrigin: 'user',
  })

  await entered
  // While runtime resolution is in flight, Turn 2 starts and replaces the turn binding in MongoDB.
  activePreviewContext = { activeTurnKey: 'turn-2', activeTurnOrigin: 'user' }
  releaseResolve()
  await adoption

  expect(loads).toHaveLength(0)

  // Even if the atomic DB claim loses a tight race right before loadSession, loadSession is never called.
  onResolveRuntime = undefined
  activePreviewContext = { handedOffTurnKey: 'turn-3' }
  forceClaimFail = true
  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-3',
    turnKey: 'turn-3',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(0)
})

test('handedOffTurnKey is cleared before appendAutonomousConversationTurn so re-adoption mid-finishTurn makes 0 loadSession calls', async () => {
  activePreviewContext = { handedOffTurnKey: 'turn-mid-finish' }
  let enteredAppend!: () => void
  let releaseAppend!: () => void
  const appendStarted = new Promise<void>((resolve) => {
    enteredAppend = resolve
  })
  const appendGate = new Promise<void>((resolve) => {
    releaseAppend = resolve
  })

  onAppendTurn = async () => {
    enteredAppend()
    await appendGate
  }

  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-mid-finish',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)

  emit({ kind: 'status', status: 'active' })
  emit({ kind: 'text', text: 'Final answer' })
  emit({ kind: 'status', status: 'idle' })

  // Pause right inside appendAutonomousConversationTurn: handedOffTurnKey must already be cleared!
  await appendStarted
  expect(activePreviewContext.handedOffTurnKey).toBeUndefined()

  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-mid-finish',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)

  releaseAppend()
  await until(() => persisted.length === 1)
})

test('stale adoption aborts with 0 loadSession calls when a new turn starts while acquiring client inside openConversationSession', async () => {
  activePreviewContext = { handedOffTurnKey: 'turn-during-acquire' }
  let enteredAcquire!: () => void
  let releaseAcquire!: () => void
  const acquireStarted = new Promise<void>((resolve) => {
    enteredAcquire = resolve
  })
  const acquireGate = new Promise<void>((resolve) => {
    releaseAcquire = resolve
  })

  acquire.mockImplementation(async () => {
    enteredAcquire()
    await acquireGate

    return client
  })

  const adoption = adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-during-acquire',
    turnOrigin: 'user',
  })

  // Pause after outer fence passed, inside openConversationSession awaiting registry.acquire.
  await acquireStarted
  activePreviewContext = { activeTurnKey: 'turn-2-new', activeTurnOrigin: 'user' }
  releaseAcquire()
  await adoption

  expect(loads).toHaveLength(0)
  expect(sessionsByConversation.has('team:conv')).toBe(false)
})

test('republished handoff arriving while finishTurn awaits MongoDB cleanup cannot overwrite handoffAdoptionId or re-load', async () => {
  activePreviewContext = { handedOffTurnKey: 'turn-clear-race' }
  let clearEntered!: () => void
  let releaseClear!: () => void
  const clearStarted = new Promise<void>((resolve) => {
    clearEntered = resolve
  })
  const clearGate = new Promise<void>((resolve) => {
    releaseClear = resolve
  })

  onClearHandedOffTurn = async () => {
    clearEntered()
    await clearGate
  }

  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-clear-race',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)
  const firstAdoptionId = activePreviewContext.handoffAdoptionId

  expect(firstAdoptionId).toBeDefined()

  // Complete the resumed turn; finishTurn pauses while awaiting clearConversationHandedOffTurn in MongoDB.
  emit({ kind: 'status', status: 'active' })
  emit({ kind: 'text', text: 'Done' })
  emit({ kind: 'status', status: 'idle' })
  await clearStarted

  // While finishTurn's MongoDB cleanup is still in flight, handedOffTurnKey is still present.
  // A duplicate/republished handoff MUST be refused without overwriting handoffAdoptionId or calling loadSession.
  expect(activePreviewContext.handedOffTurnKey).toBe('turn-clear-race')
  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-clear-race',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)
  expect(activePreviewContext.handoffAdoptionId).toBe(firstAdoptionId)

  // Let finishTurn complete its MongoDB cleanup: handedOffTurnKey and adoption lease are removed.
  releaseClear()
  await until(() => persisted.length === 1 && activePreviewContext?.handedOffTurnKey === undefined)
  expect(activePreviewContext.handedOffTurnKey).toBeUndefined()
  expect(activePreviewContext.handoffAdoptionId).toBeUndefined()

  // A subsequent republication after cleanup completes also makes 0 extra loadSession calls.
  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-clear-race',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)
})

test('new turn is serialized against confirmBeforeLoad while MongoDB confirmation reply is in flight before loadSession', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-inflight-confirm' }
  let confirmEntered!: () => void
  let releaseConfirm!: () => void
  const confirmInFlight = new Promise<void>((resolve) => {
    confirmEntered = resolve
  })
  const confirmGate = new Promise<void>((resolve) => {
    releaseConfirm = resolve
  })

  onConfirmAdoption = async () => {
    confirmEntered()
    await confirmGate
  }

  const adoption = adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-inflight-confirm',
    turnOrigin: 'user',
  })

  // Pause right after MongoDB confirmed adoption, simulating the OK reply still in flight over the network.
  await confirmInFlight
  expect(loads).toHaveLength(0)
  expect(reservationKeys.size).toBe(1)

  // A new turn attempting to claim the session (same replica OR remote replica via Redis SET NX)
  // is blocked until loadSession admission finishes — it cannot take over mid-flight.
  expect(await claimAgentRunForSession('owner', 'conv')).toBeNull()

  // Release the in-flight MongoDB confirmation reply: loadSession runs cleanly and releases the claim.
  releaseConfirm()
  await adoption
  expect(loads).toHaveLength(1)
  expect(reservationKeys.size).toBe(0)

  // Immediately after loadSession settles, a new turn can claim the session cleanly.
  const nextTurnRelease = await claimAgentRunForSession('owner', 'conv')

  expect(nextTurnRelease).not.toBeNull()
  nextTurnRelease?.()
})

test('handoff aborts with 0 loadSession calls when a new turn already holds the session admission claim before writing MongoDB', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-claimed-before-db' }
  let enteredAcquire!: () => void
  let releaseAcquire!: () => void
  const acquireStarted = new Promise<void>((resolve) => {
    enteredAcquire = resolve
  })
  const acquireGate = new Promise<void>((resolve) => {
    releaseAcquire = resolve
  })

  acquire.mockImplementation(async () => {
    enteredAcquire()
    await acquireGate

    return client
  })

  const adoption = adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-claimed-before-db',
    turnOrigin: 'user',
  })

  await acquireStarted
  // New turn claims the session BEFORE writing setConversationPreviewContext (handedOffTurnKey is still in MongoDB!).
  const releaseNewTurn = await claimAgentRunForSession('owner', 'conv')

  expect(releaseNewTurn).not.toBeNull()
  releaseAcquire()
  await adoption

  // Serialized admission rejects the stale handoff with 0 loadSession calls and releases its adoption lease.
  expect(loads).toHaveLength(0)
  expect(sessionsByConversation.has('team:conv')).toBe(false)
  expect(activePreviewContext.handoffAdoptionId).toBeUndefined()
  releaseNewTurn?.()
})

test('temporarily contended handoff is requeued with backoff and adopted once the claim frees', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-contend-recover' }
  let now = Date.now()
  const clock = spyOn(Date, 'now').mockImplementation(() => now)

  try {
    stored.set(
      'team:conv',
      JSON.stringify({
        ...handoff(now - HANDOFF_SETTLE_MS),
        turnKey: 'turn-contend-recover',
        turnOrigin: 'user',
      }),
    )

    // Hold a temporary session claim during the first sweep.
    const releaseTemp = await claimAgentRunForSession('owner', 'conv')

    expect(releaseTemp).not.toBeNull()
    await adoptRuntimeHandoffs()
    expect(loads).toHaveLength(0)
    // Handoff must NOT be dropped silently: it is requeued with attempts=1 and retryAfter backoff.
    const requeued = JSON.parse(stored.get('team:conv') ?? 'null') as RuntimeHandoff | null

    expect(requeued).not.toBeNull()
    expect(requeued?.attempts).toBe(1)
    expect(requeued?.retryAfter).toBeGreaterThan(now)

    // Release temporary contention, advance past backoff, and sweep again -> adopts cleanly!
    releaseTemp?.()
    await Bun.sleep(0)
    now = (requeued?.retryAfter ?? now) + 1
    await adoptRuntimeHandoffs()
    expect(loads).toHaveLength(1)
    expect(stored.size).toBe(0)
  } finally {
    clock.mockRestore()
  }
})

test('publishLostSessionHandoff releases and transfers adoption ownership so the next replica adopts cleanly', async () => {
  activePreviewContext = { handedOffTurnKey: 'turn-lost-rehandoff' }

  await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-lost-rehandoff',
    turnOrigin: 'user',
  })
  expect(loads).toHaveLength(1)
  const session = sessionsByConversation.get('team:conv')!
  const firstAdoptionId = session.handoffAdoptionId

  expect(firstAdoptionId).toBeDefined()

  // Simulate transport drop on draining replica -> publishes handoff carrying previousAdoptionId and releases lease.
  await publishLostSessionHandoff(session)
  const publishedPayload = JSON.parse(stored.get('team:conv') ?? 'null') as RuntimeHandoff

  expect(publishedPayload.previousAdoptionId).toBe(firstAdoptionId)
  expect(activePreviewContext.handoffAdoptionId).toBeUndefined()

  // Even if MongoDB still held the old lease (e.g. transient release failure), previousAdoptionId transfers ownership.
  activePreviewContext.handoffAdoptionId = firstAdoptionId
  activePreviewContext.handoffAdoptionExpiresAt = new Date(Date.now() + 60_000)
  sessionsByConversation.delete('team:conv')

  const outcome = await adoptRuntimeHandoff(publishedPayload)

  expect(outcome).toBe('adopted')
  expect(loads).toHaveLength(2)
  expect(activePreviewContext.handoffAdoptionId).not.toBe(firstAdoptionId)
  expect(activePreviewContext.handoffEpoch).toBe(2)
})

test('aborts pre-RPC with 0 loadSession calls when Redis reservation expires or is lost while confirmBeforeLoad is in flight', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-redis-lost' }
  conversationGeneration = 1
  let confirmEntered!: () => void
  let releaseConfirm!: () => void
  const confirmInFlight = new Promise<void>((resolve) => {
    confirmEntered = resolve
  })
  const confirmGate = new Promise<void>((resolve) => {
    releaseConfirm = resolve
  })

  onConfirmAdoption = async () => {
    confirmEntered()
    await confirmGate
  }

  const adoption = adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-redis-lost',
    turnOrigin: 'user',
  })

  // Pause while MongoDB confirmation is in flight, then drop/replace the Redis reservation key (TTL expiry / failover).
  await confirmInFlight
  expect(reservationKeys.size).toBe(1)
  const [resKey] = [...reservationKeys.keys()]

  reservationKeys.set(resKey!, 'other-replica-token')
  releaseConfirm()

  const outcome = await adoption

  expect(outcome).toBe('contended')
  expect(loads).toHaveLength(0)
  expect(sessionsByConversation.has('team:conv')).toBe(false)
})

test('aborts pre-RPC with 0 loadSession calls when Redis verify returns null (timeout/error)', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-redis-null-verify' }
  conversationGeneration = 1

  onConfirmAdoption = async () => {
    // Simulate Redis returning null (timeout/connection error) right when verify() runs post-MongoDB.
    failRedisVerify = true
  }

  const outcome = await adoptRuntimeHandoff({
    ...handoff(Date.now() - HANDOFF_SETTLE_MS),
    actorUserId: 'actor-turn-1',
    turnKey: 'turn-redis-null-verify',
    turnOrigin: 'user',
  })

  expect(outcome).toBe('contended')
  expect(loads).toHaveLength(0)
  expect(sessionsByConversation.has('team:conv')).toBe(false)
})

test('failed Redis requeue during contention preserves leased handoff and recovers after lease expiry', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-requeue-fail' }
  let now = Date.now()
  const clock = spyOn(Date, 'now').mockImplementation(() => now)
  const logged = spyOn(console, 'log')
  const warned = spyOn(console, 'warn')

  try {
    stored.set(
      'team:conv',
      JSON.stringify({
        ...handoff(now - HANDOFF_SETTLE_MS),
        turnKey: 'turn-requeue-fail',
        turnOrigin: 'user',
      }),
    )

    // Hold a temporary session claim AND make Redis requeue return null (simulating Redis write outage).
    const releaseTemp = await claimAgentRunForSession('owner', 'conv')

    expect(releaseTemp).not.toBeNull()
    failRedisRequeue = true
    await adoptRuntimeHandoffs()
    expect(loads).toHaveLength(0)

    // Record MUST still be preserved in Redis with an in-flight claim lease (not dropped!).
    expect(stored.has('team:conv')).toBe(true)
    const preserved = JSON.parse(stored.get('team:conv')!) as RuntimeHandoff

    expect(preserved.claimToken).toBeDefined()
    expect(preserved.claimExpiresAt).toBe(now + HANDOFF_CLAIM_LEASE_MS)

    // Must NOT falsely log contention_requeued when Redis failed to persist.
    const infoEvents = logged.mock.calls.map(([line]) => String(line))
    const warnEvents = warned.mock.calls.map(([line]) => String(line))

    expect(infoEvents.some((line) => line.includes('contention_requeued'))).toBe(false)
    expect(warnEvents.some((line) => line.includes('contention_requeue_failed'))).toBe(true)

    // Release temporary contention, restore Redis, advance past claim lease expiry -> recovers cleanly!
    releaseTemp?.()
    await Bun.sleep(0)
    failRedisRequeue = false
    now += HANDOFF_CLAIM_LEASE_MS + 1
    await adoptRuntimeHandoffs()
    expect(loads).toHaveLength(1)
    expect(stored.size).toBe(0)
  } finally {
    warned.mockRestore()
    logged.mockRestore()
    clock.mockRestore()
  }
})

test('adopter crashing after acquiring MongoDB lease does not lose handoff; next replica recovers once short lease expires', async () => {
  forceRedisReservation = true
  let now = Date.now()
  const clock = spyOn(Date, 'now').mockImplementation(() => now)

  try {
    // Replica 1 claimed Redis (30s lease) and acquired/renewed MongoDB (45s lease at t+25s -> expires t+70s),
    // then crashed without ACK or release.
    activePreviewContext = {
      handedOffTurnKey: 'turn-crashed-adopter',
      handoffAdoptionId: 'crashed-replica-1',
      handoffAdoptionExpiresAt: new Date(now + 70_000),
      handoffEpoch: 1,
    }
    stored.set(
      'team:conv',
      JSON.stringify({
        ...handoff(now - HANDOFF_SETTLE_MS),
        turnKey: 'turn-crashed-adopter',
        turnOrigin: 'user',
        claimToken: 'crashed-claim-1',
        claimExpiresAt: now + HANDOFF_CLAIM_LEASE_MS,
      }),
    )

    // After 30s, Redis claim expires while MongoDB lease is still active until t+70s.
    // 6 consecutive contention retries (> MAX_ADOPT_ATTEMPTS = 5) across t+30s..t+62s MUST NOT ACK/drop the handoff!
    now += HANDOFF_CLAIM_LEASE_MS + 1
    for (let i = 0; i < 6; i++) {
      await adoptRuntimeHandoffs()
      expect(loads).toHaveLength(0)
      expect(stored.has('team:conv')).toBe(true)
      const pending = JSON.parse(stored.get('team:conv')!) as RuntimeHandoff

      now = (pending.retryAfter ?? now) + 1
    }

    // Once the short MongoDB lease expires (well inside HANDOFF_MAX_AGE_MS), Replica 2 recovers cleanly!
    now += 15_000
    await adoptRuntimeHandoffs()
    expect(loads).toHaveLength(1)
    expect(stored.size).toBe(0)
    expect(activePreviewContext.handoffAdoptionId).not.toBe('crashed-replica-1')
    expect(activePreviewContext.handoffEpoch).toBe(2)
  } finally {
    clock.mockRestore()
  }
})

test('live adopter startup exceeding 45s without intermediate renewal requeues instead of ACKing as skipped and recovers', async () => {
  forceRedisReservation = true
  activePreviewContext = { handedOffTurnKey: 'turn-slow-startup' }
  conversationGeneration = 1
  let now = Date.now()
  const clock = spyOn(Date, 'now').mockImplementation(() => now)

  try {
    stored.set(
      'team:conv',
      JSON.stringify({
        ...handoff(now - HANDOFF_SETTLE_MS),
        turnKey: 'turn-slow-startup',
        turnOrigin: 'user',
      }),
    )

    // Simulate startup stalling 45,001 ms during registry.acquire before confirmConversationHandoffAdoption runs.
    acquire.mockImplementationOnce(() => {
      now += 45_001

      return Promise.resolve(client)
    })
    await adoptRuntimeHandoffs()

    // Handoff MUST NOT be ACKed/dropped as skipped; it MUST be requeued in Redis!
    expect(loads).toHaveLength(0)
    expect(stored.has('team:conv')).toBe(true)
    expect(activePreviewContext.handedOffTurnKey).toBe('turn-slow-startup')
    const requeued = JSON.parse(stored.get('team:conv')!) as RuntimeHandoff

    // Next sweep after retryAfter adopts cleanly!
    now = (requeued.retryAfter ?? now) + 1
    await adoptRuntimeHandoffs()
    expect(loads).toHaveLength(1)
    expect(stored.size).toBe(0)
  } finally {
    clock.mockRestore()
  }
})
