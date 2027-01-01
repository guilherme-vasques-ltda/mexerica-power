// MEP-781, end to end against a real database: a scheduled fire whose runtime connection drops
// mid-turn, through runTurn -> runAgentForTrigger -> runClaudeCodePreviewChatTurn, with only
// the runtime, the conversation store and identity standing in. The fire's slot is settled once
// a restart is ruled in or out, never as a success before: a sweep's entry and alert for it stay
// until then, so the loss is kept, once, whatever the runtime says and whichever write fails.
import '@/routes/agent'

import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePushNotify } from '@/lib/test/doubles/push-notify'
import { useRedis } from '@/lib/test/doubles/redis'

import { runTurn, startConversationTurn } from './conversation-turn'
import { systemSender } from './message-metadata'
import { clearPendingUserMessages } from './pending-messages'
import { listPendingUserMessages } from './pending-queue'
import { agentTriggers } from './trigger-db'
import { recordFailedFires } from './trigger-failed-runs'
import { recordDroppedFire, sweepMissedTriggerRuns } from './trigger-missed-runs'

import type { AgentConversation, AgentCredentialAccess } from './db'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const TEAM = new ObjectId().toHexString()
const HOUR = 3_600_000
// The "09:00" slot is this hour, so its late fire arrives (now) before the next slot, "10:00".
const SLOT = new Date(Math.floor(Date.now() / HOUR) * HOUR)
const SLOT_ID = `scheduled:${SLOT.toISOString()}`
const hour = (n: number) => new Date(SLOT.getTime() + n * HOUR)
/** The sweep that runs 16 minutes after slot `n`: its grace has passed. */
const sweepAfter = (n: number) =>
  sweepMissedTriggerRuns(new Date(0), new Date(hour(n).getTime() + 16 * 60_000))
const conversation = {
  sessionId: 'task',
  userId: 'owner',
  teamId: TEAM,
  title: 'Nightly',
  firstMessage: 'Nightly check',
  credentialAccess: { awsRoleIds: [] } as unknown as AgentCredentialAccess,
  agentRuntime: 'claude-code',
  runtimeId: 'abcdefabcdefabcdefabcdef',
} as AgentConversation
/** Whether the runtime's prompt runs a tool before its connection drops. */
let ranTool = true
/** How the prompt answers when its connection holds; unset, it drops. */
let answers: 'end_turn' | 'max_tokens' | 'refusal' | 'cancelled' | undefined
/** Set when the runtime is the owner's own computer. */
let local: { userId: string; deviceId: string } | undefined
/** What the Trigger's owner was told, by title. */
const nudges: string[] = []

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  signNuphosToken: () => 'test-token',
})
usePushNotify({
  notifyNudge: (_userIds, push) => {
    nudges.push(push.title ?? '')
  },
})

const cursor = () => ({
  sort: () => cursor(),
  limit: () => cursor(),
  project: () => cursor(),
  toArray: async () => [],
})

useAgentDb({
  agentMessages: () => ({ findOne: async () => null, find: () => cursor() }),
  getConversationBySessionId: async () => conversation,
  getConversationWithMessages: async () => ({ conversation, messages: [] }),
  appendTranscriptMessages: async (args) => ({ isNew: false, count: args.messages.length }),
  appendConversationMessages: async () => {},
})
useAgentTranscript({ persistAcceptedConversationTurn: async () => ({ isNew: false }) })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: async () => ({
    runtime: 'claude-code',
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test', ...(local ? { local } : {}) },
  }),
  runClaudeCodePreviewPrompt: async (args) => {
    if (ranTool)
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'write',
        title: 'Write file',
        status: 'completed',
        rawInput: { path: 'report.md' },
        rawOutput: 'saved',
      })
    if (answers) return { stopReason: answers }
    // The runtime admitted the prompt, then its connection dropped.
    throw new OpenAbConnectionLostError('The computer running this agent is offline', true)
  },
})

/** How the runtime answers once the connection drops. */
const RUNTIME = {
  // Back on the air, idle with no outcome: it restarted under the turn.
  restarted: { reattached: true, state: { state: 'idle' } },
  // Back on the air and still running the turn, or holding its outcome: it went on.
  running: { reattached: true, state: { state: 'active' } },
  finished: { reattached: true, state: { state: 'idle', lastOutcome: { stopReason: 'end_turn' } } },
  // Nothing proves either way.
  'no reattach': { reattached: undefined, state: undefined },
  superseded: { reattached: false, state: undefined },
  disconnected: { reattached: true, state: { state: 'disconnected' } },
  'state unknown': { reattached: true, state: { state: 'unknown' } },
  unreadable: { reattached: true, state: undefined },
} as const

type Heard = (update: unknown) => void
/** What follows the runtime once it is back: its snapshots, and the next loss of its connection. */
const following = { heard: new Set<Heard>(), dropped: new Set<() => void>() }
const listen = <T>(to: Set<T>, handler: T) => {
  to.add(handler)

  return () => to.delete(handler)
}
const says = (snapshot: object) => {
  for (const hear of [...following.heard])
    hear({ kind: 'agent', update: { kind: 'runtime-state', snapshot } })
}

function reattach(back: keyof typeof RUNTIME, pending?: Promise<unknown>) {
  const { reattached, state } = RUNTIME[back]

  sessionsByConversation.set(`${TEAM}:task`, {
    openabSessionId: 'sess-1',
    ...(reattached === undefined
      ? {}
      : { reattached: (pending ?? Promise.resolve()).then(() => reattached) }),
    client: {
      reclaimPrompt: async () => false,
      getSessionExecutionState: async () => {
        if (!state) throw new Error('runtime state unreadable')

        return state
      },
      onSessionUpdate: (_id: string, handler: Heard) => listen(following.heard, handler),
      onClosed: (handler: () => void) => listen(following.dropped, handler),
      onRetired: () => () => {},
    },
  } as unknown as TeamSession)
}

/** A routine the 5-minute sweep already found had not run at 09:00, and told its owner. */
async function missedRoutine(swept = true): Promise<string> {
  // Alone, so the sweep below finds no earlier scenario's routine.
  await agentTriggers().deleteMany({ teamId: TEAM })
  const { insertedId } = await agentTriggers().insertOne({
    userId: 'owner',
    teamId: TEAM,
    name: 'Nightly',
    triggerType: 'cron',
    cronExpression: '0 * * * *',
    timeZone: 'UTC',
    targetSessionId: 'task',
    messageTemplate: 'Nightly check',
    enabled: true,
    configRevision: 1,
    lastFiredAt: new Date(hour(-1).getTime() + 4_000),
    failedRunCount: 1,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  })

  nudges.length = 0
  if (swept) await sweepAfter(0)

  return insertedId.toHexString()
}

async function state(triggerId: string) {
  const row = (await agentTriggers().findOne({ _id: new ObjectId(triggerId) }))!

  return {
    history: (row.runAnomalies ?? []).map((entry) => [entry.id, entry.reason, !!entry.firedAt]),
    marker: row.missedRunAt?.toISOString(),
    ran: !!row.lastRunAt,
    failures: row.failedRunCount,
    queued: (await listPendingUserMessages('owner', 'task')).map((m) => m.id),
  }
}

/** The 09:00 fire, late, through the normal durable path; then the restart check settles. */
async function lateFire(triggerId: string) {
  const { run } = await startConversationTurn(
    {
      userId: 'owner',
      teamId: TEAM,
      targetSessionId: 'task',
      messageId: `fire-${triggerId}`,
      locale: 'en',
      trigger: { id: triggerId, kind: 'scheduled', fireId: 'job-0900' },
      scheduledFor: SLOT.toISOString(),
    },
    conversation,
    'Nightly check',
    'agent.resource',
    systemSender(`trigger:${triggerId}`, 'Nightly'),
  )
  const finishReason = await run

  await settled(triggerId)

  return finishReason
}

/** Polls the Trigger until `done` holds, for up to 5s; the assertions that follow decide. */
async function until(triggerId: string, done: (now: Awaited<ReturnType<typeof state>>) => boolean) {
  for (let tries = 0; tries < 50 && !done(await state(triggerId)); tries++) await Bun.sleep(100)
}

/** The restart check runs after the turn settles: wait until the Trigger stops changing. */
async function settled(triggerId: string) {
  let last = ''

  for (let tries = 0; tries < 40; tries++) {
    await Bun.sleep(100)
    const now = JSON.stringify(await state(triggerId))

    if (now === last && tries > 4) break
    last = now
  }
}

/**
 * Makes the one history write that records `triggerId`'s fire as cut off fail, once, with no
 * server command: every other call, to any collection or Trigger, reaches the real database.
 * The caller restores it in `finally`, before any other test runs.
 */
function failCutOffWrite(triggerId: string) {
  const proto = Collection.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'findOneAndUpdate')!
  const original = descriptor.value as (this: Collection, ...args: unknown[]) => unknown
  const failed: string[] = []

  proto.findOneAndUpdate = function (
    this: Collection,
    filter: { _id?: unknown },
    update: unknown,
    ...rest: unknown[]
  ) {
    const cutOff =
      this.collectionName === agentTriggers().collectionName &&
      String(filter._id) === triggerId &&
      Array.isArray(update) &&
      JSON.stringify(update).includes('"reason":"cut-off-after-tools"')

    if (cutOff && failed.length === 0) {
      failed.push(triggerId)

      return Promise.reject(new Error('injected write failure'))
    }

    return original.call(this, filter, update, ...rest)
  } as typeof proto.findOneAndUpdate

  return {
    failed,
    restore: () => {
      Object.defineProperty(proto, 'findOneAndUpdate', descriptor)
    },
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('MEP-781: a lost turn settles its slot', () => {
  setDefaultTimeout(30_000)

  beforeAll(async () => {
    await connectDb()
  })
  afterEach(async () => {
    answers = undefined
    local = undefined
    following.heard.clear()
    following.dropped.clear()
    sessionsByConversation.delete(`${TEAM}:task`)
    await clearPendingUserMessages('owner', 'task')
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('a restart after tools turns the sweep’s entry into the cut-off, with one alert', async () => {
    const id = await missedRoutine()

    ranTool = true
    reattach('restarted')
    expect(await lateFire(id)).toBe('connection-lost-after-tools')
    expect(await state(id)).toEqual({
      history: [[SLOT_ID, 'cut-off-after-tools', true]],
      marker: SLOT.toISOString(),
      ran: true,
      failures: undefined,
      queued: [],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('a failed cut-off write still leaves the slot’s loss in the history', async () => {
    const id = await missedRoutine()
    const injected = failCutOffWrite(id)

    ranTool = true
    reattach('restarted')
    try {
      await lateFire(id)
    } finally {
      injected.restore()
    }
    // The cut-off write was tried, and failed: nothing else stood in for it.
    expect(injected.failed).toEqual([id])
    expect(await state(id)).toEqual({
      history: [[SLOT_ID, 'did-not-run', false]],
      marker: SLOT.toISOString(),
      ran: true,
      failures: undefined,
      queued: [],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('a runtime that proves it kept the turn ran its slot, with or without tools', async () => {
    for (const back of ['running', 'finished'] as const)
      for (const tools of [true, false]) {
        const id = await missedRoutine()

        ranTool = tools
        reattach(back)
        await lateFire(id)
        expect({ back, tools, ...(await state(id)) }).toEqual({
          back,
          tools,
          history: [],
          marker: undefined,
          ran: true,
          failures: undefined,
          queued: [],
        })
        expect(nudges).toEqual(['Trigger missed a run'])
      }
  })

  test('a restart before any tool sends the fire again and keeps its slot’s loss', async () => {
    const id = await missedRoutine()

    ranTool = false
    reattach('restarted')
    expect(await lateFire(id)).toBe('connection-lost')
    expect(await state(id)).toEqual({
      history: [[SLOT_ID, 'did-not-run', false]],
      marker: SLOT.toISOString(),
      // The turn started: it ended a run of failures, as any turn did before MEP-781.
      ran: true,
      failures: undefined,
      queued: [`fire-${id}`],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('a late proof hands the marker its own slot took to the later loss still kept', async () => {
    const id = await missedRoutine(false)
    let release = () => {}
    const reconnected = new Promise<void>((resolve) => {
      release = resolve
    })
    const at = (n: number) => `scheduled:${hour(n).toISOString()}`
    const minutes = (n: number, m: number) => new Date(hour(n).getTime() + m * 60_000)

    ranTool = true
    reattach('running', reconnected)
    await lateFire(id)
    // While 09:00's check waits: 10:00 is lost (arrived 10:25), then 09:00's own fire, dropped
    // on another delivery, arrives 10:40 and takes the marker.
    await recordDroppedFire(id, { firedAt: minutes(1, 25), scheduled: true, dueAt: hour(1) })
    await recordDroppedFire(id, { firedAt: minutes(1, 40), scheduled: true, dueAt: SLOT })
    expect((await state(id)).marker).toBe(minutes(1, 40).toISOString())
    release()
    await until(id, (now) => !now.history.some(([slot]) => slot === at(0)))
    await settled(id)
    // 09:00 ran; 10:00's loss stays and the outage goes on under its time.
    expect(await state(id)).toMatchObject({
      history: [[at(1), 'did-not-run', true]],
      marker: minutes(1, 25).toISOString(),
    })
    expect(nudges).toEqual(['Trigger missed a run'])
    // The 11:00 sweep finds the same outage: kept, no second alert.
    await sweepAfter(2)
    expect((await state(id)).history.map(([slot]) => slot)).toEqual([at(1), at(2)])
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('failures after the loss outlast its late proof, and the fifth still pauses', async () => {
    const tooLong = new Error('prompt is too long: 240000 tokens > 200000 maximum')
    const laterFire = (id: string) => ({
      source: 'agent.resource',
      metadata: systemSender(`trigger:${id}`, 'Nightly'),
      receivedAt: new Date().toISOString(),
    })

    for (const back of ['running', 'state unknown'] as const) {
      const id = await missedRoutine()
      let release = () => {}
      const reconnected = new Promise<void>((resolve) => {
        release = resolve
      })

      ranTool = true
      reattach(back, reconnected)
      await lateFire(id)
      // While the check waits, four later deliveries of the routine fail for good.
      for (let n = 0; n < 4; n++) await recordFailedFires(tooLong, [laterFire(id)])
      const counted = (await agentTriggers().findOne({ _id: new ObjectId(id) }))!

      expect({ back, failed: counted.failedRunCount, streak: counted.consecutiveFailures }).toEqual(
        { back, failed: 4, streak: 4 },
      )
      release()
      await until(id, (now) => (back === 'running' ? now.history.length === 0 : true))
      await settled(id)
      const after = (await agentTriggers().findOne({ _id: new ObjectId(id) }))!

      // The proof settles the slot (or, unknown, nothing) and leaves the count alone.
      expect({
        back,
        failed: after.failedRunCount,
        streak: after.consecutiveFailures,
        lastRunAt: after.lastRunAt,
        enabled: after.enabled,
        history: (await state(id)).history,
      }).toEqual({
        back,
        failed: 4,
        streak: 4,
        lastRunAt: counted.lastRunAt,
        enabled: true,
        history: back === 'running' ? [] : [[SLOT_ID, 'did-not-run', false]],
      })
      // One alert so far, the sweep's; the fifth failure in a row then pauses it, and says so.
      expect({ back, nudges: [...nudges] }).toEqual({ back, nudges: ['Trigger missed a run'] })
      await recordFailedFires(tooLong, [laterFire(id)])
      const paused = (await agentTriggers().findOne({ _id: new ObjectId(id) }))!

      expect({
        back,
        enabled: paused.enabled,
        why: paused.executionAuthorizationError?.slice(0, 26),
        told: nudges.length,
      }).toEqual({ back, enabled: false, why: 'Paused after 5 runs in a r', told: 2 })
    }
  })

  test('a reconnection that proves nothing keeps the loss, though the fire started', async () => {
    const inconclusive = [
      'no reattach',
      'superseded',
      'disconnected',
      'state unknown',
      'unreadable',
    ]

    for (const back of inconclusive as (keyof typeof RUNTIME)[])
      for (const tools of [true, false]) {
        const id = await missedRoutine()

        ranTool = tools
        reattach(back)
        await lateFire(id)
        expect({ back, tools, ...(await state(id)) }).toEqual({
          back,
          tools,
          history: [[SLOT_ID, 'did-not-run', false]],
          marker: SLOT.toISOString(),
          ran: true,
          failures: undefined,
          queued: [],
        })
        expect(nudges).toEqual(['Trigger missed a run'])
      }
  })

  test('only a turn that ran to its end is a good run, also when it is known after a drop', async () => {
    const goodRun = async (id: string) =>
      (await agentTriggers().findOne({ _id: new ObjectId(id) }))!.lastGoodRun

    for (const [answer, reason] of [
      ['end_turn', 'stop'],
      ['max_tokens', 'incomplete'],
      ['refusal', 'stop'],
      ['cancelled', 'cancelled'],
    ] as const) {
      const id = await missedRoutine()
      const before = new Date()

      answers = answer
      expect(await lateFire(id)).toBe(reason)
      expect((await state(id)).ran).toBe(true)
      const good = await goodRun(id)

      expect(!!good).toBe(answer === 'end_turn')
      if (good) expect(good.startedAt.getTime()).toBeGreaterThanOrEqual(before.getTime())
    }
    answers = undefined
    for (const back of ['finished', 'running', 'restarted', 'state unknown'] as const) {
      const id = await missedRoutine()

      ranTool = true
      reattach(back)
      await lateFire(id)
      expect({ back, good: !!(await goodRun(id)) }).toEqual({ back, good: back === 'finished' })
    }
  })

  test('a fire answered in a turn another conversation started is a good run too', async () => {
    for (const answer of ['end_turn', 'max_tokens'] as const) {
      const id = await missedRoutine()
      const receivedAt = new Date().toISOString()

      answers = answer
      await runTurn(
        { userId: 'owner', teamId: TEAM, targetSessionId: 'task', locale: 'en' },
        conversation,
        'agent.thread',
        [
          {
            id: `asked-${id}`,
            source: 'agent.thread',
            metadata: systemSender('nuphos', 'Nuphos'),
            renderedText: 'Check the records',
            receivedAt,
          },
          {
            id: `fire-${id}`,
            source: 'agent.resource',
            metadata: systemSender(`trigger:${id}`, 'Nightly'),
            renderedText: 'Nightly check',
            receivedAt,
            scheduledTriggerId: id,
            scheduledFor: SLOT.toISOString(),
          },
        ],
      )
      const row = (await agentTriggers().findOne({ _id: new ObjectId(id) }))!

      expect({ answer, ran: !!row.lastRunAt, good: !!row.lastGoodRun }).toEqual({
        answer,
        ran: true,
        good: answer === 'end_turn',
      })
    }
  })

  test('a turn still running after the drop is a good run once it ends well', async () => {
    const good = async (id: string) =>
      !!(await agentTriggers().findOne({ _id: new ObjectId(id) }))!.lastGoodRun
    const recorded = async (id: string) => {
      for (let tries = 0; tries < 20 && !(await good(id)); tries++) await Bun.sleep(25)

      return good(id)
    }
    const ended = (stopReason: string) => ({
      state: 'idle',
      lastOutcome: { result: { stopReason } },
    })
    const session = () => sessionsByConversation.get(`${TEAM}:task`)!

    ranTool = true
    for (const [on, reason] of [
      [undefined, 'connection-lost-after-tools'],
      [{ userId: 'owner', deviceId: 'laptop' }, 'local-connection-lost'],
    ] as const) {
      local = on
      const id = await missedRoutine()

      reattach('running')
      expect(await lateFire(id)).toBe(reason)
      says({ state: 'active' })
      expect({ reason, good: await good(id) }).toEqual({ reason, good: false })
      says(ended('end_turn'))
      expect({ reason, good: await recorded(id) }).toEqual({ reason, good: true })
      expect(following.heard.size).toBe(0)

      const known = await missedRoutine()

      reattach('finished')
      await lateFire(known)
      expect({ reason, known: await recorded(known) }).toEqual({ reason, known: true })
    }
    local = undefined
    const cutOff = await missedRoutine()

    reattach('running')
    await lateFire(cutOff)
    says(ended('max_tokens'))
    expect(await recorded(cutOff)).toBe(false)
    const superseded = await missedRoutine()

    reattach('running')
    await lateFire(superseded)
    // Another prompt was taken since: what the runtime says next is about that one.
    session().activeTurn = { cancelled: false }
    says(ended('end_turn'))
    expect(await recorded(superseded)).toBe(false)
    const twice = await missedRoutine()

    reattach('running')
    await lateFire(twice)
    const drops = [...following.dropped]

    reattach('finished')
    for (const drop of drops) drop()
    expect(await recorded(twice)).toBe(true)
  })

  test('a late proof for 09:00 never ends the outage of a later loss, in either order', async () => {
    const lossAt10 = (id: string) =>
      recordDroppedFire(id, {
        firedAt: new Date(hour(1).getTime() + 25 * 60_000),
        scheduled: true,
        dueAt: hour(1),
      })
    const at = (n: number) => `scheduled:${hour(n).toISOString()}`

    for (const order of ['10:00 lost first', '09:00 proven first'] as const) {
      const id = await missedRoutine()
      let release = () => {}
      const reconnected = new Promise<void>((resolve) => {
        release = resolve
      })

      ranTool = true
      // 09:00's turn loses its connection; the runtime proves later it went on.
      reattach('running', reconnected)
      await lateFire(id)
      // The proof lands once the 09:00 entry is gone; under the old code it never is.
      const proven = () => until(id, (now) => !now.history.some(([slot]) => slot === at(0)))

      if (order === '10:00 lost first') {
        await lossAt10(id)
        release()
        await proven()
      } else {
        release()
        await proven()
        await lossAt10(id)
      }
      await settled(id)
      const after = await state(id)

      // 09:00 ran; 10:00's loss and its marker stand.
      expect({ order, history: after.history, marker: after.marker }).toEqual({
        order,
        history: [[at(1), 'did-not-run', true]],
        // The latest loss's marker, 10:25, whether written before or after the proof.
        marker: new Date(hour(1).getTime() + 25 * 60_000).toISOString(),
      })
      // 11:00, in the same outage: no second alert.
      await sweepAfter(2)
      expect((await state(id)).history.map(([slot]) => slot)).toEqual([at(1), at(2)])
      expect({ order, nudges }).toEqual({
        order,
        nudges:
          order === '10:00 lost first'
            ? ['Trigger missed a run']
            : ['Trigger missed a run', 'Trigger missed a run'],
      })
    }
  })
})
